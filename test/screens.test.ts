import assert from "node:assert/strict";
import { test } from "node:test";
import type { FrameState } from "../src/contract.ts";
import { addressOf } from "../src/screens.ts";
import { link, open, publish, testDb } from "./helper.ts";

const SAYS = `export default (rails) => ({ fetch: (r) => (new URL(r.url).pathname === "/tell" && rails.refresh(), Response.json({ from: r.headers.get("x-frame-link"), cookie: r.headers.get("cookie") })) });`;
const views = [{ id: "v", sizes: ["6x4", "3x3", "full"] }];
const HUB = { id: "hub", name: "Nest Hub", screen: { w: 1280, h: 800 }, pages: ["plans"] };

async function home() {
  const db = await testDb(), f = await open(db);
  await f.enter();
  for (const id of ["plans", "eyes"]) {
    publish(id, SAYS, { views });
    assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  }
  const frame = async (as?: string): Promise<FrameState> => (await f.call("GET", "/api/frame", undefined, as)).body;
  const hub = async () => (await frame()).screens.find((s) => s.id === "hub")!;
  const add = (want: object = {}) => f.call("POST", "/api/screens", { ...HUB, ...want });
  const linkOf = async (id = "hub") => String((await f.call("POST", `/api/screens/${id}/link`)).body.link);
  const join = (key: unknown, as = "", more = {}) => f.call("POST", "/api/join", { key, ...more }, as);
  return { ...f, db, frame, hub, add, linkOf, join };
}

test("a name becomes an address", () => {
  assert.deepEqual(["Nest Hub", "  Küche, oben! ", "Mom's iPad", "---", "ਘਰ", "x".repeat(40)].map(addressOf), ["nest-hub", "kuche-oben", "moms-ipad", "", "", "x".repeat(30)]);
});

test("a screen has its own size, tiles and modules, and the wall stays as it was", async () => {
  const f = await home(), before = await f.frame();
  assert.deepEqual((await f.add()).body, { id: "hub" });
  const hub = await f.hub();
  assert.deepEqual([hub.name, hub.screen, hub.grid, hub.linked, hub.tiles.map((t) => [t.module, t.size, t.x, t.y])], ["Nest Hub", HUB.screen, 12, false, [["plans", "6x4", 0, 0]]]);

  const tile = { id: "t", module: "plans", view: "v", size: "3x3", x: 15, y: 8, settings: {} };
  const layout = { grid: 12, screen: HUB.screen, bar: { side: "left", order: ["plans"], hidden: [] }, tiles: [tile], space: { edge: 1, gap: 20 } };
  assert.equal((await f.call("PUT", "/api/screens/hub/layout", layout)).status, 200);
  const now = await f.hub();
  assert.deepEqual([now.tiles, now.bar.side, now.space], [[tile], "left", { edge: 1, gap: 20 }]);
  for (const wrong of [{ tiles: [{ ...tile, x: 17 }] }, { grid: 7 }, { screen: { w: 1, h: 1 } }, { space: { edge: 99, gap: 0 } }, { space: { edge: 1 } }, { bar: {} }, { tiles: "x" }])
    assert.equal((await f.call("PUT", "/api/screens/hub/layout", { ...layout, ...wrong })).status, 400, JSON.stringify(wrong));
  assert.equal((await f.call("PUT", "/api/screens/hub/layout", { ...layout, tiles: [tile, { ...tile, id: "e", module: "eyes", x: 0 }] })).status, 200);
  assert.deepEqual((await f.hub()).tiles.map((t) => t.id), ["t"], "only what it shows can be on it");

  const { tiles, bar, style, screen, phone } = await f.frame();
  assert.deepEqual({ tiles, bar, style, screen, phone }, { tiles: before.tiles, bar: before.bar, style: before.style, screen: before.screen, phone: before.phone });

  const later = await open(f.db);
  await later.enter("/api/sign-in");
  assert.deepEqual((await later.call("GET", "/api/frame")).body.screens, (await f.frame()).screens, "still there after a restart");
});

test("a link opens that screen and its modules, and nothing else", async () => {
  const f = await home();
  await f.add();
  const address = await f.linkOf();
  assert.match(address, /^http:\/\/localhost\/s\/ff_screen_[A-Za-z0-9]{40}$/);
  const { status, body, cookie } = await f.join(address.split("/s/")[1]);
  assert.deepEqual([status, body], [200, { screen: { id: "hub", name: "Nest Hub" } }]);

  const mine = await f.frame(cookie);
  assert.deepEqual([mine.screen, mine.modules.map((m) => m.id), mine.tiles.map((t) => t.module), mine.phone, mine.screens], [HUB.screen, ["plans"], ["plans"], null, []]);
  assert.ok(!JSON.stringify(mine).includes("eyes"), "it doesn't hear about the others");
  assert.deepEqual([mine.modules[0].link, mine.modules[0].needs], ["", []]);

  const files = Object.fromEntries((await f.frame()).modules.map((m) => [m.id, `/module-files/${m.id}/${m.hash}/views.js`]));
  assert.equal((await f.call("GET", files.plans, undefined, cookie)).status, 200);
  assert.deepEqual((await f.call("GET", "/modules/plans/x", undefined, cookie)).body, { from: "screen", cookie: null });
  assert.equal((await f.call("GET", "/modules/plans/x")).body.from, null);
  const closed = [
    ["GET", files.eyes], ["GET", "/modules/eyes/x"], ["GET", "/modules/plans/../eyes/x"], ["GET", "/modules/ey%65s/x"], ["GET", "/api/phones"], ["GET", "/api/keys"], ["GET", "/api/access"], ["GET", "/api/updates"], ["GET", "/api/connect"],
    ["POST", "/api/screens"], ["PUT", "/api/screens/hub"], ["PUT", "/api/screens/hub/layout"], ["DELETE", "/api/screens/hub"], ["POST", "/api/screens/hub/link"], ["DELETE", "/api/screens/hub/link"],
    ["PUT", "/api/layout"], ["PUT", "/api/theme"], ["POST", "/api/modules"], ["POST", "/api/people"], ["GET", "/api/anything-new"],
  ];
  for (const [method, path] of closed) assert.equal((await f.call(method, path, method === "GET" ? undefined : {}, cookie)).status, 403, `${method} ${path}`);
  assert.equal((await f.call("GET", "/api/me", undefined, cookie)).body.person, null, "it isn't signed in");
  assert.ok(!JSON.stringify((await f.frame()).screens).includes("hash"), "the hash never leaves");
  assert.ok(!JSON.stringify((await f.db.query("SELECT * FROM screens")).rows).includes(address.split("/s/")[1]));
});

test("its link stops when it's replaced, taken away, or the screen is removed, and it follows what's ticked", async () => {
  const f = await home();
  await f.add();
  const key = async () => (await f.linkOf()).split("/s/")[1];
  const in_ = async (cookie: string) => (await f.call("GET", "/api/frame", undefined, cookie)).status;
  const one = (await f.join(await key())).cookie;
  assert.equal(await in_(one), 200);
  const two = (await f.join(await key())).cookie;
  assert.deepEqual([await in_(one), await in_(two)], [401, 200]);

  assert.equal((await f.call("PUT", "/api/screens/hub", { name: "Kitchen", pages: ["eyes"] })).status, 200);
  assert.deepEqual([(await f.hub()).name, (await f.frame(two)).modules.map((m) => m.id), (await f.frame(two)).tiles], ["Kitchen", ["eyes"], []]);
  assert.equal((await f.call("GET", "/modules/plans/x", undefined, two)).status, 403);
  await f.call("PUT", "/api/screens/hub", { name: "Kitchen", pages: ["plans"] });
  assert.equal((await f.frame(two)).tiles.length, 1, "a tile is back with its module");

  assert.equal((await f.hub()).linked, true);
  assert.equal((await f.call("DELETE", "/api/screens/hub/link")).status, 200);
  assert.deepEqual([await in_(two), (await f.hub()).linked], [401, false]);
  const three = (await f.join(await key())).cookie;
  assert.equal(await in_(three), 200);
  assert.equal((await f.call("DELETE", "/api/screens/hub")).status, 200);
  assert.equal(await in_(three), 401);
  assert.deepEqual([(await f.frame()).screens, (await f.db.query("SELECT * FROM screens")).rows], [[], []]);
});

test("a browser that's signed in is asked before it becomes a screen", async () => {
  const f = await home();
  await f.add();
  const key = (await f.linkOf()).split("/s/")[1];
  const { cookie } = await f.call("POST", "/api/sign-in", { email: "pat@example.com", password: "x" });
  const asked = await f.join(key, cookie);
  assert.deepEqual([asked.status, asked.body.here.name, asked.body.screen.name, asked.cookie], [409, "Pat", "Nest Hub", ""]);
  assert.equal((await f.join(key, cookie, { instead: true })).status, 200);
  assert.equal((await f.call("GET", "/api/keys", undefined, cookie)).status, 401, "the old session is over");
});

test("a screen with a link hears about its own modules only", async () => {
  const f = await home();
  await f.add();
  const { cookie } = await f.join((await f.linkOf()).split("/s/")[1]);
  const stop = new AbortController();
  const reader = (await f.app.request("/api/live", { headers: { cookie }, signal: stop.signal })).body!.getReader(), words = new TextDecoder();
  let heard = words.decode((await reader.read()).value);
  await f.call("GET", "/modules/eyes/tell");
  await f.call("GET", "/modules/plans/tell");
  while (!heard.includes("plans")) heard += words.decode((await reader.read()).value);
  assert.ok(!heard.includes("eyes"), heard);
  await reader.cancel();
  stop.abort();
});

test("its tiles get a size that exists after an update, and a new module doesn't show up by itself", async () => {
  const f = await home();
  await f.add();
  publish("plans", SAYS, { version: "2", views: [{ id: "v", sizes: ["5x5", "full"] }] });
  assert.equal((await f.call("POST", "/api/modules/plans/update")).status, 200);
  publish("extra", null, { views });
  await f.call("POST", "/api/modules", { link: link("extra") });
  const hub = await f.hub();
  assert.deepEqual([hub.tiles.map((t) => `${t.module} ${t.size}`), hub.pages], [["plans 5x5"], ["plans"]]);
});

test("only the screensaver that's on, and only from what it can open, comes with a link", async () => {
  const f = await home();
  publish("sky", null, { views: [{ id: "s", sizes: ["screensaver"] }] });
  await f.call("POST", "/api/modules", { link: link("sky") });
  assert.equal((await f.call("PUT", "/api/screensaver", { chosen: "sky", after: 5, settings: {} })).status, 200);
  await f.add();
  const { cookie } = await f.join((await f.linkOf()).split("/s/")[1]);
  assert.deepEqual((await f.frame(cookie)).screensaver, { chosen: null, after: 0, settings: {} });
  await f.call("PUT", "/api/screens/hub", { name: "Hub", pages: ["plans", "sky"] });
  assert.deepEqual([(await f.frame(cookie)).screensaver.chosen, (await f.frame(cookie)).screensaver.after], ["sky", 5]);
});

test("what's wrong about a screen is said, and there's an end to how many", async () => {
  const f = await home();
  for (const want of [{ name: " " }, { name: "x".repeat(41) }, { id: "" }, { id: "Nest Hub" }, { id: "../x" }, { id: 5 }, { id: undefined }, { screen: { w: 5, h: 5 } }, { screen: undefined }, { pages: "plans" }, { pages: [5] }])
    assert.equal((await f.add(want)).status, 400, JSON.stringify(want));
  for (const id of ["m", "wall"]) assert.equal((await f.add({ id })).status, 409, id);
  assert.equal((await f.add()).status, 200);
  assert.equal((await f.add()).status, 409, "an address is only used once");
  for (const [method, path] of [["PUT", ""], ["PUT", "/layout"], ["DELETE", ""], ["POST", "/link"], ["DELETE", "/link"]]) assert.equal((await f.call(method, `/api/screens/nope${path}`, { name: "a", pages: [] })).status, 404, method + path);
  for (let i = 1; i < 30; i++) assert.equal((await f.add({ id: `s${i}`, pages: [] })).status, 200);
  assert.equal((await f.add({ id: "one-more" })).status, 409);
});

test("modules can be set up on one with a link only once that's switched on, and Settings stays closed", async () => {
  const f = await home();
  await f.add();
  const { cookie } = await f.join((await f.linkOf()).split("/s/")[1]);
  const from = async (as: string) => (await f.call("GET", "/modules/plans/x", undefined, as)).body.from;
  assert.deepEqual([await from(cookie), (await f.frame(cookie)).maySetUp, (await f.frame()).maySetUp], ["screen", false, true]);
  const change = (want: object) => f.call("PUT", "/api/screens/hub", { name: "Hub", pages: ["plans"], ...want });
  assert.equal((await change({ setup: "yes" })).status, 400);
  assert.equal((await change({ setup: true })).status, 200);
  assert.deepEqual([await from(cookie), (await f.frame(cookie)).maySetUp], [null, true]);
  for (const [method, path] of [["GET", "/api/keys"], ["PUT", "/api/screens/hub"], ["POST", "/api/modules"], ["GET", "/modules/eyes/x"], ["POST", "/api/modules/plans/helpers/x"]]) assert.equal((await f.call(method, path, method === "GET" ? undefined : {}, cookie)).status, 403, path);
  await change({});
  assert.equal(await from(cookie), null, "changing something else leaves it on");
  const later = await open(f.db);
  assert.equal((await later.call("GET", "/modules/plans/x", undefined, cookie)).body.from, null);
  await change({ setup: false });
  assert.equal(await from(cookie), "screen");

  const maya = await f.call("POST", "/api/people", { name: "Maya", color: "#5b5fc7" }).then(async () => (await f.frame()).people.find((p) => p.name === "Maya")!.id);
  const phone = { name: "Maya's phone", person: maya, pages: ["plans"] };
  const made = (await f.call("POST", "/api/phones", phone)).body;
  const hers = (await f.join(made.link.split("/p/")[1])).cookie;
  assert.equal(await from(hers), "phone");
  assert.equal((await f.call("PUT", `/api/phones/${made.id}`, { ...phone, setup: true })).status, 200);
  assert.deepEqual([await from(hers), (await f.frame(hers)).maySetUp], [null, true]);
});
