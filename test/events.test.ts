import assert from "node:assert/strict";
import { test } from "node:test";
import { link, open, publish, testDb } from "./helper.ts";

test("a stopped module catches up on what it missed, but never past 7 days", async () => {
  const db = await testDb();
  publish("speaker", `export default (r) => ({ fetch: async (q) => { await r.emit("speaker.said", new URL(q.url).searchParams.get("w")); return new Response("ok"); } })`, { emits: ["speaker.said"] });
  publish("hearer", `export default (r) => {
    r.on("speaker.said", async (e) => { await r.store.put("heard", [...((await r.store.get("heard")) ?? []), e.data]); });
    return { fetch: async () => Response.json((await r.store.get("heard")) ?? []) };
  }`, { listens: ["speaker.said"] });
  let f = await open(db);
  await f.enter();
  await f.call("POST", "/api/modules", { link: link("speaker") });
  await f.call("GET", "/modules/speaker/?w=before-install");
  await f.call("POST", "/api/modules", { link: link("hearer") });
  await f.call("GET", "/modules/speaker/?w=live");
  await f.stream.settled();
  await f.modules.stopAll();

  f = await open(db, { off: (id: string) => id === "hearer" });
  await f.enter("/api/sign-in");
  assert.equal((await f.call("GET", "/modules/hearer/")).status, 503);
  await f.call("GET", "/modules/speaker/?w=too-old");
  await db.query("UPDATE events SET at = now() - interval '8 days' WHERE data = '\"too-old\"'");
  for (const w of ["missed-1", "missed-2"]) await f.call("GET", `/modules/speaker/?w=${w}`);
  await f.modules.stopAll();

  f = await open(db);
  await f.enter("/api/sign-in");
  await f.stream.settled();
  assert.deepEqual((await f.call("GET", "/modules/hearer/")).body, ["live", "missed-1", "missed-2"]);
  assert.equal((await db.query("SELECT 1 FROM events WHERE at < now() - interval '7 days'")).rows.length, 0);
});
