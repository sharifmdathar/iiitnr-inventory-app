import { pool } from '../src/drizzle/db.js';
import { isDemoMode } from '../src/demo/config.js';
import { ensureDemoData, getDemoStatus, resetDemoData } from '../src/demo/reset.js';

export async function runDemoSeed(
  options: { force?: boolean; closePool?: boolean } = {},
): Promise<void> {
  const { force = process.argv.includes('--force'), closePool = true } = options;
  if (!isDemoMode()) {
    throw new Error('DEMO_MODE=true is required to seed the demo database');
  }
  try {
    const state = force ? await resetDemoData() : await ensureDemoData();
    const status = await getDemoStatus();
    console.log(
      force ? '🌱 Demo data reset.' : state ? '🌱 Demo data ready.' : '⚠️  Demo data not seeded.',
    );
    if (status.nextResetAt) console.log(`   Next reset: ${status.nextResetAt}`);
    console.log('   Accounts:');
    for (const role of status.roles) {
      console.log(`   - ${role.role.padEnd(7)} ${role.email}`);
    }
    console.log('   Password for every account: demo1234');
  } finally {
    if (closePool) await pool.end();
  }
}

if (import.meta.main) {
  runDemoSeed().catch((err) => {
    console.error('❌ Error seeding demo data:', err);
    process.exitCode = 1;
  });
}
