import assert from "node:assert/strict";
import { test } from "node:test";
import { PERSON_COLORS } from "../src/people.ts";
import { link, open, publish, testDb } from "./helper.ts";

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

test("the family: people are added, changed and removed, and modules hear about it", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  publish("who", `export default (rails) => ({ fetch: async () => Response.json({ people: await rails.people(), zone: await rails.timezone() }) })`);
  await f.call("POST", "/api/modules", { link: link("who") });
  const who = async () => (await f.call("GET", "/modules/who/")).body;
  const family = async () => (await f.call("GET", "/api/frame")).body.people;
  const pat = (await family())[0];
  assert.deepEqual([pat.name, pat.signsIn], ["Pat", true]);

  const sam = (await f.call("POST", "/api/people", { name: " Sam ", color: PERSON_COLORS.Plum })).body;
  assert.equal(sam.ok, true);
  const added = (await family())[1];
  assert.deepEqual([added.name, added.color, added.signsIn], ["Sam", PERSON_COLORS.Plum, false]);
  for (const [bad, status] of [[{ name: "sam", color: PERSON_COLORS.Teal }, 409], [{ name: " ", color: PERSON_COLORS.Teal }, 400], [{ name: "x".repeat(41), color: PERSON_COLORS.Teal }, 400], [{ name: "Kit", color: "red" }, 400]] as const)
    assert.equal((await f.call("POST", "/api/people", bad)).status, status);
  assert.equal((await f.call("PUT", `/api/people/${added.id}`, { name: "Sam", color: PERSON_COLORS.Blue })).status, 200); // their own name is fine
  assert.equal((await f.call("PUT", `/api/people/${added.id}`, { name: "Pat", color: PERSON_COLORS.Blue })).status, 409);
  assert.deepEqual((await who()).people, [{ id: pat.id, name: "Pat", color: pat.color }, { id: added.id, name: "Sam", color: PERSON_COLORS.Blue }]);

  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual((await family()).map((p: any) => [p.name, p.color, p.signsIn]), [["Pat", pat.color, true], ["Sam", PERSON_COLORS.Blue, false]]);
  assert.match((await f.call("DELETE", `/api/people/${pat.id}`)).body.error, /can sign in/);
  assert.equal((await f.call("DELETE", `/api/people/${added.id}`)).status, 200);
  assert.equal((await f.call("DELETE", `/api/people/${added.id}`)).status, 404);
  assert.deepEqual((await who()).people.map((p: any) => p.name), ["Pat"]);
});

test("the family has one time zone, from the first screen until someone chooses", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter(); // signs up without saying where, like a frame from before there was one
  publish("zone", `export default (rails) => ({ fetch: async () => Response.json(await rails.timezone()) })`);
  await f.call("POST", "/api/modules", { link: link("zone") });
  const zone = async () => [(await f.call("GET", "/api/frame")).body.timezone, (await f.call("GET", "/modules/zone/")).body];
  assert.deepEqual(await zone(), [null, "UTC"]);
  const put = async (body: object) => (await f.call("PUT", "/api/timezone", body)).status;
  assert.equal(await put({ timezone: "Asia/Kolkata", first: true }), 200);
  assert.equal(await put({ timezone: "Europe/Paris", first: true }), 200);
  assert.deepEqual(await zone(), ["Asia/Kolkata", "Asia/Kolkata"]);
  for (const bad of ["", "Mars/Olympus", 5, null]) assert.equal(await put({ timezone: bad }), 400);
  await put({ timezone: "America/Halifax" });
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await zone(), ["America/Halifax", "America/Halifax"]);

  const g = await open(await testDb());
  const { cookie } = await g.call("POST", "/api/sign-up", { name: "Pat", email: "p@example.com", password: "x", timezone: "Pacific/Auckland" });
  assert.equal((await g.call("GET", "/api/frame", undefined, cookie)).body.timezone, "Pacific/Auckland");
});

test("white text is easy to read on every person's colour", () => {
  for (const [name, hex] of Object.entries(PERSON_COLORS)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    assert.ok(contrast >= 4.5, `${name} is ${contrast.toFixed(2)}`);
  }
});

test("two frames on one computer don't sign each other out", async () => {
  const f = await open(await testDb());
  const name = async (host: string) => (await f.app.request("/api/sign-in", { method: "POST", headers: { host, "content-type": "application/json" }, body: JSON.stringify({ email: "pat@example.com", password: "x" }) })).headers.get("set-cookie")!.split("=")[0];
  await f.enter();
  assert.deepEqual([await name("localhost:4800"), await name("frame.example.com"), await name("127.0.0.1:4900")], ["family_frame", "family_frame", "family_frame_4900"]);
});
