import { loadConfig } from "./config.js";
import { createPool, runMigrations } from "./db/index.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const result = await runMigrations(pool);
  console.log(JSON.stringify(result));
  if (config.bootstrapTokenSha256) {
    await pool.query(
      `INSERT INTO bootstrap_state (id, status, token_hash) VALUES (1, 'unclaimed', $1)
       ON CONFLICT (id) DO NOTHING`,
      [config.bootstrapTokenSha256],
    );
    console.log("bootstrap_state seeded (unclaimed) if it did not exist");
  }
} finally {
  await pool.end();
}
