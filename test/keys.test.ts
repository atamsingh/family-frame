import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { SERVICES } from "../src/ai.ts";
import { Vault } from "../src/server/vault.ts";
import { link, open, publish, testDb } from "./helper.ts";
import { GOOD_KEY, asked, pretend } from "./pretend-ai.ts";

const secret = "a long and random secret";
const SMALL: Record<string, string> = { anthropic: "claude-small", openai: "gpt-small", gemini: "gemini-small", openrouter: "acme/cheap" };
const SORTER = { id: "sorter", for: "Sorts things", needs: ["json"], suggest: { anthropic: "claude-small", gemini: "gemini-small" } };
/** Passes everything on, and counts how often it was started. */
const server = `let starts = 0;
export default (rails) => { starts++; const ai = rails.model("sorter"); return { async fetch(r) {
  const { pathname } = new URL(r.url);
  try {
    if (pathname === "/text") return Response.json({ said: await ai.text("Say hello", { system: "Be brief" }) });
    if (pathname === "/json") return Response.json(await ai.json("Sort milk", { type: "object", properties: { category: { type: "string" }, tags: { type: "array", items: { type: "object", properties: { n: { type: "integer" } } } } } }));
    if (pathname === "/key") return Response.json({ key: await rails.key("feed") });
    if (pathname === "/wrong") return Response.json({ key: await rails.key("sorter") });
    return Response.json({ ready: ai.ready });
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
} } }`;

beforeEach(() => {
  asked.length = 0;
  pretend.status = 200;
  pretend.answer = () => "Hello";
});

async function setUp(options = { secret } as object, db?: Awaited<ReturnType<typeof testDb>>) {
  const f = await open(db ??= await testDb(), options);
  await f.enter();
  publish("sorts", server, { models: [SORTER], keys: [{ id: "feed", for: "Reads a private link", optional: true }] });
  assert.equal((await f.call("POST", "/api/modules", { link: link("sorts") })).status, 200);
  const add = async (service: string, more = {}) => (await f.call("POST", "/api/keys", { name: `My ${service}`, service, key: GOOD_KEY, ...more })).body.id as string;
  const pick = (need: string, body: object) => f.call("PUT", `/api/modules/sorts/needs/${need}`, body);
  const module = async () => (await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "sorts");
  return { ...f, db, add, pick, module };
}

test("every service answers in text and in a shape, and what it used is counted", async () => {
  const f = await setUp();
  assert.deepEqual((await f.call("GET", "/modules/sorts/")).body, { ready: false });
  assert.match((await f.call("GET", "/modules/sorts/text")).body.error, /Choose an AI key for sorts/);
  const answer = { category: "Dairy", tags: [{ n: 1 }] };
  for (const service of Object.keys(SERVICES)) {
    const key = await f.add(service);
    assert.equal((await f.pick("sorter", { key, model: SMALL[service] })).status, 200);
    pretend.answer = () => "Hello";
    assert.deepEqual((await f.call("GET", "/modules/sorts/text")).body, { said: "Hello" }, service);
    assert.match(JSON.stringify(asked.at(-1)!.body), /Be brief/, service);
    pretend.answer = () => answer;
    assert.deepEqual((await f.call("GET", "/modules/sorts/json")).body, answer, service);
    assert.deepEqual([asked.at(-1)!.service, asked.at(-1)!.model], [service, SMALL[service]]);
    // A good answer in the wrong shape is no use to a module.
    pretend.answer = () => ({ category: 5, tags: [] });
    assert.match((await f.call("GET", "/modules/sorts/json")).body.error, /right shape/, service);
  }
  assert.deepEqual((await f.module()).usage, { asked: 12, in: 1200, out: 120 });
  assert.deepEqual((await (await open(f.db, { secret })).modules.list()).find((m) => m.id === "sorts")!.usage, { asked: 12, in: 1200, out: 120 });
});

test("the model is the one picked, else the key's, else the module's suggestion", async () => {
  const f = await setUp();
  const using = async () => (await f.module()).needs[0].using;
  const key = await f.add("anthropic", { workspace: "wrkspc_1" });
  await f.pick("sorter", { key });
  assert.equal(await using(), "claude-small");
  assert.deepEqual((await f.call("GET", "/modules/sorts/")).body, { ready: true });
  await f.call("PUT", `/api/keys/${key}`, { model: "claude-old" });
  assert.equal(await using(), "claude-old");
  await f.pick("sorter", { key, model: "claude-new" });
  assert.equal(await using(), "claude-new");
  await f.call("GET", "/modules/sorts/text");
  assert.deepEqual([asked[0].model, asked[0].workspace], ["claude-new", "wrkspc_1"]);
  // A service it suggests nothing for.
  await f.pick("sorter", { key: await f.add("openai") });
  assert.equal(await using(), null);
  assert.deepEqual((await f.call("GET", "/modules/sorts/")).body, { ready: false });
  assert.match((await f.call("GET", "/modules/sorts/text")).body.error, /Choose a model/);
});

test("keys are locked in the database, and never sent to a browser", async () => {
  const f = await setUp();
  const id = await f.add("anthropic");
  await f.pick("sorter", { key: id });
  const { rows } = await f.db.query<{ secret: string }>("SELECT * FROM keys");
  assert.ok(!JSON.stringify(rows).includes(GOOD_KEY) && rows[0].secret.startsWith("v1."));
  const { body } = await f.call("GET", "/api/keys");
  assert.deepEqual(body, { ready: true, keys: [{ id, name: "My anthropic", service: "anthropic", ending: "1234", model: null, modules: ["sorts"] }] });
  assert.ok(!JSON.stringify((await f.call("GET", "/api/frame")).body).includes(GOOD_KEY));
  assert.equal((await f.call("GET", "/api/keys", undefined, "")).status, 401);

  // Back after a restart; useless with another secret, or none.
  for (const [s, says] of [[secret, /^Hello$/], ["another secret entirely", /KEYS_SECRET has changed/], [undefined, /set KEYS_SECRET/]] as const) {
    const g = await open(f.db, { secret: s });
    await g.enter("/api/sign-in");
    const { said, error } = (await g.call("GET", "/modules/sorts/text")).body;
    assert.match(said ?? error, says);
    if (!s) assert.deepEqual([(await g.call("GET", "/api/keys")).body.ready, (await g.call("POST", "/api/keys", { name: "a", service: "other", key: "b" })).status], [false, 503]);
  }
});

test("a module gets only what was picked for it, and never an AI key", async () => {
  const f = await setUp();
  const ai = await f.add("anthropic");
  const other = await f.add("other", { key: "https://example.com/private link" });
  assert.deepEqual((await f.call("GET", "/modules/sorts/key")).body, { key: null });
  assert.match((await f.pick("feed", { key: ai })).body.error, /never handed to a module/);
  assert.match((await f.pick("sorter", { key: other })).body.error, /AI service/);
  assert.equal((await f.pick("nothing", { key: ai })).status, 404);
  assert.equal((await f.pick("sorter", { key: "gone" })).status, 404);
  await f.pick("feed", { key: other });
  assert.deepEqual((await f.call("GET", "/modules/sorts/key")).body, { key: "https://example.com/private link" });
  assert.match((await f.call("GET", "/modules/sorts/wrong")).body.error, /add "sorter" to "keys"/);
  await f.pick("feed", { key: null });
  assert.deepEqual((await f.call("GET", "/modules/sorts/key")).body, { key: null });

  // Removing a key takes it from every module; removing a module forgets what was picked for it.
  await f.pick("sorter", { key: ai });
  assert.equal((await f.call("DELETE", `/api/keys/${ai}`)).status, 200);
  assert.deepEqual((await f.call("GET", "/modules/sorts/")).body, { ready: false });
  await f.pick("feed", { key: other });
  await f.call("DELETE", "/api/modules/sorts");
  await f.call("POST", "/api/modules", { link: link("sorts") });
  assert.deepEqual((await f.module()).needs.map((n: any) => n.key), [null, null]);
  assert.deepEqual((await f.call("GET", "/api/keys")).body.keys.map((k: any) => k.modules), [[]]);
});

test("a key is tried before it's saved, and problems never repeat it", async () => {
  const f = await setUp();
  for (const service of Object.keys(SERVICES)) {
    const { status, body } = await f.call("POST", "/api/keys", { name: "Bad", service, key: "wrong-key-987654" });
    assert.deepEqual([status, body.error], [502, `${SERVICES[service as keyof typeof SERVICES].name} didn't accept that key.`]);
  }
  for (const [body, says] of [[{ service: "nope" }, /what the key is for/], [{ service: "other", key: "x" }, /a name/], [{ service: "openai", name: "a" }, /the key/], [{ service: "openai", name: "a", key: "two words" }, /space/], [{ service: "anthropic", name: "a", key: "b", workspace: "x\ny" }, /workspace/]] as const)
    assert.match((await f.call("POST", "/api/keys", body)).body.error, says);
  assert.deepEqual((await f.call("GET", "/api/keys")).body.keys, []);

  const key = await f.add("openrouter");
  assert.deepEqual((await f.call("GET", `/api/keys/${key}/models`)).body, [
    { id: "acme/cheap", name: "Acme: Cheap", json: true, pictures: true, tools: false, price: { in: 0.1, out: 0.4 } },
    { id: "acme/best", name: "Acme: Best", json: false, pictures: false, tools: true, price: { in: 5, out: 25 } },
    { id: "openrouter/auto", name: "Auto", json: false, pictures: null, tools: false, price: null },
  ]);
  assert.deepEqual((await f.call("GET", `/api/keys/${await f.add("openai")}/models`)).body.map((m: any) => m.id), ["gpt-small"]);
  assert.deepEqual((await f.call("GET", `/api/keys/${await f.add("gemini")}/models`)).body.map((m: any) => m.id), ["gemini-small"]);
  await f.pick("sorter", { key, model: "acme/cheap" });
  for (const [status, says] of [[402, /out of credit/], [404, /no model called acme\/cheap/], [400, /refused/]] as const) {
    pretend.status = status;
    const { error } = (await f.call("GET", "/modules/sorts/text")).body;
    assert.match(error, says);
    assert.ok(!error.includes(GOOD_KEY));
  }
});

test("a module stuck in a loop is stopped before it costs much", async () => {
  const f = await setUp();
  await f.pick("sorter", { key: await f.add("anthropic") });
  const all = await Promise.all(Array.from({ length: 70 }, () => f.call("GET", "/modules/sorts/text")));
  assert.equal(all.filter((r) => r.status === 200).length, 60);
  assert.match(all.at(-1)!.body.error, /too often/);
});

test("module.json says what a module needs, and mistakes are explained", async () => {
  const f = await setUp();
  for (const [manifest, says] of [
    [{ models: [{ id: "a" }] }, /needs "for"/], [{ models: [{ id: "a", for: "x" }], keys: [{ id: "a", for: "y" }] }, /twice/], [{ models: "a" }, /must be a list/],
    [{ models: [{ id: "a", for: "x", needs: ["images"] }] }, /only need "json", "pictures", "tools"/], [{ models: [{ id: "a", for: "x", suggest: { nope: "b" } }] }, /anthropic, openai, gemini, openrouter/], [{ keys: [null] }, /needs an id/],
  ] as const) {
    publish("bad", null, manifest);
    assert.match((await f.call("POST", "/api/modules", { link: link("bad") })).body.error, says);
  }
});

test("a locked key opens only with the same secret, for the same row", () => {
  const a = new Vault(secret);
  const locked = a.lock("hello", "row 1");
  assert.equal(new Vault(secret).open(locked, "row 1"), "hello");
  assert.notEqual(a.lock("hello", "row 1"), locked);
  for (const run of [() => a.open(locked, "row 2"), () => new Vault("some other long secret").open(locked, "row 1"), () => a.open("v1.a.b.c", "row 1"), () => a.open(locked.slice(0, -2), "row 1")]) assert.throws(run, /can't be opened/);
  assert.throws(() => new Vault("short"), /too short/);
  const dir = mkdtempSync(join(tmpdir(), "ff-"));
  try {
    const made = Vault.secretIn(join(dir, "new", "secret"));
    assert.ok(made.length >= 40 && Vault.secretIn(join(dir, "new", "secret")) === made);
    assert.equal(statSync(join(dir, "new", "secret")).mode & 0o077, 0);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("what people give a module in private is locked, its own, and gone with it", async () => {
  const db = await testDb();
  const secret = "a long enough secret";
  const server = `export default (rails) => ({ async fetch(r) {
    const { do: what, name, text } = await r.json();
    try { return Response.json({ got: (await rails.secrets[what](name, text)) ?? null }); } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  } })`;
  for (const id of ["cal", "other"]) publish(id, server);
  let f = await open(db, { secret });
  await f.enter();
  for (const id of ["cal", "other"]) await f.call("POST", "/api/modules", { link: link(id) });
  const ask = async (id: string, what: string, name?: string, text?: unknown) => (await f.call("POST", `/modules/${id}/x`, { do: what, name, text })).body;

  await ask("cal", "put", "work", "https://calendar.example/private-abc/basic.ics");
  await ask("cal", "put", "home", "https://calendar.example/private-def/basic.ics");
  assert.deepEqual(await ask("cal", "get", "work"), { got: "https://calendar.example/private-abc/basic.ics" });
  assert.deepEqual((await ask("cal", "list")).got.sort(), ["home", "work"]);
  assert.deepEqual([await ask("other", "get", "work"), await ask("other", "list")], [{ got: null }, { got: [] }]);
  const rows = async () => (await db.query<{ module_id: string; name: string; secret: string }>("SELECT * FROM module_secrets ORDER BY name")).rows;
  assert.ok(!JSON.stringify(await rows()).includes("private-"));
  assert.ok(!JSON.stringify((await f.call("GET", "/api/frame")).body).includes("private-"));

  // Copied to another module's row, it doesn't open there.
  await f.call("POST", "/api/modules/cal/update");
  await db.query("INSERT INTO module_secrets SELECT 'other', name, secret FROM module_secrets WHERE name = 'work'");
  f = await open(db, { secret });
  await f.enter("/api/sign-in");
  assert.equal((await ask("cal", "get", "work")).got, "https://calendar.example/private-abc/basic.ics");
  assert.match((await ask("other", "get", "work")).error, /Paste the key or link in again/);

  for (const bad of ["", 5, null, "x".repeat(5001)]) {
    const { error } = await ask("cal", "put", "work", bad);
    assert.ok(error && !error.includes("xxx"));
  }
  await ask("cal", "delete", "home");
  assert.deepEqual((await rows()).filter((r) => r.module_id === "cal").map((r) => r.name), ["work"]);
  await f.call("DELETE", "/api/modules/cal");
  assert.deepEqual((await rows()).map((r) => r.module_id), ["other"]);
  await f.call("POST", "/api/modules", { link: link("cal") });
  assert.deepEqual(await ask("cal", "list"), { got: [] });

  f = await open(db);
  await f.enter("/api/sign-in");
  assert.match((await ask("cal", "put", "work", "https://x.example")).error, /set KEYS_SECRET/);
});
