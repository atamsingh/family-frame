// Checks the server half without a frame. Run it with: node --test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import start from "./server.js";

/** A copy like the database gives: the same, with the fields in another order. */
const copy = (value) => JSON.parse(JSON.stringify(value) ?? "null", (_, v) =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v);

/** The parts of `rails` this module uses. Start a second time with the same `kept` to see what a restart does. */
async function open(kept = new Map()) {
  let refreshed = 0;
  const server = await start({
    store: {
      get: async (key) => (kept.has(key) ? copy(kept.get(key)) : undefined),
      put: async (key, value) => void kept.set(key, copy(value)),
      list: async () => [...kept].map(([key, value]) => ({ key, value: copy(value) })),
      delete: async (key) => void kept.delete(key),
    },
    people: async () => [{ id: "a", name: "Sam", color: "#b4552d" }],
    timezone: async () => "UTC",
    refresh: () => refreshed++,
  });
  /** What the view's frame.call does. */
  const call = async (path, body) => {
    const r = await server.fetch(new Request(`http://frame/${path}`, body && { method: "POST", body: JSON.stringify(body) }));
    return { status: r.status, ...(await r.json()) };
  };
  return { call, kept, actions: server.actions, refreshed: () => refreshed };
}

test("counts, tells every screen, and still knows after a restart", async () => {
  const m = await open();
  assert.equal((await m.call("count")).count, 0);
  assert.equal((await m.call("add", { by: 2 })).count, 2);
  assert.equal(m.refreshed(), 1);
  assert.equal((await (await open(m.kept)).call("count")).count, 2);
});

test("does every action that's in module.json, or it won't start", async () => {
  const { actions } = JSON.parse(readFileSync(new URL("./module.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys((await open()).actions).sort(), actions.map((a) => a.id).sort());
});

test("an assistant adds to the same number", async () => {
  const m = await open();
  assert.deepEqual(await m.actions.add({ by: 3 }), { count: 3 });
  assert.deepEqual([m.actions.count(), (await m.call("count")).count, m.refreshed()], [{ count: 3 }, 3, 1]);
});

test("says what's wrong", async () => {
  const { status, error } = await (await open()).call("add", { by: "lots" });
  assert.deepEqual([status, error], [400, "Add a whole number."]);
});
