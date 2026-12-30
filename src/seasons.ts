/**
 * Days with a look of their own: seasons, holidays and a family's own days. A collection of them is a seasons.json with a
 * theme for each. This reads one and works out which day it is. contributions/seasons.md explains them.
 */

/**
 * "12-01 to 12-26" every year, also past New Year, like "12-27 to 01-02". Or, for a day that moves, one for each year it's
 * known: { "2027": "03-28" }. It counts for the year it starts in.
 */
export type When = string | Record<string, string>;

export interface Day {
  id: string;
  name: string;
  when: When;
  /** The folder its theme is in, next to seasons.json. */
  theme: string;
  /** What the collection's screensaver gets on this day, as frame.settings.day. */
  show: Record<string, unknown>;
}

export interface Collection {
  name: string;
  description: string;
  version: string;
  days: Day[];
  /** A script next to seasons.json that draws the screensaver for every day. */
  screensaver: string | null;
}

/** A day people added themselves. Its theme is any on the frame. */
export interface OwnDay {
  id: string;
  name: string;
  when: string;
  theme: string;
}

export const MAX_DAYS = 60;
const MAX_SHOW = 4000;
const SPAN = /^(\d\d)-(\d\d)(?: to (\d\d)-(\d\d))?$/;
const LENGTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether it's "12-25" or "12-01 to 12-26", with days that exist. */
export function isSpan(v: unknown): v is string {
  const m = typeof v === "string" && SPAN.exec(v);
  if (!m) return false;
  const real = (month: string, day: string) => Number(day) >= 1 && Number(day) <= (LENGTHS[Number(month) - 1] ?? 0);
  return real(m[1], m[2]) && (m[3] === undefined || real(m[3], m[4]));
}

/** From and to in one year, as 2026-12-01. Null when it isn't known for that year. */
export function spanIn(when: When, year: number): { from: string; to: string } | null {
  const span = typeof when === "string" ? when : when[year];
  if (!span) return null;
  const [from, to = from] = span.split(" to ");
  return { from: `${year}-${from}`, to: `${to < from ? year + 1 : year}-${to}` };
}

const yearOf = (date: string) => Number(date.slice(0, 4));
/** The span that a date is in, also one that began last year. */
export const spanAt = (when: When, date: string) => [yearOf(date) - 1, yearOf(date)].map((y) => spanIn(when, y)).find((s) => s && s.from <= date && date <= s.to) ?? null;
/** When it's on now, or next. Null when no later year is known. */
export const nextSpan = (when: When, date: string) => [-1, 0, 1, 2].map((n) => spanIn(when, yearOf(date) + n)).find((s) => s && s.to >= date) ?? null;

const lengthOf = ({ from, to }: { from: string; to: string }) => Date.parse(to) - Date.parse(from);

/** All that are on, the one that counts first: a shorter one is more special, so Christmas goes before winter. */
export function daysOn<T extends { when: When }>(days: T[], date: string): T[] {
  return days
    .flatMap((day) => { const span = spanAt(day.when, date); return span ? [{ day, long: lengthOf(span) }] : []; })
    .sort((a, b) => a.long - b.long)
    .map(({ day }) => day);
}

/** Today's date for people in that time zone, as 2026-12-29. */
export const dateIn = (timezone: string, at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

const ID = /^[a-z][a-z0-9-]{0,40}$/;
const FOLDER = /^[a-z0-9][\w-]{0,60}$/i;
const SCRIPT = /^[\w-]+\.js$/;

/** Reads and checks a seasons.json. Throws an Error that says what to fix. */
export function parseCollection(text: string): Collection {
  const bad = (what: string) => new Error(`seasons.json: ${what}`);
  let c: any;
  try {
    c = JSON.parse(text);
  } catch {
    throw new Error("That link's seasons.json isn't valid JSON.");
  }
  if (!c || typeof c !== "object") throw bad("must be an object");
  const words = (v: unknown, most: number): v is string => typeof v === "string" && !!v.trim() && v.length <= most;
  if (!words(c.name, 40)) throw bad('"name" is required, at most 40 characters');
  if (c.description !== undefined && !words(c.description, 100)) throw bad('"description" must be text of at most 100 characters');
  if (!words(c.version, 40)) throw bad('"version" is required');
  if (c.contract !== 1) throw bad('"contract" must be 1, the version these rails support');
  if (c.screensaver !== undefined && (typeof c.screensaver !== "string" || !SCRIPT.test(c.screensaver))) throw bad('"screensaver" must be a .js file next to seasons.json');
  if (!Array.isArray(c.days) || !c.days.length || c.days.length > MAX_DAYS) throw bad(`"days" must be a list of 1 to ${MAX_DAYS}`);
  const ids = new Set<string>();
  const days = c.days.map((d: any): Day => {
    if (typeof d?.id !== "string" || !ID.test(d.id)) throw bad('every day needs an "id": lowercase letters, numbers and dashes');
    if (ids.has(d.id)) throw bad(`"${d.id}" is there twice`);
    ids.add(d.id);
    if (!words(d.name, 40)) throw bad(`"${d.id}" needs a "name" of at most 40 characters`);
    const years = d.when && typeof d.when === "object" && !Array.isArray(d.when) ? Object.entries(d.when) : null;
    if (!isSpan(d.when) && !(years?.length && years.every(([y, span]) => /^20\d\d$/.test(y) && isSpan(span)))) throw bad(`"when" of "${d.id}" must be like "12-25" or "12-01 to 12-26", or one of those for each year, like { "2027": "03-28" }`);
    if (typeof d.theme !== "string" || !FOLDER.test(d.theme)) throw bad(`"${d.id}" needs a "theme": the name of a folder with a theme.json`);
    const show = d.show ?? {};
    if (typeof show !== "object" || Array.isArray(show) || JSON.stringify(show).length > MAX_SHOW) throw bad(`"show" of "${d.id}" must be an object of at most ${MAX_SHOW} characters`);
    return { id: d.id, name: d.name.trim(), when: d.when, theme: d.theme, show };
  });
  return { name: c.name.trim(), description: c.description?.trim() ?? "", version: c.version, days, screensaver: c.screensaver ?? null };
}
