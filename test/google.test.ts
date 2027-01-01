import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { type TLSSocket, createServer } from "node:tls";
// @ts-expect-error It's plain JavaScript, because it runs without the rest of the frame.
import { keep, pack, unpack } from "../google/cast.mjs";

const dir = mkdtempSync(join(tmpdir(), "ff-cast-"));
after(() => rmSync(dir, { recursive: true }));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=screen", "-keyout", `${dir}/key`, "-out", `${dir}/cert`], { stdio: "ignore" });

const [APP, RECEIVER] = ["ABCD1234", "urn:x-cast:com.google.cast.receiver"];
type App = { appId: string; transportId?: string; displayName?: string; isIdleScreen?: boolean };
const [CLOCK, OURS, MUSIC]: App[] = [{ appId: "E8C28D3C", isIdleScreen: true }, { appId: APP, transportId: "frame-1" }, { appId: "CC32E753", transportId: "m", displayName: "Spotify" }];

/** A screen that does as it's told, and writes down what it heard. */
async function screen(t: { after(f: () => void): void }, { refuses = false, deaf = false, port = 0 } = {}) {
  const heard: { to: string; type: string }[] = [], lines = new Set<TLSSocket>();
  let on: App | null = CLOCK;
  const server = createServer({ key: readFileSync(`${dir}/key`), cert: readFileSync(`${dir}/cert`) }, (line) => {
    lines.add(line);
    line.on("error", () => {});
    line.on("close", () => lines.delete(line));
    let got = Buffer.alloc(0);
    line.on("data", (more) => {
      got = Buffer.concat([got, more]);
      for (let size; got.length >= 4 && got.length >= 4 + (size = got.readUInt32BE(0)); got = got.subarray(4 + size)) {
        const body = got.subarray(4, 4 + size), { say } = unpack(body);
        heard.push({ to: body.includes("frame-1") ? "frame-1" : "screen", type: say.type });
        if (say.type === "GET_STATUS") status(line);
        if (say.type === "PING" && !deaf) send(line, pack({ about: "urn:x-cast:com.google.cast.tp.heartbeat", say: { type: "PONG" } }));
        if (say.type === "LAUNCH") refuses ? send(line, pack({ about: RECEIVER, say: { type: "LAUNCH_ERROR", reason: "NOT_FOUND" } })) : show(say.appId === APP ? OURS : null);
      }
    });
  });
  /** In two pieces, as a network may, and one message after the other. */
  let busy = Promise.resolve();
  const send = (line: TLSSocket, all: Buffer) => void (busy = busy.then(async () => {
    if (line.writable) line.write(all.subarray(0, 9));
    await pause(3);
    if (line.writable) line.write(all.subarray(9));
  }));
  const status = (line: TLSSocket) => send(line, pack({ about: RECEIVER, say: { type: "RECEIVER_STATUS", status: { applications: on ? [on] : [] } } }));
  const show = (app: App | null) => { on = app; lines.forEach(status); };
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  const close = () => { lines.forEach((l) => l.destroy()); server.close(); };
  t.after(close);
  const count = (type: string, to = "screen") => heard.filter((h) => h.type === type && h.to === to).length;
  return { port: (server.address() as AddressInfo).port, show, count, close, lines, showing: () => on?.appId };
}
const until = async (what: () => boolean, why: string) => { for (let i = 0; i < 400; i++) { if (what()) return; await new Promise((ok) => setTimeout(ok, 10)); } assert.fail(why); };
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const watch = (t: { after(f: () => void): void }, port: number, more = {}) => {
  const said: string[] = [];
  t.after(keep({ host: "127.0.0.1", port, app: APP, wait: 60, again: 40, beat: 100, log: (l: string) => said.push(l), ...more }));
  return said;
};

test("a message comes out as it went in, also a long one", () => {
  const say = { type: "X", text: "é".repeat(500) };
  const sent = pack({ about: RECEIVER, say, from: "a" });
  assert.equal(sent.readUInt32BE(0), sent.length - 4);
  assert.deepEqual(unpack(sent.subarray(4)), { from: "a", about: RECEIVER, say });
  assert.throws(() => unpack(Buffer.from([0x12, 0xff])));
});

test("it opens the frame, joins it, and keeps the line", async (t) => {
  const s = await screen(t);
  watch(t, s.port);
  await until(() => s.count("CONNECT", "frame-1") === 1, "it didn't join");
  await pause(700);
  assert.deepEqual([s.count("LAUNCH"), s.count("CONNECT", "frame-1"), s.lines.size], [1, 1, 1]);
  assert.ok(s.count("PING") >= 3);
});

test("music is left alone, and the frame comes back after it", async (t) => {
  const s = await screen(t);
  const said = watch(t, s.port);
  await until(() => s.showing() === APP, "never opened");
  s.show(MUSIC);
  await pause(250);
  assert.deepEqual([s.showing(), s.count("LAUNCH")], [MUSIC.appId, 1]);
  assert.ok(said.some((l) => l.includes("Spotify is on")));
  for (const idle of [CLOCK, null]) {
    const before = s.count("LAUNCH");
    s.show(idle);
    await until(() => s.showing() === APP, "it didn't come back");
    assert.equal(s.count("LAUNCH"), before + 1);
  }
});

test("a screen that restarts gets it back, and one that refuses isn't asked all the time", async (t) => {
  const one = await screen(t);
  watch(t, one.port);
  await until(() => one.showing() === APP, "never opened");
  one.close();
  await pause(150);
  const again = await screen(t, { port: one.port });
  await until(() => again.showing() === APP, "not after a restart");

  const no = await screen(t, { refuses: true });
  const said = watch(t, no.port);
  await pause(800);
  assert.ok(no.count("LAUNCH") >= 2 && no.count("LAUNCH") <= 5, String(no.count("LAUNCH")));
  assert.equal(said.filter((l) => l.includes("NOT_FOUND")).length, 1, "said once");
});

test("a screen that stops answering is dialled again", async (t) => {
  const s = await screen(t, { deaf: true });
  watch(t, s.port);
  await until(() => s.count("CONNECT") >= 2, "it kept waiting");
});
