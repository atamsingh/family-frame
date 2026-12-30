import { useEffect, useRef, useState } from "preact/hooks";
import type { SettingValues } from "../contract.ts";
import type { Source } from "../layout.ts";
import { FACE_CSS } from "../people.ts";
import { fillSettings, settingsOf } from "../settings.ts";
import { COLORS, type Look, STYLES } from "../themes.ts";
import page from "./box.html?raw";
import { api, onRefresh } from "./api.ts";
import { ownPath } from "./own.ts";
import { isDark, onTheme } from "./theme.ts";
import { family } from "./who.ts";

/** Nobody reloads a wall, so one that failed is tried again after this long. */
const AGAIN = 30_000;
/** One that doesn't answer for this long is stuck. */
const STUCK = 20_000;
const CSS = `:host{display:block;height:100%}*{box-sizing:border-box}.module{height:100%;font:inherit;color:inherit}${FACE_CSS}`;

interface Props {
  source: Source;
  view: string;
  cols: number;
  rows: number;
  cell: number;
  settings?: SettingValues;
  example?: boolean;
  look?: Look;
}

/** The fonts a look uses, as bytes: the box can't fetch them itself. */
async function fontsFor(vars: Record<string, string>, sent: Set<string>) {
  const wanted = `${vars["--font"]} ${vars["--font-display"]}`;
  const rules = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].filter((r) => r instanceof CSSFontFaceRule).map((r) => ({ style: r.style, base: sheet.href ?? location.href }));
    } catch {
      return [];
    }
  });
  const fonts = await Promise.all(rules.map(async ({ style, base }) => {
    const get = (name: string) => style.getPropertyValue(name).trim();
    const family = get("font-family").replace(/^["']|["']$/g, "");
    const src = /url\(\s*["']?([^"')]+)/.exec(get("src"))?.[1];
    if (!src || !family || !wanted.includes(family)) return null;
    const url = new URL(src, base).href;
    if (sent.has(url)) return null;
    sent.add(url);
    const r = await fetch(url).catch(() => null);
    if (!r?.ok) return void sent.delete(url);
    return { family, bytes: await r.arrayBuffer(), weight: get("font-weight") || "400", style: get("font-style") || "normal", unicodeRange: get("unicode-range") || "U+0-10FFFF" };
  }));
  return fonts.filter((f) => !!f);
}

/**
 * A screensaver, in a page of its own. It may update by itself, so nobody has looked at its code: the browser gives this
 * page no address, no sign-in and no network, and the wall answers only what's written here. A module's screensaver can
 * ask its own server and know who's in the family, as on the wall. A theme's gets neither.
 */
export function Box({ source, view, cols, rows, cell, settings, example = false, look }: Props) {
  const host = useRef<HTMLIFrameElement>(null);
  const [line, setLine] = useState<{ send(message: object, give?: Transferable[]): void } | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const values = JSON.stringify(source.given ?? fillSettings(settingsOf(source, view), settings));
  const file = source.script ?? `/module-files/${source.id}/${source.hash}/views.js`;
  const people = () => (source.script ? [] : family().map(({ id, name, color }) => ({ id, name, color })));

  useEffect(() => {
    let gone = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    let beat: ReturnType<typeof setInterval> | undefined;
    let port: MessagePort | undefined;
    const frame = host.current!;
    setError(null);
    const fail = (why: string) => {
      if (gone) return;
      gone = true;
      console.error(`screensaver ${source.id}:`, why);
      frame.srcdoc = "";
      setLine(null);
      setError(why);
      again = setTimeout(() => setTries((n) => n + 1), AGAIN);
    };
    let heard = Date.now();
    const hear = async ({ data }: MessageEvent) => {
      if (gone) return;
      heard = Date.now();
      if (data?.what === "failed") fail(String(data.why).slice(0, 300));
      // As if it had been touched itself, for everything on this page that waits for a touch.
      if (data?.what === "touch") frame.dispatchEvent(data.escape === true ? new KeyboardEvent("keydown", { key: "Escape", bubbles: true }) : new PointerEvent("pointerdown", { bubbles: true }));
      if (data?.what === "call") {
        const answer = async () => {
          if (source.script) throw new Error("A theme has no server.");
          const path = ownPath(source.id, String(data.path));
          if (!path) throw new Error("A screensaver can only ask its own server.");
          return data.body === undefined ? api("GET", path) : api("POST", path, JSON.parse(String(data.body)));
        };
        const said = await answer().then((value) => ({ value }), (e) => ({ error: e instanceof Error ? e.message : String(e) }));
        if (!gone) port?.postMessage({ what: "answer", n: data.n, ...said });
      }
    };
    const loaded = () => {
      if (gone) return;
      // It loads once. A second time means its script went to another address.
      if (port) return fail("The screensaver tried to leave its page");
      const both = new MessageChannel();
      port = both.port1;
      port.onmessage = hear;
      frame.contentWindow!.postMessage(null, "*", [both.port2]);
      heard = Date.now();
      beat = setInterval(() => {
        // A page in the background gets little time, and one that slept has to wake up first.
        if (document.hidden) heard = Date.now();
        else if (Date.now() - heard > STUCK * 2) heard = Date.now();
        else if (Date.now() - heard > STUCK) return fail("The screensaver stopped answering");
        port!.postMessage({ what: "alive" });
      }, 5000);
      setLine({ send: (message, give = []) => port!.postMessage(message, give) });
    };
    frame.addEventListener("load", loaded);
    frame.srcdoc = page;
    fetch(file).then(async (r) => {
      if (!r.ok) throw new Error(`Its script couldn't be read (${r.status})`);
      const text = await r.text();
      if (!gone) setCode(text);
    }).catch((e) => fail(e.message));
    const off = source.script ? () => {} : onRefresh(source.id, () => port?.postMessage({ what: "refresh", people: people() }));
    return () => {
      gone = true;
      clearTimeout(again);
      clearInterval(beat);
      frame.removeEventListener("load", loaded);
      port?.close();
      off();
      setLine(null);
      setCode(null);
    };
  }, [source.id, file, tries]);

  // The theme first, so it's drawn in the right colours, and again whenever the theme changes.
  const [dressed, setDressed] = useState<typeof line>(null);
  useEffect(() => {
    if (!line) return;
    let gone = false;
    const sent = new Set<string>();
    const dress = async () => {
      const root = document.documentElement.style;
      const vars = Object.fromEntries([...COLORS, ...Object.keys(STYLES)].filter((n) => n !== "--backdrop").map((n) => [n, look?.vars[n as keyof Look["vars"]] ?? root.getPropertyValue(n)]));
      line.send({ what: "theme", look: { vars, dark: look?.dark ?? isDark(), fonts: [] } });
      if (!gone) setDressed(line);
      const fonts = await fontsFor(vars, sent);
      if (!gone && fonts.length) line.send({ what: "theme", look: { vars: {}, dark: look?.dark ?? isDark(), fonts } }, fonts.map((f) => f.bytes));
    };
    void dress();
    const off = look ? () => {} : onTheme(() => void dress());
    return () => {
      gone = true;
      off();
    };
  }, [line, look]);

  useEffect(() => {
    if (!line || dressed !== line || code === null) return;
    line.send({ what: "mount", code, css: CSS, people: people(), given: { view, size: "screensaver", cols, rows, cell, settings: JSON.parse(values), example } });
  }, [line, dressed, code, view, cols, rows, cell, values, example]);

  const problem = source.error ?? error;
  return (
    <>
      <iframe class="module-host box" ref={host} sandbox="allow-scripts" title={source.name} hidden={!!problem} />
      {problem && (
        <div class="module-problem" role="alert">
          <strong>{source.name} has a problem</strong>
          <span>{problem}</span>
        </div>
      )}
    </>
  );
}
