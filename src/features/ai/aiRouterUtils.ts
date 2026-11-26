/**
 * Pure Smart AI Router decision, sanitization & prompt-grounding helpers
 * (shared by Web UI & TypeScript unit tests, mirroring the Python & Rust AI routers 1:1).
 */

export const MODEL_PRIMARY_TEXT = 'nvidia/nemotron-3-ultra-550b-a55b';
export const MODEL_MISTRAL_LARGE = 'mistralai/mistral-large-4-1t-a52b';
export const MODEL_KIMI_PRO = 'moonshotai/kimi-k3.1-pro';
export const MODEL_PRIMARY_VISION = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

export const TEXT_MODEL_CHAIN: readonly string[] = [
  MODEL_PRIMARY_TEXT,
  MODEL_MISTRAL_LARGE,
  MODEL_KIMI_PRO,
];

export const VISION_MODEL_CHAIN: readonly string[] = [
  MODEL_PRIMARY_VISION,
  MODEL_KIMI_PRO,
  MODEL_MISTRAL_LARGE,
  MODEL_PRIMARY_TEXT,
];

export type AIRouteTier = 'vision' | 'deep_analysis' | 'chat';

export interface AIRouteDecision {
  tier: AIRouteTier;
  primaryModel: string;
  modelChain: string[];
  reason: string;
  hasImage: boolean;
  temperature: number;
}

const DEEP_MODES = new Set([
  'analysis',
  'tahlil',
  'improve',
  'yaxshilash',
  'salary',
  'oylik',
  'payout',
  'monthly_report',
  'grade_test',
  'grade-test',
  'vision',
]);

const DEEP_PATTERNS: RegExp[] = [
  /\btahlil\b/i,
  /\byaxshilash\b/i,
  /\boylik\b/i,
  /\bmaosh\b/i,
  /\bfoyda/i,
  /\bhisobot\b/i,
  /\bmoliya\b/i,
  /\bdaromad\b/i,
  /\bstrategiya\b/i,
  /\bdiagnostika\b/i,
  /\bkpi\b/i,
  /\bmonthly\s+report\b/i,
  /\banaly[sz]e\b/i,
];

export function decideSmartAiRoute(params: {
  prompt?: string;
  mode?: string;
  imageDataUrl?: string | null;
}): AIRouteDecision {
  const prompt = String(params?.prompt || '').trim();
  const mode = String(params?.mode || 'chat').trim().toLowerCase();
  const hasImage = Boolean(String(params?.imageDataUrl || '').trim());

  if (hasImage) {
    return {
      tier: 'vision',
      primaryModel: MODEL_PRIMARY_VISION,
      modelChain: [...VISION_MODEL_CHAIN],
      reason: 'vision_image_attached',
      hasImage: true,
      temperature: 0.2,
    };
  }

  if (DEEP_MODES.has(mode)) {
    return {
      tier: 'deep_analysis',
      primaryModel: MODEL_PRIMARY_TEXT,
      modelChain: [...TEXT_MODEL_CHAIN],
      reason: `explicit_mode:${mode}`,
      hasImage: false,
      temperature: 0.2,
    };
  }

  if (DEEP_PATTERNS.some((rx) => rx.test(prompt))) {
    return {
      tier: 'deep_analysis',
      primaryModel: MODEL_PRIMARY_TEXT,
      modelChain: [...TEXT_MODEL_CHAIN],
      reason: 'analysis_intent_detected',
      hasImage: false,
      temperature: 0.2,
    };
  }

  return {
    tier: 'chat',
    primaryModel: MODEL_PRIMARY_TEXT,
    modelChain: [...TEXT_MODEL_CHAIN],
    reason: 'primary_large_model',
    hasImage: false,
    temperature: 0.2,
  };
}

export function sanitizeAiReply(raw: string): string {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<o['’`]?ylash>[\s\S]*?<\/o['’`]?ylash>/gi, '')
    .replace(/[„“”«»]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
