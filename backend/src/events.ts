import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

/**
 * Server-Sent Events over the domain_events log (migration 0005).
 *
 * Database triggers append invalidation rows (resource/action/subject id
 * only, never payloads) and pg_notify wakes this hub, which fans out to
 * connected clients filtered by audience. Clients resume with Last-Event-ID
 * and replay from the log; a gap beyond retention yields a `resync` event so
 * the client refetches instead of trusting a partial stream. Staff/admin
 * streams re-validate the session and role on every heartbeat, so revocation
 * closes a live stream instead of only blocking the next request.
 */

export type EventAudience = "public" | "staff" | "admin" | "customer";

export interface DomainEvent {
  id: string;
  audience: EventAudience;
  resource: string;
  action: string;
  subject_id: string | null;
  created_at: Date;
}

const AUDIENCES: Record<EventAudience, EventAudience[]> = {
  public: ["public"],
  staff: ["public", "staff"],
  admin: ["public", "staff", "admin"],
  customer: ["customer"],
};

const MAX_REPLAY = 500;

interface Client {
  audience: EventAudience;
  recipientUserId?: string | undefined;
  clientKey: string;
  lastId: bigint;
  write: (chunk: string) => boolean;
  close: () => void;
  replaying: boolean;
  queued: boolean;
}

export interface EventHubOptions {
  heartbeatMs?: number;
  /** Hard cap on simultaneous SSE clients (public stream is anonymous). */
  maxClients?: number;
  /** Hard cap per client IP, so one address cannot exhaust the pool. */
  maxClientsPerIp?: number;
}

export class EventHubFullError extends Error {
  constructor() {
    super("event_stream_full");
  }
}

export class EventHub {
  private readonly clients = new Set<Client>();
  private listener: PoolClient | null = null;
  private starting: Promise<void> | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private closed = false;
  readonly heartbeatMs: number;
  readonly maxClients: number;
  readonly maxClientsPerIp: number;

  constructor(
    private readonly pool: Pool,
    options: EventHubOptions = {},
  ) {
    this.heartbeatMs = options.heartbeatMs ?? 15_000;
    this.maxClients = options.maxClients ?? 1_000;
    this.maxClientsPerIp = options.maxClientsPerIp ?? 20;
  }

  get clientCount(): number {
    return this.clients.size;
  }

  private async ensureListener(): Promise<void> {
    if (this.listener || this.closed) return;
    this.starting ??= (async () => {
      const client = await this.pool.connect();
      client.on("notification", () => {
        for (const subscriber of this.clients) void this.pump(subscriber);
      });
      client.on("error", () => this.dropListener(client));
      await client.query("LISTEN siwa_domain_events");
      this.listener = client;
    })().finally(() => {
      this.starting = null;
    });
    await this.starting;
  }

  private dropListener(client: PoolClient): void {
    if (this.listener === client) this.listener = null;
    client.release(true);
    if (!this.closed && this.clients.size > 0 && !this.reconnectTimer) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        void this.ensureListener()
          .then(() => {
            for (const subscriber of this.clients) void this.pump(subscriber);
          })
          .catch(() => undefined);
      }, 1_000);
      this.reconnectTimer.unref?.();
    }
  }

  private async fetchAfter(client: Client): Promise<DomainEvent[]> {
    const result = await this.pool.query<DomainEvent>(
      `SELECT id::text AS id, audience, resource, action, subject_id, created_at
         FROM domain_events
        WHERE id > $1 AND audience = ANY($2::text[])
          AND ($3::text IS NULL OR recipient_user_id = $3)
        ORDER BY id ASC LIMIT $4`,
      [
        client.lastId.toString(),
        AUDIENCES[client.audience],
        client.audience === "customer" ? (client.recipientUserId ?? "") : null,
        MAX_REPLAY,
      ],
    );
    return result.rows;
  }

  private format(event: DomainEvent): string {
    const data = JSON.stringify({
      resource: event.resource,
      action: event.action,
      subjectId: event.subject_id,
      at: new Date(event.created_at).toISOString(),
    });
    return `id: ${event.id}\nevent: ${event.resource}.${event.action}\ndata: ${data}\n\n`;
  }

  /** Deliver every logged event after the client's cursor, in order. */
  private async pump(client: Client): Promise<void> {
    if (client.replaying) {
      client.queued = true;
      return;
    }
    client.replaying = true;
    try {
      do {
        client.queued = false;
        const events = await this.fetchAfter(client);
        for (const event of events) {
          if (!this.clients.has(client)) return;
          // Backpressure: only advance the cursor after a successful
          // write. A full socket buffer closes the stream; the client
          // reconnects and replays from the un-advanced Last-Event-ID
          // instead of silently losing this event.
          if (!client.write(this.format(event))) {
            client.close();
            return;
          }
          client.lastId = BigInt(event.id);
        }
        if (events.length === MAX_REPLAY) client.queued = true;
      } while (client.queued && this.clients.has(client));
    } catch {
      client.close();
    } finally {
      client.replaying = false;
    }
  }

  /**
   * Attach an SSE response. `revalidate` (staff/admin streams) runs on every
   * heartbeat; returning false ends the stream. Authorization of the initial
   * request is the route's job and must happen before this is called.
   */
  async subscribe(
    req: FastifyRequest,
    reply: FastifyReply,
    audience: EventAudience,
    options: {
      lastEventId?: string;
      revalidate?: () => Promise<boolean>;
      clientKey?: string;
      recipientUserId?: string | undefined;
    } = {},
  ): Promise<void> {
    // Anonymous public subscribers must not be able to exhaust sockets or
    // heartbeat timers; excess subscribers get a clean 503 from the route
    // and can fall back to polling.
    if (this.clients.size >= this.maxClients) throw new EventHubFullError();
    const clientKey = options.clientKey ?? "unknown";
    let perIp = 0;
    for (const existing of this.clients) if (existing.clientKey === clientKey) perIp++;
    if (perIp >= this.maxClientsPerIp) throw new EventHubFullError();
    await this.ensureListener();

    let lastId: bigint;
    const requested = options.lastEventId?.trim();
    if (requested && /^\d+$/.test(requested)) {
      lastId = BigInt(requested);
      const oldest = await this.pool.query<{ id: string | null }>(
        `SELECT min(id)::text AS id FROM domain_events
          WHERE audience = ANY($1::text[])
            AND ($2::text IS NULL OR recipient_user_id = $2)`,
        [AUDIENCES[audience], audience === "customer" ? (options.recipientUserId ?? "") : null],
      );
      const oldestId = oldest.rows[0]?.id ? BigInt(oldest.rows[0].id) : null;
      reply.hijack();
      this.writeHead(reply);
      if (oldestId !== null && lastId + 1n < oldestId) {
        reply.raw.write(`event: resync\ndata: ${JSON.stringify({ reason: "event_gap" })}\n\n`);
      }
    } else {
      const latest = await this.pool.query<{ id: string }>(
        `SELECT COALESCE(max(id), 0)::text AS id FROM domain_events`,
      );
      lastId = BigInt(latest.rows[0]?.id ?? "0");
      reply.hijack();
      this.writeHead(reply);
    }

    let heartbeat: NodeJS.Timeout | null = null;
    const client: Client = {
      audience,
      recipientUserId: options.recipientUserId,
      clientKey,
      lastId,
      replaying: false,
      queued: false,
      write: (chunk) => {
        if (reply.raw.destroyed || reply.raw.writableEnded) return false;
        return reply.raw.write(chunk);
      },
      close: () => {
        if (heartbeat) clearInterval(heartbeat);
        this.clients.delete(client);
        if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.end();
      },
    };
    this.clients.add(client);
    reply.raw.write(`retry: 3000\nevent: ready\ndata: ${JSON.stringify({ audience })}\n\n`);
    req.raw.on("close", () => client.close());

    heartbeat = setInterval(() => {
      void (async () => {
        if (options.revalidate && !(await options.revalidate().catch(() => false))) {
          client.write(
            `event: revoked\ndata: ${JSON.stringify({ reason: "session_or_role_revoked" })}\n\n`,
          );
          client.close();
          return;
        }
        if (!client.write(`: heartbeat ${new Date().toISOString()}\n\n`)) {
          client.close();
          return;
        }
        // Poll as a safety net in case a NOTIFY was missed while the
        // listener reconnected; the cursor makes this idempotent.
        await this.pump(client);
      })();
    }, this.heartbeatMs);
    heartbeat.unref?.();

    await this.pump(client);
  }

  private writeHead(reply: FastifyReply): void {
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    for (const client of [...this.clients]) client.close();
    this.clients.clear();
    if (this.listener) {
      const listener = this.listener;
      this.listener = null;
      await listener.query("UNLISTEN siwa_domain_events").catch(() => undefined);
      listener.release();
    }
  }
}
