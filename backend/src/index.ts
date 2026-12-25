import { pool, db } from './drizzle/db.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

export async function runMigrations(options: { closePool?: boolean } = {}): Promise<void> {
  const { closePool = true } = options;
  const here = dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = process.env.MIGRATIONS_FOLDER ?? join(here, 'drizzle');

  try {
    await migrate(db, { migrationsFolder });
    console.log('Migrations complete');
  } catch (err) {
    throw new Error(`Migration failed: ${err}`, { cause: err });
  } finally {
    if (closePool) await pool.end();
  }
}

if (import.meta.main) {
  runMigrations().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
