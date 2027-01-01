import { useEffect, useState } from "preact/hooks";
import { type FrameState, HOME_AFTER, SAVER_AFTER } from "../contract.ts";
import { screensaverOf } from "../layout.ts";
import { dress } from "../themes.ts";
import { api } from "./api.ts";
import { ChoiceRow, Icon, Page, useWork } from "./parts.tsx";
import { NewScreen, ScreenPage } from "./ScreenPage.tsx";
import type { Arranged } from "./Settings.tsx";
import { ScreenPreview, SmallPhone, SmallWall } from "./Small.tsx";
import { useHour } from "./theme.ts";
import { useScreen } from "./useFrame.ts";
import { alwaysHere, setAlwaysHere } from "./who.ts";

const HEIGHT = 300;
const minutes = (n: number) => `After ${n} minute${n > 1 ? "s" : ""}`;

/** Every screen, to press and arrange, and what they do when nobody touches them. */
export function ScreensPage({ frame, open, onOpen, onArrange, onScreensaver }: { frame: FrameState; /** The screen whose page is open, or "" for a new one. */ open: string | null; onOpen(id: string | null): void; onArrange(what: Arranged): void; onScreensaver(): void }) {
  const look = dress(frame.themes, frame.theme, frame.style, useHour());
  const saver = screensaverOf(frame);
  const { w: width } = useScreen();
  const [here, setHere] = useState(alwaysHere);
  const { error, run } = useWork();
  /** What was just chosen, until the frame says the same. */
  const [now, setNow] = useState<{ home?: number; after?: number }>({});
  useEffect(() => setNow({}), [frame]);
  const save = async (path: string, body: object, next: typeof now) => {
    setNow({ ...now, ...next });
    if (!(await run("save", async () => (await api("PUT", path, body), true)))) setNow({});
  };
  const home = now.home ?? frame.home, after = now.after ?? frame.screensaver.after;
  const opened = frame.screens.find((s) => s.id === open);
  if (open === "") return <NewScreen frame={frame} onMade={onOpen} onBack={() => onOpen(null)} />;
  if (opened) return <ScreenPage key={opened.id} screen={opened} frame={frame} onArrange={() => onArrange(opened)} onBack={() => onOpen(null)} />;
  return (
    <Page title="Screens">
      <div class="screens">
        <button onClick={() => onArrange("wall")}><SmallWall frame={frame} look={look} most={{ w: Math.min(480, width - 80), h: HEIGHT }} /><span><b>The wall</b><small>{location.host}</small></span></button>
        <button onClick={() => onArrange("phone")}><SmallPhone frame={frame} look={look} height={HEIGHT} /><span><b>Your phone</b><small>/m</small></span></button>
        {frame.screens.map((s) => <button key={s.id} onClick={() => onOpen(s.id)}><ScreenPreview frame={frame} on={s} most={{ w: Math.min(380, width - 80), h: HEIGHT }} /><span><b>{s.name}</b><small>/pages/{s.id}</small></span></button>)}
      </div>
      <div class="last"><button class="quiet add" onClick={() => onOpen("")}><Icon name="plus" /> Add a screen</button></div>
      <p class="hint">On each device, open its address and sign in. For other people's phones, see People.</p>
      <ul class="rows">
        <ChoiceRow id="home" label="Pages go back to the wall" note={home ? "When nobody touches the screen. What's being typed stays at least 10 minutes." : "A page stays open until someone closes it."}>
          <select id="home" value={home} onChange={(e) => { const n = Number(e.currentTarget.value); void save("/api/home", { after: n }, { home: n }); }}>
            {HOME_AFTER.map((n) => <option key={n} value={n}>{n ? minutes(n) : "Never"}</option>)}
          </select>
        </ChoiceRow>
        {saver ? (
          <ChoiceRow id="after" label="The screensaver starts" note={!after ? "Only with its button, next to Settings." : home ? undefined : "Only from the wall, so not while a page is open."}>
            <select id="after" value={after} onChange={(e) => { const n = Number(e.currentTarget.value); void save("/api/screensaver", { chosen: saver.id, settings: frame.screensaver.settings[saver.id] ?? {}, after: n }, { after: n }); }}>
              {SAVER_AFTER.map((n) => <option key={n} value={n}>{n ? minutes(n) : "Never"}</option>)}
            </select>
          </ChoiceRow>
        ) : <li class="choice"><span><b>The screensaver</b><small>None chosen yet.</small></span><button class="quiet small" onClick={onScreensaver}>Choose one</button></li>}
        {frame.people.length > 1 && (
          <ChoiceRow id="here" label="Who uses this screen" note={here ? "What's added here counts as theirs." : "It asks who you are when it matters, like for chores."}>
            <select id="here" value={here ?? ""} onChange={(e) => { const id = e.currentTarget.value || null; setAlwaysHere(id); setHere(id); }}>
              <option value="">Everyone</option>
              {frame.people.map((p) => <option key={p.id} value={p.id}>Always {p.name}</option>)}
            </select>
          </ChoiceRow>
        )}
      </ul>
      {error && <p class="error" role="alert">{error}</p>}
    </Page>
  );
}
