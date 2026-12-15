import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { getSiteBaseUrl } from '../http';

const maxImageBytes = 12 * 1024 * 1024;
const fetchTimeoutMs = 10_000;

/** Identifies an image type from its leading bytes; declared MIME types are not trusted. */
export function detectImageType(bytes: Uint8Array) {
  const startsWith = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (startsWith([0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp';
  }
  // AVIF: an "ftyp" box with an avif brand. HEIC is not accepted because the
  // prebuilt image library cannot decode it; browsers and the app send JPEG.
  if (startsWith([0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  return null;
}

/**
 * Asks Cloudinary for a small JPEG instead of the full upload: fingerprints
 * only need a few hundred pixels, and it saves bandwidth on both sides.
 */
export function smallCloudinaryUrl(url: URL) {
  if (url.hostname !== 'res.cloudinary.com' || !url.pathname.includes('/image/upload/')) {
    return url;
  }
  const resized = new URL(url);
  resized.pathname = url.pathname.replace(
    '/image/upload/',
    '/image/upload/c_limit,w_384,h_384,f_jpg,q_80/',
  );
  return resized;
}

async function readLocalPublicFile(pathname: string) {
  const publicDir = path.join(process.cwd(), 'public');
  const filePath = path.normalize(path.join(publicDir, decodeURIComponent(pathname)));
  if (!filePath.startsWith(publicDir + path.sep)) {
    return null;
  }
  try {
    return await readFile(filePath);
  } catch {
    return null;
  }
}

async function download(url: URL) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(fetchTimeoutMs),
    headers: { Accept: 'image/*' },
  });
  if (!response.ok) {
    throw new Error(`Image request failed with ${response.status}`);
  }
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxImageBytes) {
    throw new Error('Image is too large');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxImageBytes) {
    throw new Error('Image is too large');
  }
  return bytes;
}

/**
 * Loads a product photo by the path stored on the product: a file under
 * public/ (read from disk when it is there, which is the case locally) or an
 * http(s) URL such as a Cloudinary upload.
 */
export async function loadProductImage(imagePath: string): Promise<Uint8Array> {
  const trimmed = imagePath.trim();

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const pathname = trimmed.split(/[?#]/)[0];
    const local = await readLocalPublicFile(pathname);
    if (local) {
      return local;
    }
    // Serverless deployments do not ship public/ with the functions; the
    // file is served by the site itself.
    return download(new URL(trimmed, getSiteBaseUrl()));
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('Unsupported image path');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Unsupported image path');
  }
  return download(smallCloudinaryUrl(url));
}
