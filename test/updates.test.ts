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

test("a module can move to another link, and one held at a version says so", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const now = async () => {
    const m = (await f.call("GET", "/api/frame")).body.modules.find((x: any) => x.id === "moves");
    return [m.version, m.link, m.held, m.previous];
  };
  const move = (to: string) => f.call("PUT", "/api/modules/moves/source", { link: to });
  publish("moves", server("one"), { version: "1.0.0" });
  await f.call("POST", "/api/modules", { link: link("moves") });
  await f.call("POST", "/modules/moves/", {});

  // The same files somewhere else: only the link changes, and there's nothing to undo.
  for (const name of ["module.json", "views.js", "server.js"]) files.set(`/elsewhere/${name}`, files.get(`/moves/${name}`)!);
  assert.equal((await move(link("elsewhere"))).status, 200);
  assert.deepEqual(await now(), ["1.0.0", link("elsewhere"), null, null]);

  // A newer one: like an update, and undoing it goes back to the old link too.
  publish("moves", server("two"), { version: "2.0.0" });
  assert.equal((await move(link("moves"))).status, 200);
  assert.deepEqual(await now(), ["2.0.0", link("moves"), null, "1.0.0"]);
  assert.deepEqual((await f.call("GET", "/modules/moves/")).body, { says: "two", kept: "one" });
  await f.call("POST", "/api/modules/moves/undo");
  assert.deepEqual(await now(), ["1.0.0", link("elsewhere"), null, "2.0.0"]);

  // Anything else is refused, and changes nothing.
  assert.match((await move(link("next-up"))).body.error, /different module, "next-up"/);
  assert.equal((await move(link("nowhere"))).status, 404);
  assert.equal((await move(" ")).status, 400);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await now(), ["1.0.0", link("elsewhere"), null, "2.0.0"]);

  // As if it came from GitHub, which tests don't ask.
  for (const [from, held] of [["pat/things/moves@v1.0.0", "pat/things/moves"], ["https://github.com/pat/moves/tree/v1.0.0", "pat/moves"], ["pat/moves", null]]) {
    await db.query("UPDATE modules SET link = $1, tag = 'v1.0.0' WHERE id = 'moves'", [from]);
    f = await open(db);
    await f.enter("/api/sign-in");
    assert.deepEqual((await now()).slice(1, 3), [from, held]);
    if (held) assert.deepEqual((await f.call("GET", "/api/updates")).body, {});
  }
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
