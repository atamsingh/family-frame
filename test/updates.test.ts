import assert from "node:assert/strict";
import { test } from "node:test";
import { files, link, open, publish, testDb } from "./helper.ts";

const server = (says: string) => `export default (rails) => ({
  async fetch(r) {
    if (r.method === "POST") await rails.store.put("kept", "${says}");
    return Response.json({ says: "${says}", kept: (await rails.store.get("kept")) ?? null });
  },
})`;

test("a module that came with the frame is updated when the frame brings a newer one", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const { version } = (await f.call("GET", "/api/frame")).body.modules[0];
  assert.deepEqual((await f.call("GET", "/api/updates")).body, {});
  // As if it was installed with an older frame.
  await db.query("UPDATE modules SET hash = 'older', manifest = jsonb_set(manifest, '{version}', '\"0.9.0\"') WHERE id = 'clock'");
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual((await f.call("GET", "/api/updates")).body, { clock: { version } });
  assert.equal((await f.call("POST", "/api/modules/clock/update")).status, 200);
  const clock = (await f.call("GET", "/api/frame")).body.modules[0];
  assert.deepEqual([clock.version, clock.previous], [version, "0.9.0"]);
});

test("an update waits to be asked for, keeps what was saved, and can be undone", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const views = (...sizes: string[]) => ({ views: [{ id: "a", sizes }] });
  publish("grows", server("one"), { version: "1.0.0", ...views("6x4", "2x2") });
  files.set("/grows/icon.svg", "<svg/>");
  await f.call("POST", "/api/modules", { link: link("grows") });
  await f.call("POST", "/modules/grows/", {});
  const frame = async () => {
    const { modules, tiles } = (await f.call("GET", "/api/frame")).body;
    const m = modules.find((x: any) => x.id === "grows");
    return [m.version, m.previous, m.hasIcon, m.error, tiles.find((t: any) => t.module === "grows").size];
  };
  assert.deepEqual((await f.call("GET", "/api/updates")).body, {});
  assert.equal((await f.call("POST", "/api/modules/grows/update")).status, 409);
  assert.equal((await f.call("POST", "/api/modules/grows/undo")).status, 409);

  // The new one has no 6x4 and no icon.
  publish("grows", server("two"), { version: "2.0.0", ...views("4x4") });
  files.delete("/grows/icon.svg");
  assert.deepEqual((await f.call("GET", "/api/updates")).body, { grows: { version: "2.0.0" } });
  assert.deepEqual(await frame(), ["1.0.0", null, true, null, "6x4"]);
  assert.equal((await f.call("POST", "/api/modules/grows/update")).status, 200);
  assert.deepEqual(await frame(), ["2.0.0", "1.0.0", false, null, "4x4"]);
  assert.deepEqual((await f.call("GET", "/modules/grows/")).body, { says: "two", kept: "one" });
  assert.deepEqual((await f.call("GET", "/api/updates")).body, {});

  // One that won't start still leaves a way back, also after a restart.
  publish("grows", "export default () => { throw new Error('oops') }", { version: "3.0.0", ...views("4x4") });
  await f.call("POST", "/api/modules/grows/update");
  assert.deepEqual(await frame(), ["3.0.0", "2.0.0", false, "oops", "4x4"]);
  await f.modules.stopAll();
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.equal((await f.call("POST", "/api/modules/grows/undo")).status, 200);
  assert.deepEqual(await frame(), ["2.0.0", "3.0.0", false, null, "4x4"]);
  assert.deepEqual((await f.call("GET", "/modules/grows/")).body, { says: "two", kept: "one" });

  // A link that now holds something else, or nothing, changes nothing.
  files.set("/grows/module.json", files.get("/next-up/module.json")!);
  assert.deepEqual((await f.call("GET", "/api/updates")).body, {});
  assert.match((await f.call("POST", "/api/modules/grows/update")).body.error, /different module, "next-up"/);
  files.delete("/grows/module.json");
  assert.deepEqual((await f.call("GET", "/api/updates")).body, {});
  assert.deepEqual(await frame(), ["2.0.0", "3.0.0", false, null, "4x4"]);
});
