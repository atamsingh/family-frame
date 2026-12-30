/**
 * Stand-ins for the four AI services. LangChain talks to these exactly as it would to the real ones. Anything else goes
 * out as usual. To try the app without a real key: npx tsx --import ./test/pretend-ai.ts src/server/main.ts
 */
export const GOOD_KEY = "test-key-that-works-1234";
export interface Asked { service: string; model: string; url: string; key: string; workspace: string | null; body: any }
export const asked: Asked[] = [];
/** An answer that uses tools: `new Uses([{ name: "list_add", input: {} }])`. */
export class Uses { constructor(public tools: { name: string; input: object }[], public text = "") {} }
/** The JSON Schema in a request, wherever each service has it. */
const shapeIn = (at: any): any => {
  if (!at || typeof at !== "object") return undefined;
  for (const [key, value] of Object.entries<any>(at)) {
    if (/^(schema|parameters|input_schema|response(Json)?Schema)$/i.test(key) && value?.properties) return value;
    const found = shapeIn(value);
    if (found) return found;
  }
};
/** Tools of its own to use, not the one that's only there to get an answer in a shape. */
const hasTools = (body: any) => (body.tools ?? []).some((t: any) => (t.name ?? t.function?.name ?? t.functionDeclarations?.[0]?.name) !== "answer");
const fill = (s: any): unknown => {
  if (s.enum) return s.enum[0];
  if (s.anyOf) return fill(s.anyOf[0]);
  switch (String(Array.isArray(s.type) ? s.type[0] : s.type).toLowerCase()) {
    case "object": return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, fill(v)]));
    case "array": return [fill(s.items ?? { type: "string" })];
    case "integer": case "number": return 1;
    case "boolean": return true;
    case "null": return null;
    default: return "Example";
  }
};
export const pretend = {
  /**
   * What the AI says: text, an object where a shape was asked for, or `new Uses(…)` where it has tools. Without a change,
   * "Hello" or a made-up answer in that shape. `asked` has everything it was sent.
   */
  answer: ({ body }: Asked): unknown => {
    const shape = hasTools(body) ? null : shapeIn(body);
    return shape ? fill(shape) : "Hello";
  },
  /** Set to make them fail. */
  status: 200,
};

const real = globalThis.fetch;
const LISTS: Record<string, unknown> = {
  "api.anthropic.com": { data: [{ id: "claude-small", display_name: "Claude Small", capabilities: { structured_outputs: { supported: true }, image_input: { supported: true } } }, { id: "claude-old", display_name: "Claude Old", capabilities: { structured_outputs: { supported: false } } }] },
  "api.openai.com": { data: [{ id: "gpt-small" }, { id: "text-embedding-9" }, { id: "whisper-2" }] },
  "generativelanguage.googleapis.com": { models: [{ name: "models/gemini-small", displayName: "Gemini Small", supportedGenerationMethods: ["generateContent"] }, { name: "models/embedder", supportedGenerationMethods: ["embedContent"] }] },
  "openrouter.ai": { data: [
    { id: "acme/cheap", name: "Acme: Cheap", pricing: { prompt: "0.0000001", completion: "0.0000004" }, supported_parameters: ["structured_outputs"], architecture: { input_modalities: ["text", "image"] } },
    { id: "acme/best", name: "Acme: Best", pricing: { prompt: "0.000005", completion: "0.000025" }, supported_parameters: ["tools"], architecture: { input_modalities: ["text"] } },
    { id: "openrouter/auto", name: "Auto", pricing: { prompt: "-1", completion: "-1" }, supported_parameters: [] },
  ] },
};

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (!LISTS[url.host]) return real(input, init);
  const key = request.headers.get("x-api-key") ?? request.headers.get("x-goog-api-key") ?? request.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const no = (status: number, message: string) => Response.json({ error: { message, type: "error", code: status } }, { status });
  if (key !== GOOD_KEY) return url.host.startsWith("generative") ? no(400, "API key not valid. Please pass a valid API key.") : no(401, `Incorrect API key provided: ${key}`);
  if (pretend.status !== 200) return no(pretend.status, `Something about ${key}`);
  if (request.method === "GET") return Response.json(url.pathname.endsWith("/key") ? { data: { label: "test" } } : LISTS[url.host]);

  const body: any = await request.json();
  const service = { "api.anthropic.com": "anthropic", "api.openai.com": "openai", "openrouter.ai": "openrouter" }[url.host] ?? "gemini";
  const model = body.model ?? /models\/([^:]+):/.exec(url.pathname)?.[1];
  const ask: Asked = { service, model, url: url.pathname, key, workspace: request.headers.get("anthropic-workspace-id"), body };
  asked.push(ask);
  const said = pretend.answer(ask);
  const uses = said instanceof Uses ? said.tools : [];
  const text = said instanceof Uses ? said.text : typeof said === "string" ? said : JSON.stringify(said);
  if (service === "anthropic") return Response.json({ id: "m", type: "message", role: "assistant", model, content: [...(text ? [{ type: "text", text }] : []), ...uses.map((u, i) => ({ type: "tool_use", id: `t${asked.length}-${i}`, name: u.name, input: u.input }))], stop_reason: uses.length ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 100, output_tokens: 10 } });
  if (service === "gemini") return Response.json({ candidates: [{ index: 0, content: { role: "model", parts: [...(text ? [{ text }] : []), ...uses.map((u) => ({ functionCall: { name: u.name, args: u.input } }))] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, totalTokenCount: 110 } });
  // The services that work like OpenAI. Some models are asked to "call a function" with the answer.
  const tool = hasTools(body) ? uses.length : body.tools?.[0]?.function?.name;
  const message = uses.length ? { role: "assistant", content: text || null, tool_calls: uses.map((u, i) => ({ id: `t${asked.length}-${i}`, type: "function", function: { name: u.name, arguments: JSON.stringify(u.input) } })) } : tool ? { role: "assistant", content: null, tool_calls: [{ id: "t", type: "function", function: { name: tool, arguments: text } }] } : { role: "assistant", content: text };
  return Response.json({ id: "c", object: "chat.completion", created: 1, model, choices: [{ index: 0, message, finish_reason: tool ? "tool_calls" : "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
};
