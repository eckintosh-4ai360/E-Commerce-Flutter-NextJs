import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncDatabase } from '../scripts/sync-database.mjs';

test('database sync prepares the quote index before applying the Prisma schema', () => {
  const calls: string[][] = [];
  const result = syncDatabase({
    prismaCli: '/prisma', env: { NODE_ENV: 'test' },
    run: (_command: string, args: string[]) => { calls.push(args); return { status: 0 }; },
  });
  assert.equal(result, 0);
  assert.deepEqual(calls[0], ['/prisma', 'db', 'execute', '--schema', 'prisma/schema.prisma', '--file', 'prisma/prepare-quote-reference.sql']);
  assert.deepEqual(calls[1], ['/prisma', 'db', 'push', '--skip-generate']);
  assert.equal(calls.flat().includes('--accept-data-loss'), false);
});

test('database sync stops if the index preparation fails', () => {
  let calls = 0;
  const result = syncDatabase({
    prismaCli: '/prisma', env: { NODE_ENV: 'test' },
    run: () => { calls++; return { status: 1 }; },
  });
  assert.equal(result, 1);
  assert.equal(calls, 1);
});
