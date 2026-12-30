import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FrameState } from "../src/contract.ts";
import { screensaverOf, screensavers } from "../src/layout.ts";
import { ownPath } from "../src/web/own.ts";
import { files, link, open, publish, testDb } from "./helper.ts";

const NONE = { chosen: null, after: 0, settings: {} };

test("a screensaver is a module: the first is used, others are picked, and none is fine too", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const now = async (): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
  const pick = async (body: unknown) => (await f.call("PUT", "/api/screensaver", body)).status;
  assert.deepEqual((await now()).screensaver, NONE);
  assert.equal(screensaverOf(await now()), null);

  const looks = { id: "look", label: "Look", type: "choice", options: [{ value: "fish", label: "Fish" }, { value: "stars", label: "Stars" }] };
  publish("pond", null, { views: [{ id: "all", sizes: ["screensaver"] }], settings: [looks] });
  publish("sky-show", null, { views: [{ id: "tile", sizes: ["4x4"] }, { id: "night", sizes: ["screensaver"] }] });
  const before = (await now()).tiles;
  for (const id of ["pond", "sky-show"]) assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  assert.equal((await now()).screensaver.chosen, "pond");
  // One that's only a screensaver puts nothing on the wall, or on the bar.
  assert.deepEqual((await now()).tiles.filter((t) => t.module !== "sky-show"), before);

  assert.equal(await pick({ chosen: "pond", after: 10, settings: { look: "stars", other: 1 } }), 200);
  assert.equal(await pick({ chosen: "sky-show", after: 10, settings: {} }), 200);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual((await now()).screensaver, { chosen: "sky-show", after: 10, settings: { pond: { look: "stars" }, "sky-show": {} } });
  assert.equal(screensaverOf(await now())!.view, "night");

  for (const bad of [{ chosen: "clock", after: 0 }, { chosen: "gone", after: 0 }, { after: 0 }, { chosen: "pond", after: 3 }, { chosen: "pond" }]) assert.equal(await pick(bad), 400);
  assert.equal(await pick({ chosen: null, after: 0 }), 200);
  assert.equal(screensaverOf(await now()), null);

  // Taking the chosen one away leaves none, until there's another.
  await pick({ chosen: "pond", after: 5, settings: { look: "stars" } });
  await f.call("DELETE", "/api/modules/pond");
  assert.equal(screensaverOf(await now()), null);
  await f.call("POST", "/api/modules", { link: link("pond") });
  assert.deepEqual((await now()).screensaver, { chosen: "pond", after: 5, settings: { pond: { look: "stars" }, "sky-show": {} } });

  publish("two", null, { views: [{ id: "a", sizes: ["screensaver"] }, { id: "b", sizes: ["screensaver"] }] });
  assert.match((await f.call("POST", "/api/modules", { link: link("two") })).body.error, /only one view can be "screensaver"/);
});

test("a theme can bring a screensaver, which joins the list and leaves the choice alone", async () => {
  const f = await open(await testDb());
  await f.enter();
  const now = async (): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
  const theme = JSON.parse(readFileSync(new URL("../themes/midnight/theme.json", import.meta.url), "utf8"));
  const put = (screensaver: unknown) => files.set("/snowy/theme.json", JSON.stringify({ ...theme, id: "snowy", name: "Snowy", screensaver }));
  const add = async () => (await f.call("POST", "/api/themes", { link: link("snowy") })).body;
  for (const bad of ["https://example.com/a.js", "../a.js", "a.svg", true, ""]) {
    put(bad);
    assert.match((await add()).error, /must be a \.js file next to theme\.json/);
  }
  put("snow.js");
  assert.match((await add()).error, /uses snow\.js, which isn't there/);
  files.set("/snowy/snow.js", "export function mount() {}");
  assert.deepEqual(await add(), { id: "snowy" });

  assert.deepEqual([(await now()).screensaver, screensavers(await now()).map((s) => s.name)], [NONE, ["Snowy"]]);
  assert.equal((await f.call("PUT", "/api/screensaver", { chosen: "theme:snowy", after: 0 })).status, 200);
  const saver = screensaverOf(await now())!;
  // It runs without the theme being worn.
  assert.notEqual((await now()).theme, "snowy");
  assert.equal((await f.call("GET", saver.source.script!)).body, "export function mount() {}");
  assert.equal((await f.call("GET", saver.source.script!, undefined, "")).status, 401);
  assert.equal((await f.call("PUT", "/api/screensaver", { chosen: "theme:sky", after: 0 })).status, 400);
  await f.call("DELETE", "/api/themes/snowy");
  assert.equal(screensaverOf(await now()), null);
});

test("a page that's left open goes back to the wall after the time people choose", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const home = async () => (await f.call("GET", "/api/frame")).body.home;
  const choose = async (after: unknown) => (await f.call("PUT", "/api/home", { after })).status;
  assert.equal(await home(), 2);
  for (const bad of [3, -1, "5", null, undefined]) assert.equal(await choose(bad), 400);
  assert.equal(await choose(5), 200);
  assert.equal((await f.call("PUT", "/api/home", { after: 1 }, "")).status, 401);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.equal(await home(), 5, "also after a restart");

  Object.assign(globalThis, { addEventListener() {} }); // it listens for touches as soon as it's there
  const { isLeft } = await import("../src/web/idle.ts");
  const min = 60_000;
  assert.deepEqual([isLeft(2, false, 2 * min), isLeft(2, false, 2 * min + 1)], [false, true]);
  assert.deepEqual([isLeft(2, true, 9 * min), isLeft(2, true, 11 * min)], [false, true], "Settings, or something half written");
  assert.deepEqual([isLeft(30, true, 11 * min), isLeft(30, true, 31 * min)], [false, true]);
  assert.equal(isLeft(0, false, 999 * min), false);
});

test("a screensaver can ask its own server and nothing else", () => {
  assert.deepEqual(["list", "/list", "a/b?c=1", "a/../b", "//other.site/x"].map((p) => ownPath("pond", p)), ["/modules/pond/list", "/modules/pond/list", "/modules/pond/a/b?c=1", "/modules/pond/b", "/modules/pond/other.site/x"]);
  for (const path of ["../notes/list", "../../api/access", "a/../../../api/frame", "%2e%2e/%2E%2e/api/access", "..\\..\\api\\access", ".\t./../api/access"]) assert.equal(ownPath("pond", path), null, path);
});
