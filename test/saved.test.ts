import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetRemoved } from "../src/web/saved.ts";

test("what a removed module kept on a screen is thrown away, and nothing else", async () => {
  const names = new Set(["module:learn:videos", "module:gone:videos", "module:gone:more", "something-else"]);
  const store = { keys: async () => [...names], delete: async (n: string) => names.delete(n) } as unknown as CacheStorage;
  await forgetRemoved(["clock", "learn"], store);
  assert.deepEqual([...names], ["module:learn:videos", "something-else"]);
  await forgetRemoved([], undefined);
});
