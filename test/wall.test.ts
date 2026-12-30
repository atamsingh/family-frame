import assert from "node:assert/strict";
import { test } from "node:test";
import type { FrameState, Tile } from "../src/contract.ts";
import { link, open, publish, testDb } from "./helper.ts";

const frameOf = async (f: Awaited<ReturnType<typeof open>>): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
const where = (tiles: Tile[]) => tiles.map((t) => `${t.module}/${t.view} ${t.size} ${t.x},${t.y}`);

test("installing puts a module on the wall, and one that's reinstalled goes back where it was", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  await f.call("POST", "/api/modules", { link: link("next-up") });
  let frame = await frameOf(f);
  assert.deepEqual(where(frame.tiles), ["clock/digital 12x5 0,0", "next-up/a 12x6 0,5"]);

  const moved = frame.tiles.map((t) => (t.module === "clock" ? { ...t, size: "6x4", x: 6, y: 14 } : t));
  assert.equal((await f.call("PUT", "/api/layout", { ...frame, tiles: moved })).status, 200);
  await f.call("DELETE", "/api/modules/clock");
  f = await open(db);
  await f.enter("/api/sign-in");
  await f.call("POST", "/api/modules", { link: "builtin:clock" });
  assert.deepEqual(where((await frameOf(f)).tiles), ["clock/digital 6x4 6,14", "next-up/a 12x6 0,5"]);
});

test("updating a module never puts back a tile that was taken off", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("shown", null);
  await f.call("POST", "/api/modules", { link: link("shown") });
  const frame = await frameOf(f);
  assert.equal(frame.tiles.filter((t) => t.module === "shown").length, 1);
  await f.call("PUT", "/api/layout", { ...frame, tiles: frame.tiles.filter((t) => t.module !== "shown") });
  publish("shown", null, { version: "2" });
  for (const how of ["update", "undo"]) assert.equal((await f.call("POST", `/api/modules/shown/${how}`)).status, 200);
  assert.equal((await f.call("PUT", "/api/modules/shown/source", { link: link("shown") })).status, 200);
  assert.deepEqual((await frameOf(f)).tiles.filter((t) => t.module === "shown"), []);
});

test("each tile can have its own size of letters", async () => {
  const f = await open(await testDb());
  await f.enter();
  const frame = await frameOf(f), [clock] = frame.tiles;
  const put = async (text: unknown) => (await f.call("PUT", "/api/layout", { ...frame, tiles: [{ ...clock, text }] })).status;
  assert.equal(await put(80), 200);
  assert.equal((await frameOf(f)).tiles[0].text, 80);
  for (const text of [50, 170, 85, "80", null, {}]) assert.equal(await put(text), 400, String(text));
  assert.equal((await frameOf(f)).tiles[0].text, 80);
  assert.equal(await put(100), 200);
  assert.ok(!("text" in (await frameOf(f)).tiles[0]), "normal is as if it was never changed");
});

test("the icon bar can be moved, and icons hidden and put in order", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const frame = await frameOf(f);
  assert.deepEqual(frame.bar, { side: "bottom", order: [], hidden: [] });
  const [clock] = frame.tiles;
  const at = (bar: unknown, size: string, x: number, y: number) => f.call("PUT", "/api/layout", { ...frame, bar, tiles: [{ ...clock, size, x, y }] });
  const left = { side: "left", order: ["gone", "clock", "clock"], hidden: ["clock"] };
  // A column went to the bar, and its row came free.
  assert.match((await at(left, "12x5", 0, 0)).body.error, /off the wall/);
  assert.equal((await at(left, "6x4", 5, 17)).status, 200);
  for (const bar of [null, "left", { ...left, side: "middle" }, { ...left, order: [5] }, { side: "top" }]) assert.equal((await at(bar, "6x4", 0, 0)).status, 400);
  // A page that's still open from before doesn't know about the bar.
  assert.equal((await at(undefined, "6x4", 0, 0)).status, 200);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual((await frameOf(f)).bar, { ...left, order: ["gone", "clock"] });
});

test("the layout and theme are remembered, and one that doesn't add up is refused whole", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const { tiles } = await frameOf(f);
  const [clock] = tiles;
  const good = { grid: 24, screen: { w: 1920, h: 1080 }, tiles: [{ ...clock, x: 20, y: 3 }, { ...clock, id: "second", view: "face", size: "4x4", x: 0, y: 0 }, { ...clock, id: "kept", x: null, y: null }] };
  assert.equal((await f.call("PUT", "/api/layout", good)).status, 200);
  assert.equal((await f.call("PUT", "/api/theme", { theme: "chalkboard" })).status, 200);
  const bad: [string, object][] = [
    ["overlap", { ...good, tiles: [clock, { ...clock, id: "b" }] }],
    ["off the wall", { ...good, tiles: [{ ...clock, x: 40, y: 0 }] }],
    ["half placed", { ...good, tiles: [{ ...clock, y: null }] }],
    ["size it doesn't have", { ...good, tiles: [{ ...clock, size: "1x1" }] }],
    ["same id twice", { ...good, tiles: [clock, { ...clock, x: 20 }] }],
    ["grid", { ...good, grid: 13 }],
    ["screen", { ...good, screen: { w: 5, h: 5 } }],
    ["not a list", { ...good, tiles: "all" }],
  ];
  for (const [why, layout] of bad) assert.equal((await f.call("PUT", "/api/layout", layout)).status, 400, why);
  assert.equal((await f.call("PUT", "/api/theme", { theme: "nope" })).status, 400);

  f = await open(db);
  await f.enter("/api/sign-in");
  const { grid, screen, theme, tiles: now } = await frameOf(f);
  assert.deepEqual({ grid, screen, theme, tiles: now }, { ...good, theme: "chalkboard" });
});

test("a module with no room, or only a full page, installs without disturbing the wall", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("huge", null, { views: [{ id: "a", sizes: ["12x20"] }] });
  publish("paper", null, { views: [{ id: "a", sizes: ["full"] }] });
  for (const id of ["huge", "paper"]) assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  assert.deepEqual(where((await frameOf(f)).tiles), ["clock/digital 12x5 0,0"]);
});

test("the wall takes the shape of the screen it was set up on", async () => {
  const f = await open(await testDb());
  const cookie = (await f.call("POST", "/api/sign-up", { name: "Pat", email: "pat@example.com", password: "x", screen: { w: 1440, h: 900 } })).cookie;
  assert.deepEqual((await f.call("GET", "/api/frame", undefined, cookie)).body.screen, { w: 1440, h: 900 });
});

test("a frame from before the builder keeps its modules on the wall, and its grid and theme", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  await f.call("POST", "/api/modules", { link: link("next-up") });
  await db.query("DELETE FROM settings WHERE key IN ('tiles', 'screen')");
  await db.query("INSERT INTO settings (key, value) VALUES ('grid', '24'), ('theme', '\"notebook\"') ON CONFLICT (key) DO UPDATE SET value = excluded.value");
  f = await open(db);
  await f.enter("/api/sign-in");
  const { grid, theme, tiles } = await frameOf(f);
  assert.deepEqual([grid, theme, where(tiles)], [24, "notebook", ["clock/digital 12x5 0,0", "next-up/a 12x6 12,0"]]);
});

test("a tile can have any size its view allows, also after an update that allows less", async () => {
  const f = await open(await testDb());
  await f.enter();
  const views = (more: object) => ({ views: [{ id: "a", sizes: ["6x4", "4x4"], ...more }] });
  const add = async () => (await f.call("POST", "/api/modules", { link: link("rubber") })).body;
  for (const [more, says] of [[{ min: "2x2" }, /go together/], [{ min: "4x4", max: "3x9" }, /go together/], [{ min: "big", max: "12x8" }, /go together/], [{ min: "5x2", max: "12x8" }, /"4x4" isn't between/], [{ sizes: ["full"], min: "2x2", max: "4x4" }, /no size for a tile/]] as const) {
    publish("rubber", null, views(more));
    assert.match((await add()).error, says);
  }
  publish("rubber", null, views({ min: "2x2", max: "12x8" }));
  assert.deepEqual(await add(), { id: "rubber" });
  const now = async (): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
  const put = async (size: string) => (await f.call("PUT", "/api/layout", { ...(await now()), tiles: [{ id: "r", module: "rubber", view: "a", size, x: 0, y: 0, settings: {} }] })).status;
  assert.deepEqual([await put("7x5"), await put("12x9"), await put("1x2")], [200, 400, 400]);
  const after = async (more: object) => {
    publish("rubber", null, { ...views(more), version: String(Math.random()) });
    assert.equal((await f.call("POST", "/api/modules/rubber/update")).status, 200);
    return (await now()).tiles[0].size;
  };
  assert.equal(await after({ min: "2x2", max: "6x4" }), "6x4");
  assert.equal(await put("5x3"), 200);
  assert.equal(await after({}), "6x4", "the closest of those that are left");
});

test("a phone's home page is saved by itself, checked, and kept right when a module changes", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  publish("shown", null, { views: [{ id: "v", sizes: ["6x4"], min: "2x2", max: "6x8" }] });
  await f.call("POST", "/api/modules", { link: link("shown") });
  const { phone, tiles: wall, bar } = await frameOf(f);
  assert.equal(phone, null);
  const tile = (id: string, size: string, x: number | null, y: number | null, more = {}) => ({ id, module: "shown", view: "v", size, x, y, settings: {}, ...more });
  const put = (tiles: unknown, to: unknown = bar) => f.call("PUT", "/api/phone", { tiles, bar: to });
  assert.equal((await put([tile("a", "6x8", 0, 0), tile("b", "3x3", 0, 40, { text: 80 }), { ...tile("c", "3x3", 3, 40), module: "gone" }], { side: "left", order: ["shown", "shown"], hidden: [] })).status, 200);
  assert.match((await put([tile("a", "6x4", 1, 0)])).body.error, /off the wall/);
  assert.match((await put([tile("a", "6x4", 0, 0), tile("b", "6x4", 0, 3)])).body.error, /overlap/);
  for (const [tiles, to] of [[null], [[tile("a", "6x9", 0, 0)]], [[tile("a", "6x4", 0, 0, { text: 5 })]], [[], null], [[], { side: "bottom" }]]) assert.equal((await put(tiles, to)).status, 400);
  publish("shown", null, { version: "2", views: [{ id: "v", sizes: ["6x4"], min: "2x2", max: "6x5" }] });
  assert.equal((await f.call("POST", "/api/modules/shown/update")).status, 200);
  f = await open(db);
  await f.enter("/api/sign-in");
  const after = await frameOf(f);
  assert.deepEqual(where(after.phone!.tiles), ["shown/v 6x5 0,0", "shown/v 3x3 0,40"]);
  assert.equal(after.phone!.tiles[1].text, 80);
  assert.deepEqual(after.phone!.bar, { side: "bottom", order: ["shown"], hidden: [] });
  assert.deepEqual(after.tiles, wall, "the wall stays as it was");
});
