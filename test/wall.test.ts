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
