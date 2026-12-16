/**
 * Graceful shutdown wiring for the API process.
 *
 * First signal: stop accepting work, drain (app.close waits for in-flight
 * requests and ends SSE streams via EventHub.close), exit 0. A second
 * signal, or a drain that exceeds the budget, forces exit so an
 * orchestrator's SIGKILL deadline is never the thing that decides.
 * uncaughtException / unhandledRejection are treated as fatal: log and
 * shut down rather than continue in an unknown state.
 */
export interface ShutdownDeps {
  close: () => Promise<void>;
  log: (message: string) => void;
  exit: (code: number) => void;
  timeoutMs?: number;
  /** Injectable for tests; defaults to process. */
  target?: Pick<NodeJS.Process, "on">;
}

export function installGracefulShutdown(deps: ShutdownDeps): () => Promise<void> {
  const target = deps.target ?? process;
  const timeoutMs = deps.timeoutMs ?? 25_000;
  let shuttingDown = false;

  const shutdown = async (reason: string, code: number): Promise<void> => {
    if (shuttingDown) {
      deps.log(`second shutdown signal (${reason}); forcing exit`);
      deps.exit(code === 0 ? 1 : code);
      return;
    }
    shuttingDown = true;
    deps.log(`shutting down (${reason})`);
    const force = setTimeout(() => {
      deps.log(`shutdown exceeded ${timeoutMs}ms; forcing exit`);
      deps.exit(1);
    }, timeoutMs);
    force.unref?.();
    try {
      await deps.close();
      clearTimeout(force);
      deps.exit(code);
    } catch {
      clearTimeout(force);
      deps.log("shutdown close failed; forcing exit");
      deps.exit(1);
    }
  };

  target.on("SIGTERM", () => void shutdown("SIGTERM", 0));
  target.on("SIGINT", () => void shutdown("SIGINT", 0));
  target.on("unhandledRejection", (reason: unknown) => {
    deps.log(`unhandledRejection: ${reason instanceof Error ? reason.name : typeof reason}`);
    void shutdown("unhandledRejection", 1);
  });
  target.on("uncaughtException", (error: Error) => {
    deps.log(`uncaughtException: ${error.name}`);
    void shutdown("uncaughtException", 1);
  });

  return () => shutdown("manual", 0);
}
