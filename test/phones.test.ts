import assert from "node:assert/strict";
import { test } from "node:test";
import type { FrameState } from "../src/contract.ts";
import { link, open, publish, testDb } from "./helper.ts";

/** Says who asked, the way the rails told it. */
const SAYS = `export default () => ({ fetch: (r) => Response.json({ from: r.headers.get("x-frame-link"), cookie: r.headers.get("cookie") }) });`;

async function family() {
  const db = await testDb();
  const f = await open(db);
  await f.enter();
  await f.call("POST", "/api/people", { name: "Maya", color: "#5b5fc7" }).then((r) => assert.equal(r.status, 200, JSON.stringify(r.body)));
  for (const id of ["lists", "eyes"]) {
    publish(id, SAYS, { views: [{ id: "v", sizes: ["full", "3x3", "6x4"] }] });
    assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  }
  const frame = async (as?: string): Promise<FrameState> => (await f.call("GET", "/api/frame", undefined, as)).body;
  const maya = (await frame()).people.find((p) => p.name === "Maya")!.id;
  const make = async (want: object = {}) => {
    const r = await f.call("POST", "/api/phones", { name: "Maya's phone", person: maya, pages: ["lists"], ...want });
    return { ...r, id: r.body.id as string, key: String(r.body.link).split("/p/")[1] };
  };
  const join = (key: unknown, as = "", more = {}) => f.call("POST", "/api/join", { key, ...more }, as);
  return { ...f, db, frame, maya, make, join };
}

test("a link lets a phone in as that person, to the pages chosen for it and nothing else", async () => {
  const f = await family();
  const made = await f.make();
  assert.match(made.body.link, /^http:\/\/localhost\/p\/ff_phone_[A-Za-z0-9]{40}$/);
  const { status, cookie, body } = await f.join(made.key);
  assert.equal(status, 200);
  assert.equal(body.person.name, "Maya");
  assert.ok(cookie);

  const mine = await f.frame(cookie);
  assert.deepEqual(mine.modules.map((m) => m.id), ["lists"]);
  assert.deepEqual([...mine.tiles, ...mine.phone!.tiles].filter((t) => t.module !== "lists"), []);
  assert.ok(!JSON.stringify(mine).includes("eyes"), "it doesn't hear about the others");
  assert.deepEqual([mine.modules[0].link, mine.modules[0].needs, mine.modules[0].addresses], ["", [], []]);

  const { hash } = mine.modules[0], other = (await f.frame()).modules.find((m) => m.id === "eyes")!.hash;
  assert.equal((await f.call("GET", `/module-files/lists/${hash}/views.js`, undefined, cookie)).status, 200);
  assert.deepEqual((await f.call("POST", "/modules/lists/x", {}, cookie)).body, { from: "phone", cookie: null });
  assert.equal((await f.call("GET", "/modules/lists/x")).body.from, null);
  for (const path of [`/module-files/eyes/${other}/views.js`, "/modules/eyes/x", "/modules/ey%65s/x", "/modules/lists/../eyes/x", "/modules/lists/%2e%2e/eyes/x"]) assert.equal((await f.call("GET", path, undefined, cookie)).status, 403, path);

  // Everything that isn't named for it is closed, also what's added later.
  const closed = [
    ["GET", "/api/phones"], ["POST", "/api/phones"], ["GET", "/api/keys"], ["POST", "/api/keys"], ["GET", "/api/access"], ["POST", "/api/access"], ["GET", "/api/connect"], ["GET", "/api/updates"],
    ["POST", "/api/modules"], ["DELETE", "/api/modules/lists"], ["PUT", "/api/layout"], ["PUT", "/api/phone"], ["PUT", `/api/phones/${made.id}`], ["PUT", `/api/phones/${made.id}/home`],
    ["POST", "/api/people"], ["PUT", "/api/timezone"], ["PUT", "/api/theme"], ["POST", "/api/frame"], ["GET", "/api/anything-new"],
  ];
  for (const [method, path] of closed) assert.equal((await f.call(method, path, method === "GET" ? undefined : {}, cookie)).status, 403, `${method} ${path}`);
  assert.equal((await f.call("GET", "/api/me", undefined, cookie)).body.person, null, "it isn't signed in");
});

test("nobody can say they're a phone, or that they aren't", async () => {
  const f = await family();
  const { cookie } = await f.join((await f.make()).key);
  const ask = async (as: string, said: string) => (await (await f.app.request("/modules/lists/x", { headers: { cookie: as, "x-frame-link": said } })).json()).from;
  assert.equal(await ask(cookie, ""), "phone");
  const { cookie: owner } = await f.call("POST", "/api/sign-in", { email: "pat@example.com", password: "x" });
  assert.equal(await ask(owner, "phone"), null);
});

test("a link stops working when it's removed, replaced, or its person leaves", async () => {
  const f = await family();
  const in_ = async (cookie: string) => (await f.call("GET", "/api/frame", undefined, cookie)).status;
  const one = await f.make(), { cookie } = await f.join(one.key);
  assert.equal(await in_(cookie), 200);
  const renewed = (await f.call("POST", `/api/phones/${one.id}/link`)).body.link.split("/p/")[1];
  assert.equal(await in_(cookie), 401);
  assert.equal((await f.join(one.key)).status, 401);
  const again = await f.join(renewed);
  assert.equal(await in_(again.cookie), 200);

  await f.call("PUT", `/api/phones/${one.id}`, { name: "Maya", person: f.maya, pages: ["eyes"] });
  assert.deepEqual((await f.frame(again.cookie)).modules.map((m) => m.id), ["eyes"]);
  assert.equal((await f.call("GET", "/modules/lists/x", undefined, again.cookie)).status, 403);

  // It's still known after a restart, from only its hash.
  const later = await open(f.db);
  assert.equal((await later.call("GET", "/api/frame", undefined, again.cookie)).status, 200);
  assert.ok(!JSON.stringify((await f.db.query("SELECT * FROM phones")).rows).includes(renewed));

  await f.call("DELETE", `/api/people/${f.maya}`);
  assert.equal(await in_(again.cookie), 401);
  assert.deepEqual((await f.call("GET", "/api/phones")).body, []);
  assert.equal((await f.db.query("SELECT * FROM phones")).rows.length, 0);
});

test("a phone hears what changes in its own modules, and nothing about the others", async () => {
  const f = await family();
  publish("lists", `export default (rails) => ({ fetch: () => (rails.refresh(), Response.json({})) });`, { version: "2", views: [{ id: "v", sizes: ["full", "3x3", "6x4"] }] });
  publish("eyes", `export default (rails) => ({ fetch: () => (rails.refresh(), Response.json({})) });`, { version: "2", views: [{ id: "v", sizes: ["full", "3x3", "6x4"] }] });
  for (const id of ["lists", "eyes"]) assert.equal((await f.call("POST", `/api/modules/${id}/update`)).status, 200);
  const { cookie } = await f.join((await f.make()).key);
  const stop = new AbortController();
  const live = await f.app.request("/api/live", { headers: { cookie }, signal: stop.signal });
  const reader = live.body!.getReader(), words = new TextDecoder();
  let heard = words.decode((await reader.read()).value);
  assert.match(heard, /hello/);
  await f.call("POST", "/modules/eyes/x", {});
  await f.call("POST", "/modules/lists/x", {});
  while (!heard.includes("lists")) heard += words.decode((await reader.read()).value);
  assert.ok(!heard.includes("eyes"), heard);
  await reader.cancel();
  stop.abort();
});

test("a browser that's signed in is asked before it becomes someone's phone", async () => {
  const f = await family();
  const { key } = await f.make();
  const { cookie } = await f.call("POST", "/api/sign-in", { email: "pat@example.com", password: "x" });
  const asked = await f.join(key, cookie);
  assert.deepEqual([asked.status, asked.body.here.name, asked.body.person.name, asked.cookie], [409, "Pat", "Maya", ""]);
  assert.equal((await f.call("GET", "/api/keys", undefined, cookie)).status, 200);
  const joined = await f.join(key, cookie, { instead: true });
  assert.equal(joined.status, 200);
  assert.equal((await f.call("GET", "/api/keys", undefined, cookie)).status, 401, "the old session is over");
  for (const bad of [undefined, null, 5, "", "ff_phone_", "ff_phone_nope", cookie]) assert.equal((await f.join(bad)).status, 401, String(bad));
});

test("its home page follows the owner's until it has its own, which keeps to its pages and to sizes that exist", async () => {
  const f = await family();
  const { id, key } = await f.make(), { cookie } = await f.join(key);
  const tile = (n: string, module: string, y: number, size = "6x4") => ({ id: n, module, view: "v", size, x: 0, y, settings: {} });
  const bar = { side: "bottom", order: ["eyes", "lists"], hidden: ["lists"] };
  const at = async () => (await f.frame(cookie)).phone!;
  assert.equal((await f.call("PUT", "/api/phone", { tiles: [tile("a", "eyes", 0), tile("b", "lists", 4)], bar })).status, 200);
  assert.deepEqual((await at()).tiles.map((t) => [t.id, t.y]), [["b", 0]]);
  assert.deepEqual((await at()).bar, { side: "bottom", order: ["lists"], hidden: [] }, "a page they may open is always on the bar");

  assert.equal((await f.call("PUT", `/api/phones/${id}/home`, { tiles: [tile("c", "lists", 0), tile("d", "eyes", 4), tile("e", "lists", 8)], bar })).status, 200);
  assert.deepEqual((await at()).tiles.map((t) => t.id), ["c", "e"]);
  assert.equal((await f.frame()).phone!.tiles.length, 2, "the owner's is the same");
  publish("lists", SAYS, { version: "2", views: [{ id: "v", sizes: ["full", "6x5"] }] });
  assert.equal((await f.call("POST", "/api/modules/lists/update")).status, 200);
  assert.deepEqual((await at()).tiles.map((t) => t.size), ["6x5", "6x5"]);
});

test("what's wrong about a phone is said, and there's an end to how many", async () => {
  const f = await family();
  for (const want of [{ name: " " }, { name: "x".repeat(61) }, { person: "nobody" }, { person: undefined }, { pages: "lists" }, { pages: [5] }]) assert.equal((await f.make(want)).status, 400, JSON.stringify(want));
  for (const [method, path] of [["PUT", ""], ["PUT", "/home"], ["DELETE", ""], ["POST", "/link"]]) assert.equal((await f.call(method, `/api/phones/nope${path}`, { name: "a", person: f.maya, pages: [] })).status, 404, method + path);
  for (let i = 0; i < 30; i++) assert.equal((await f.make({ pages: [] })).status, 200);
  assert.equal((await f.make()).status, 409);
});
