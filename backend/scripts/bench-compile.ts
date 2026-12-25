/**
 * Compares the JIT server (`bun run src/server.ts`) with the AOT-compiled
 * server (`dist/server`) on startup time, RSS, and simple request throughput.
 *
 * Usage:
 *   podman compose -f compose.db.yaml --profile test up -d
 *   DATABASE_URL=$TEST_DATABASE_URL bun run src/index.ts
 *   TEST_DATABASE_URL=... bun run scripts/bench-compile.ts
 *
 * Set BENCH_DATABASE_URL to override the database used by both servers.
 */

const databaseUrl = process.env.BENCH_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set BENCH_DATABASE_URL or TEST_DATABASE_URL before benchmarking.');
}

const DURATION_MS = Number(process.env.BENCH_DURATION_MS ?? 3000);
const CONCURRENCY = Number(process.env.BENCH_CONCURRENCY ?? 32);
const WARMUP_MS = 500;

const baseEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  DATABASE_URL: databaseUrl,
  NODE_ENV: 'production',
  JWT_SECRET: process.env.JWT_SECRET ?? 'bench-secret',
  UPI_VPA: process.env.UPI_VPA ?? 'test@upi',
  UPI_PAYEE_NAME: process.env.UPI_PAYEE_NAME ?? 'Test Payee',
};

interface Variant {
  name: string;
  port: number;
  command: string[];
}

interface Result {
  name: string;
  startupMs: number;
  rssMiB: number;
  requestsPerSecond: number;
}

async function waitForHealth(port: number, process: Bun.Subprocess, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) {
      throw new Error(`${process.pid} exited early with code ${process.exitCode}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      /* not ready yet */
    }
    await Bun.sleep(10);
  }
  throw new Error(`Server on port ${port} did not become healthy within ${timeoutMs}ms`);
}

function rssMiB(pid: number): number {
  const result = Bun.spawnSync(['ps', '-o', 'rss=', '-p', String(pid)]);
  const kib = Number(result.stdout.toString().trim());
  return Number.isFinite(kib) ? kib / 1024 : 0;
}

async function runLoad(port: number, durationMs: number) {
  const deadline = Date.now() + durationMs;
  let completed = 0;
  const worker = async () => {
    while (Date.now() < deadline) {
      const res = await fetch(`http://127.0.0.1:${port}/version`);
      await res.arrayBuffer();
      completed += 1;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  return completed / (durationMs / 1000);
}

async function benchmark(variant: Variant): Promise<Result> {
  const startedAt = performance.now();
  const proc = Bun.spawn(variant.command, {
    env: { ...baseEnv, PORT: String(variant.port) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  try {
    await waitForHealth(variant.port, proc);
    const startupMs = performance.now() - startedAt;

    // Warm both the JIT tiers and HTTP keep-alive paths before measuring.
    await runLoad(variant.port, WARMUP_MS);
    const pid = proc.pid;
    const rss = pid === undefined ? 0 : rssMiB(pid);
    const rps = await runLoad(variant.port, DURATION_MS);
    return { name: variant.name, startupMs, rssMiB: rss, requestsPerSecond: rps };
  } finally {
    proc.kill();
    await proc.exited;
  }
}

const binaries = [
  {
    name: 'JIT (bun run src/server.ts)',
    port: 4101,
    command: ['bun', 'run', 'src/server.ts'],
  },
  {
    name: 'AOT (dist/server)',
    port: 4102,
    command: ['./dist/server'],
  },
] satisfies Variant[];

if (!(await Bun.file('./dist/server').exists())) {
  throw new Error('dist/server is missing. Run: bun run compile:server');
}

const results: Result[] = [];
for (const variant of binaries) {
  results.push(await benchmark(variant));
}

console.log(
  `\n${'variant'.padEnd(30)} ${'startup'.padStart(10)} ${'RSS'.padStart(10)} ${'req/s'.padStart(12)}`,
);
for (const result of results) {
  console.log(
    `${result.name.padEnd(30)} ${`${result.startupMs.toFixed(0)}ms`.padStart(10)} ${`${result.rssMiB.toFixed(1)} MiB`.padStart(10)} ${result.requestsPerSecond.toFixed(0).padStart(12)}`,
  );
}
