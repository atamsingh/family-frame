import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetRemoved } from "../src/web/saved.ts";

test("what a removed module kept on a screen is thrown away, and nothing else", async () => {
  const names = new Set(["module:learn:videos", "module:gone:videos", "module:gone:more", "something-else"]);
  const store = { keys: async () => [...names], delete: async (n: string) => names.delete(n) } as unknown as CacheStorage;
  const kept = new Set(["module:learn:cards", "module:gone:cards", "other"]);
  const databases = { databases: async () => [...kept].map((name) => ({ name, version: 1 })), deleteDatabase: (n: string) => kept.delete(n) } as unknown as IDBFactory;
  await forgetRemoved(["clock", "learn"], store, databases);
  assert.deepEqual([...names], ["module:learn:videos", "something-else"]);
  assert.deepEqual([...kept], ["module:learn:cards", "other"]);
  await forgetRemoved([], undefined, undefined);
});
