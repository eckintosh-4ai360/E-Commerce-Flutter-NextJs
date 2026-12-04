import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// Keep Prisma's normal data-loss checks enabled. The preflight adds only the
// known safe nullable column and its unique index; duplicates cause a failure.
export function syncDatabase({ run, prismaCli, env }) {
  for (const args of [
    ['db', 'execute', '--schema', 'prisma/schema.prisma', '--file', 'prisma/prepare-quote-reference.sql'],
    ['db', 'push', '--skip-generate'],
  ]) {
    const result = run(process.execPath, [prismaCli, ...args], { env, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.loadEnvFile();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('DATABASE_URL is required to synchronize the Prisma schema.');
    process.exit(1);
  }
  if (!process.env.DIRECT_URL?.trim()) {
    process.env.DIRECT_URL = databaseUrl;
    console.log('DIRECT_URL is not set; using DATABASE_URL for schema synchronization.');
  }
  const require = createRequire(import.meta.url);
  process.exit(syncDatabase({ run: spawnSync, prismaCli: require.resolve('prisma/build/index.js'), env: process.env }));
}
