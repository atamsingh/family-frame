import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { READY } from "../src/catalog.ts";
import { files, link, open, publish, testDb } from "./helper.ts";

const midnight = JSON.parse(readFileSync(new URL("../themes/midnight/theme.json", import.meta.url), "utf8"));
const theme = (at: string, more: object = {}) => files.set(`/${at}/theme.json`, JSON.stringify({ ...midnight, id: at.split("/").at(-1), name: "Any", ...more }));

test("one address adds a module, a theme or seasons, and says which it was", async () => {
  const f = await open(await testDb());
  assert.equal((await f.call("POST", "/api/add", { link: link("thing") })).status, 401);
  await f.enter();
  const add = async (to: string) => (await f.call("POST", "/api/add", { link: to })).body;
  const frame = async () => (await f.call("GET", "/api/frame")).body;
  publish("thing", null);
  theme("paper");
  theme("year/snow");
  files.set("/year/seasons.json", JSON.stringify({ name: "Year", version: "1.0.0", contract: 1, days: [{ id: "snow", name: "Snow", when: "12-01 to 02-28", theme: "snow" }] }));

  assert.deepEqual(await add(link("thing")), { kind: "module", id: "thing" });
  assert.deepEqual(await add(link("paper")), { kind: "theme", id: "paper" });
  assert.deepEqual(await add(` ${link("year")} `), { kind: "seasons", id: null });
  const now = await frame();
  assert.ok(now.tiles.some((t: any) => t.module === "thing"), "a new module goes on the wall");
  assert.notEqual(now.theme, "paper", "a new theme is only added, and people choose it");
  assert.equal(now.seasons.name, "Year");

  // What came with the frame and was removed comes back the same way.
  await f.call("DELETE", "/api/modules/clock");
  await f.call("DELETE", "/api/themes/blocks");
  assert.deepEqual(await add("builtin:clock"), { kind: "module", id: "clock" });
  assert.deepEqual(await add("builtin:blocks"), { kind: "theme", id: "blocks" });

  assert.equal((await f.call("POST", "/api/add", { link: link("nowhere") })).status, 404);
  for (const bad of ["", 5, "not a link"]) assert.equal((await f.call("POST", "/api/add", { link: bad })).status, 400);
});

test("a theme says when there's a newer one, and adding it again gets that", async () => {
  const f = await open(await testDb());
  await f.enter();
  const updates = async () => (await f.call("GET", "/api/updates")).body;
  theme("ink", { version: "1.0.0" });
  await f.call("POST", "/api/add", { link: link("ink") });
  assert.deepEqual(await updates(), {});
  theme("ink", { version: "1.1.0" });
  assert.deepEqual(await updates(), { "theme:ink": { version: "1.1.0" } });
  await f.call("POST", "/api/themes", { link: link("ink") });
  assert.deepEqual(await updates(), {});
  // One that's gone, or is another theme now, isn't something newer.
  theme("ink", { id: "other", version: "2.0.0" });
  assert.deepEqual(await updates(), {});
  files.delete("/ink/theme.json");
  assert.deepEqual(await updates(), {});
});

test("the ready-made list has every one once, with a short line about it", () => {
  assert.equal(new Set(READY.map((r) => r.link)).size, READY.length);
  assert.equal(new Set(READY.map((r) => `${r.kind} ${r.id}`)).size, READY.length);
  for (const r of READY) {
    assert.match(r.link, /^[\w-]+\/[\w-]+$/);
    assert.ok(r.name && r.about && r.about.length <= 70, r.name);
    assert.equal(!r.id, r.kind === "seasons");
  }
});
