import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { link, open, publish, testDb } from "./helper.ts";

const LIST = {
  name: "List",
  actions: [
    { id: "see", title: "See the list", description: "Everything on it.", kind: "look" },
    { id: "add", title: "Add items", description: "Adds them.", kind: "change", input: { properties: { items: { type: "array", items: { type: "string" }, maxItems: 5 }, for: { type: "string", format: "person", description: "Who it's for" }, with: { type: "array", items: { type: "string", format: "person" } } }, required: ["items"] } },
    { id: "clear", title: "Clear it", description: "Removes everything.", kind: "remove" },
    { id: "break", title: "Break", description: "Fails.", kind: "look", input: { properties: { how: { type: "string", enum: ["slip", "net"] }, day: { type: "string", format: "date" }, n: { type: "integer", minimum: 1 }, many: { type: "array", minItems: 1, items: { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false } } } } },
    { id: "much", title: "Say a lot", description: "Too much.", kind: "look" },
  ],
};
const SERVER = `export default (rails) => { let items = []; return { actions: {
  see: () => ({ items }),
  add: async (input, by) => { items.push(...input.items); rails.refresh(); return { ...input, by }; },
  clear: () => { items = []; },
  break: ({ how }) => { if (how === "slip") return null.x; if (how === "net") throw Object.assign(new Error("https://secret.example"), { code: "ECONNREFUSED" }); throw new Error("There's no such list. Call see first."); },
  much: () => "x".repeat(100_001),
} }; }`;
const NEW = "2026-07-28";

async function ready() {
  const f = await open(await testDb());
  await f.enter();
  await f.call("POST", "/api/people", { name: "Maya", color: "#5b5fc7" });
  publish("list", SERVER, LIST);
  assert.equal((await f.call("POST", "/api/modules", { link: link("list") })).status, 200);
  /** Sends one message as an assistant would, with only its key. */
  const send = async (key: string | null, message: unknown, headers: Record<string, string> = {}) => {
    const r = await f.app.request("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(key && { authorization: `Bearer ${key}` }), ...headers }, body: JSON.stringify(message) });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
  };
  const ask = async (key: string, method: string, params?: object) => (await send(key, { jsonrpc: "2.0", id: 1, method, params })).body;
  const use = async (key: string, name: string, input?: object) => {
    const { result, error } = await ask(key, "tools/call", { name, arguments: input });
    return error ? { unknown: error.message } : { isError: result.isError, text: result.content[0].text };
  };
  const make = async (want: object = {}) => (await f.call("POST", "/api/access", { name: "Claude", can: "change", ...want })).body as { id: string; key: string };
  return { ...f, send, ask, use, make };
}

test("a key opens the assistant's address and nothing else, until it's removed", async () => {
  const f = await ready(), { id, key } = await f.make();
  assert.match(key, /^ff_[A-Za-z0-9]{40}$/);
  const { hash, ...shown } = (await f.call("GET", "/api/access")).body[0];
  assert.equal(hash, undefined);
  assert.deepEqual({ ...shown, person: "" }, { id, name: "Claude", ending: key.slice(-4), person: "", can: "change", without: [], also: [], used: null });

  assert.equal((await f.ask(key, "tools/list")).result.tools.length, 6);
  const none = await f.send(null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(none.status, 401);
  assert.equal(none.headers.get("www-authenticate"), 'Bearer resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"');
  for (const wrong of ["ff_wrong", key.slice(0, -1), `${key}x`, key.toUpperCase()]) assert.equal((await f.send(wrong, {})).status, 401);
  // Neither someone's cookie on /mcp, nor the key anywhere else.
  assert.equal((await f.call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
  for (const path of ["/api/frame", "/api/access", "/modules/list/x"]) assert.equal((await f.app.request(path, { headers: { authorization: `Bearer ${key}`, cookie: `family_frame=${key}` } })).status, 401);
  assert.equal((await f.app.request("/api/access", { method: "POST", body: "{}" })).status, 401);
  assert.equal((await f.app.request("/mcp", { headers: { authorization: `Bearer ${key}` } })).status, 405);

  assert.ok((await f.call("GET", "/api/access")).body[0].used === null, "listing tools isn't using them");
  await f.use(key, "family");
  assert.ok(Date.now() - Date.parse((await f.call("GET", "/api/access")).body[0].used) < 5000);
  assert.equal((await f.call("DELETE", `/api/access/${id}`)).status, 200);
  assert.equal((await f.send(key, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
});

test("does what a module can, with names for people", async () => {
  const f = await ready(), { key } = await f.make();
  const { tools } = (await f.ask(key, "tools/list")).result;
  const add = tools.find((t: any) => t.name === "list_add");
  assert.equal(add.title, "List: Add items");
  assert.deepEqual(add.annotations, { title: "List: Add items", readOnlyHint: false, destructiveHint: false, openWorldHint: false });
  assert.deepEqual(add.inputSchema.properties.for, { type: "string", description: "Who it's for. One of the family, by name: Pat, Maya." });
  assert.deepEqual(add.inputSchema.properties.with.items, { type: "string" });
  assert.equal(add.inputSchema.additionalProperties, false);
  assert.equal(tools.find((t: any) => t.name === "list_clear").annotations.destructiveHint, true);

  const people = (await f.call("GET", "/api/frame")).body.people, idOf = (name: string) => people.find((p: any) => p.name === name).id;
  const said = JSON.parse((await f.use(key, "list_add", { items: ["Milk"], for: "maya", with: ["Pat", "Maya"] })).text!);
  assert.deepEqual(said, { items: ["Milk"], for: idOf("Maya"), with: [idOf("Pat"), idOf("Maya")], by: { person: idOf("Pat"), name: "Claude" } });
  assert.deepEqual(await f.use(key, "list_see"), { isError: false, text: '{"items":["Milk"]}' });
  assert.deepEqual(await f.use(key, "list_clear"), { isError: false, text: '{"ok":true}' });

  const family = JSON.parse((await f.use(key, "family")).text!);
  assert.deepEqual([family.people, family.you_help, family.timezone], [["Pat", "Maya"], "Pat", "UTC"]);
  assert.match(family.now, /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
});

test("says what's wrong in a way an assistant can use", async () => {
  const f = await ready(), { key } = await f.make();
  const wrong = async (name: string, input?: object) => { const r = await f.use(key, name, input); assert.equal(r.isError, true, r.text); return r.text!; };
  const fit = "That doesn't fit, so nothing was done. ";
  assert.equal(await wrong("list_add", {}), `${fit}"items" is missing.`);
  assert.equal(await wrong("list_add", { items: ["a"], fro: "Maya" }), `${fit}There's no "fro". There's items, for, with.`);
  assert.equal(await wrong("list_add", { items: [1] }), `${fit}"items.0" has to be text.`);
  assert.equal(await wrong("list_add", { items: "Milk" }), `${fit}"items" has to be a list.`);
  assert.equal(await wrong("list_add", { items: Array(6).fill("a") }), `${fit}"items" needs at most 5.`);
  assert.equal(await wrong("list_break", { how: "x", n: 0 }), `${fit}"how" has to be one of: "slip", "net". "n" has to be at least 1.`);
  assert.equal(await wrong("list_break", { day: "2027-02-30" }), `${fit}"day" isn't a date like 2027-01-12.`);
  assert.equal(await wrong("list_break", { many: [{ b: 1 }] }), `${fit}"many.0.a" is missing. There's no "many.0.b".`);
  assert.equal(await wrong("list_see", { x: 1 }), `${fit}There's no "x". There's nothing to fill in.`);
  for (const how of ["slip", "net"]) assert.equal(await wrong("list_break", { how }), "List had a problem. It may have worked partly, so look before you try again.");
  assert.equal(await wrong("list_add", { items: ["a"], for: "Bob" }), `There's nobody called "Bob" in the family. There's Pat, Maya.`);
  assert.equal(await wrong("list_break"), "There's no such list. Call see first.");
  assert.match(await wrong("list_much"), /too much/);
  assert.deepEqual(await f.use(key, "list_nothing"), { unknown: "Unknown tool: list_nothing" });
  assert.deepEqual(await f.use(key, "toString"), { unknown: "Unknown tool: toString" });
  assert.equal((await f.send(key, [])).status, 400);
  assert.equal((await f.send(key, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "family", arguments: [] } })).status, 400);
});

test("only does what was allowed, also after that changes", async () => {
  const f = await ready(), { id, key } = await f.make({ can: "look" });
  const names = async () => (await f.ask(key, "tools/list")).result.tools.map((t: any) => t.name);
  assert.deepEqual(await names(), ["family", "list_see", "list_break", "list_much"]);
  assert.ok((await f.use(key, "list_add", { items: ["x"] })).unknown);
  assert.equal((await f.call("PUT", `/api/access/${id}`, { name: "Mine", can: "change", without: ["list"] })).status, 200);
  assert.deepEqual(await names(), ["family"]);
  assert.ok((await f.use(key, "list_see")).unknown);
  for (const bad of [{ name: "" }, { can: "everything" }, { can: undefined }, { without: "list" }]) assert.equal((await f.call("PUT", `/api/access/${id}`, { name: "Mine", can: "look", ...bad })).status, 400);
  assert.equal((await f.call("GET", "/api/access")).body[0].name, "Mine");
});

test("private things stay off until someone ticks them, and can be pictures", async () => {
  const f = await ready(), { id, key } = await f.make();
  const actions = [{ id: "look", title: "See the door", description: "A still.", kind: "look", private: true, input: { properties: { how: { type: "string" } } } }, { id: "list", title: "List", description: "Which there are.", kind: "look" }];
  publish("eyes", `const data = "/9j/4AAQ"; const all = { one: [{ type: "image/jpeg", data }], many: Array(7).fill({ type: "image/jpeg", data }), big: [{ type: "image/png", data: "A".repeat(1_500_001) }], odd: [{ type: "text/html", data }], bad: [{ type: "image/png", data: "<b>" }] };
    export default () => ({ actions: { list: () => ["door"], look: ({ how }) => ({ text: "The door, just now", pictures: all[how] }) } })`, { actions });
  await f.call("POST", "/api/modules", { link: link("eyes") });
  assert.deepEqual((await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "eyes").actions, [{ id: "look", title: "See the door", kind: "look", private: true }, { id: "list", title: "List", kind: "look" }]);
  const off = await f.use(key, "eyes_look", { how: "one" });
  assert.equal(off.isError, true);
  assert.match(off.text!, /: See the door" is private, and switched off for you\. .*Settings under AI and keys/);
  const about = async () => JSON.parse((await f.use(key, "family")).text!).switched_off;
  assert.match((await about())[0], /: See the door$/);
  assert.deepEqual((await f.ask(key, "tools/list")).result.tools.map((t: any) => t.name).filter((n: string) => n.startsWith("eyes")), ["eyes_list"]);
  assert.equal((await f.use(key, "eyes_list")).isError, false);
  const allow = (more: object) => f.call("PUT", `/api/access/${id}`, { name: "Claude", can: "look", also: ["eyes_look"], ...more });
  await allow({});
  const see = async (how: string) => (await f.ask(key, "tools/call", { name: "eyes_look", arguments: { how } })).result;
  assert.deepEqual(await see("one"), { content: [{ type: "text", text: "The door, just now" }, { type: "image", data: "/9j/4AAQ", mimeType: "image/jpeg" }], isError: false });
  for (const how of ["many", "big", "odd", "bad"]) assert.equal((await see(how)).isError, true, how);
  assert.equal(await about(), undefined);
  await allow({ without: ["eyes"], also: [] });
  assert.equal(await about(), undefined, "a module that's off isn't mentioned");
  await allow({ without: ["eyes"] });
  assert.ok((await f.use(key, "eyes_look", { how: "one" })).unknown, "its module is off");
  await allow({ also: [] });
  assert.equal((await f.use(key, "eyes_look", { how: "one" })).isError, true);
  assert.equal((await allow({ also: "eyes_look" })).status, 400);
});

test("keys are still there after a restart, without the key itself", async () => {
  const db = await testDb(), f = await open(db);
  await f.enter();
  const { key } = (await f.call("POST", "/api/access", { name: "Claude", can: "look", without: ["list"], also: ["eyes_look"] })).body;
  const { rows } = await db.query("SELECT * FROM access_keys");
  assert.ok(!JSON.stringify(rows).includes(key.slice(3)));
  const again = await open(db);
  assert.equal(again.access.open(`Bearer ${key}`)?.name, "Claude");
  assert.deepEqual([again.access.list()[0].without, again.access.list()[0].also], [["list"], ["eyes_look"]]);
});

test("stops one that asks without end", async () => {
  const f = await ready(), { key } = await f.make();
  for (let i = 0; i < 120; i++) assert.equal((await f.use(key, "list_see")).isError, false);
  assert.match((await f.use(key, "list_see")).text!, /Wait a bit/);
  assert.equal((await f.use((await f.make()).key, "list_see")).isError, false, "another one can go on");
});

test("speaks both generations of the protocol", async () => {
  const f = await ready(), { key } = await f.make();
  const hello = async (protocolVersion: string) => (await f.ask(key, "initialize", { protocolVersion, capabilities: {}, clientInfo: { name: "t", version: "1" } })).result;
  assert.equal((await hello("2025-06-18")).protocolVersion, "2025-06-18");
  assert.equal((await hello("1999-01-01")).protocolVersion, "2025-11-25");
  assert.deepEqual((await hello("2025-06-18")).capabilities, { tools: {} });
  assert.deepEqual(await f.send(key, { jsonrpc: "2.0", method: "notifications/initialized" }).then((r) => [r.status, r.body]), [202, null]);
  assert.deepEqual((await f.ask(key, "ping")).result, {});
  assert.equal((await f.ask(key, "resources/list")).error.code, -32601);

  const _meta = { "io.modelcontextprotocol/protocolVersion": NEW, "io.modelcontextprotocol/clientCapabilities": {} };
  const modern = (method: string, params: object = {}, headers: object = {}) => f.send(key, { jsonrpc: "2.0", id: "a", method, params: { _meta, ...params } }, { "mcp-protocol-version": NEW, "mcp-method": method, ...headers } as Record<string, string>);
  const found = await modern("server/discover");
  assert.deepEqual([found.status, found.body.result.resultType, found.body.result.supportedVersions[0]], [200, "complete", NEW]);
  const list = (await modern("tools/list")).body.result;
  assert.deepEqual([list.resultType, list.ttlMs, list.cacheScope, list.tools.length], ["complete", 60_000, "private", 6]);
  const used = await modern("tools/call", { name: "list_see" }, { "mcp-name": "list_see" });
  assert.deepEqual([used.status, used.body.id, used.body.result.resultType, used.body.result.isError], [200, "a", "complete", false]);
  assert.deepEqual(await modern("tools/call", { name: "list_see" }, { "mcp-name": "family" }).then((r) => [r.status, r.body.error.code]), [400, -32020]);
  assert.deepEqual(await modern("initialize").then((r) => [r.status, r.body.error.code]), [404, -32601]);
  const old = await f.send(key, { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ..._meta, "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } });
  assert.deepEqual([old.status, old.body.error.code, old.body.error.data.requested], [400, -32022, "2030-01-01"]);
});

test("an app gets its key by sending someone here", async () => {
  const f = await ready();
  const json = async (path: string, body?: unknown) => { const r = await f.app.request(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return { status: r.status, body: await r.json() as any }; };
  const about = (await json("/.well-known/oauth-protected-resource/mcp")).body;
  assert.deepEqual([about.resource, about.authorization_servers], ["http://localhost/mcp", ["http://localhost"]]);
  const how = (await json("/.well-known/oauth-authorization-server")).body;
  assert.deepEqual([how.issuer, how.code_challenge_methods_supported], ["http://localhost", ["S256"]]);

  const back = "https://claude.ai/api/mcp/auth_callback";
  const { status, body: app } = await json("/connect/register", { client_name: "Claude\u202e", redirect_uris: [back] });
  assert.deepEqual([status, app.client_name], [201, "Claude"]);
  for (const to of ["http://evil.example/x", "javascript:alert(1)", "https://a@b.example/", "x"]) assert.equal((await json("/connect/register", { redirect_uris: [to] })).body.error, "invalid_redirect_uri");

  const verifier = "v".repeat(50), challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = (more: object = {}) => `?${new URLSearchParams({ response_type: "code", client_id: app.client_id, redirect_uri: back, code_challenge: challenge, code_challenge_method: "S256", state: "s 1", resource: "http://localhost/mcp", ...more })}`;
  assert.equal((await json(`/api/connect${query()}`)).status, 401, "only for someone who's signed in");
  assert.deepEqual((await f.call("GET", `/api/connect${query()}`)).body, { name: "Claude", to: "claude.ai" });
  for (const bad of [{ redirect_uri: "https://evil.example/" }, { redirect_uri: `${back}/more` }, { client_id: "x" }, { code_challenge_method: "plain" }, { code_challenge: "" }, { resource: "https://other.example/mcp" }, { response_type: "token" }])
    assert.equal((await f.call("GET", `/api/connect${query(bad)}`)).status, 400, JSON.stringify(bad));

  const no = new URL((await f.call("POST", "/api/connect", { query: query(), allow: false })).body.to);
  assert.deepEqual([no.searchParams.get("error"), no.searchParams.get("state"), no.searchParams.get("code")], ["access_denied", "s 1", null]);

  const yes = async () => new URL((await f.call("POST", "/api/connect", { query: query(), allow: true, can: "look", without: [] })).body.to);
  const trade = async (code: string, more: object = {}) => {
    const r = await f.app.request("/connect/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back, client_id: app.client_id, code_verifier: verifier, ...more }).toString() });
    return { status: r.status, body: await r.json() as any };
  };
  const to = await yes(), code = to.searchParams.get("code")!;
  assert.deepEqual([to.origin + to.pathname, to.searchParams.get("state"), to.searchParams.get("iss")], [back, "s 1", "http://localhost"]);
  assert.deepEqual((await f.call("GET", "/api/access")).body, [], "nothing is made until the app comes for it");
  const { body: got } = await trade(code);
  assert.equal(got.token_type, "Bearer");
  assert.deepEqual((await f.ask(got.access_token, "tools/list")).result.tools.map((t: any) => t.name), ["family", "list_see", "list_break", "list_much"]);
  assert.deepEqual((await f.call("GET", "/api/access")).body.map((k: any) => [k.name, k.can]), [["Claude", "look"]]);
  assert.equal((await trade(code)).body.error, "invalid_grant", "a code works once");
  for (const bad of [{ code_verifier: "w".repeat(50) }, { redirect_uri: "https://claude.ai/" }, { client_id: "x" }]) assert.equal((await trade((await yes()).searchParams.get("code")!, bad)).status, 400);
  assert.equal((await trade("x", { grant_type: "refresh_token" })).body.error, "unsupported_grant_type");
  assert.equal((await f.call("GET", "/api/access")).body.length, 1);

  // A program on someone's own computer gets another port each time.
  const { body: local } = await json("/connect/register", { client_name: "Claude Code", redirect_uris: ["http://localhost:3118/callback"] });
  assert.deepEqual((await f.call("GET", `/api/connect${query({ client_id: local.client_id, redirect_uri: "http://localhost:9999/callback" })}`)).body, { name: "Claude Code", to: null });
});

test("refuses actions that aren't right, and a module that lists one it doesn't have", async () => {
  const f = await open(await testDb());
  await f.enter();
  const action = { id: "a", title: "A", description: "A.", kind: "look" };
  const says = async (actions: unknown) => { publish("odd", SERVER, { actions }); return (await f.call("POST", "/api/modules", { link: link("odd") })).body.error; };
  assert.match(await says({}), /"actions" must be a list/);
  assert.match(await says([{ ...action, id: "A" }]), /lowercase/);
  assert.match(await says([action, action]), /two actions/);
  assert.match(await says([{ ...action, id: "a".repeat(41), title: "" }]), /title/);
  assert.match(await says([{ ...action, kind: "write" }]), /kind/);
  assert.match(await says([{ ...action, private: "yes" }]), /"private"/);
  assert.match(await says([{ ...action, input: { type: "array" } }]), /JSON Schema for an object/);
  assert.match(await says([{ ...action, input: { properties: { x: { $ref: "#/y" } } } }]), /\$ref/);
  assert.match(await says([{ ...action, input: { properties: { who: { type: "number", format: "person" } } } }]), /"person"/);
  publish("less", "export default () => ({})", { actions: [action] });
  await f.call("POST", "/api/modules", { link: link("less") });
  publish("none", null, { actions: [action] });
  await f.call("POST", "/api/modules", { link: link("none") });
  const errors = Object.fromEntries((await f.call("GET", "/api/frame")).body.modules.map((m: any) => [m.id, m.error]));
  assert.match(errors.less, /gives no action "a"/);
  assert.match(errors.none, /no server\.js/);
});

test("a module can ask the others what they know, and nothing more", async () => {
  const f = await ready();
  const act = (id: string, kind: string, more = {}) => ({ id, title: id, description: `${id}.`, kind, ...more });
  publish("home", `export default () => { const kept = { open: ["door"] }; return { actions: { state: ({ who }, by) => who ? { who, by } : kept, peek: () => 1, shut: () => 1 } }; }`,
    { actions: [act("state", "look", { input: { properties: { who: { type: "string", format: "person" } } } }), act("peek", "look", { private: true }), act("shut", "change")] });
  const asks = `export default (rails) => ({ actions: { say: () => 1 }, fetch: async (r) => { const { name, input } = await r.json(); try { return Response.json({ said: name ? await rails.look(name, input) : await rails.looks() }); } catch (e) { return Response.json({ no: e.message }); } } })`;
  publish("brief", asks, { name: "Brief", looks: true, actions: [act("say", "look")] });
  publish("other", asks, { looks: true, actions: [act("say", "look")] });
  publish("quiet", asks, {});
  for (const id of ["home", "brief", "other", "quiet"]) assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  const from = async (id: string, name?: string, input?: object) => (await f.call("POST", `/modules/${id}/x`, { name, input })).body;

  const { said } = await from("brief");
  assert.deepEqual(said.map((l: any) => l.name).sort(), ["home_state", "list_break", "list_much", "list_see"]);
  const state = said.find((l: any) => l.name === "home_state");
  assert.deepEqual([state.module, state.title, state.description, Object.keys(state).includes("action")], ["home", "state", "state.", false]);
  assert.match(state.input.properties.who.description, /One of the family, by name: Pat, Maya/);

  assert.deepEqual(await from("brief", "home_state"), { said: { open: ["door"] } });
  const people = (await f.call("GET", "/api/frame")).body.people;
  assert.deepEqual((await from("brief", "home_state", { who: "maya" })).said, { who: people.find((p: any) => p.name === "Maya").id, by: { person: people.find((p: any) => p.name === "Pat").id, name: "Brief" } });
  for (const name of ["home_peek", "home_shut", "list_add", "other_say", "brief_say", "nothing"]) assert.match((await from("brief", name)).no, /nothing called/, name);
  assert.match((await from("brief", "home_state", { x: 1 })).no, /There's no "x"/);
  assert.equal((await from("brief", "list_break")).no, "There's no such list. Call see first.");
  assert.match((await from("brief", "list_break", { how: "net" })).no, /^List had a problem/);
  for (const name of [undefined, "home_state"]) assert.match((await from("quiet", name)).no, /"looks" in module\.json/);
  assert.deepEqual((await f.call("GET", "/api/frame")).body.modules.filter((m: any) => m.looks).map((m: any) => m.id), ["brief", "other"]);
  publish("odd", asks, { looks: "yes" });
  assert.match((await f.call("POST", "/api/modules", { link: link("odd") })).body.error, /"looks" must be true or false/);
});
