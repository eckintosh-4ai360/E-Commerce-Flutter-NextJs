import sharp from 'sharp';

/**
 * Self-hosted image fingerprints for visual search. Everything here runs on
 * this server with sharp; no image leaves it.
 *
 * A signature combines four cheap descriptors that complement each other:
 * - color: a hue/saturation/value histogram that ignores the background and
 *   favours the middle of the frame, where the item usually is;
 * - edges: a gradient-orientation histogram over a 3×3 grid, which captures
 *   outline and texture (a round watch face, a bag's straps, a striped top);
 * - layout: the average color of each cell in a 4×4 grid;
 * - hash: a 64-bit difference hash that is near-identical for the same photo,
 *   so screenshots of a product we sell rank first.
 */

export const SIGNATURE_VERSION = 1;

const SIZE = 64;
const HUE_BINS = 12;
const ACHROMATIC_BINS = 4;
const COLOR_BINS = HUE_BINS * 4 + ACHROMATIC_BINS;
const EDGE_CELLS = 3;
const EDGE_ORIENTATIONS = 9;
const LAYOUT_CELLS = 4;

export type ImageSignature = {
  color: number[];
  edges: number[];
  layout: number[];
  hash: string;
};

export type SignatureScores = {
  color: number;
  edges: number;
  layout: number;
  hash: number;
  total: number;
};

/** Thrown when bytes are not a decodable image. */
export class UnreadableImageError extends Error {}

const round = (value: number) => Math.round(value * 1000) / 1000;

function rgbToHsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { h: hue, s: max === 0 ? 0 : delta / max, v: max };
}

function srgbToLinear(channel: number) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** sRGB (0–1) to CIE L*a*b* under D65. */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047;
  const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722;
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function normalise(values: number[], kind: 'l1' | 'l2') {
  const total =
    kind === 'l1'
      ? values.reduce((sum, value) => sum + value, 0)
      : Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return total > 0 ? values.map((value) => value / total) : values;
}

/**
 * Estimates the background as the median border color, then gives pixels
 * close to it little weight. Product photos on white and user photos on a
 * plain table both end up describing the item rather than its surroundings.
 */
function foregroundWeights(rgb: Uint8Array) {
  const border: Array<[number, number, number]> = [];
  for (let i = 0; i < SIZE; i += 1) {
    for (const [x, y] of [[i, 0], [i, SIZE - 1], [0, i], [SIZE - 1, i]]) {
      const offset = (y * SIZE + x) * 3;
      border.push([rgb[offset], rgb[offset + 1], rgb[offset + 2]]);
    }
  }
  const median = (channel: 0 | 1 | 2) => {
    const sorted = border.map((pixel) => pixel[channel]).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const background = rgbToLab(median(0) / 255, median(1) / 255, median(2) / 255);

  // How uniform the border is: a busy border means there is no single
  // background to remove, so masking is relaxed.
  const borderSpread =
    border.reduce((sum, [r, g, b]) => {
      const lab = rgbToLab(r / 255, g / 255, b / 255);
      return sum + Math.hypot(lab[0] - background[0], lab[1] - background[1], lab[2] - background[2]);
    }, 0) / border.length;
  const uniformBorder = borderSpread < 12;

  const weights = new Float32Array(SIZE * SIZE);
  const centre = (SIZE - 1) / 2;
  const sigma = SIZE * 0.42;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const index = y * SIZE + x;
      const offset = index * 3;
      const lab = rgbToLab(rgb[offset] / 255, rgb[offset + 1] / 255, rgb[offset + 2] / 255);
      const distance = Math.hypot(lab[0] - background[0], lab[1] - background[1], lab[2] - background[2]);
      const isBackground = uniformBorder ? distance < 10 : distance < 4;
      const centreWeight = Math.exp(-((x - centre) ** 2 + (y - centre) ** 2) / (2 * sigma * sigma));
      weights[index] = (isBackground ? 0.04 : 1) * centreWeight;
    }
  }
  return weights;
}

function colorHistogram(rgb: Uint8Array, weights: Float32Array) {
  const bins = new Array<number>(COLOR_BINS).fill(0);
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    const weight = weights[index];
    const offset = index * 3;
    const { h, s, v } = rgbToHsv(rgb[offset] / 255, rgb[offset + 1] / 255, rgb[offset + 2] / 255);

    if (s < 0.18 || v < 0.16) {
      // Black, greys and white have no meaningful hue.
      const bin = HUE_BINS * 4 + Math.min(ACHROMATIC_BINS - 1, Math.floor(v * ACHROMATIC_BINS));
      bins[bin] += weight;
      continue;
    }

    const tone = (s < 0.55 ? 0 : 1) * 2 + (v < 0.6 ? 0 : 1);
    // Split each pixel between its two nearest hue bins so a hue on a bin
    // boundary does not flip between them.
    const position = h / (360 / HUE_BINS) - 0.5;
    const lower = Math.floor(position);
    const fraction = position - lower;
    const first = (lower + HUE_BINS) % HUE_BINS;
    const second = (lower + 1) % HUE_BINS;
    bins[first * 4 + tone] += weight * (1 - fraction);
    bins[second * 4 + tone] += weight * fraction;
  }
  return normalise(bins, 'l1');
}

function edgeHistogram(gray: Float32Array) {
  const cellSize = SIZE / EDGE_CELLS;
  const cells = new Array<number>(EDGE_CELLS * EDGE_CELLS * EDGE_ORIENTATIONS).fill(0);
  const global = new Array<number>(EDGE_ORIENTATIONS).fill(0);
  const at = (x: number, y: number) => gray[y * SIZE + x];

  for (let y = 1; y < SIZE - 1; y += 1) {
    for (let x = 1; x < SIZE - 1; x += 1) {
      const gx =
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy =
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const magnitude = Math.hypot(gx, gy);
      if (magnitude < 0.08) continue;

      let angle = Math.atan2(gy, gx);
      if (angle < 0) angle += Math.PI;
      const orientation = Math.min(
        EDGE_ORIENTATIONS - 1,
        Math.floor((angle / Math.PI) * EDGE_ORIENTATIONS),
      );
      const cell =
        Math.min(EDGE_CELLS - 1, Math.floor(y / cellSize)) * EDGE_CELLS +
        Math.min(EDGE_CELLS - 1, Math.floor(x / cellSize));
      cells[cell * EDGE_ORIENTATIONS + orientation] += magnitude;
      global[orientation] += magnitude;
    }
  }

  // Normalise each cell on its own, like HOG, so a strong edge in one corner
  // does not drown out the rest of the outline.
  const normalisedCells: number[] = [];
  for (let cell = 0; cell < EDGE_CELLS * EDGE_CELLS; cell += 1) {
    normalisedCells.push(
      ...normalise(cells.slice(cell * EDGE_ORIENTATIONS, (cell + 1) * EDGE_ORIENTATIONS), 'l2'),
    );
  }
  return [...normalisedCells, ...normalise(global, 'l2').map((value) => value * 2)];
}

function colorLayout(rgb: Uint8Array) {
  const cellSize = SIZE / LAYOUT_CELLS;
  const layout: number[] = [];
  for (let cy = 0; cy < LAYOUT_CELLS; cy += 1) {
    for (let cx = 0; cx < LAYOUT_CELLS; cx += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = cy * cellSize; y < (cy + 1) * cellSize; y += 1) {
        for (let x = cx * cellSize; x < (cx + 1) * cellSize; x += 1) {
          const offset = (y * SIZE + x) * 3;
          r += rgb[offset];
          g += rgb[offset + 1];
          b += rgb[offset + 2];
        }
      }
      const count = cellSize * cellSize * 255;
      layout.push(...rgbToLab(r / count, g / count, b / count));
    }
  }
  return layout;
}

async function differenceHash(image: ReturnType<typeof sharp>) {
  const { data } = await image
    .clone()
    .resize(9, 8, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let hash = 0n;
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      hash = (hash << 1n) | (data[y * 9 + x] > data[y * 9 + x + 1] ? 1n : 0n);
    }
  }
  return hash.toString(16).padStart(16, '0');
}

/**
 * Decodes an image, fixes its orientation, flattens transparency onto white
 * and crops away a plain border so the item fills the frame.
 */
async function prepare(bytes: Uint8Array) {
  const decoded = sharp(bytes, { failOn: 'none', limitInputPixels: 50_000_000 })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(256, 256, { fit: 'inside', withoutEnlargement: true });

  let base: Buffer;
  try {
    base = await decoded.png().toBuffer();
  } catch {
    throw new UnreadableImageError('The image could not be read.');
  }

  try {
    const trimmed = await sharp(base).trim({ threshold: 18 }).png().toBuffer({ resolveWithObject: true });
    // Keep the trim only when it leaves a reasonable part of the picture;
    // otherwise it probably cut into the item itself.
    if (trimmed.info.width >= 24 && trimmed.info.height >= 24) {
      return sharp(trimmed.data);
    }
  } catch {
    // A uniform image cannot be trimmed; use it as it is.
  }
  return sharp(base);
}

export async function computeSignature(bytes: Uint8Array): Promise<ImageSignature> {
  const image = await prepare(bytes);
  const square = image
    .clone()
    .resize(SIZE, SIZE, { fit: 'contain', background: '#ffffff' })
    .removeAlpha();

  const [{ data: rgbData }, hash] = await Promise.all([
    square.clone().raw().toBuffer({ resolveWithObject: true }),
    differenceHash(image),
  ]);
  const rgb = new Uint8Array(rgbData.buffer, rgbData.byteOffset, rgbData.length);

  const gray = new Float32Array(SIZE * SIZE);
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    const offset = index * 3;
    gray[index] = (0.299 * rgb[offset] + 0.587 * rgb[offset + 1] + 0.114 * rgb[offset + 2]) / 255;
  }

  return {
    color: colorHistogram(rgb, foregroundWeights(rgb)).map(round),
    edges: edgeHistogram(gray).map(round),
    layout: colorLayout(rgb).map((value) => Math.round(value * 10) / 10),
    hash,
  };
}

function cosine(a: number[], b: number[]) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }
  return normA > 0 && normB > 0 ? dot / Math.sqrt(normA * normB) : 0;
}

function hammingSimilarity(a: string, b: string) {
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) return 0;
  let diff = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let bits = 0;
  while (diff > 0n) {
    bits += Number(diff & 1n);
    diff >>= 1n;
  }
  return 1 - bits / 64;
}

/** Stretches a raw similarity so that its typical "unrelated" level maps to 0. */
const rescale = (value: number, floor: number) =>
  Math.min(1, Math.max(0, (value - floor) / (1 - floor)));

/** Similarity of two signatures, from 0 (unrelated) to 1 (the same picture). */
export function compareSignatures(a: ImageSignature, b: ImageSignature): SignatureScores {
  // Bhattacharyya coefficient: overlap of two color distributions.
  let overlap = 0;
  for (let index = 0; index < Math.min(a.color.length, b.color.length); index += 1) {
    overlap += Math.sqrt(Math.max(0, a.color[index]) * Math.max(0, b.color[index]));
  }

  let layoutDistance = 0;
  const cells = Math.min(a.layout.length, b.layout.length) / 3;
  for (let cell = 0; cell < cells; cell += 1) {
    const offset = cell * 3;
    layoutDistance += Math.hypot(
      a.layout[offset] - b.layout[offset],
      a.layout[offset + 1] - b.layout[offset + 1],
      a.layout[offset + 2] - b.layout[offset + 2],
    );
  }
  layoutDistance = cells > 0 ? layoutDistance / cells : 100;

  const color = rescale(overlap, 0.15);
  const edges = rescale(cosine(a.edges, b.edges), 0.55);
  const layout = Math.exp(-layoutDistance / 22);
  const hash = rescale(hammingSimilarity(a.hash, b.hash), 0.55);

  let total = 0.45 * color + 0.3 * edges + 0.15 * layout + 0.1 * hash;
  // The same photo (or a screenshot of it) should always come first.
  if (hash >= 0.8 && color >= 0.8) {
    total = Math.max(total, 0.95 + 0.05 * hash);
  }

  return {
    color: round(color),
    edges: round(edges),
    layout: round(layout),
    hash: round(hash),
    total: round(Math.min(1, total)),
  };
}

export function isImageSignature(value: unknown): value is ImageSignature {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  const numbers = (field: unknown, length: number) =>
    Array.isArray(field) &&
    field.length === length &&
    field.every((item) => typeof item === 'number' && Number.isFinite(item));
  return (
    numbers(candidate.color, COLOR_BINS) &&
    numbers(candidate.edges, EDGE_CELLS * EDGE_CELLS * EDGE_ORIENTATIONS + EDGE_ORIENTATIONS) &&
    numbers(candidate.layout, LAYOUT_CELLS * LAYOUT_CELLS * 3) &&
    typeof candidate.hash === 'string' &&
    /^[0-9a-f]{16}$/.test(candidate.hash)
  );
}
