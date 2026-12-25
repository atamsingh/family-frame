import type { Person, Who } from "../contract.ts";

/**
 * Who is using this screen. A wall is everyone's, so the first module that needs to know has the rails ask, and every
 * module gets that answer until nobody has touched the screen for a while. A screen of one's own can always be them.
 *
 * Tapping a face is only one way to find out. Anything else that can tell, like a phone nearby, a camera or a voice,
 * calls `saw` with its own name for `how`: modules get the answer the same way, and an open question closes by itself.
 */
const KEY = "family-frame.who";
export const KEEP = 2 * 60_000;

let people: Person[] = [];
/** The last answer; null is someone who'd rather not say. */
let last: { who: Who | null; until: number } | null = null;
let asking: { promise: Promise<Who | null>; done(who: Who | null): void } | null = null;
let picking: ((id: string | null | undefined) => void) | null = null;
/** What's asked: who is here, or something about a thing that's already there. */
export type Question = { title: string; pick: boolean };
let show: (question: Question | null) => void = () => {};
let watcher: () => void = () => {};

export const family = () => people;
/** Returns whether anyone changed. */
export function setFamily(now: Person[]) {
  const changed = JSON.stringify(now) !== JSON.stringify(people);
  people = now;
  return changed;
}
const known = (id: unknown): id is string => people.some((p) => p.id === id);

const fresh = () => !!last && last.until > Date.now() && (!last.who || known(last.who.id));

/** Whom a shared screen remembers right now, so they can see it and change it. */
export const remembered = () => (fresh() && !alwaysHere() ? last!.who : null);
export function onRemembered(handler: () => void) {
  watcher = handler;
  return () => (watcher = () => {});
}
/** Any tap, key or scroll: someone is still here. It never brings back an answer that has run out. */
export function touched() {
  if (fresh()) last!.until = Date.now() + KEEP;
}

export const alwaysHere = () => {
  const id = globalThis.localStorage?.getItem(KEY);
  return known(id) ? id : null;
};
export function setAlwaysHere(id: string | null) {
  last = null;
  if (id) localStorage.setItem(KEY, id);
  else localStorage.removeItem(KEY);
  watcher();
}

/** The part of the page that can ask. */
export function onAsk(handler: (question: Question | null) => void) {
  show = handler;
  return () => {
    show = () => {};
    skip();
  };
}

/** Remembers `who`, and gives it as the answer unless there's another. */
function settle(who: Who | null, said = who) {
  last = { who, until: Date.now() + KEEP };
  if (asking) {
    asking.done(said);
    asking = null;
    show(null);
  }
  watcher();
}
/** Someone is at this screen. */
export function saw(id: string, how: Who["how"]) {
  if (known(id)) settle({ id, how });
}
/** They'd rather not say, or walked off. Closing a second question leaves the answer to the first as it was. */
export function skip() {
  choose(undefined);
  if (asking) settle(fresh() ? last!.who : null, null);
}

/** Answers `pick`: a person, null for nobody, or undefined when it was closed. */
export function choose(id: string | null | undefined) {
  if (!picking) return;
  picking(id);
  picking = null;
  show(null);
}
/** Asks about something that's already there. It says nothing about who is here now. */
export async function pick(title = "Who was it?"): Promise<string | null | undefined> {
  if (asking || picking || !people.length) return undefined;
  return new Promise((ok) => {
    picking = ok;
    show({ title: String(title).slice(0, 60), pick: true });
  });
}

export async function who(again = false): Promise<Who | null> {
  if (people.length < 2) return people[0] ? { id: people[0].id, how: "only" } : null;
  if (asking) return asking.promise;
  if (picking) return null;
  if (!again) {
    const always = alwaysHere();
    if (always) return { id: always, how: "always" };
    if (fresh()) {
      touched();
      return last!.who && { ...last!.who };
    }
  }
  let done!: (who: Who | null) => void;
  const promise = new Promise<Who | null>((ok) => (done = ok));
  asking = { promise, done };
  show({ title: "Who's this?", pick: false });
  return promise;
}

/** Someone's initial on their colour. It has its own styles, so it looks the same inside any module. */
export function face(of: string | { name: string; color: string }): HTMLElement | null {
  const person = typeof of === "string" ? people.find((p) => p.id === of) : of;
  if (!person) return null;
  const el = document.createElement("span");
  el.style.cssText = "flex:none;display:inline-grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;color:#fff;vertical-align:middle";
  el.style.background = person.color;
  el.role = "img";
  el.ariaLabel = el.title = person.name;
  const letter = document.createElement("span");
  letter.style.cssText = "font:700 .85em/1 var(--font);text-transform:uppercase";
  letter.textContent = [...person.name][0] ?? "";
  el.append(letter);
  return el;
}
