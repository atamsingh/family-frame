import { type Schema, Validator } from "@cfworker/json-schema";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import type { AiModel, Service } from "../ai.ts";
import { SERVICES } from "../ai.ts";
import type { Asking, Picture, Tool, Worked } from "../contract.ts";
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
      const llm = new ChatGoogleGenerativeAI({ ...common, maxOutputTokens: MOST_TOKENS });
      // It refuses pictures for models it doesn't know by name, like every new one. Google says so itself when one can't.
      Object.defineProperty(llm, "_isMultimodalModel", { value: true });
      return llm;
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
    return data.map((m: any) => ({ id: m.id, name: m.display_name ?? m.id, json: m.capabilities?.structured_outputs?.supported ?? null, pictures: m.capabilities?.image_input?.supported ?? null, tools: true, price: null }));
  }
  if (service === "openai") {
    const { data } = await get(access, "https://api.openai.com/v1/models", bearer);
    return data.filter((m: any) => !NOT_CHAT.test(m.id)).map((m: any) => ({ id: m.id, name: m.id, json: null, pictures: null, tools: null, price: null }));
  }
  if (service === "gemini") {
    const { models } = await get(access, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key });
    return (models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m: any) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName ?? m.name, json: null, pictures: null, tools: null, price: null }));
  }
  // Its list is open to anyone, so that alone wouldn't show whether the key works.
  const [{ data }] = await Promise.all([get(access, "https://openrouter.ai/api/v1/models", bearer), get(access, "https://openrouter.ai/api/v1/key", bearer)]);
  const million = (v: unknown) => Math.round(Number(v) * 1e6 * 1000) / 1000;
  return data.map((m: any) => {
    const price = { in: million(m.pricing?.prompt), out: million(m.pricing?.completion) };
    const can = (what: string) => m.supported_parameters?.includes(what) ?? null;
    return { id: m.id, name: m.name ?? m.id, json: can("structured_outputs"), pictures: m.architecture?.input_modalities?.includes("image") ?? null, tools: can("tools"), price: price.in >= 0 && price.out >= 0 ? price : null };
  });
}

/** Every service takes this much of JSON Schema: all of an object's properties are filled in, and there are no others. */
function strict(schema: any): any {
  if (Array.isArray(schema)) return schema.map(strict);
  if (!schema || typeof schema !== "object") return schema;
  const out: any = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([n, s]) => [n, strict(s)])) : k === "items" || k === "anyOf" ? strict(v) : v]));
  return out.type === "object" ? { ...out, properties: out.properties ?? {}, required: Object.keys(out.properties ?? {}), additionalProperties: false } : out;
}

export interface Ask extends Asking {
  prompt: string;
}

const count = (raw: any): Used => ({ in: raw?.usage_metadata?.input_tokens ?? 0, out: raw?.usage_metadata?.output_tokens ?? 0 });

/** The pictures go first: models read a question about them better after they've seen them. */
async function messagesFor({ prompt, system, pictures = [] }: Ask): Promise<BaseMessage[]> {
  const { HumanMessage, SystemMessage } = await import("@langchain/core/messages");
  const look = (p: Picture) => ({ type: "image_url" as const, image_url: { url: `data:${p.type};base64,${p.data}` } });
  return [...(system ? [new SystemMessage(system)] : []), new HumanMessage(pictures.length ? { content: [...pictures.map(look), { type: "text", text: prompt }] } : prompt)];
}

/** Asks once. With a schema, the answer is an object of exactly that shape. */
export async function ask(access: Access, model: string, what: Ask, schema?: unknown): Promise<{ answer: unknown; used: Used }> {
  try {
    const messages = await messagesFor(what);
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

/** Gemini refuses a shape with words it doesn't know. What's sent is checked again before anything is done with it. */
function plainer(schema: any): any {
  if (Array.isArray(schema)) return schema.map(plainer);
  if (!schema || typeof schema !== "object") return schema;
  const { additionalProperties, format, ...rest } = schema;
  return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([n, s]) => [n, plainer(s)])) : plainer(v)]));
}

const MOST_ANSWER = 100_000; // characters of one tool's answer

/** What a tool said, as text. Pictures don't go along: the module has to ask for those on purpose. */
function inText(answer: unknown): string {
  const { text, pictures } = (answer ?? {}) as { text?: unknown; pictures?: unknown };
  if (Array.isArray(pictures) && typeof text === "string") return `${text}\n(Its pictures aren't shown here.)`;
  const said = typeof answer === "string" ? answer : JSON.stringify(answer ?? { ok: true });
  return said.length > MOST_ANSWER ? "That's too much for one answer. Ask for less, like fewer days." : said;
}

/**
 * Lets the model use tools until it has nothing more to do. `turn` is called before each question, and gives what to
 * call with what it cost. One tool at a time: the second may need what the first one did.
 */
export async function work(access: Access, model: string, { tools, rounds, ...what }: Ask & { tools: Tool[]; rounds: number }, turn: () => (used: Used) => Promise<void>): Promise<Worked> {
  const did: Worked["did"] = [];
  try {
    const { ToolMessage } = await import("@langchain/core/messages");
    const messages = await messagesFor(what);
    const llm = await chat(access, model);
    const able = tools.length ? llm.bindTools!(tools.map(({ name, description, input }) => ({
      type: "function", function: { name, description, parameters: { type: "object", properties: {}, ...(access.service === "gemini" ? plainer(input) : input) } },
    }))) : llm;
    const signal = AbortSignal.timeout(WAIT_MS * 5);
    let said = "";
    for (let round = 0; round < rounds; round++) {
      const paid = turn();
      const raw = await able.invoke(messages, { signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)]) });
      await paid(count(raw));
      said = raw.text;
      const garbled = raw.invalid_tool_calls ?? [];
      if (!raw.tool_calls?.length && !garbled.length) return { text: said, did, done: true };
      messages.push(raw);
      for (const { id, name, args } of raw.tool_calls ?? []) {
        const tool = tools.find((t) => t.name === name);
        const one: Worked["did"][number] = { name, input: args };
        try {
          if (!tool) throw new Problem(`There's nothing called "${name}".`);
          one.answer = await tool.run(structuredClone(args));
        } catch (e) {
          one.error = messageOf(e);
        }
        did.push(one);
        messages.push(new ToolMessage({ tool_call_id: id ?? "", name, status: one.error === undefined ? "success" : "error", content: one.error ?? inText(one.answer) }));
      }
      for (const { id, name } of garbled) messages.push(new ToolMessage({ tool_call_id: id ?? "", name, status: "error", content: "That wasn't valid JSON, so nothing was done. Send it again." }));
    }
    return { text: said, did, done: false };
  } catch (e) {
    throw Object.assign(explain(e, access, model), { did });
  }
}
