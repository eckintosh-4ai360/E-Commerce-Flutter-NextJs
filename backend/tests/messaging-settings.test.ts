import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import type { MessagingSettings } from '@prisma/client';
import { decryptCredential, encryptCredential, resolveMailSettings, resolveSmsSettings, settingsStatus } from '@/lib/messaging-settings';
import { GET, PATCH } from '@/app/api/admin/settings/route';

const original = { ...process.env };
function cleanEnv() {
  for (const name of ['SETTINGS_ENCRYPTION_KEY', 'MNOTIFY_API_KEY', 'MNOTIFY_SENDER_ID', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) {
    if (original[name] === undefined) delete process.env[name]; else process.env[name] = original[name];
  }
}

test('encrypted credentials round-trip, are random, and reject tampering or wrong keys', () => {
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  try {
    const ciphertext = encryptCredential('example-secret', 'smsApiKey');
    assert.notEqual(ciphertext, encryptCredential('example-secret', 'smsApiKey'));
    assert.doesNotMatch(ciphertext, /example-secret/);
    assert.equal(decryptCredential(ciphertext, 'smsApiKey'), 'example-secret');
    assert.throws(() => decryptCredential(ciphertext, 'gmailPassword'));
    const parts = ciphertext.split('.');
    const content = Buffer.from(parts[3], 'base64'); content[0] ^= 1; parts[3] = content.toString('base64');
    assert.throws(() => decryptCredential(parts.join('.'), 'smsApiKey'));
    process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.throws(() => decryptCredential(ciphertext, 'smsApiKey'));
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    assert.throws(() => encryptCredential('secret', 'smsApiKey'), /SETTINGS_ENCRYPTION_KEY/);
  } finally { cleanEnv(); }
});

test('saved settings override environment values without exposing secrets in status', () => {
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.MNOTIFY_API_KEY = 'env-sms'; process.env.MNOTIFY_SENDER_ID = 'EnvSender';
  process.env.GMAIL_USER = 'env@example.com'; process.env.GMAIL_APP_PASSWORD = 'env-password';
  try {
    const settings: MessagingSettings = {
      id: 'delivery', smsSenderId: 'NewSender', smsApiKeyEncrypted: encryptCredential('saved-sms-secret', 'smsApiKey'),
      alertEmail: null, alertPhone: null, gmailUser: 'new@example.com', gmailPasswordEncrypted: encryptCredential('saved-mail-secret', 'gmailPassword'), updatedAt: new Date(),
    };
    assert.deepEqual(resolveSmsSettings(settings), { sender: 'NewSender', key: 'saved-sms-secret' });
    assert.deepEqual(resolveMailSettings(settings), { user: 'new@example.com', password: 'saved-mail-secret' });
    assert.deepEqual(resolveSmsSettings(null), { sender: 'EnvSender', key: 'env-sms' });
    assert.deepEqual(resolveMailSettings(null), { user: 'env@example.com', password: 'env-password' });
    const status = JSON.stringify(settingsStatus(settings));
    assert.doesNotMatch(status, /saved-sms-secret|saved-mail-secret|env-sms|env-password/);
    assert.equal(settingsStatus(settings).smsKeySource, 'saved');
    // Each service can still resolve when only the other credential is broken.
    const damaged = { ...settings, gmailPasswordEncrypted: 'broken' };
    assert.equal(resolveSmsSettings(damaged).key, 'saved-sms-secret');
    assert.throws(() => resolveMailSettings(damaged));
  } finally { cleanEnv(); }
});

test('settings endpoints reject unauthenticated reads and writes', async () => {
  const read = await GET(new Request('http://localhost/api/admin/settings'), undefined);
  const write = await PATCH(new Request('http://localhost/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ smsApiKey: 'secret' }) }), undefined);
  assert.equal(read.status, 401);
  assert.equal(write.status, 401);
});

test('saving and replacing one credential preserves the other encrypted value', async () => {
  const { saveMessagingSettings } = await import('@/lib/messaging-settings');
  const holder = globalThis as unknown as { prisma?: unknown };
  const previous = holder.prisma;
  let row: Record<string, unknown> | undefined;
  process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  holder.prisma = { messagingSettings: { upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
    row = row ? { ...row, ...update } : { ...create };
    return row;
  } } };
  try {
    await saveMessagingSettings({ smsSenderId: 'Store', smsApiKey: 'first-key', gmailUser: 'a@example.com', gmailPassword: 'app-secret' });
    const savedPassword = row?.gmailPasswordEncrypted;
    assert.equal(typeof savedPassword, 'string');
    assert.notEqual(savedPassword, 'app-secret');
    await saveMessagingSettings({ smsApiKey: 'second-key' });
    assert.equal(row?.gmailPasswordEncrypted, savedPassword);
    assert.equal(decryptCredential(row?.smsApiKeyEncrypted as string, 'smsApiKey'), 'second-key');
    await saveMessagingSettings({ clearSmsApiKey: true });
    assert.equal(row?.smsApiKeyEncrypted, null);
    assert.equal(row?.gmailPasswordEncrypted, savedPassword);
  } finally { holder.prisma = previous; cleanEnv(); }
});
