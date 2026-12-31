import type { ComponentChildren } from "preact";
import type { FrameState } from "../contract.ts";
import { screensaverOf } from "../layout.ts";
import { Icon, Page } from "./parts.tsx";
import { ScreensaverPage } from "./ScreensaverPage.tsx";
import { SeasonsPage } from "./SeasonsPage.tsx";
import { StylePanel } from "./StylePanel.tsx";
import { useHour } from "./theme.ts";
import { ThemesPage } from "./ThemesPage.tsx";

/** What opens from the page with the themes. */
export type Part = "adjust" | "seasons" | "screensaver";

/** How it all looks: the theme, and a row for everything on top of it that says how that is now. */
export function LookPage({ frame, part, onOpen, onAdd }: { frame: FrameState; part: Part | null; onOpen(part: Part | null): void; onAdd(): void }) {
  const hour = useHour();
  const back = { back: "Look", onBack: () => onOpen(null) };
  if (part === "adjust") return <Page title="Adjust" {...back}><StylePanel frame={frame} hour={hour} /></Page>;
  if (part === "seasons") return <SeasonsPage frame={frame} onAdd={onAdd} {...back} />;
  if (part === "screensaver") return <ScreensaverPage frame={frame} onAdd={onAdd} {...back} />;
  const { seasons: s } = frame;
  const kept = s && s.days.filter((d) => !s.off.includes(d.id)).length + s.own.length;
  const row = (to: Part, name: string, now: ComponentChildren) => (
    <li><button onClick={() => onOpen(to)}><span class="what"><b>{name}</b><small>{now}</small></span><Icon name="next" /></button></li>
  );
  return (
    <ThemesPage frame={frame} onSeasons={() => onOpen("seasons")} onAdd={onAdd}>
      <ul class="rows">
        {row("adjust", "Adjust", "Light or dark, the background, and how see-through tiles are")}
        {row("seasons", "Seasons", !s ? "Dress up the wall for the time of year" : !s.look ? "Off" : `${s.today ? `${s.today.name} now` : "Nothing special today"}, ${kept} day${kept === 1 ? "" : "s"} kept`)}
        {row("screensaver", "Screensaver", screensaverOf(frame)?.name ?? "None")}
      </ul>
    </ThemesPage>
  );
}
