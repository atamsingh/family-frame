import assert from "node:assert/strict";
import { test } from "node:test";
import type { FrameState, SettingDef } from "../src/contract.ts";
import { parseManifest } from "../src/server/modules.ts";
import { fillSettings, keepSettings, settingsOf } from "../src/settings.ts";
import { link, open, publish, testDb } from "./helper.ts";

const manifest = (settings: unknown) => parseManifest(JSON.stringify({ id: "m", name: "M", version: "1", contract: 1, views: [{ id: "a", sizes: ["2x2"] }, { id: "b", sizes: ["2x2"] }], settings }));
const list = [
  { id: "zone", label: "Zone", type: "timezone" },
  { id: "name", label: "Name", type: "text", default: "Home" },
  { id: "big", label: "Big", type: "switch", views: ["a"] },
  { id: "style", label: "Style", type: "choice", options: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] },
];

test("a view gets every setting it has, with defaults for what nobody set", () => {
  const m = manifest(list);
  assert.deepEqual(fillSettings(settingsOf(m, "a"), {}), { zone: "", name: "Home", big: false, style: "x" });
  assert.deepEqual(fillSettings(settingsOf(m, "b"), { zone: "Asia/Kolkata", name: "", big: true }), { zone: "Asia/Kolkata", name: "", style: "x" });
});

test("only values that fit and differ from the default are kept", () => {
  const defs = settingsOf(manifest(list), "a");
  assert.deepEqual(keepSettings(defs, { zone: "Asia/Kolkata", name: "Home", big: true, style: "y" }), { zone: "Asia/Kolkata", big: true, style: "y" });
  assert.deepEqual(keepSettings(defs, { zone: "Mars/Olympus", name: 7, big: "yes", style: "z", other: 1 }), {});
  assert.deepEqual(keepSettings(defs, { name: "x".repeat(201) }), {});
  for (const junk of [null, undefined, "text", [1]]) assert.deepEqual(keepSettings(defs, junk), {});
  const odd: SettingDef[] = [{ id: "constructor", label: "C", type: "text", default: "" }];
  assert.deepEqual(fillSettings(odd, {}), { constructor: "" });
});

test("a manifest with settings that don't add up says what's wrong", () => {
  const bad: [unknown, RegExp][] = [
    ["all", /must be a list/],
    [[{ label: "A", type: "text" }], /needs an id/],
    [[{ id: "a", label: "A", type: "text" }, { id: "a", label: "B", type: "text" }], /two settings have the id "a"/],
    [[{ id: "a", type: "text" }], /needs a label/],
    [[{ id: "a", label: "A", type: "colour" }], /type "colour", which this frame doesn't know/],
    [[{ id: "a", label: "A", type: "choice" }], /needs options/],
    [[{ id: "a", label: "A", type: "choice", options: [{ value: "x", label: "X" }], default: "y" }], /default that doesn't fit/],
    [[{ id: "a", label: "A", type: "timezone", default: "Mars/Olympus" }], /default that doesn't fit/],
    [[{ id: "a", label: "A", type: "lookup" }], /needs "from"/],
    [[{ id: "a", label: "A", type: "lookup", from: "../../api/frame" }], /needs "from"/],
    [[{ id: "a", label: "A", type: "text", views: ["zzz"] }], /view that doesn't exist/],
  ];
  for (const [settings, why] of bad) assert.throws(() => manifest(settings), why);
  assert.deepEqual(manifest(undefined).settings, []);
});

test("two tiles of the same view keep their own settings, also after a restart and a reinstall", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const frameNow = async (): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
  const frame = await frameNow();
  const [clock] = frame.tiles;
  assert.deepEqual(clock.settings, {});
  const tiles = [
    { ...clock, size: "6x4", settings: { hours: "24", name: "" } },
    { ...clock, id: "delhi", size: "6x4", x: 6, settings: { timezone: "Asia/Kolkata", name: "Nani", seconds: false, junk: 1 } },
  ];
  assert.equal((await f.call("PUT", "/api/layout", { ...frame, tiles })).status, 200);
  const kept = [{ hours: "24" }, { timezone: "Asia/Kolkata", name: "Nani" }]; // the digital view has no second hand
  assert.deepEqual((await frameNow()).tiles.map((t) => t.settings), kept);

  f = await open(db);
  await f.enter("/api/sign-in");
  await f.call("DELETE", "/api/modules/clock");
  await f.call("POST", "/api/modules", { link: "builtin:clock" });
  assert.deepEqual((await frameNow()).tiles.map((t) => t.settings), kept);
});

test("walls and modules from before there were settings still work", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  publish("old", null, { views: [{ id: "a", sizes: ["2x2"] }] });
  await f.call("POST", "/api/modules", { link: link("old") });
  await db.query("UPDATE modules SET manifest = manifest - 'settings'");
  const { rows } = await db.query<{ value: any[] }>("SELECT value FROM settings WHERE key = 'tiles'");
  await db.query("UPDATE settings SET value = $1::jsonb WHERE key = 'tiles'", [JSON.stringify(rows[0].value.map(({ settings, ...t }) => t))]);
  f = await open(db);
  await f.enter("/api/sign-in");
  const frame = (await f.call("GET", "/api/frame")).body as FrameState;
  assert.deepEqual([frame.tiles.map((t) => t.settings), frame.modules.map((m) => m.settings)], [[{}, {}], [[], []]]);
  assert.equal((await f.call("PUT", "/api/layout", frame)).status, 200);
});

test("a lookup keeps what was found, and nothing else", () => {
  const defs = manifest([{ id: "place", label: "Place", type: "lookup", from: "places" }]).settings;
  assert.deepEqual(fillSettings(defs, {}), { place: null });
  assert.deepEqual(keepSettings(defs, { place: { value: "1,2", label: "Here", extra: 1 } }), { place: { value: "1,2", label: "Here" } });
  for (const place of [null, "1,2", {}, { value: "1,2" }, { value: "", label: "Here" }, { value: "x".repeat(201), label: "Here" }]) assert.deepEqual(keepSettings(defs, { place }), {});
});

test("a lookup's search reaches the module's own server", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("finder", "export default () => ({ fetch: (r) => Response.json([{ value: '1', label: 'You typed ' + new URL(r.url).searchParams.get('q') }]) })", {
    settings: [{ id: "thing", label: "Thing", type: "lookup", from: "things" }],
  });
  await f.call("POST", "/api/modules", { link: link("finder") });
  assert.deepEqual((await f.call("GET", "/modules/finder/things?q=caf%C3%A9")).body, [{ value: "1", label: "You typed café" }]);
});

test("a lookup for several keeps a list, and an empty one is the default", () => {
  const defs = manifest([{ id: "who", label: "Who", type: "lookup", from: "groups", several: true }]).settings;
  const [a, b] = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
  assert.deepEqual(fillSettings(defs, {}), { who: [] });
  assert.deepEqual(keepSettings(defs, { who: [{ ...a, more: 1 }, b] }), { who: [a, b] });
  for (const bad of [[], null, a, [a, a], [a, { value: "b" }], "a", Array.from({ length: 31 }, (_, i) => ({ value: `${i}`, label: "x" }))]) assert.deepEqual(keepSettings(defs, { who: bad }), {});
  assert.throws(() => manifest([{ id: "who", label: "Who", type: "lookup", from: "groups", several: "yes" }]), /"several" that isn't true or false/);
});
