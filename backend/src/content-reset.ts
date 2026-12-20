import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { createPool } from "./db/index.js";
import {
  applyManifest,
  buildPlan,
  ContentResetError,
  emptyApprovals,
  inventory,
  manifestSha256,
  parseBackupManifest,
  verify,
  type Approvals,
  type ContentResetManifest,
  type EnvironmentName,
} from "./ops/content-reset.js";

/**
 * Operator CLI for the safe fake-data cleanup. See docs/content-reset.md.
 *
 *   node dist/content-reset.js inventory --env staging \
 *     --backup-manifest /backups/siwa-backup-.../manifest.txt \
 *     --backup-id siwa-backup-... --out manifest.json
 *   node dist/content-reset.js plan --manifest manifest.json
 *   node dist/content-reset.js apply --manifest manifest.json            # dry-run
 *   node dist/content-reset.js apply --manifest manifest.json \
 *     --confirm <manifest-sha256> --backup-manifest .../manifest.txt \
 *     [--maintenance-confirmed] [--storage-root /var/lib/siwa/storage \
 *      --storage-quarantine /var/lib/siwa/storage-quarantine]
 *   node dist/content-reset.js verify --env staging --manifest manifest.json
 *
 * The database URL comes from CONTENT_RESET_DATABASE_URL, falling back to
 * MIGRATION_DATABASE_URL (the migrate service already carries it). Apply
 * refuses the siwa_runtime and siwa_backup roles.
 */

interface Args {
  command: string;
  flags: Map<string, string | true>;
}

export function parseArgs(argv: string[]): Args {
  const [command = "", ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i] as string;
    if (!token.startsWith("--")) throw new ContentResetError(`Unexpected argument: ${token}`);
    const eq = token.indexOf("=");
    if (eq > 0) {
      flags.set(token.slice(2, eq), token.slice(eq + 1));
    } else {
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags.set(token.slice(2), next);
        i += 1;
      } else {
        flags.set(token.slice(2), true);
      }
    }
  }
  return { command, flags };
}

const flagString = (args: Args, name: string): string | undefined => {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
};

function requireEnv(args: Args): EnvironmentName {
  const env = flagString(args, "env");
  if (env !== "staging" && env !== "production") {
    throw new ContentResetError("--env must be staging or production");
  }
  return env;
}

function databaseUrl(): string {
  const url =
    process.env.CONTENT_RESET_DATABASE_URL?.trim() ||
    process.env.MIGRATION_DATABASE_URL?.trim() ||
    "";
  if (!url) {
    throw new ContentResetError(
      "CONTENT_RESET_DATABASE_URL (or MIGRATION_DATABASE_URL) is required; use the migrator/operator role, never siwa_runtime/siwa_backup for apply",
    );
  }
  if (!/^postgres(ql)?:\/\//.test(url)) {
    throw new ContentResetError("Database URL must be a postgres:// or postgresql:// URL");
  }
  return url;
}

async function readManifest(path: string): Promise<ContentResetManifest> {
  const parsed = JSON.parse(await readFile(path, "utf8")) as ContentResetManifest;
  parsed.approvals = { ...emptyApprovals(), ...(parsed.approvals ?? {}) } as Approvals;
  return parsed;
}

const print = (value: unknown): void => console.log(JSON.stringify(value, null, 2));

async function quarantineStorage(
  objects: { bucket: string; objectKey: string }[],
  storageRoot: string,
  quarantineRoot: string,
): Promise<{ moved: string[]; missing: string[]; errors: string[] }> {
  const moved: string[] = [];
  const missing: string[] = [];
  const errors: string[] = [];
  const root = resolve(storageRoot);
  const quarantine = resolve(quarantineRoot);
  for (const object of objects) {
    const source = resolve(join(root, object.bucket, object.objectKey));
    if (!source.startsWith(root + sep)) {
      errors.push(`Refusing object key outside storage root: ${object.objectKey}`);
      continue;
    }
    const destination = resolve(join(quarantine, object.bucket, object.objectKey));
    if (!destination.startsWith(quarantine + sep)) {
      errors.push(`Refusing object key outside quarantine root: ${object.objectKey}`);
      continue;
    }
    try {
      await mkdir(dirname(destination), { recursive: true });
      try {
        await rename(source, destination);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
        await copyFile(source, destination);
        await unlink(source);
      }
      moved.push(object.objectKey);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") missing.push(object.objectKey);
      else errors.push(`${object.objectKey}: ${(error as Error).message}`);
    }
  }
  return { moved, missing, errors };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const commands = ["inventory", "plan", "apply", "verify"];
  if (!commands.includes(args.command)) {
    console.error(
      "Usage: content-reset <inventory|plan|apply|verify> [flags]  (see docs/content-reset.md)",
    );
    return 2;
  }

  if (args.command === "plan") {
    const manifestPath = flagString(args, "manifest");
    if (!manifestPath) throw new ContentResetError("plan requires --manifest <path>");
    const manifest = await readManifest(manifestPath);
    const plan = buildPlan(manifest);
    print(plan);
    return plan.errors.length > 0 ? 1 : 0;
  }

  const pool = createPool(databaseUrl(), {
    max: 2,
    statementTimeoutMs: 0,
    queryTimeoutMs: 0,
    idleInTransactionTimeoutMs: 0,
    lockTimeoutMs: 0,
    applicationName: "siwa-content-reset",
  });
  try {
    if (args.command === "inventory") {
      const environment = requireEnv(args);
      const backupManifestPath = flagString(args, "backup-manifest");
      const backupId = flagString(args, "backup-id");
      let backup = null;
      if (backupManifestPath || backupId) {
        if (!backupManifestPath || !backupId) {
          throw new ContentResetError("--backup-manifest and --backup-id must be given together");
        }
        backup = parseBackupManifest(await readFile(backupManifestPath, "utf8"), backupId);
      }
      const manifest = await inventory(pool, { environment, backup });
      const out = flagString(args, "out");
      const text = `${JSON.stringify(manifest, null, 2)}\n`;
      if (out) {
        await writeFile(out, text, { mode: 0o600 });
        print({
          written: out,
          environment,
          database: manifest.database,
          counts: manifest.counts,
          backupBound: Boolean(backup),
          manifestSha256: manifestSha256(manifest),
          next: "Review rows, fill approvals, then run plan",
        });
      } else {
        process.stdout.write(text);
      }
      return 0;
    }

    if (args.command === "apply") {
      const manifestPath = flagString(args, "manifest");
      if (!manifestPath) throw new ContentResetError("apply requires --manifest <path>");
      const manifest = await readManifest(manifestPath);
      const envFlag = flagString(args, "env");
      if (envFlag && envFlag !== manifest.environment) {
        throw new ContentResetError(
          `--env ${envFlag} does not match manifest environment ${manifest.environment}`,
        );
      }
      const backupManifestPath = flagString(args, "backup-manifest");
      const storageRoot = flagString(args, "storage-root");
      const quarantineRoot = flagString(args, "storage-quarantine");
      if (Boolean(storageRoot) !== Boolean(quarantineRoot)) {
        throw new ContentResetError(
          "--storage-root and --storage-quarantine must be given together",
        );
      }
      const confirm = flagString(args, "confirm");
      const result = await applyManifest(pool, manifest, {
        ...(confirm ? { confirm } : {}),
        ...(backupManifestPath
          ? { backupManifestText: await readFile(backupManifestPath, "utf8") }
          : {}),
        maintenanceConfirmed: args.flags.get("maintenance-confirmed") === true,
      });
      let storage: unknown = {
        note: result.dryRun
          ? "dry-run: nothing deleted"
          : "storage binaries were not moved; quarantine the listed object keys, then verify",
        objects: result.plan.storageObjectsToQuarantine,
      };
      if (!result.dryRun && storageRoot && quarantineRoot) {
        storage = await quarantineStorage(
          result.plan.storageObjectsToQuarantine,
          storageRoot,
          quarantineRoot,
        );
      }
      print({
        dryRun: result.dryRun,
        environment: manifest.environment,
        manifestSha256: result.plan.manifestSha256,
        deleteCounts: result.plan.deleteCounts,
        deletedCounts: result.deletedCounts,
        triggerDomainEventsRemoved: result.triggerDomainEventsRemoved,
        countsAfter: result.countsAfter,
        reviewPreserved: result.plan.review,
        warnings: result.plan.warnings,
        storage,
      });
      return 0;
    }

    // verify
    const environment = requireEnv(args);
    const manifestPath = flagString(args, "manifest");
    const manifest = manifestPath ? await readManifest(manifestPath) : undefined;
    const result = await verify(pool, environment, manifest);
    print(result);
    return result.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

const isMain =
  process.argv[1]?.endsWith("content-reset.js") || process.argv[1]?.endsWith("content-reset.ts");
if (isMain) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
