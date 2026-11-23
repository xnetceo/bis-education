/**
 * Pure Smart AI Router decision logic (shared by Web UI preview & TypeScript tests,
 * mirroring the Python & Rust AI Router microservices 1:1).
 */

export const MODEL_KIMI_PRO = 'moonshotai/kimi-k3.1-pro';
export const MODEL_NEMOTRON_LIGHTNING = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export type AIRouteTier = 'deep_analysis' | 'fast_chat';

export interface AIRouteDecision {
  tier: AIRouteTier;
  primaryModel: string;
  reason: string;
  hasImage: boolean;
}

const DEEP_MODES = new Set([
  'analysis',
  'tahlil',
  'improve',
  'yaxshilash',
  'salary',
  'oylik',
  'monthly_report',
  'grade_test',
  'vision',
]);

const DEEP_PATTERNS: RegExp[] = [
  /\btahlil\b/i,
  /\byaxshilash\b/i,
  /\boylik\s*(hisobot|maosh|ulush|daromad)/i,
  /\bhisobot\b/i,
  /\bmoliya\b/i,
  /\bdaromad\b/i,
  /\bstrategiya\b/i,
  /\bdiagnostika\b/i,
  /\bxatolarini\b/i,
  /\bchuqur\b/i,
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
      tier: 'deep_analysis',
      primaryModel: MODEL_KIMI_PRO,
      reason: 'vision_image_attached',
      hasImage: true,
    };
  }

  if (DEEP_MODES.has(mode)) {
    return {
      tier: 'deep_analysis',
      primaryModel: MODEL_KIMI_PRO,
      reason: `explicit_mode:${mode}`,
      hasImage: false,
    };
  }

  if (DEEP_PATTERNS.some((rx) => rx.test(prompt))) {
    return {
      tier: 'deep_analysis',
      primaryModel: MODEL_KIMI_PRO,
      reason: 'analysis_intent_detected',
      hasImage: false,
    };
  }

  return {
    tier: 'fast_chat',
    primaryModel: MODEL_NEMOTRON_LIGHTNING,
    reason: 'fast_chat_default',
    hasImage: false,
  };
}
