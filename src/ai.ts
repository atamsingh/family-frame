/** The AI services a key can be for. The browser and the server both read this. */
export const SERVICES = {
  anthropic: { name: "Claude", keys: "https://platform.claude.com/settings/keys", prices: "https://claude.com/pricing" },
  openai: { name: "OpenAI", keys: "https://platform.openai.com/api-keys", prices: "https://openai.com/api/pricing/" },
  gemini: { name: "Gemini", keys: "https://aistudio.google.com/apikey", prices: "https://ai.google.dev/gemini-api/docs/pricing" },
  openrouter: { name: "OpenRouter", keys: "https://openrouter.ai/settings/keys", prices: "https://openrouter.ai/models" },
} as const;
export type Service = keyof typeof SERVICES;
export const isService = (v: unknown): v is Service => typeof v === "string" && Object.hasOwn(SERVICES, v);

/** One a key can use. */
export interface AiModel {
  id: string;
  name: string;
  /** Whether it can answer in an exact shape, look at pictures and use tools. Null when the service doesn't say. */
  json: boolean | null;
  pictures: boolean | null;
  tools: boolean | null;
  /** US dollars per million tokens, when the service says. */
  price: { in: number; out: number } | null;
}
