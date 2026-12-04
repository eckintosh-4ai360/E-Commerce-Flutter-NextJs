import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { MessagingSettings } from '@prisma/client';
import { HttpError } from './errors';
import { getPrisma } from './prisma';

const settingsId = 'delivery';
type SecretKind = 'smsApiKey' | 'gmailPassword';

function encryptionKey() {
  const encoded = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
    throw new HttpError(503, 'Set a 32-byte base64 SETTINGS_ENCRYPTION_KEY on the server to save or use settings credentials.');
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new HttpError(503, 'SETTINGS_ENCRYPTION_KEY must be a 32-byte base64 key.');
  }
  return key;
}

export function encryptionKeyConfigured() {
  try { encryptionKey(); return true; } catch { return false; }
}

export function encryptCredential(value: string, kind: SecretKind) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(kind));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join('.');
}

export function decryptCredential(value: string, kind: SecretKind) {
  const key = encryptionKey();
  try {
    const parts = value.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid format');
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encryption parameters');
    const cipher = createDecipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(kind));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(Buffer.from(parts[3], 'base64')), cipher.final()]).toString('utf8');
  } catch {
    throw new HttpError(503, 'Saved messaging credentials cannot be decrypted. Check SETTINGS_ENCRYPTION_KEY.');
  }
}

export async function getMessagingSettings() {
  return getPrisma().messagingSettings.findUnique({ where: { id: settingsId } });
}

// Resolve only the service in use: a broken mail secret must not block SMS (or vice versa).
export function resolveSmsSettings(settings: MessagingSettings | null) {
  return {
    sender: settings?.smsSenderId ?? process.env.MNOTIFY_SENDER_ID?.trim() ?? '',
    key: settings?.smsApiKeyEncrypted ? decryptCredential(settings.smsApiKeyEncrypted, 'smsApiKey') : process.env.MNOTIFY_API_KEY?.trim() ?? '',
  };
}
export function resolveMailSettings(settings: MessagingSettings | null) {
  return {
    user: settings?.gmailUser ?? process.env.GMAIL_USER?.trim() ?? '',
    password: settings?.gmailPasswordEncrypted ? decryptCredential(settings.gmailPasswordEncrypted, 'gmailPassword') : process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '') ?? '',
  };
}

export async function getSmsSettings() { return resolveSmsSettings(await getMessagingSettings()); }
export async function getMailSettings() { return resolveMailSettings(await getMessagingSettings()); }

export function settingsStatus(settings: MessagingSettings | null) {
  return {
    encryptionReady: encryptionKeyConfigured(),
    alertEmail: settings?.alertEmail ?? process.env.ADMIN_EMAILS?.split(',')[0]?.trim() ?? '',
    alertPhone: settings?.alertPhone ?? '',
    smsSenderId: settings?.smsSenderId ?? process.env.MNOTIFY_SENDER_ID?.trim() ?? '',
    smsKeySource: settings?.smsApiKeyEncrypted ? 'saved' : process.env.MNOTIFY_API_KEY?.trim() ? 'environment' : 'missing',
    gmailUser: settings?.gmailUser ?? process.env.GMAIL_USER?.trim() ?? '',
    gmailPasswordSource: settings?.gmailPasswordEncrypted ? 'saved' : process.env.GMAIL_APP_PASSWORD?.trim() ? 'environment' : 'missing',
  };
}

export async function saveMessagingSettings(input: { smsSenderId?: string | null; smsApiKey?: string; clearSmsApiKey?: boolean; gmailUser?: string | null; gmailPassword?: string; clearGmailPassword?: boolean; alertEmail?: string | null; alertPhone?: string | null }) {
  const data = {
    ...(input.alertEmail !== undefined ? { alertEmail: input.alertEmail || null } : {}),
    ...(input.alertPhone !== undefined ? { alertPhone: input.alertPhone || null } : {}),
    ...(input.smsSenderId !== undefined ? { smsSenderId: input.smsSenderId || null } : {}),
    ...(input.gmailUser !== undefined ? { gmailUser: input.gmailUser || null } : {}),
    ...(input.smsApiKey ? { smsApiKeyEncrypted: encryptCredential(input.smsApiKey, 'smsApiKey') } : input.clearSmsApiKey ? { smsApiKeyEncrypted: null } : {}),
    ...(input.gmailPassword ? { gmailPasswordEncrypted: encryptCredential(input.gmailPassword, 'gmailPassword') } : input.clearGmailPassword ? { gmailPasswordEncrypted: null } : {}),
  };
  return getPrisma().messagingSettings.upsert({ where: { id: settingsId }, create: { id: settingsId, ...data }, update: data });
}
