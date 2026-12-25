import assert from "node:assert/strict";
import { test } from "node:test";
import { open, testDb } from "./helper.ts";

test("the first visitor creates the only open account, and everything else needs signing in", async () => {
  const db = await testDb();
  const f = await open(db);
  assert.equal((await f.call("GET", "/api/me")).body.isNew, true);
  for (const path of ["/api/frame", "/api/live", "/modules/x/y", "/module-files/x/y/views.js"]) assert.equal((await f.call("GET", path)).status, 401, path);
  const both = await Promise.all([1, 2].map((n) => f.call("POST", "/api/sign-up", { name: `P${n}`, email: `p${n}@example.com`, password: "x" })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 403]);
  assert.equal((await f.call("POST", "/api/sign-in", { email: "p1@example.com", password: "wrong" })).status, 401);
  const inn = await f.call("POST", "/api/sign-in", { email: "P1@example.com", password: "x" });
  assert.equal((await f.call("GET", "/api/frame", undefined, inn.cookie)).status, 200);
  await f.call("POST", "/api/sign-out", {}, inn.cookie);
  assert.equal((await f.call("GET", "/api/frame", undefined, inn.cookie)).status, 401);
  const saved = (await db.query<{ password: string }>("SELECT password FROM accounts")).rows[0].password;
  assert.match(saved, /^scrypt:/);
});

test("guessing a password stops after ten wrong tries", async () => {
  const f = await open(await testDb());
  await f.enter();
  const guess = (password: string) => f.call("POST", "/api/sign-in", { email: "pat@example.com", password });
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => guess(`wrong ${i}`)));
  assert.deepEqual(all.map((r) => r.status).sort(), [...Array(10).fill(401), 429, 429]);
  assert.equal((await guess("x")).status, 429);
  assert.equal((await f.call("GET", "/api/frame")).status, 200); // whoever is signed in stays signed in
});
