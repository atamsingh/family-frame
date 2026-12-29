import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { link, open, publish, testDb } from "./helper.ts";

const HOME = { id: "home", for: "Reaches things at home" };
/** Asks its helper what it's given, and keeps what the helper says. */
const server = `export default (rails) => { const home = rails.helper("home"); let heard = null;
  home.on((body) => { if (body?.bad) throw new Error("No thanks"); heard = body; return { thanks: body }; });
  return { async fetch(r) {
    const { pathname } = new URL(r.url);
    if (pathname === "/state") return Response.json({ connected: home.connected, heard });
    try { return Response.json({ answer: await home.ask(await r.json(), { seconds: 1 }) }); }
    catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  } } }`;

async function setUp(db?: Awaited<ReturnType<typeof testDb>>, times = { wait: 300, away: 150 }) {
  const f = await open(db ??= await testDb(), { times });
  await f.enter();
  publish("cams", server, { helpers: [HOME] });
  assert.equal((await f.call("POST", "/api/modules", { link: link("cams") })).status, 200);
  const make = async () => (await f.call("POST", "/api/modules/cams/helpers/home")).body.code as string;
  const state = async () => (await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "cams").helpers[0].state;
  /** What a helper does with its code. */
  const helper = (code: string) => {
    const { pathname, hash } = new URL(code);
    const go = async (method: string, body?: unknown) => {
      const r = await f.app.request(pathname, { method, headers: { authorization: `Bearer ${hash.slice(1)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, ...((await r.json()) as any) };
    };
    return { next: () => go("GET"), say: (body: unknown) => go("POST", body) };
  };
  return { ...f, db, make, state, helper, ask: (body: unknown) => f.call("POST", "/modules/cams/ask", body) };
}

test("a module asks its helper, and hears what it says by itself", async () => {
  const f = await setUp();
  assert.equal(await f.state(), "new");
  assert.match((await f.ask(1)).body.error, /Set up cams's helper first/);
  const code = await f.make();
  assert.match(code, /^http:\/\/[^/]+\/helpers\/cams\/home#[\w-]{43}$/);
  assert.equal(await f.state(), "away");
  assert.match((await f.ask(1)).body.error, /isn't connected/);

  const h = f.helper(code);
  const first = h.next();
  await wait(20);
  assert.equal(await f.state(), "connected");
  const asked = f.ask({ show: "door" });
  const { messages } = await first;
  assert.deepEqual(messages.map((m: any) => m.body), [{ show: "door" }]);
  assert.deepEqual(await h.say({ answer: messages[0].id, body: { ok: 1 } }), { status: 200, ok: true });
  assert.deepEqual((await asked).body, { answer: { ok: 1 } });
  // Again is no use, and a made-up one does nothing.
  assert.equal((await h.say({ answer: messages[0].id, body: 2 })).ok, false);

  assert.deepEqual(await h.say({ body: ["door", "garden"] }), { status: 200, body: { thanks: ["door", "garden"] } });
  assert.deepEqual((await f.call("GET", "/modules/cams/state")).body.heard, ["door", "garden"]);
  assert.deepEqual(await h.say({ body: { bad: true } }), { status: 502, error: "No thanks" });
});

test("a question fails when the helper can't, doesn't answer, or goes away", async () => {
  const f = await setUp(undefined, { wait: 300, away: 1300 });
  const h = f.helper(await f.make());
  const get = async () => (await h.next()).messages[0];
  const next = get();
  await wait(20);
  const second = f.ask(2);
  await h.say({ answer: (await next).id, error: "The door is off" });
  assert.equal((await second).body.error, "The door is off");
  const third = get();
  await wait(20);
  assert.match((await Promise.all([f.ask(3), third]))[0].body.error, /didn't answer/);
});

test("it's gone when it stays away, and a question waits for it in between", async () => {
  const f = await setUp();
  const h = f.helper(await f.make());
  assert.deepEqual((await h.next()).messages, []); // nothing for a while, so it asks again
  const asked = f.ask("between");
  await wait(30);
  const { messages } = await h.next();
  await h.say({ answer: messages[0].id, body: "yes" });
  assert.equal((await asked).body.answer, "yes");
  await wait(250);
  assert.equal(await f.state(), "away");
  assert.equal((await f.call("GET", "/modules/cams/state")).body.connected, false);
});

test("a code opens one line only, stops when there's a new one, and is never kept", async () => {
  const f = await setUp();
  const code = await f.make();
  const secret = code.split("#")[1];
  for (const wrong of [code.replace(secret, ""), code.replace(secret, "x".repeat(43)), code.replace("/home#", "/other#"), code.replace("/cams/", "/clock/")])
    assert.equal((await f.helper(wrong).next()).status, 401);
  // A helper isn't a person, and a person isn't a helper.
  assert.equal((await f.app.request("/api/frame", { headers: { authorization: `Bearer ${secret}` } })).status, 401);
  assert.equal((await f.call("GET", "/helpers/cams/home")).status, 401);
  assert.equal((await f.call("POST", "/api/modules/cams/helpers/home", undefined, "")).status, 401);
  assert.equal((await f.call("POST", "/api/modules/cams/helpers/other")).status, 404);
  const { rows } = await f.db.query("SELECT * FROM module_helpers");
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(secret));

  const waiting = f.helper(code).next();
  await wait(20);
  const second = await f.make();
  assert.deepEqual((await waiting).messages, []);
  assert.equal((await f.helper(code).next()).status, 401);
  // The new one also works after a restart.
  const again = await open(f.db, { times: { wait: 50, away: 50 } });
  const r = await again.app.request("/helpers/cams/home", { headers: { authorization: `Bearer ${second.split("#")[1]}` } });
  assert.equal(r.status, 200);

  await f.call("DELETE", "/api/modules/cams/helpers/home");
  assert.equal((await f.helper(second).next()).status, 401);
  assert.equal(await f.state(), "new");
  const third = await f.make();
  await f.call("DELETE", "/api/modules/cams");
  assert.equal((await f.helper(third).next()).status, 401);
  assert.equal((await f.db.query("SELECT * FROM module_helpers")).rows.length, 0);
});

test("the newest helper wins, so two don't share a line", async () => {
  const f = await setUp();
  const code = await f.make();
  const one = f.helper(code).next();
  await wait(20);
  const two = f.helper(code).next();
  assert.equal((await one).status, 409);
  const asked = f.ask("hello");
  const m = (await two).messages[0];
  await f.helper(code).say({ answer: m.id, body: "from two" });
  assert.equal((await asked).body.answer, "from two");
});

test("the frame uses https in the code behind a proxy, and checks module.json", async () => {
  const f = await setUp();
  const r = await f.app.request("http://frame.example/api/modules/cams/helpers/home", { method: "POST", headers: { "x-forwarded-proto": "https", host: "frame.example", cookie: (await f.call("POST", "/api/sign-in", { email: "pat@example.com", password: "x" })).cookie } });
  assert.match(((await r.json()) as any).code, /^https:\/\/frame\.example\/helpers\/cams\/home#/);
  publish("wrong", null, { helpers: [{ id: "home" }] });
  assert.match((await f.call("POST", "/api/modules", { link: link("wrong") })).body.error, /"home" needs "for"/);
  const big = f.helper(await f.make());
  assert.equal((await big.say({ body: "x".repeat(300_000) })).status, 400);
});

test("a helper can say how to set it up, and a frame shows it as it is", async () => {
  const f = await open(await testDb());
  await f.enter();
  const steps = [{ text: "Install Docker." }, { text: "Run this:", run: "sh setup" }];
  const add = async (id: string, steps: unknown) => {
    publish(id, null, { helpers: [{ id: "home", for: "Reaches it", steps }] });
    return f.call("POST", "/api/modules", { link: link(id) });
  };
  assert.equal((await add("told", steps)).status, 200);
  assert.equal((await add("silent", undefined)).status, 200);
  const { modules } = (await f.call("GET", "/api/frame")).body;
  assert.deepEqual(["told", "silent"].map((id) => modules.find((m: any) => m.id === id).helpers[0].steps), [steps, []]);
  // Nothing in a command that people wouldn't see, like a line break or a character that turns text around.
  for (const bad of ["Run it", [{ run: "x" }], [{ text: "x".repeat(301) }], Array(9).fill(steps[0]), [{ text: "x", run: "a\nb" }], [{ text: "x", run: "a \u202e b" }]]) assert.match((await add("bad", bad)).body.error, /at most 8 "steps"/);
});
