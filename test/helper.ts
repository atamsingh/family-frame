import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before } from "node:test";
import { createApp } from "../src/server/app.ts";
import { type Db, openDb } from "../src/server/db.ts";

// A stand-in web host for modules; tests put files in it and change them.
export const files = new Map<string, string>();
const host = createServer((req, res) => {
  const body = files.get(req.url!);
  res.writeHead(body === undefined ? 404 : 200).end(body);
});
export let link: (id: string) => string;
before(async () => {
  await new Promise<void>((ok) => host.listen(0, "127.0.0.1", ok));
  link = (id) => `http://127.0.0.1:${(host.address() as AddressInfo).port}/${id}`;
  for (const id of ["quick-entry", "next-up"])
    for (const f of ["module.json", "views.js", "server.js", "icon.svg"])
      files.set(`/${id}/${f}`, readFileSync(new URL(`../examples/${id}/${f}`, import.meta.url), "utf8"));
});
after(() => void host.close());

export const publish = (id: string, server: string | null, manifest: object = {}) => {
  files.set(`/${id}/module.json`, JSON.stringify({ id, name: id, version: "1", contract: 1, views: [{ id: "a", sizes: ["1x1"] }], ...manifest }));
  files.set(`/${id}/views.js`, "export function mount() {}");
  if (server !== null) files.set(`/${id}/server.js`, server);
};

export async function open(db: Db, options = {}) {
  const made = await createApp(db, options);
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, as = cookie) => {
    const r = await made.app.request(path, { method, headers: { cookie: as, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, body: json, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" };
  };
  const enter = async (path = "/api/sign-up") => {
    cookie = (await call("POST", path, { name: "Pat", email: "Pat@example.com", password: "x" })).cookie;
    assert.ok(cookie);
  };
  return { ...made, call, enter };
}

const opened: Db[] = [];
/** An empty database: in memory, or a new one on the Postgres at TEST_DATABASE_URL. */
export async function testDb(): Promise<Db> {
  const server = process.env.TEST_DATABASE_URL;
  let url: string | undefined;
  if (server) {
    const name = `ff_test_${process.pid}_${opened.length}_${Date.now()}`;
    const { default: pg } = await import("pg");
    const admin = new pg.Client({ connectionString: server });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
  }
  const db = await openDb({ url });
  opened.push(db);
  return db;
}
after(() => Promise.all(opened.map((db) => db.close())));
