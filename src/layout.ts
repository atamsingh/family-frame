import type { Density, Size, ViewDef } from "./contract.ts";

export interface Grid {
  cols: number;
  rows: number;
  /** Rows at the bottom that belong to the icon bar. */
  barRows: number;
  cell: number;
}

/** Square cells, with `density` of them along the screen's short side. */
export function gridFor(width: number, height: number, density: Density): Grid {
  const short = Math.min(width, height);
  const cell = Math.max(1, Math.floor(short / density));
  const long = Math.max(density, Math.floor(Math.max(width, height) / cell));
  const portrait = height >= width;
  return { cols: portrait ? density : long, rows: portrait ? long : density, barRows: density === 24 ? 2 : 1, cell };
}

export function parseSize(size: Size): { w: number; h: number } | null {
  const m = /^([1-9]\d?)x([1-9]\d?)$/.exec(size);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

export interface Tile {
  module: string;
  view: string;
  size: Size;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The fixed wall used until there is a builder: each module's first view that has a tile size, at the first of its
 * sizes that fits, in the first free spot. Views with no spot go to the tray.
 */
export function autoPlace(modules: { id: string; views: ViewDef[] }[], cols: number, rows: number) {
  const taken = Array.from({ length: Math.max(0, rows) }, () => new Array<boolean>(cols).fill(false));
  const spot = (w: number, h: number) => {
    for (let y = 0; y + h <= rows; y++)
      for (let x = 0; x + w <= cols; x++)
        if (taken.slice(y, y + h).every((row) => row.slice(x, x + w).every((t) => !t))) return { x, y };
    return null;
  };
  const tiles: Tile[] = [];
  const tray: { module: string; view: string }[] = [];
  for (const m of modules) {
    const v = m.views.find((view) => view.sizes.some(parseSize));
    if (!v) continue; // only full or away
    const sizes = v.sizes.flatMap((size) => {
      const p = parseSize(size);
      return p ? [{ size, ...p }] : [];
    });
    const found = sizes.map((s) => ({ s, at: spot(s.w, s.h) })).find((f) => f.at);
    if (!found) {
      tray.push({ module: m.id, view: v.id });
      continue;
    }
    const { s, at } = found;
    for (let y = at!.y; y < at!.y + s.h; y++) taken[y].fill(true, at!.x, at!.x + s.w);
    tiles.push({ module: m.id, view: v.id, size: s.size, ...at!, w: s.w, h: s.h });
  }
  return { tiles, tray };
}
