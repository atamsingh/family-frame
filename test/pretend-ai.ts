/**
 * Stand-ins for the four AI services. LangChain talks to these exactly as it would to the real ones. Anything else goes
 * out as usual. To try the app without a real key: npx tsx --import ./test/pretend-ai.ts src/server/main.ts
 */
export const GOOD_KEY = "test-key-that-works-1234";
export interface Asked { service: string; model: string; url: string; key: string; workspace: string | null; body: any }
export const asked: Asked[] = [];
export const pretend = {
  /** What the AI says: text, or an object where a shape was asked for. */
  answer: (_: Asked): unknown => "Hello",
  /** Set to make them fail. */
  status: 200,
};

const real = globalThis.fetch;
const LISTS: Record<string, unknown> = {
  "api.anthropic.com": { data: [{ id: "claude-small", display_name: "Claude Small", capabilities: { structured_outputs: { supported: true } } }, { id: "claude-old", display_name: "Claude Old", capabilities: { structured_outputs: { supported: false } } }] },
  "api.openai.com": { data: [{ id: "gpt-small" }, { id: "text-embedding-9" }, { id: "whisper-2" }] },
  "generativelanguage.googleapis.com": { models: [{ name: "models/gemini-small", displayName: "Gemini Small", supportedGenerationMethods: ["generateContent"] }, { name: "models/embedder", supportedGenerationMethods: ["embedContent"] }] },
  "openrouter.ai": { data: [
    { id: "acme/cheap", name: "Acme: Cheap", pricing: { prompt: "0.0000001", completion: "0.0000004" }, supported_parameters: ["structured_outputs"] },
    { id: "acme/best", name: "Acme: Best", pricing: { prompt: "0.000005", completion: "0.000025" }, supported_parameters: ["tools"] },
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
  const text = typeof said === "string" ? said : JSON.stringify(said);
  if (service === "anthropic") return Response.json({ id: "m", type: "message", role: "assistant", model, content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 100, output_tokens: 10 } });
  if (service === "gemini") return Response.json({ candidates: [{ index: 0, content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, totalTokenCount: 110 } });
  // The services that work like OpenAI. Some models are asked to "call a function" with the answer.
  const tool = body.tools?.[0]?.function?.name;
  const message = tool ? { role: "assistant", content: null, tool_calls: [{ id: "t", type: "function", function: { name: tool, arguments: text } }] } : { role: "assistant", content: text };
  return Response.json({ id: "c", object: "chat.completion", created: 1, model, choices: [{ index: 0, message, finish_reason: tool ? "tool_calls" : "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
};
