// Checks the server half without a frame. Run it with: node --test
import assert from "node:assert/strict";
import { test } from "node:test";
import start from "./server.js";

/** The parts of `rails` this module uses. Start a second time with the same `kept` to see what a restart does. */
async function open(kept = new Map()) {
  let refreshed = 0;
  const server = await start({
    store: {
      get: async (key) => structuredClone(kept.get(key)),
      put: async (key, value) => void kept.set(key, structuredClone(value)),
      list: async () => [...kept].map(([key, value]) => ({ key, value: structuredClone(value) })),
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
  return { call, kept, refreshed: () => refreshed };
}

test("counts, tells every screen, and still knows after a restart", async () => {
  const m = await open();
  assert.equal((await m.call("count")).count, 0);
  assert.equal((await m.call("add", { by: 2 })).count, 2);
  assert.equal(m.refreshed(), 1);
  assert.equal((await (await open(m.kept)).call("count")).count, 2);
});

test("says what's wrong", async () => {
  const { status, error } = await (await open()).call("add", { by: "lots" });
  assert.deepEqual([status, error], [400, "Add a whole number."]);
});
