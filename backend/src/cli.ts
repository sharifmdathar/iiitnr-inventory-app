import { join } from 'node:path';
import { isDemoMode } from './demo/config.js';
import { runMigrations } from './index.js';
import { runServer } from './server.js';
import { runDemoSeed } from '../scripts/demo-seed.js';
import { runSeed } from '../scripts/seed.js';

function isTruthy(value: string | undefined): boolean {
  return ['1', 'true', 'yes'].includes((value ?? '').trim().toLowerCase());
}

async function verifyPrivateProofsWritable(): Promise<void> {
  const dir = join(process.cwd(), 'private-uploads', 'payments');
  const probe = join(dir, '.write-probe');
  try {
    await Bun.write(probe, 'ok');
    await Bun.file(probe).delete();
  } catch (err) {
    console.error(`[entrypoint] ${dir} is not writable: ${String(err)}`);
    console.error('[entrypoint] mount ./private-uploads and chown it to 65532:65532');
    process.exit(1);
  }
}

async function runBoot(): Promise<void> {
  await verifyPrivateProofsWritable();
  await runMigrations({ closePool: false });

  const skipSeed = isTruthy(process.env.SKIP_SEED);
  if (!skipSeed) {
    if (isDemoMode()) {
      console.log('[entrypoint] demo seed...');
      await runDemoSeed({ closePool: false });
    } else {
      console.log('[entrypoint] seed...');
      await runSeed({ closePool: false });
    }
  }

  await runServer();
}

const command = process.argv[2] ?? 'server';

try {
  switch (command) {
    case 'server':
      await runServer();
      break;
    case 'migrate':
      await runMigrations();
      break;
    case 'seed':
      await runSeed();
      break;
    case 'demo-seed':
      await runDemoSeed();
      break;
    case 'boot':
      await runBoot();
      break;
    default:
      console.error(
        `Unknown command "${command}". Expected one of: server, migrate, seed, demo-seed, boot`,
      );
      process.exit(1);
  }
} catch (err) {
  console.error(err);
  process.exit(1);
}
