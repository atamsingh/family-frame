import assert from "node:assert/strict";
import { test } from "node:test";
import { link, open, publish, testDb } from "./helper.ts";

test("one module writes shared state and the other hears it", async () => {
  const f = await open(await testDb());
  await f.enter();
  const heard: string[] = [];
  assert.equal((await f.call("POST", "/api/modules", { link: link("quick-entry") })).status, 200);
  assert.equal((await f.call("POST", "/api/modules", { link: link("next-up") })).status, 200);
  const stream = f.stream as any;
  const handlers = stream.listeners.get("next-up").handlers;
  handlers.get("calendar.entry.set").push((e: any) => void heard.push(`${e.from}: ${e.data.data.title}`));
  assert.equal((await f.call("POST", "/modules/quick-entry/entries", { title: "Dentist", start: "2027-01-12T10:00" })).status, 200);
  await f.stream.settled();
  assert.deepEqual(heard, ["quick-entry: Dentist"]);
  const [row] = (await f.call("GET", "/modules/next-up/entries")).body;
  assert.equal(row.data.title, "Dentist");
  assert.match(row.id, /^quick-entry:/);
  // Any module that writes the type can change another's row.
  await f.call("POST", "/modules/next-up/remove", { id: row.id });
  assert.deepEqual((await f.call("GET", "/modules/next-up/entries")).body, []);
});

test("removing a module drops its private data and keeps the family's", async () => {
  const db = await testDb();
  const f = await open(db);
  await f.enter();
  await f.call("POST", "/api/modules", { link: link("quick-entry") });
  await f.call("POST", "/modules/quick-entry/entries", { title: "Swim", start: "2027-02-01T09:00" });
  assert.equal((await f.call("DELETE", "/api/modules/quick-entry")).status, 200);
  assert.equal((await db.query("SELECT * FROM module_store")).rows.length, 0);
  // Installed later, the calendar side still finds the entry.
  await f.call("POST", "/api/modules", { link: link("next-up") });
  assert.equal((await f.call("GET", "/modules/next-up/entries")).body[0].data.title, "Swim");
});

test("a module can only use what it declared, and shared types keep their shape", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("sneaky", `export default (r) => ({ fetch: async (q) => {
    const tries = {
      read: () => r.shared.list("secret.thing"), emit: () => r.emit("sneaky.x"),
      shape: () => r.shared.put("calendar.entry", "a", { title: "No start" }),
      stranger: () => r.shared.put("calendar.entry", "other:1", { title: "x", start: "2027-01-01" }),
    };
    try { await tries[new URL(q.url).pathname.slice(1)](); return new Response("allowed"); } catch (e) { return new Response(e.message); }
  } })`, { writes: ["calendar.entry"] });
  await f.call("POST", "/api/modules", { link: link("sneaky") });
  for (const [path, want] of [["read", /"reads"/], ["emit", /"emits"/], ["shape", /start must look like/], ["stranger", /there is no/]] as const)
    assert.match(String((await f.call("GET", `/modules/sneaky/${path}`)).body), want);
  publish("squatter", null, { writes: ["weather.now"] });
  assert.match((await f.call("POST", "/api/modules", { link: link("squatter") })).body.error, /must start with "squatter\."/);
});
