import { after } from 'next/server';

import { HttpError } from '@/lib/errors';
import { jsonResponse, preflight, privateNoStoreHeaders, route } from '@/lib/http';
import { rateLimitByIp } from '@/lib/rate-limit';
import { detectImageType } from '@/lib/visual-search/image-source';
import { indexPendingInBackground } from '@/lib/visual-search/product-index';
import { visualSearch } from '@/lib/visual-search/search';
import { UnreadableImageError } from '@/lib/visual-search/signature';

export const runtime = 'nodejs';
// Leaves time to fingerprint remaining products after the response is sent.
export const maxDuration = 60;

const maxBytes = 8 * 1024 * 1024;

/**
 * Finds products that look like an uploaded photo. The photo is processed in
 * memory and never stored.
 */
export const POST = route(async (request) => {
  rateLimitByIp(request, 'visual-search', { limit: 12, windowMs: 60_000 });

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > maxBytes + 64 * 1024) {
    throw new HttpError(413, 'The photo must be under 8 MB.');
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new HttpError(400, 'Send the photo as multipart form data in an "image" field.');
  }

  const file = formData.get('image') ?? formData.get('file');
  if (!(file instanceof File)) {
    throw new HttpError(400, 'No photo was provided.');
  }
  if (file.size > maxBytes) {
    throw new HttpError(413, 'The photo must be under 8 MB.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!detectImageType(bytes)) {
    throw new HttpError(400, 'Only JPG, PNG, WebP, AVIF and GIF photos are supported.');
  }

  let result;
  try {
    result = await visualSearch(bytes);
  } catch (error) {
    if (error instanceof UnreadableImageError) {
      throw new HttpError(400, 'That photo could not be read. Please try another one.');
    }
    throw error;
  }

  if (result.pendingIndex > 0) {
    after(() => indexPendingInBackground());
  }

  return jsonResponse(result, { headers: privateNoStoreHeaders });
});

export const OPTIONS = preflight;
