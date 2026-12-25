import { type Schema, Validator } from "@cfworker/json-schema";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AiModel, Service } from "../ai.ts";
import { SERVICES } from "../ai.ts";
import { Problem, messageOf } from "./errors.ts";

/** What it takes to reach a service. Only some Claude keys need a workspace. */
export interface Access {
  service: Service;
  key: string;
  workspace: string | null;
}
export interface Used {
  in: number;
  out: number;
}

const WAIT_MS = 60_000;
const MOST_TOKENS = 8192;

/** LangChain's class for a service, loaded the first time it's needed: they're large, and most frames use one. */
async function chat({ service, key, workspace }: Access, model: string): Promise<BaseChatModel> {
  const common = { apiKey: key, model, maxRetries: 2 };
  switch (service) {
    case "anthropic": {
      const { ChatAnthropic } = await import("@langchain/anthropic");
      return new ChatAnthropic({ ...common, maxTokens: MOST_TOKENS, clientOptions: { defaultHeaders: workspace ? { "anthropic-workspace-id": workspace } : {} } });
    }
    case "openai": {
      const { ChatOpenAI } = await import("@langchain/openai");
      return new ChatOpenAI({ ...common, maxTokens: MOST_TOKENS });
    }
    case "gemini": {
      const { ChatGoogleGenerativeAI } = await import("@langchain/google-genai");
      return new ChatGoogleGenerativeAI({ ...common, maxOutputTokens: MOST_TOKENS });
    }
    case "openrouter": {
      const { ChatOpenRouter } = await import("@langchain/openrouter");
      return new ChatOpenRouter({ ...common, maxTokens: MOST_TOKENS });
    }
  }
}

/** What went wrong, in words for the family. Never repeats the key, which services sometimes quote. */
function explain(e: unknown, { service, key }: Access, model?: string): Problem {
  if (e instanceof Problem) return e;
  const { name } = SERVICES[service];
  const said = messageOf(e).replaceAll(key, "…");
  const status = Number((e as { status?: unknown })?.status ?? (e as { statusCode?: unknown })?.statusCode ?? 0);
  if (status === 401 || status === 403 || /api[ _-]?key[ _-]?(not valid|invalid)|invalid[ _-](x-)?api[ _-]?key/i.test(said)) return new Problem(`${name} didn't accept that key.`, 502);
  if (status === 402 || status === 429) return new Problem(`${name} says this key has reached its limit, or is out of credit.`, 502);
  if (status === 404 && model) return new Problem(`${name} has no model called ${model}, or this key can't use it.`, 502);
  if (/abort|timed? ?out/i.test(`${(e as Error)?.name} ${said}`)) return new Problem(`${name} took too long to answer.`, 502);
  if (status >= 500 || !status) return new Problem(`Couldn't get an answer from ${name}. Try again later.`, 502);
  return new Problem(`${name} refused: ${said.slice(0, 300)}`, 502);
}

async function get(access: Access, url: string, headers: Record<string, string>): Promise<any> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) }).catch((e) => { throw explain(e, access); });
  const body: any = await r.json().catch(() => null);
  if (!r.ok) throw explain(Object.assign(new Error(body?.error?.message ?? `status ${r.status}`), { status: r.status }), access);
  return body;
}

/** OpenAI's list has only names. These aren't for conversations; any other name can still be typed in. */
const NOT_CHAT = /embedding|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|sora|babbage|davinci|instruct/;

/** The models a key can use. Asking also shows whether the key works. */
export async function listModels(access: Access): Promise<AiModel[]> {
  const { service, key, workspace } = access;
  const bearer = { authorization: `Bearer ${key}` };
  if (service === "anthropic") {
    const { data } = await get(access, "https://api.anthropic.com/v1/models?limit=1000", { "x-api-key": key, "anthropic-version": "2026-10-21", ...(workspace && { "anthropic-workspace-id": workspace }) });
    return data.map((m: any) => ({ id: m.id, name: m.display_name ?? m.id, json: m.capabilities?.structured_outputs?.supported ?? null, price: null }));
  }
  if (service === "openai") {
    const { data } = await get(access, "https://api.openai.com/v1/models", bearer);
    return data.filter((m: any) => !NOT_CHAT.test(m.id)).map((m: any) => ({ id: m.id, name: m.id, json: null, price: null }));
  }
  if (service === "gemini") {
    const { models } = await get(access, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key });
    return (models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m: any) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName ?? m.name, json: null, price: null }));
  }
  // Its list is open to anyone, so that alone wouldn't show whether the key works.
  const [{ data }] = await Promise.all([get(access, "https://openrouter.ai/api/v1/models", bearer), get(access, "https://openrouter.ai/api/v1/key", bearer)]);
  const million = (v: unknown) => Math.round(Number(v) * 1e6 * 1000) / 1000;
  return data.map((m: any) => {
    const price = { in: million(m.pricing?.prompt), out: million(m.pricing?.completion) };
    return { id: m.id, name: m.name ?? m.id, json: m.supported_parameters?.includes("structured_outputs") ?? null, price: price.in >= 0 && price.out >= 0 ? price : null };
  });
}

/** Every service takes this much of JSON Schema: all of an object's properties are filled in, and there are no others. */
function strict(schema: any): any {
  if (Array.isArray(schema)) return schema.map(strict);
  if (!schema || typeof schema !== "object") return schema;
  const out: any = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([n, s]) => [n, strict(s)])) : k === "items" || k === "anyOf" ? strict(v) : v]));
  return out.type === "object" ? { ...out, properties: out.properties ?? {}, required: Object.keys(out.properties ?? {}), additionalProperties: false } : out;
}

export interface Ask {
  prompt: string;
  /** What the model should know or be, before the prompt. */
  system?: string;
}

/** Asks once. With a schema, the answer is an object of exactly that shape. */
export async function ask(access: Access, model: string, { prompt, system }: Ask, schema?: unknown): Promise<{ answer: unknown; used: Used }> {
  const messages: [string, string][] = [...(system ? [["system", system] as [string, string]] : []), ["human", prompt]];
  const count = (raw: any): Used => ({ in: raw?.usage_metadata?.input_tokens ?? 0, out: raw?.usage_metadata?.output_tokens ?? 0 });
  try {
    const llm = await chat(access, model);
    const signal = AbortSignal.timeout(WAIT_MS);
    if (schema === undefined) {
      const raw = await llm.invoke(messages, { signal });
      return { answer: raw.text, used: count(raw) };
    }
    const shape = strict(schema);
    // Claude's own way to keep to a shape; the others choose theirs by model.
    const how = access.service === "anthropic" ? { method: "jsonSchema" as const } : access.service === "openai" ? { strict: true } : {};
    const { raw, parsed } = await llm.withStructuredOutput(shape, { name: "answer", includeRaw: true, ...how }).invoke(messages, { signal });
    const used = count(raw);
    if (!parsed || !new Validator(shape as Schema).validate(parsed).valid)
      throw Object.assign(new Problem(`${model} didn't answer in the right shape. Another model may do better.`, 502), { used });
    return { answer: parsed, used };
  } catch (e) {
    throw Object.assign(explain(e, access, model), { used: (e as { used?: Used }).used });
  }
}
