import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { setupView } from "../src/layout.ts";
import { files, link, open, publish, testDb } from "./helper.ts";

test("an installed module stays at its version when the link changes, also after a restart with the link gone", async () => {
  const db = await testDb();
  publish("pinned", `export default () => ({ fetch: () => new Response("one") })`);
  let f = await open(db);
  await f.enter();
  await f.call("POST", "/api/modules", { link: link("pinned") });
  publish("pinned", `export default () => ({ fetch: () => new Response("two") })`, { version: "2" });
  assert.equal((await f.call("POST", "/api/modules", { link: link("pinned") })).status, 409);
  await f.modules.stopAll();
  for (const k of files.keys()) if (k.startsWith("/pinned/")) files.delete(k);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.equal((await f.call("GET", "/modules/pinned/")).body, "one");
  assert.equal((await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "pinned").version, "1");
});

test("a broken module doesn't take the others down", async () => {
  const db = await testDb();
  publish("broken", `export default () => { throw new Error("no good") }`);
  publish("grumpy", `export default () => ({ fetch() { throw new Error("not today") } })`);
  const f = await open(db);
  await f.enter();
  for (const id of ["broken", "grumpy", "next-up"]) assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200, id);
  const errors = Object.fromEntries((await f.call("GET", "/api/frame")).body.modules.map((m: any) => [m.id, m.error]));
  assert.deepEqual(errors, { clock: null, broken: "no good", grumpy: null, "next-up": null });
  assert.equal((await f.call("GET", "/modules/grumpy/")).status, 502);
  assert.equal((await f.call("GET", "/modules/next-up/entries")).status, 200);
});

test("server code and the session cookie stay on the server's side", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("peek", `export default () => ({ fetch: (q) => Response.json({ cookie: q.headers.get("cookie"), path: new URL(q.url).pathname }) })`);
  await f.call("POST", "/api/modules", { link: link("peek") });
  const { hash } = (await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "peek");
  assert.equal((await f.call("GET", `/module-files/peek/${hash}/views.js`)).status, 200);
  assert.equal((await f.call("GET", `/module-files/peek/${hash}/server.js`)).status, 404);
  assert.deepEqual((await f.call("GET", "/modules/peek/a/b")).body, { cookie: null, path: "/a/b" });
});

test("bad links say what's wrong", async () => {
  const f = await open(await testDb());
  await f.enter();
  const tryLink = async (l: string) => (await f.call("POST", "/api/modules", { link: l })).body.error;
  assert.match(await tryLink("hello"), /full link/);
  assert.match(await tryLink("file:///etc/passwd"), /full link/);
  assert.match(await tryLink(link("nothing-here")), /no module\.json/);
  assert.match(await tryLink("http://127.0.0.1:9/x"), /Couldn't reach/);
});

test("a new frame starts with the clock, which can be removed for good and added back", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const now = async () => {
    const { modules, available } = (await f.call("GET", "/api/frame")).body;
    return { on: modules.map((m: any) => m.id), available };
  };
  assert.deepEqual(await now(), { on: ["clock"], available: [] });
  await f.call("DELETE", "/api/modules/clock");
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await now(), { on: [], available: [{ name: "Clock", link: "builtin:clock" }] });
  assert.equal((await f.call("POST", "/api/modules", { link: "builtin:clock" })).status, 200);
  assert.deepEqual((await now()).on, ["clock"]);
  assert.equal((await f.call("POST", "/api/modules", { link: "builtin:../src" })).status, 400);
  // Every module on the default list has its folder, and nothing is left off the list.
  const folders = readdirSync(new URL("../modules/", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual(JSON.parse(readFileSync(new URL("../modules/defaults.json", import.meta.url), "utf8")).sort(), folders.sort());
});

test("installs from a GitHub repo, pinned to the commit behind its newest tag", async () => {
  const f = await open(await testDb());
  await f.enter();
  const sha = "c".repeat(40);
  const real = globalThis.fetch;
  const answers: Record<string, string> = {
    "https://github.com/pat/hello.git/info/refs?service=git-upload-pack": `001e# service=git-upload-pack\n0000${`003e${sha} refs/tags/v1.2.0\n`}0000`,
    [`https://raw.githubusercontent.com/pat/hello/${sha}/module.json`]: JSON.stringify({ id: "hello", name: "Hello", description: "Says hello.", version: "1.2.0", contract: 1, views: [{ id: "a", sizes: ["2x2"] }] }),
    [`https://raw.githubusercontent.com/pat/hello/${sha}/views.js`]: "export function mount() {}",
  };
  globalThis.fetch = (async (url: string | URL) => new Response(answers[String(url)] ?? "", { status: answers[String(url)] ? 200 : 404 })) as typeof fetch;
  try {
    assert.equal((await f.call("POST", "/api/modules", { link: "pat/hello" })).status, 200);
    assert.match((await f.call("POST", "/api/modules", { link: "pat/secret" })).body.error, /no public repo at pat\/secret\. Private/);
  } finally {
    globalThis.fetch = real;
  }
  const { link, tag, commit, description } = (await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "hello");
  assert.deepEqual({ link, tag, commit, description }, { link: "pat/hello", tag: "v1.2.0", commit: sha, description: "Says hello." });
});

test("a module can have one setup screen, which isn't a tile", async () => {
  const f = await open(await testDb());
  await f.enter();
  publish("planner", null, { views: [{ id: "set", sizes: ["setup"] }, { id: "tile", sizes: ["4x4"] }] });
  publish("only-setup", null, { views: [{ id: "set", sizes: ["setup"] }] });
  const add = (id: string) => f.call("POST", "/api/modules", { link: link(id) });
  for (const id of ["planner", "only-setup"]) assert.equal((await add(id)).status, 200);
  const now = (await f.call("GET", "/api/frame")).body;
  const [planner, clock] = ["planner", "clock"].map((id) => now.modules.find((m: any) => m.id === id));
  assert.equal(setupView(planner)?.id, "set");
  assert.equal(setupView(clock), undefined);
  assert.deepEqual(now.tiles.filter((t: any) => t.module !== "clock").map((t: any) => [t.module, t.view]), [["planner", "tile"]]);
  publish("two-setups", null, { views: [{ id: "a", sizes: ["setup"] }, { id: "b", sizes: ["setup"] }] });
  assert.match((await add("two-setups")).body.error, /only one view can be "setup"/);
});
