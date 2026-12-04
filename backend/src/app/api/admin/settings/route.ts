import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, preflight, privateNoStoreHeaders, readJson, route } from '@/lib/http';
import { getMessagingSettings, saveMessagingSettings, settingsStatus } from '@/lib/messaging-settings';
import { rateLimit } from '@/lib/rate-limit';
import { phoneSchema } from '@/lib/validation';

const schema = z.object({
  alertEmail: z.union([z.string().trim().email().max(254), z.literal(''), z.null()]).optional(),
  alertPhone: z.union([phoneSchema, z.literal(''), z.null()]).optional(),
  smsSenderId: z.string().trim().max(11).nullable().optional(),
  smsApiKey: z.string().trim().min(1).max(512).optional(),
  clearSmsApiKey: z.boolean().optional(),
  gmailUser: z.union([z.string().trim().email().max(254), z.literal(''), z.null()]).optional(),
  gmailPassword: z.string().transform(value => value.replace(/\s+/g, '')).pipe(z.string().min(1).max(512)).optional(),
  clearGmailPassword: z.boolean().optional(),
}).strict().refine(value => !(value.smsApiKey && value.clearSmsApiKey) && !(value.gmailPassword && value.clearGmailPassword), 'Cannot replace and remove a secret at the same time.');

export const runtime = 'nodejs';
export const GET = route(async request => {
  await requireAdmin(request);
  return jsonResponse({ settings: settingsStatus(await getMessagingSettings()) }, { headers: privateNoStoreHeaders });
});
export const PATCH = route(async request => {
  const admin = await requireAdmin(request);
  rateLimit(`admin:settings:${admin.uid}`, { limit: 20, windowMs: 60_000 });
  const input = await readJson(request, schema);
  const saved = await saveMessagingSettings(input);
  return jsonResponse({ settings: settingsStatus(saved) }, { headers: privateNoStoreHeaders });
});
export const OPTIONS = preflight;
