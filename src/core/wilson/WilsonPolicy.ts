/**
 * WilsonPolicy — the single preferred engine. App.tsx reads the model
 * from here so the registered adapter and the looked-up engine can
 * never drift apart again (that drift broke every chat on Oct 7).
 */
export interface WilsonPreferredEngine {
  provider: string;
  model: string;
}

export interface WilsonPolicy {
  preferredEngine: WilsonPreferredEngine;
}

export const DEFAULT_WILSON_POLICY: WilsonPolicy = {
  preferredEngine: {
    provider: "openrouter",
    // Must match the model allowlist in the live Wilson chat gateway.
    model: "google/gemma-4-26b-a4b-it:free",
  },
};

export function getPreferredEngine(policy: WilsonPolicy = DEFAULT_WILSON_POLICY) {
  return policy.preferredEngine;
}
