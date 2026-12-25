import type { InstalledModule, SettingValues, Size } from "../contract.ts";
import { parseSize } from "../layout.ts";
import type { Look } from "../themes.ts";
import { ModuleView } from "./ModuleView.tsx";

interface Props {
  module: InstalledModule;
  view: string;
  size: Size;
  cell: number;
  look: Look;
  settings?: SettingValues;
  /** For picking between views: ones that aren't set up yet may show made-up data. */
  example?: boolean;
  /** Which of the theme's card colours to take, in themes that have several. */
  index?: number;
}

/** A tile to look at, at any scale: live, but nothing in it can be pressed. */
export function Preview({ module, view, size, cell, look, settings, example, index = 0 }: Props) {
  const { w, h } = parseSize(size)!;
  const card = look.cards && { "--card": look.cards[index % look.cards.length] };
  return (
    <div class="tile" inert style={{ ...look.vars, "--cell": `${cell}px`, colorScheme: look.dark ? "dark" : "light", color: "var(--ink)", fontFamily: "var(--font)", width: `${w * cell}px`, height: `${h * cell}px`, margin: 0, ...card }}>
      <ModuleView module={module} view={view} size={size} cols={w} rows={h} cell={cell} look={look} settings={settings} example={example} openFull={() => {}} close={() => {}} />
    </div>
  );
}
