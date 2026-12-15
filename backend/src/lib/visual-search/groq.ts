import { z } from 'zod';

/**
 * Optional: Groq's vision model names the item in a photo ("brown leather
 * crossbody bag") so results can favour the right kind of product. Visual
 * search works without it; every failure here returns null.
 */

const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const defaultModel = 'qwen/qwen3.8-27b';
const timeoutMs = 12_000;

export type ImageAnalysis = {
  isProduct: boolean;
  category: string | null;
  itemType: string;
  colors: string[];
  keywords: string[];
  description: string;
};

const textList = (max: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase().slice(0, 40))
        .filter(Boolean)
        .slice(0, max),
    );

const analysisSchema = z.object({
  isProduct: z.boolean().catch(true),
  category: z.string().nullish().catch(null),
  itemType: z.string().catch('').transform((value) => value.trim().toLowerCase().slice(0, 60)),
  colors: textList(4),
  keywords: textList(10),
  description: z.string().catch('').transform((value) => value.trim().slice(0, 200)),
});

/**
 * Groq's free tier allows only a few image requests a minute. After a rate
 * limit (or a rejected key) the model is skipped until the pause ends, so
 * searches answer straight away from the visual match instead of waiting on
 * requests that will fail.
 */
let pausedUntil = 0;

function pauseFor(response: Response) {
  const retryAfter = Number(response.headers.get('retry-after'));
  const seconds =
    response.status === 429
      ? Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 300) : 30
      : 600;
  pausedUntil = Date.now() + seconds * 1000;
}

export function groqIsConfigured() {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function systemPrompt(categories: string[]) {
  return [
    'You identify the main product in a shopper\'s photo for an online store in Ghana.',
    `The store's categories are: ${categories.map((category) => JSON.stringify(category)).join(', ')}.`,
    'Reply with only a JSON object with these fields:',
    '"isProduct": true if the photo shows a product someone could buy (clothing, bag, shoe, watch, accessory, gadget, home item and so on), otherwise false;',
    '"category": the store category that best fits the item, copied exactly from the list, or null if none fits;',
    '"itemType": a short lowercase name for the item, for example "crossbody bag" or "football jersey";',
    '"colors": up to 3 main colors of the item as simple lowercase names such as "black", "brown", "navy", "gold";',
    '"keywords": up to 8 lowercase single-word search terms: the item type, common synonyms (handbag, purse), material, pattern, style and who it is for;',
    '"description": one short sentence describing the item.',
    'Describe only the item itself, not the background, the person or the room.',
  ].join('\n');
}

/** Finds the category the model meant, ignoring case and spacing. */
export function matchCategory(value: string | null | undefined, categories: string[]) {
  const wanted = value?.trim().toLowerCase();
  if (!wanted) return null;
  return categories.find((category) => category.trim().toLowerCase() === wanted) ?? null;
}

export function parseAnalysis(content: string, categories: string[]): ImageAnalysis | null {
  let parsed: unknown;
  try {
    // Some models wrap JSON in a code fence even in JSON mode.
    parsed = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
  const result = analysisSchema.safeParse(parsed);
  if (!result.success) return null;
  return { ...result.data, category: matchCategory(result.data.category, categories) };
}

export async function analyseImage(
  jpeg: Uint8Array,
  categories: string[],
): Promise<ImageAnalysis | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey || Date.now() < pausedUntil) return null;
  const model = process.env.GROQ_VISION_MODEL?.trim() || defaultModel;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_completion_tokens: 400,
        response_format: { type: 'json_object' },
        // Qwen models think before answering by default, which only adds
        // latency to a labelling task.
        ...(model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {}),
        messages: [
          { role: 'system', content: systemPrompt(categories) },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What product is in this photo?' },
              {
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}` },
              },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      if (response.status === 429 || response.status === 401 || response.status === 403) {
        pauseFor(response);
      }
      const detail = await response.text().catch(() => '');
      console.warn(`[visual-search] Groq returned ${response.status}: ${detail.slice(0, 200)}`);
      return null;
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    return content ? parseAnalysis(content, categories) : null;
  } catch (error) {
    console.warn('[visual-search] Groq analysis failed', error);
    return null;
  }
}
