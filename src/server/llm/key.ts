import 'server-only';

// Presence check for the LLM (router0) key (never prints it). The app turns AI off without a real key
// (src/server/config.ts → llm); real-key tests and `pnpm eval:jev` report "PENDING KEY" instead of running
// against an absent or placeholder key; `realKeyRequired` decides whether that is a visible skip or a failure.

export const PENDING_KEY_REASON = 'PENDING KEY: BLOG0_LLM_API_KEY not set';

const PLACEHOLDER_RE = /^(replace|pending|placeholder|changeme|change-me|your|xxx|todo|<)|placeholder|replace-with/i;

/** 'real' when a plausible key is set; 'missing' when empty; 'placeholder' for .env.example-style values. */
export function llmKeyStatus(raw: string | undefined): 'real' | 'missing' | 'placeholder' {
  const value = (raw ?? '').trim();
  if (value === '') return 'missing';
  if (PLACEHOLDER_RE.test(value)) return 'placeholder';
  return 'real';
}

/**
 * Whether a missing/placeholder LLM key must FAIL the real-key tests and `pnpm eval:jev` (true) or SKIP
 * them as `PENDING KEY` (false). `BLOG0_REQUIRE_REAL_KEY === '1'` → true; `=== '0'` → false; unset/other →
 * `CI === 'true'`. The only place that reads `CI` for this rule (spec/architecture.md → Conventions →
 * Real-key tests). CI sets the flag from the secret's presence.
 */
export function realKeyRequired(env: Record<string, string | undefined> = process.env): boolean {
  const flag = (env.BLOG0_REQUIRE_REAL_KEY ?? '').trim();
  if (flag === '1') return true;
  if (flag === '0') return false;
  return env.CI === 'true';
}

/** router0, our OpenAI-compatible gateway — the same defaults as the app (src/server/config.ts). */
export const LLM_DEFAULTS = { baseUrl: 'https://api.router0.smalltech.in/v1', model: 'claude-haiku-4-5' } as const;

/**
 * The provider real-key tests, `pnpm eval:jev` and `pnpm check:llm` use: router0 with BLOG0_LLM_API_KEY;
 * BLOG0_LLM_BASE_URL / BLOG0_LLM_MODEL override (read straight from env, so scripts need no full config).
 */
export function evalAiProvider(env: Record<string, string | undefined> = process.env): { baseUrl: string; model: string; apiKey: string } {
  const pick = (v: string | undefined) => (v ?? '').trim() || undefined;
  return {
    baseUrl: pick(env.BLOG0_LLM_BASE_URL) ?? LLM_DEFAULTS.baseUrl,
    model: pick(env.BLOG0_LLM_MODEL) ?? LLM_DEFAULTS.model,
    apiKey: (env.BLOG0_LLM_API_KEY ?? '').trim(),
  };
}
