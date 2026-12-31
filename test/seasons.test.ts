import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FrameState } from "../src/contract.ts";
import { screensaverOf } from "../src/layout.ts";
import { dateIn, daysOn, isSpan, nextSpan, parseCollection, spanAt } from "../src/seasons.ts";
import { files, link, open, testDb } from "./helper.ts";

const sky = JSON.parse(readFileSync(new URL("../themes/midnight/theme.json", import.meta.url), "utf8"));
const theme = (at: string, more = {}) => files.set(`/${at}/theme.json`, JSON.stringify({ ...sky, id: at.split("/").at(-1), name: "Any", ...more }));
const DAYS = [
  { id: "winter", name: "Winter", when: "12-01 to 02-29", theme: "winter", show: { falls: "snow" } },
  { id: "christmas", name: "Christmas", when: "12-10 to 12-26", theme: "christmas" },
  { id: "easter", name: "Easter", when: { 2027: "03-26 to 03-29" }, theme: "easter" },
];
function put(at: string, more: object = {}, days: object[] = DAYS) {
  files.set(`/${at}/seasons.json`, JSON.stringify({ name: "Seasons", version: "1.0.0", contract: 1, screensaver: "falls.js", days, ...more }));
  files.set(`/${at}/falls.js`, "export function mount() {}");
  for (const d of ["winter", "christmas", "easter"]) theme(`${at}/${d}`);
}
const at = (date: string) => Date.parse(`${date}T12:00:00Z`);

test("dates: every year, past New Year, or only in the years that are known", () => {
  assert.deepEqual(["12-25", "02-29", "12-27 to 01-02", "13-01", "02-30", "12-01 - 12-26", "12-1", "", null, {}].map(isSpan), [true, true, true, false, false, false, false, false, false, false]);
  const winter = "12-01 to 02-29";
  assert.deepEqual(["2026-11-30", "2026-12-01", "2027-02-28", "2028-02-29", "2027-03-01"].map((d) => !!spanAt(winter, d)), [false, true, true, true, false]);
  assert.deepEqual(spanAt(winter, "2027-01-15"), { from: "2026-12-01", to: "2027-02-29" });
  const moving = { 2027: "03-26 to 03-29", 2028: "12-30 to 01-02" };
  assert.deepEqual(["2026-03-27", "2027-03-27", "2028-03-27", "2029-01-01", "2030-01-01"].map((d) => !!spanAt(moving, d)), [false, true, false, true, false]);
  assert.equal(nextSpan(moving, "2027-04-01")!.from, "2028-12-30");
  assert.equal(nextSpan(moving, "2029-02-01"), null);
  assert.equal(nextSpan("07-01", "2026-07-02")!.from, "2027-07-01");
  // The shortest one that's on goes first.
  assert.deepEqual(daysOn(DAYS, "2026-12-25").map((d) => d.id), ["christmas", "winter"]);
  // It's still the 29th in Toronto when the 30th has begun in London.
  assert.deepEqual(["America/Toronto", "Europe/London"].map((z) => dateIn(z, Date.parse("2026-12-30T02:00:00Z"))), ["2026-12-29", "2026-12-30"]);
});

test("seasons.json says what's wrong with it", () => {
  const read = (more: object) => () => parseCollection(JSON.stringify({ name: "S", version: "1", contract: 1, days: DAYS, ...more }));
  assert.equal(read({})().days[1].show !== undefined, true);
  const day = (more: object) => ({ days: [{ ...DAYS[0], ...more }] });
  for (const [more, says] of [
    [{ name: "" }, /"name" is required/], [{ contract: 2 }, /"contract" must be 1/], [{ days: [] }, /list of 1 to/], [{ days: [DAYS[0], DAYS[0]] }, /there twice/],
    [{ screensaver: "../x.js" }, /"screensaver" must be a \.js file/], [day({ id: "A b" }), /needs an "id"/], [day({ when: "winter" }), /"when" of "winter"/], [day({ when: { 27: "01-01" } }), /"when" of "winter"/],
    [day({ when: {} }), /"when" of "winter"/], [day({ theme: "../winter" }), /needs a "theme"/], [day({ show: [] }), /"show" of/],
  ] as const) assert.throws(read(more), says);
});

test("the wall and the screensaver go with the day, for the days a family keeps", async () => {
  let now = at("2026-12-25");
  const db = await testDb();
  let f = await open(db, { clock: () => now });
  await f.enter();
  await f.call("PUT", "/api/timezone", { timezone: "America/Toronto" });
  const frame = async (): Promise<FrameState> => (await f.call("GET", "/api/frame")).body;
  const choose = async (want: object) => (await f.call("PUT", "/api/seasons", want)).status;
  assert.equal((await frame()).seasons, null);
  assert.equal(await choose({ look: true }), 404);
  assert.equal((await f.call("PUT", "/api/theme", { theme: "sky" })).status, 200, "themes work without them");

  put("year");
  files.delete("/year/easter/theme.json");
  assert.match((await f.call("POST", "/api/seasons", { link: link("year") })).body.error, /^easter: There's no theme\.json/);
  theme("year/easter");
  assert.equal((await f.call("POST", "/api/seasons", { link: link("year") })).status, 200);
  let s = await frame();
  assert.deepEqual([s.theme, s.seasons!.today!.name, s.screensaver.chosen], ["season:christmas", "Christmas", ":seasons"]);
  const saver = screensaverOf(s)!.source;
  assert.deepEqual(saver.given, { day: { id: "christmas", name: "Christmas" } });
  assert.equal((await f.call("GET", saver.script!)).body, "export function mount() {}");
  assert.equal((await f.call("GET", saver.script!, undefined, "")).status, 401);
  assert.equal(s.themes.find((t) => t.id === "season:christmas")!.name, "Christmas");

  // Not kept: then it's just winter. And in spring, the theme they chose themselves.
  assert.equal(await choose({ off: ["christmas"] }), 200);
  s = await frame();
  assert.deepEqual([s.theme, screensaverOf(s)!.source.given], ["season:winter", { day: { falls: "snow", id: "winter", name: "Winter" } }]);
  now = at("2027-04-15");
  s = await frame();
  assert.deepEqual([s.theme, s.seasons!.today, s.seasons!.saver], ["sky", null, null]);

  // Their own day goes before all others, with any theme there is.
  const own = [{ id: "a", name: " Maya's birthday ", when: "04-15", theme: "midnight" }];
  assert.equal(await choose({ own }), 200);
  s = await frame();
  assert.deepEqual([s.theme, s.seasons!.today!.name], ["midnight", "Maya's birthday"]);
  assert.equal(await choose({ own: [{ ...own[0], theme: "season:winter" }] }), 200);
  assert.equal((await frame()).seasons!.saver!.id, "winter");
  for (const bad of [{ ...own[0], name: "" }, { ...own[0], when: "02-31" }, { ...own[0], theme: "gone" }, { ...own[0], id: "a b" }]) assert.equal(await choose({ own: [bad] }), 400);
  assert.equal(await choose({ own: [own[0], own[0]] }), 400);
  for (const bad of [{ look: 1 }, { off: [3] }, { own: {} }]) assert.equal(await choose(bad), 400);

  // It's all still there after a restart, also what each file is.
  f = await open(db, { clock: () => now });
  await f.enter("/api/sign-in");
  s = await frame();
  assert.deepEqual([s.theme, s.seasons!.off], ["season:winter", ["christmas"]]);
  assert.equal((await f.call("GET", s.seasons!.screensaver!)).status, 200);

  // Picking a theme switches the look off, and taking the seasons away leaves the rest alone.
  assert.equal((await f.call("PUT", "/api/theme", { theme: "sky" })).status, 200);
  assert.deepEqual([(await frame()).theme, (await frame()).seasons!.look], ["sky", false]);
  await f.call("DELETE", "/api/seasons");
  s = await frame();
  assert.deepEqual([s.seasons, screensaverOf(s), s.themes.some((t) => t.id.startsWith("season:"))], [null, null, false]);
});

test("what's new comes by itself, whole or not at all, and only when they want that", async () => {
  let now = at("2026-12-25");
  const f = await open(await testDb(), { clock: () => now });
  await f.enter();
  const seasons = async () => ((await f.call("GET", "/api/frame")).body as FrameState).seasons!;
  put("feed");
  assert.equal((await f.call("POST", "/api/seasons", { link: link("feed") })).status, 200);
  const dressed = (await f.call("GET", "/api/frame")).body as FrameState;
  assert.deepEqual([dressed.theme, dressed.ownTheme], ["season:christmas", "sky"]);
  const first = await seasons();

  const more = [...DAYS, { id: "new-year", name: "New Year", when: "12-31 to 01-01", theme: "new-year" }];
  put("feed", { version: "1.1.0" }, more);
  // The same day: not yet. The next: it tries, but one theme is missing, so everything stays.
  await f.minute();
  assert.deepEqual([(await seasons()).version, (await seasons()).problem], ["1.0.0", null]);
  now += 25 * 3600_000;
  await f.minute();
  let s = await seasons();
  assert.deepEqual([s.version, s.hash, s.days.length], ["1.0.0", first.hash, 3]);
  assert.match(s.problem!, /^new-year: There's no theme\.json/);
  theme("feed/new-year");
  files.set("/feed/falls.js", "export function mount() { return 2 }");
  now += 25 * 3600_000;
  await f.minute();
  s = await seasons();
  assert.deepEqual([s.version, s.days.at(-1)!.name, s.problem], ["1.1.0", "New Year", null]);
  assert.match((await f.call("GET", s.screensaver!)).body, /return 2/);
  assert.equal((await f.call("GET", first.screensaver!)).status, 404);

  // Switched off, it only looks when asked.
  assert.equal((await f.call("PUT", "/api/seasons", { auto: false })).status, 200);
  put("feed", { version: "1.2.0" }, more);
  now += 50 * 3600_000;
  await f.minute();
  assert.equal((await seasons()).version, "1.1.0");
  assert.equal((await f.call("POST", "/api/seasons/look", {})).status, 200);
  assert.equal((await seasons()).version, "1.2.0");
});
