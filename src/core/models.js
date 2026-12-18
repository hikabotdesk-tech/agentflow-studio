// AgentFlow Studio — static catalogue of providers, roles, edge kinds and model presets.
// Pure data + two lookup helpers. No DOM, no network.

export const PROVIDERS = Object.freeze({
  google: Object.freeze({ id: "google", name: "Google", shortName: "Gemini", color: "#38bdf8", badgeBg: "rgba(56,189,248,0.16)" }),
  anthropic: Object.freeze({ id: "anthropic", name: "Anthropic", shortName: "Claude", color: "#c084fc", badgeBg: "rgba(192,132,252,0.16)" }),
  openai: Object.freeze({ id: "openai", name: "OpenAI", shortName: "OpenAI", color: "#34d399", badgeBg: "rgba(52,211,153,0.16)" }),
  local: Object.freeze({ id: "local", name: "Local", shortName: "Local", color: "#94a3b8", badgeBg: "rgba(148,163,184,0.16)" }),
});

export const ROLES = Object.freeze({
  orchestrator: Object.freeze({
    id: "orchestrator", icon: "🧭", color: "#38bdf8",
    defaultRoute: "parent", defaultIsolation: "shared",
    defaultNoRedelegationGuard: false, defaultBlindReview: false,
  }),
  coder: Object.freeze({
    id: "coder", icon: "⚙️", color: "#c084fc",
    defaultRoute: "delegate_task", defaultIsolation: "worktree",
    defaultNoRedelegationGuard: true, defaultBlindReview: false,
  }),
  researcher: Object.freeze({
    id: "researcher", icon: "🔍", color: "#34d399",
    defaultRoute: "subagent", defaultIsolation: "readonly",
    defaultNoRedelegationGuard: true, defaultBlindReview: false,
  }),
  reviewer: Object.freeze({
    id: "reviewer", icon: "🛡️", color: "#f59e0b",
    defaultRoute: "delegate_task", defaultIsolation: "readonly",
    defaultNoRedelegationGuard: true, defaultBlindReview: true,
  }),
  guard: Object.freeze({
    id: "guard", icon: "🚦", color: "#22d3ee",
    defaultRoute: "parent", defaultIsolation: "shared",
    defaultNoRedelegationGuard: true, defaultBlindReview: false,
  }),
  fallback: Object.freeze({
    id: "fallback", icon: "🔁", color: "#fb7185",
    defaultRoute: "delegate_task", defaultIsolation: "worktree",
    defaultNoRedelegationGuard: true, defaultBlindReview: false,
  }),
});

export const EDGE_KINDS = Object.freeze({
  delegate: Object.freeze({ id: "delegate", color: "#38bdf8", dashed: false }),
  parallel: Object.freeze({ id: "parallel", color: "#a78bfa", dashed: false }),
  review: Object.freeze({ id: "review", color: "#f59e0b", dashed: false }),
  fallback: Object.freeze({ id: "fallback", color: "#fb7185", dashed: true }),
});

export const ROUTES = Object.freeze(["parent", "delegate_task", "subagent", "swarm"]);
export const ISOLATIONS = Object.freeze(["shared", "worktree", "readonly"]);

export const MODELS = Object.freeze([
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", provider: "google", tier: "flagship", costPer1kUsd: 0.0045, defaultLatencySec: 8.5, defaultTokensK: 20 },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "google", tier: "fast", costPer1kUsd: 0.0008, defaultLatencySec: 3.5, defaultTokensK: 14 },
  { id: "claude-opus-4-5", label: "Claude Opus 4.5", provider: "anthropic", tier: "flagship", costPer1kUsd: 0.018, defaultLatencySec: 11.5, defaultTokensK: 22 },
  { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", provider: "anthropic", tier: "balanced", costPer1kUsd: 0.0055, defaultLatencySec: 7.0, defaultTokensK: 24 },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", provider: "anthropic", tier: "fast", costPer1kUsd: 0.0012, defaultLatencySec: 3.0, defaultTokensK: 10 },
  { id: "gpt-5", label: "GPT-5", provider: "openai", tier: "flagship", costPer1kUsd: 0.006, defaultLatencySec: 8.0, defaultTokensK: 18 },
  { id: "o4-mini", label: "o4-mini", provider: "openai", tier: "fast", costPer1kUsd: 0.002, defaultLatencySec: 4.5, defaultTokensK: 12 },
  { id: "local-qwen-coder", label: "Local Qwen Coder", provider: "local", tier: "local", costPer1kUsd: 0, defaultLatencySec: 6.0, defaultTokensK: 16 },
].map((m) => Object.freeze(m)));

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** @returns the model preset or `null` when the id is unknown. */
export function getModelById(id) {
  if (typeof id !== "string") return null;
  return MODELS.find((m) => m.id === id) || null;
}

/** @returns the provider entry or `null` when the id is unknown. */
export function getProviderById(id) {
  if (typeof id !== "string" || !hasOwn(PROVIDERS, id)) return null;
  return PROVIDERS[id];
}
