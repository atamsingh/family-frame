import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { SERVICES } from "../src/ai.ts";
import { link, open, publish, testDb } from "./helper.ts";
import { GOOD_KEY, Uses, asked, pretend } from "./pretend-ai.ts";

const SMALL: Record<string, string> = { anthropic: "claude-small", openai: "gpt-small", gemini: "gemini-small", openrouter: "acme/best" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(40)]);

const LIST = { name: "List", actions: [
  { id: "see", title: "See the list", description: "Everything on it.", kind: "look" },
  { id: "add", title: "Add", description: "Adds.", kind: "change", input: { properties: { items: { type: "array", items: { type: "string" } }, day: { type: "string", format: "date" }, who: { type: "string", format: "person" } }, required: ["items"], additionalProperties: false } },
  { id: "clear", title: "Clear", description: "Removes all.", kind: "remove" },
  { id: "photo", title: "Photo", description: "A photo.", kind: "look", private: true },
] };
const list = `export default () => { let items = []; return { actions: {
  see: () => ({ items }), clear: () => { items = []; },
  add: (input, by) => { items.push(...input.items); return { ...input, by }; },
  photo: () => ({ text: "A photo", pictures: [{ type: "image/png", data: "AAAA" }] }),
} }; }`;

const INBOX = {
  name: "Inbox", uses: true, models: [{ id: "reader", for: "Reads photos", needs: ["pictures", "tools"] }],
  addresses: [{ id: "send", for: "Photos from your phone", takes: ["pictures", "text"], path: "photos", note: "What should happen with it?" }, { id: "data", for: "Data", takes: ["json"] }],
};
/** Keeps the last parcel, and does what its text says. */
const inbox = `export default (rails) => { let last = null; const ai = rails.model("reader"); return {
  async fetch(r) {
    const { pathname } = new URL(r.url);
    try {
      if (pathname === "/last") return Response.json(last);
      if (pathname === "/tools") return Response.json(await rails.tools());
      const { tool, input } = await r.json();
      return Response.json(await (await rails.tools()).find((t) => t.name === tool).run(input) ?? null);
    } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  },
  addresses: {
    async send(parcel) {
      last = parcel;
      if (parcel.text === "say no") throw new Error("Not today.");
      if (parcel.text === "slip") return null.x;
      if (parcel.text === "slow") await new Promise((ok) => setTimeout(ok, 300));
      if (parcel.text !== "work") return parcel.text ? "Read: " + parcel.text : undefined;
      try {
        const { text, did, done } = await ai.work("Do what it says", { system: parcel.from.note || undefined, pictures: parcel.pictures, tools: await rails.tools({ for: parcel.from.person }), rounds: 4 });
        return JSON.stringify({ text, did, done });
      } catch (e) { return JSON.stringify({ failed: e.message, did: e.did }); }
    },
    data: (parcel) => { last = parcel; },
  },
}; }`;

beforeEach(() => {
  asked.length = 0;
  pretend.status = 200;
  pretend.answer = () => "Hello";
});

async function setUp(options: object = {}) {
  const db = await testDb(), f = await open(db, { secret: "a long and random secret", ...options });
  await f.enter();
  await f.call("POST", "/api/people", { name: "Maya", color: "#5b5fc7" });
  publish("list", list, LIST);
  publish("inbox", inbox, INBOX);
  for (const id of ["list", "inbox"]) assert.equal((await f.call("POST", "/api/modules", { link: link(id) })).status, 200);
  const module = async (id = "inbox") => (await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === id);
  const make = async (want: object = {}, address = "send") => (await f.call("POST", `/api/modules/inbox/addresses/${address}`, { name: "Phone", ...want })).body as { id: string; key: string; address: string };
  const send = async (key: string | null, body: BodyInit, { path = "/photos", type, headers = {}, app = f.app }: { path?: string; type?: string; headers?: Record<string, string>; app?: typeof f.app } = {}) => {
    const r = await app.request(path, { method: "POST", body, headers: { ...(type && { "content-type": type }), ...(key && { authorization: `Bearer ${key}` }), ...headers } });
    return [r.status, await r.text()] as const;
  };
  const last = async () => (await f.call("GET", "/modules/inbox/last")).body;
  return { ...f, db, module, make, send, last };
}

test("something outside can send to one address with its key, and nothing else", async () => {
  const f = await setUp();
  assert.deepEqual((await f.module()).addresses.map((a: any) => [a.at, a.senders]), [["/photos", []], ["/in/inbox/data", []]]);
  const { id, key, address } = await f.make({ note: " My calendar " });
  assert.match(key, /^ff_send_[A-Za-z0-9]{40}$/);
  assert.equal(address, "http://localhost/photos");
  assert.deepEqual(await f.send(key, "Milk", { type: "text/plain" }), [200, "Read: Milk"]);
  const from = { id, name: "Phone", person: (await f.call("GET", "/api/me")).body.person.id, note: "My calendar" };
  assert.deepEqual(await f.last(), { text: "Milk", pictures: [], from });
  // The usual ones keep working.
  for (const path of ["/in/inbox", "/in/inbox/send"]) assert.equal((await f.send(key, "x", { path }))[0], 200, path);

  // A wrong key, another address, one that isn't there and no key at all: the same answer everywhere.
  const no = await f.send(null, "x");
  assert.equal(no[0], 401);
  for (const [k, path] of [["ff_send_nope", "/photos"], [key, "/in/inbox/data"], [key, "/in/list"], [key, "/in/nothing/here"], [key, "/in/inbox/send/more"], [key, "/in/"]] as const) assert.deepEqual(await f.send(k, "x", { path }), no, path);
  const { key: assistant } = (await f.call("POST", "/api/access", { name: "Claude", can: "change" })).body;
  assert.deepEqual(await f.send(assistant, "x"), no);
  // And it opens nothing else.
  assert.equal((await f.send(key, "{}", { path: "/mcp" }))[0], 401);
  for (const path of ["/api/frame", "/modules/inbox/last", "/api/access"]) assert.equal((await f.app.request(path, { headers: { authorization: `Bearer ${key}` } })).status, 401, path);
  assert.equal((await f.app.request("/photos", { headers: { authorization: `Bearer ${key}` } })).status, 404, "only for sending");
  assert.doesNotMatch(JSON.stringify((await f.call("GET", "/api/frame")).body), new RegExp(`${key}|hash":"[0-9a-f]{64}`));

  // It's still there after a restart, and gone once it's removed.
  const again = await open(f.db, { secret: "a long and random secret" });
  assert.equal((await f.send(key, "x", { app: again.app }))[0], 200);
  assert.equal((await f.call("PUT", `/api/modules/inbox/senders/${id}`, { name: "Tablet", note: "", every: 0 })).status, 200);
  await f.send(key, "x");
  assert.deepEqual((await f.last()).from, { ...from, name: "Tablet", note: "" });
  assert.equal((await f.call("DELETE", `/api/modules/list/senders/${id}`)).status, 404, "not through another module");
  assert.equal((await f.call("DELETE", `/api/modules/inbox/senders/${id}`)).status, 200);
  assert.deepEqual(await f.send(key, "x"), no);
  const { key: other } = await f.make();
  await f.call("DELETE", "/api/modules/inbox");
  assert.deepEqual(await f.send(other, "x", { path: "/in/inbox" }), no);
  assert.equal((await f.db.query("SELECT 1 FROM senders")).rows.length, 0);
});

test("pictures, text, forms and JSON are read by what they are, and the rest is refused in plain words", async () => {
  const f = await setUp(), { key } = await f.make(), { key: data } = await f.make({}, "data");
  // Whatever it's said to be.
  for (const type of ["image/png", "application/octet-stream", "text/plain", "application/json", "application/x-www-form-urlencoded"]) {
    assert.deepEqual(await f.send(key, PNG, { type }), [200, "Done."], type);
    assert.deepEqual((await f.last()).pictures, [{ type: "image/png", data: PNG.toString("base64") }]);
  }
  const form = new FormData();
  form.append("a", new File([PNG], "a.png"));
  form.append("b", new File([JPEG], "b"));
  form.append("say", "Hello");
  form.append("file", new File(["there"], "c.txt"));
  assert.deepEqual(await f.send(key, form), [200, "Read: Hello\nthere"]);
  assert.deepEqual((await f.last()).pictures.map((p: any) => p.type), ["image/png", "image/jpeg"]);
  assert.deepEqual(await f.send(data, '{"door":[1]}', { path: "/in/inbox/data", type: "application/json" }), [200, "Done."]);
  assert.deepEqual((await f.last()).json, { door: [1] });

  const many = new FormData();
  for (let i = 0; i < 7; i++) many.append("p", new File([PNG], "p"));
  for (const [body, type, status, says] of [
    [HEIC, "image/heic", 415, /Convert it to JPEG/], [Buffer.from([1, 2, 0xff, 0]), "", 415, /JPEG, PNG or WebP/], ["{}", "application/json", 415, /doesn't take JSON, only pictures and text/], ["  ", "text/plain", 400, /nothing in it/],
    [many, "", 413, /at most 6/], [Buffer.concat([PNG, Buffer.alloc(7.5 * 1024 * 1024)]), "image/png", 413, /Resize Image/], [Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]), "image/png", 413, /over 10 MB/],
    ["say no", "text/plain", 422, /^Not today\.$/], ["slip", "text/plain", 502, /had a problem/], ["x", "multipart/form-data", 400, /couldn't be read/],
  ] as const) {
    const [got, said] = await f.send(key, body as BodyInit, type ? { type } : {});
    assert.equal(got, status, said);
    assert.match(said, says);
  }
  assert.match((await f.send(data, PNG, { path: "/in/inbox/data" }))[1], /doesn't take pictures, only JSON/);
  assert.match((await f.send(data, "{", { path: "/in/inbox/data", type: "application/json" }))[1], /valid JSON/);
});

test("one that sends too often is skipped, and a slow one gets an answer in time", async () => {
  const f = await setUp({ patience: 100 });
  const { key } = await f.make({ every: 60 });
  assert.equal((await f.send(key, "say no"))[0], 422);
  assert.deepEqual(await f.send(key, "one"), [200, "Read: one"], "a failed one doesn't count");
  const [status, said] = await f.send(key, "two");
  assert.equal(status, 200);
  assert.match(said, /^Skipped\. The last one was at \d+:\d\d [AP]M, and the next can come at/);
  assert.equal((await f.last()).text, "one");

  const { key: free } = await f.make();
  assert.deepEqual(await f.send(free, "slow"), [202, "Got it. It's still working on it."]);
  assert.equal((await f.last()).text, "slow");
  const all = await Promise.all(Array.from({ length: 6 }, () => f.send(free, "slow")));
  assert.ok(all.some(([s, t]) => s === 429 && /still busy/.test(t)));
  await new Promise((ok) => setTimeout(ok, 400));
  let out: readonly [number, string] = [0, ""];
  for (let i = 0; i < 61 && out[0] !== 429; i++) out = await f.send(free, "x");
  assert.match(out[1], /more than 60 in an hour/);
});

test("what a module says about its addresses is checked, and the first one keeps a short address", async () => {
  const f = await setUp();
  const tries: [object, RegExp][] = [
    [{ id: "A" }, /needs an id/], [{ id: "a", takes: ["text"] }, /needs "for"/], [{ id: "a", for: "x", takes: [] }, /needs "takes"/], [{ id: "a", for: "x", takes: ["film"] }, /needs "takes"/],
    [{ id: "a", for: "x", takes: ["text"], path: "No/way" }, /lowercase letters/], ...["api", "mcp", "settings", "modules", "seasons"].map((path): [object, RegExp] => [{ id: "a", for: "x", takes: ["text"], path }, /keeps that one/]),
  ];
  for (const [address, says] of tries) {
    publish("bad", "export default () => ({ addresses: { a() {} } })", { addresses: [address] });
    assert.match((await f.call("POST", "/api/modules", { link: link("bad") })).body.error, says);
  }
  publish("second", "export default () => ({ addresses: { a: () => 'Second' } })", { addresses: [{ id: "a", for: "x", takes: ["text"], path: "photos" }] });
  await f.call("POST", "/api/modules", { link: link("second") });
  assert.equal((await f.module("second")).addresses[0].at, "/in/second");
  const { key } = (await f.call("POST", "/api/modules/second/addresses/a", { name: "x" })).body;
  assert.equal((await f.send(key, "x"))[0], 401);
  assert.deepEqual(await f.send(key, "x", { path: "/in/second" }), [200, "Second"]);
  // Once the first is gone it's free.
  await f.call("DELETE", "/api/modules/inbox");
  assert.deepEqual(await f.send(key, "x"), [200, "Second"]);

  publish("lazy", "export default () => ({})", { addresses: [{ id: "a", for: "x", takes: ["text"] }] });
  await f.call("POST", "/api/modules", { link: link("lazy") });
  assert.match((await f.module("lazy")).error, /gives no address "a"/);
  for (const want of [{ name: "" }, { name: "x", every: 7 }, { name: "x", note: "x".repeat(2001) }]) assert.equal((await f.call("POST", "/api/modules/second/addresses/a", want)).status, 400);
});

test("a module uses the others only as far as people let it", async () => {
  const f = await setUp();
  const names = async () => (await f.call("GET", "/modules/inbox/tools")).body.map((t: any) => t.name);
  const run = async (tool: string, input?: object) => (await f.call("POST", "/modules/inbox/run", { tool, input })).body;
  const may = (want: object) => f.call("PUT", "/api/modules/inbox/may", want);
  assert.equal((await f.module()).may, null);
  assert.deepEqual(await names(), [], "nothing before someone chose");
  assert.equal((await may({ can: "everything" })).status, 400);
  await may({ can: "look" });
  assert.deepEqual(await names(), ["list_see"]);
  await may({ can: "change" });
  assert.deepEqual(await names(), ["list_see", "list_add", "list_clear"]);
  const said = await run("list_add", { items: ["Milk"], who: "maya" });
  assert.equal(said.by.name, "Inbox");
  assert.equal(said.who, (await f.call("GET", "/api/frame")).body.people[1].id);
  assert.match((await run("list_add", { things: 1 })).error, /nothing was done/);
  await may({ can: "change", also: ["list_photo"] });
  assert.ok((await names()).includes("list_photo"));
  // Kept through a restart and an update.
  publish("inbox", `${inbox}\n`, { ...INBOX, version: "2" });
  await f.call("POST", "/api/modules/inbox/update");
  assert.deepEqual([(await f.module()).version, (await f.module()).may], ["2", { can: "change", without: [], also: ["list_photo"] }]);
  assert.equal((await open(f.db, { secret: "a long and random secret" })).modules.list().find((m) => m.id === "inbox")!.may!.can, "change");
  await may({ can: "change", without: ["list"] });
  assert.deepEqual(await names(), []);
  assert.equal((await f.call("PUT", "/api/modules/list/may", { can: "look" })).status, 404);
  assert.equal((await f.app.request("/api/modules/inbox/may", { method: "PUT", body: "{}" })).status, 401);
});

test("AI looks at a picture and uses tools until it's done, with every service", async () => {
  const f = await setUp(), { key } = await f.make({ note: "My calendar" });
  await f.call("PUT", "/api/modules/inbox/may", { can: "change", also: ["list_photo"] });
  const form = () => { const b = new FormData(); b.append("p", new File([PNG], "p.png")); b.append("t", "work"); return b; };
  const go = async () => JSON.parse((await f.send(key, form()))[1]);
  assert.match((await go()).failed, /Choose an AI key/);
  for (const service of Object.keys(SERVICES)) {
    const { id } = (await f.call("POST", "/api/keys", { name: service, service, key: GOOD_KEY })).body;
    await f.call("PUT", "/api/modules/inbox/needs/reader", { key: id, model: SMALL[service] });
    asked.length = 0;
    const plan = [new Uses([{ name: "list_see", input: {} }, { name: "list_add", input: { items: ["Eggs"], day: "2027-01-12" } }], "Looking"), new Uses([{ name: "list_add", input: { wrong: 1 } }, { name: "list_photo", input: {} }, { name: "nope", input: {} }]), "Added eggs."];
    pretend.answer = () => plan.shift()!;
    const { text, did, done } = await go();
    assert.deepEqual([text, done, did.map((d: any) => [d.name, !!d.error])], ["Added eggs.", true, [["list_see", false], ["list_add", false], ["list_add", true], ["list_photo", false], ["nope", true]]], service);
    const [first, second, third] = asked.map((a) => JSON.stringify(a.body));
    assert.equal(asked.length, 3);
    assert.ok(first.includes(PNG.toString("base64")) && first.includes("My calendar"), `${service} sees the picture`);
    assert.ok(second.includes("Eggs"), `${service} hears what the tool said`);
    assert.match(third, /nothing was done/, service);
    assert.ok(!third.includes('AAAA"') && third.includes("aren't shown here"), `${service} gets no pictures from a tool`);
    if (service === "gemini") assert.doesNotMatch(first, /additionalProperties|"format"/);
    await f.call("PUT", "/api/modules/inbox/needs/reader", { key: null });
  }
  const { usage } = await f.module();
  assert.deepEqual([usage.asked, usage.in], [12, 1200]);
});

test("AI that goes on and on is stopped, and a failure halfway says what was done", async () => {
  const f = await setUp(), { key } = await f.make();
  await f.call("PUT", "/api/modules/inbox/may", { can: "change" });
  const { id } = (await f.call("POST", "/api/keys", { name: "x", service: "anthropic", key: GOOD_KEY })).body;
  await f.call("PUT", "/api/modules/inbox/needs/reader", { key: id, model: "claude-small" });
  const add = () => new Uses([{ name: "list_add", input: { items: ["x"] } }]);
  pretend.answer = add;
  const long = JSON.parse((await f.send(key, "work"))[1]);
  assert.deepEqual([long.done, long.did.length, asked.length], [false, 4, 4]);
  pretend.answer = () => (pretend.status = 401, add());
  const { failed, did } = JSON.parse((await f.send(key, "work"))[1]);
  assert.match(failed, /didn't accept that key/);
  assert.equal(did.length, 1);
});
