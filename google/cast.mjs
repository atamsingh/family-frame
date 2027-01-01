// Keeps the frame on a screen from Google, like a Nest Hub: opens it there, and again after something else was on.
// It talks to the screen over your home network only. Nothing to install: Node is enough.
import { connect as dial } from "node:tls";
import { pathToFileURL } from "node:url";

const NS = "urn:x-cast:com.google.cast.";
const [CONNECTION, HEARTBEAT, RECEIVER] = [`${NS}tp.connection`, `${NS}tp.heartbeat`, `${NS}receiver`];
/** What a screen shows when nothing is open: its clock or photos. */
const CLOCK = "E8C28D3C";

// A message is a few fields, each with a number, a kind and for text its length.
const number = (n) => { const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(out); };
const text = (field, value) => { const body = Buffer.from(value); return Buffer.concat([number(field * 8 + 2), number(body.length), body]); };
export function pack({ from = "sender-0", to = "receiver-0", about, say }) {
  const body = Buffer.concat([Buffer.from([8, 0]), text(2, from), text(3, to), text(4, about), Buffer.from([40, 0]), text(6, JSON.stringify(say))]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([size, body]);
}
export function unpack(body) {
  const fields = {};
  let at = 0;
  const read = () => { let n = 0, by = 1, b; do { b = body[at++]; if (b === undefined) throw new Error("cut off"); n += (b & 127) * by; by *= 128; } while (b & 128); return n; };
  while (at < body.length) {
    const tag = read(), kind = tag & 7;
    if (kind === 0) read();
    else if (kind === 2) { const size = read(); fields[tag >> 3] = body.subarray(at, at + size); at += size; }
    else throw new Error("unknown kind");
  }
  return { from: String(fields[2] ?? ""), about: String(fields[4] ?? ""), say: fields[6] ? JSON.parse(String(fields[6])) : {} };
}

/**
 * Stays connected to one screen and keeps `app` on it. Something else that's on, like music or a call, is left alone, and the frame comes back
 * once the screen has shown its clock for `wait`. The line has to stay open: a screen closes an app when whoever opened it hangs up.
 */
export function keep({ host, port = 8009, app, wait = 20_000, again = 5_000, beat = 5_000, log = console.log }) {
  let socket, timers = [], opening, stopped = false, failed = 0, joined = null, shown, id = 0, first = true;
  const note = (what) => what !== shown && log(`${new Date().toLocaleString()}  ${shown = what}`);
  const say = (about, what, to) => socket.writable && socket.write(pack({ about, say: what, to }));
  const later = (ms) => {
    clearTimeout(opening);
    opening = setTimeout(() => { opening = undefined; say(RECEIVER, { type: "LAUNCH", appId: app, requestId: ++id }); }, ms);
  };
  const hear = ({ about, say: what }) => {
    if (about === HEARTBEAT && what.type === "PING") return say(HEARTBEAT, { type: "PONG" });
    if (what.type === "LAUNCH_ERROR") {
      note(`The screen doesn't open the app (${what.reason ?? "no reason given"}). Is the app's ID right, is the screen registered, and was it restarted since?`);
      return later(Math.min(5 * 60_000, wait * 2 ** Math.min(failed++, 5)));
    }
    if (what.type !== "RECEIVER_STATUS") return;
    const on = (what.status?.applications ?? [])[0];
    if (on?.appId === app) {
      clearTimeout(opening);
      opening = undefined;
      failed = 0;
      if (joined !== on.transportId) say(CONNECTION, { type: "CONNECT" }, joined = on.transportId);
      first = false;
      return note("The frame is on the screen");
    }
    joined = null;
    if (on && on.appId !== CLOCK && !on.isIdleScreen) {
      clearTimeout(opening);
      opening = undefined;
      return note(`${on.displayName ?? "Something else"} is on. The frame comes back after it`);
    }
    if (opening || failed) return;
    if (!first) note("The screen went back to its clock");
    later(first ? 0 : wait);
    first = false;
  };
  const open = () => {
    let got = Buffer.alloc(0), heard = Date.now();
    joined = null;
    first = true;
    failed = 0;
    // Every screen has a certificate of its own making, so there's nothing to check it against. What's sent isn't secret.
    socket = dial({ host, port, rejectUnauthorized: false }, () => {
      socket.setNoDelay(true);
      say(CONNECTION, { type: "CONNECT" });
      say(RECEIVER, { type: "GET_STATUS", requestId: ++id });
      timers = [setInterval(() => (Date.now() - heard > beat * 4 ? socket.destroy() : say(HEARTBEAT, { type: "PING" })), beat), setInterval(() => say(RECEIVER, { type: "GET_STATUS", requestId: ++id }), beat * 6)];
    });
    // One that doesn't answer at all.
    socket.setTimeout(beat * 4, () => socket.destroy());
    socket.on("data", (more) => {
      heard = Date.now();
      got = Buffer.concat([got, more]);
      try {
        for (let size; got.length >= 4 && got.length >= 4 + (size = got.readUInt32BE(0)); got = got.subarray(4 + size)) hear(unpack(got.subarray(4, 4 + size)));
      } catch { socket.destroy(); }
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      timers.forEach(clearInterval);
      clearTimeout(opening);
      opening = undefined;
      if (stopped) return;
      note(`Can't reach the screen at ${host}. Trying again`);
      setTimeout(() => stopped || open(), again);
    });
  };
  open();
  return () => { stopped = true; clearTimeout(opening); socket.destroy(); };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { SCREEN: host = "", APP = "" } = process.env, app = APP.trim().toUpperCase();
  if (!host.trim() || !/^[0-9A-F]{8}$/.test(app)) {
    console.error("Set SCREEN to the screen's address at home, like 192.168.1.30, and APP to your Cast app's ID, 8 letters and numbers.");
    process.exit(1);
  }
  const stop = keep({ host: host.trim(), app });
  for (const sign of ["SIGINT", "SIGTERM"]) process.on(sign, () => (stop(), process.exit(0)));
}
