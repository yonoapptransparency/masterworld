import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

/**
 * Reliable Low-Latency Gemini AI Service (@google/genai SDK primary)
 * - Default model: `gemini-4-hydrogen` (active fast text model) with automatic fallback
 *   to `gemini-3.1-flash-lite` and `gemini-flash-latest`.
 * - Automatically maps invalid/deprecated model IDs (including `gemini-3.8-flash`,
 *   `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`) to active models.
 * - Strictly follows Gemini 4 parameter rules:
 *   - Omits deprecated sampling params (`temperature`, `topP`, `topK`) on `gemini-4-*` models
 *   - Uses `ThinkingLevel.LOW` on `gemini-4-*` (never `MINIMAL`, which triggers HTTP 400)
 *   - Uses `ThinkingLevel.MINIMAL` on `gemini-3.1-flash-lite`
 * - Enforces structured `responseSchema` for review batches so JSON never breaks.
 */

export interface GeminiCallParams {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  contents: any[];
  temperature?: number;
  responseMimeType?: string;
  useReviewSchema?: boolean;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const MODEL_ALIAS_MAP: Record<string, string> = {
  'gemini-3.8-flash': 'gemini-4-hydrogen',
  'gemini-3.7-flash': 'gemini-4-hydrogen',
  'gemini-3.6-flash': 'gemini-3.1-flash-lite',
  'gemini-3.8-flash-lite': 'gemini-3.1-flash-lite',
  'gemini-2.5-flash': 'gemini-4-hydrogen',
  'gemini-2.5-flash-preview': 'gemini-4-hydrogen',
  'gemini-2.5-flash-lite': 'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest': 'gemini-3.1-flash-lite',
  'gemini-2.0-flash': 'gemini-4-hydrogen',
  'gemini-2.0-flash-exp': 'gemini-4-hydrogen',
  'gemini-2.0-flash-thinking': 'gemini-4-hydrogen',
  'gemini-2.0-pro': 'gemini-4-hydrogen',
  'gemini-1.5-flash': 'gemini-4-hydrogen',
  'gemini-1.5-pro': 'gemini-4-hydrogen',
  'gemini-pro': 'gemini-4-hydrogen'
};

const BLOCKED_DEPRECATED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-preview',
  'gemini-2.0-flash',
  'gemini-2.0-flash-exp',
  'gemini-2.0-flash-thinking',
  'gemini-2.0-pro',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro'
]);

// Track models that returned 404 / "no longer available" per key fingerprint
const retiredModelsPerKey = new Map<string, Set<string>>();

export function normalizeGeminiModel(rawModel?: string): string {
  const trimmed = String(rawModel || '').trim().replace(/^models\//i, '');
  if (!trimmed) return DEFAULT_GEMINI_MODEL;
  const lower = trimmed.toLowerCase();
  if (MODEL_ALIAS_MAP[lower]) {
    return MODEL_ALIAS_MAP[lower];
  }
  return trimmed;
}

export const REVIEW_ARRAY_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  description: 'List of realistic, unpolished human user reviews with varied length and natural sentiment matching requested ratings.',
  items: {
    type: Type.OBJECT,
    properties: {
      userName: {
        type: Type.STRING,
        description: 'Ordinary everyday Indian user display name (varied casual formatting, never celebrity or politician names).'
      },
      rating: {
        type: Type.INTEGER,
        description: 'Star rating integer from 1 to 5.'
      },
      reviewText: {
        type: Type.STRING,
        description: 'Genuine human review text matching the requested star rating (including real everyday issues/friction for lower or mixed ratings, never AI marketing clichés).'
      }
    },
    required: ['userName', 'rating', 'reviewText']
  }
};

function getKeyFingerprint(apiKey: string): string {
  const clean = apiKey.trim();
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 8)}_${clean.length}_${clean.slice(-4)}`;
}

function markModelRetiredForKey(apiKey: string, model: string): void {
  const fp = getKeyFingerprint(apiKey);
  if (!retiredModelsPerKey.has(fp)) {
    retiredModelsPerKey.set(fp, new Set());
  }
  retiredModelsPerKey.get(fp)!.add(model.replace(/^models\//i, '').toLowerCase());
}

function isModelRetiredForKey(apiKey: string, model: string): boolean {
  const fp = getKeyFingerprint(apiKey);
  const set = retiredModelsPerKey.get(fp);
  return Boolean(set && set.has(model.replace(/^models\//i, '').toLowerCase()));
}

/**
 * Builds an ordered list of active candidate models.
 * Prioritizes the normalized requested model, then `gemini-4-hydrogen`,
 * `gemini-3.1-flash-lite`, and `gemini-flash-latest`.
 */
export function buildSmartCandidateModels(requestedModel: string, apiKey?: string): string[] {
  const cleanRequested = String(requestedModel || '').trim().replace(/^models\//i, '');
  const normalized = normalizeGeminiModel(cleanRequested);

  const rawPriority = [
    normalized,
    cleanRequested,
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest'
  ].filter((m, idx, arr) => {
    if (!m) return false;
    const lower = m.toLowerCase();
    if (BLOCKED_DEPRECATED_MODELS.has(lower)) {
      return false;
    }
    if (apiKey && isModelRetiredForKey(apiKey, lower)) {
      return false;
    }
    return arr.indexOf(m) === idx;
  });

  if (rawPriority.length === 0) {
    return ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
  }

  return rawPriority.slice(0, 3);
}

function isGemini4Family(model: string): boolean {
  const lower = model.toLowerCase();
  return (
    lower.includes('gemini-4-') ||
    lower.startsWith('gemini-4')
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.isTimeout = true;
      reject(err);
    }, timeoutMs);

    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function extractStatusCode(err: any): number | undefined {
  if (typeof err?.status === 'number') return err.status;
  if (typeof err?.statusCode === 'number') return err.statusCode;
  if (typeof err?.error?.code === 'number') return err.error.code;
  const msg = String(err?.message || '');
  const m = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : undefined;
}

function formatReadableGeminiError(err: any, model: string): string {
  const status = extractStatusCode(err);
  const rawMsg = String(err?.message || err || 'Unknown Gemini API error');
  const lower = rawMsg.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return 'Invalid or unauthorized Gemini API key. Please check your key in the Key settings.';
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return `Gemini API rate limit or quota reached on "${model}". Wait a few seconds or switch to gemini-3.1-flash-lite.`;
  }
  if (status === 404 || lower.includes('not found') || lower.includes('no longer available')) {
    return `Model "${model}" is not available for this API key. Switch to gemini-4-hydrogen or gemini-3.1-flash-lite.`;
  }
  return rawMsg;
}

/**
 * Executes a single Gemini request using the official `@google/genai` SDK
 * (`ai.models.generateContent`) with strict schema support and model-appropriate
 * thinking/sampling config.
 */
async function callGeminiSdkSingle(params: {
  apiKey: string;
  model: string;
  systemInstruction?: string;
  contents: any[];
  temperature?: number;
  responseMimeType?: string;
  useReviewSchema?: boolean;
  timeoutMs: number;
}): Promise<{ text: string; modelVersion: string }> {
  const {
    apiKey,
    model,
    systemInstruction,
    contents,
    temperature,
    responseMimeType,
    useReviewSchema,
    timeoutMs
  } = params;

  const cleanKey = apiKey.trim();
  const modelLower = model.toLowerCase();
  const isG4 = isGemini4Family(model);
  const isFlashLite31 = modelLower.includes('3.1-flash-lite');

  const ai = new GoogleGenAI({
    apiKey: cleanKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });

  const runSdkAttempt = async (includeThinkingConfig: boolean, includeSchema: boolean): Promise<{ text: string; modelVersion: string }> => {
    const config: Record<string, any> = {};

    if (systemInstruction && systemInstruction.trim()) {
      config.systemInstruction = systemInstruction.trim();
    }

    // Gemini 4 models prohibit deprecated sampling params (`temperature`, `topP`, `topK`).
    if (!isG4 && typeof temperature === 'number') {
      config.temperature = temperature;
    }

    if (useReviewSchema) {
      config.responseMimeType = 'application/json';
      if (includeSchema) {
        config.responseSchema = REVIEW_ARRAY_RESPONSE_SCHEMA;
      }
    } else if (responseMimeType) {
      config.responseMimeType = responseMimeType;
    }

    if (includeThinkingConfig) {
      if (isG4) {
        // Gemini 4 supports LOW / MEDIUM / HIGH (MINIMAL returns 400).
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      } else if (isFlashLite31) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
      }
    }

    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents,
        config
      }),
      timeoutMs,
      `Model ${model}`
    );

    const extractedText = (response.text || '').trim();
    if (!extractedText) {
      throw new Error(`Model ${model} returned an empty response.`);
    }

    return {
      text: extractedText,
      modelVersion: (response as any)?.modelVersion || model
    };
  };

  try {
    return await runSdkAttempt(isG4 || isFlashLite31, Boolean(useReviewSchema));
  } catch (firstErr: any) {
    const status = extractStatusCode(firstErr);
    const msg = String(firstErr?.message || '');
    const lower = msg.toLowerCase();

    // Mark unavailable/404 model so caller moves immediately to next candidate
    if (
      status === 404 ||
      lower.includes('no longer available') ||
      lower.includes('not found') ||
      lower.includes('is not supported for generatecontent')
    ) {
      markModelRetiredForKey(cleanKey, model);
      throw firstErr;
    }

    // Auth errors should fail fast
    if (
      status === 401 ||
      status === 403 ||
      lower.includes('api_key_invalid') ||
      lower.includes('api key not valid') ||
      lower.includes('unauthenticated') ||
      lower.includes('permission_denied')
    ) {
      throw firstErr;
    }

    // If thinkingConfig or schema triggered a 400 Invalid Argument on a custom/alias model, retry cleanly without thinkingConfig
    if (
      status === 400 &&
      (lower.includes('thinking') || lower.includes('unknown name') || lower.includes('invalid argument') || lower.includes('schema'))
    ) {
      const retryWithSchema = !lower.includes('schema') && Boolean(useReviewSchema);
      return await runSdkAttempt(false, retryWithSchema);
    }

    throw firstErr;
  }
}

export async function testGeminiConnection(
  apiKey: string,
  requestedModel = DEFAULT_GEMINI_MODEL
): Promise<{
  success: boolean;
  model: string;
  requestedModel: string;
  latencyMs: number;
  supportedModels?: string[];
  message?: string;
  error?: string;
}> {
  const cleanKey = (apiKey || '').trim();
  const normalizedModel = normalizeGeminiModel(requestedModel);

  if (!cleanKey) {
    return {
      success: false,
      model: normalizedModel,
      requestedModel,
      latencyMs: 0,
      error: 'API key is required. Paste a valid Google AI Studio API key.'
    };
  }

  const startTime = Date.now();
  const candidates = buildSmartCandidateModels(normalizedModel, cleanKey);
  let lastError = '';

  for (const modelToTry of candidates) {
    try {
      const ping = await callGeminiSdkSingle({
        apiKey: cleanKey,
        model: modelToTry,
        contents: [{ role: 'user', parts: [{ text: 'Reply with one word: Connected' }] }],
        temperature: 0.1,
        timeoutMs: 9000
      });

      return {
        success: true,
        model: modelToTry,
        requestedModel,
        latencyMs: Date.now() - startTime,
        message: ping.text || 'AI Connected & Verified'
      };
    } catch (err: any) {
      const status = extractStatusCode(err);
      lastError = formatReadableGeminiError(err, modelToTry);
      if (
        status === 401 ||
        status === 403 ||
        lastError.toLowerCase().includes('invalid or unauthorized')
      ) {
        return {
          success: false,
          model: normalizedModel,
          requestedModel,
          latencyMs: Date.now() - startTime,
          error: lastError
        };
      }
    }
  }

  return {
    success: false,
    model: normalizedModel,
    requestedModel,
    latencyMs: Date.now() - startTime,
    error: lastError || 'Connection test failed. Please verify your Gemini API key and model.'
  };
}

export async function executeGeminiWithRetry(params: GeminiCallParams): Promise<{
  success: boolean;
  text?: string;
  modelUsed: string;
  requestedModel: string;
  attempts: number;
  latencyMs: number;
  error?: string;
}> {
  const {
    apiKey,
    systemInstruction,
    contents,
    temperature = 0.85,
    responseMimeType,
    useReviewSchema
  } = params;

  const cleanKey = (apiKey || '').trim();
  const requestedModel = normalizeGeminiModel(params.model || DEFAULT_GEMINI_MODEL);
  const startTime = Date.now();

  if (!cleanKey) {
    return {
      success: false,
      modelUsed: requestedModel,
      requestedModel,
      attempts: 0,
      latencyMs: 0,
      error: 'Gemini API key is missing.'
    };
  }

  const modelCandidates = buildSmartCandidateModels(requestedModel, cleanKey);
  let attempts = 0;
  let lastError = '';

  for (const currentModel of modelCandidates) {
    attempts++;
    try {
      const res = await callGeminiSdkSingle({
        apiKey: cleanKey,
        model: currentModel,
        systemInstruction,
        contents,
        temperature,
        responseMimeType,
        useReviewSchema,
        timeoutMs: 22000
      });

      return {
        success: true,
        text: res.text,
        modelUsed: currentModel,
        requestedModel,
        attempts,
        latencyMs: Date.now() - startTime
      };
    } catch (err: any) {
      const status = extractStatusCode(err);
      lastError = formatReadableGeminiError(err, currentModel);

      const isAuthError =
        status === 401 ||
        status === 403 ||
        lastError.toLowerCase().includes('invalid or unauthorized');

      if (isAuthError) {
        return {
          success: false,
          modelUsed: currentModel,
          requestedModel,
          attempts,
          latencyMs: Date.now() - startTime,
          error: lastError
        };
      }

      // Brief backoff on transient 429/503 before trying next candidate
      if (status === 429 || status === 503) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }
  }

  return {
    success: false,
    modelUsed: modelCandidates[0] || requestedModel,
    requestedModel,
    attempts,
    latencyMs: Date.now() - startTime,
    error: lastError || 'Unable to reach Gemini API. Please check your API key or try gemini-4-hydrogen / gemini-3.1-flash-lite.'
  };
}
