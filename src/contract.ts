import type { Look } from "./themes.ts";

/** The contract between the rails and a module (SPEC.md, sections 3 to 6), as types. */

/** "6x4" is 6 cells wide and 4 tall. "full" is a full page on the Frame; "away" is a page on /m. */
export type Size = string;

export interface ViewDef {
  id: string;
  sizes: Size[];
}

/** One thing people can set on each tile. The rails draw the form and keep the answers. */
export type SettingDef = {
  id: string;
  label: string;
  /** A short explanation under it. */
  hint?: string;
  /** The views that have it; all of them without this. */
  views?: string[];
} & (
  | { type: "text"; default: string }
  | { type: "switch"; default: boolean }
  | { type: "choice"; default: string; options: { value: string; label: string }[] }
  /** Like "Asia/Kolkata"; "" is the screen's own. */
  | { type: "timezone"; default: string }
  /**
   * Found by searching. The rails ask this module's server: GET <from>?q=<what was typed>, which is empty at first, and
   * it answers with a list of Found.
   */
  | { type: "lookup"; default: null; from: string }
);
export interface Found {
  /** For the module. */
  value: string;
  /** For people. */
  label: string;
}
/** A lookup nobody has filled in yet is null. */
export type SettingValue = string | boolean | Found | null;
export type SettingValues = Record<string, SettingValue>;

export interface Manifest {
  id: string;
  name: string;
  /** A sentence or two, shown in Settings. */
  description: string;
  version: string;
  contract: 1;
  views: ViewDef[];
  /** For each tile. What the whole module needs, such as an account, belongs in its setup screen. */
  settings: SettingDef[];
  setup: boolean;
  keys: unknown[];
  /** Shared state types. */
  reads: string[];
  writes: string[];
  /** Event types. */
  emits: string[];
  listens: string[];
}

export interface SharedRow<T = unknown> {
  type: string;
  id: string;
  /** The module that last wrote it. */
  by: string;
  at: string;
  data: T;
}

export interface StreamEvent<T = unknown> {
  type: string;
  from: string;
  at: string;
  data: T;
}

/** What server.js gets: `export default async function start(rails) { … return { fetch, stop } }`. */
export interface ServerRails {
  store: {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
    list(): Promise<{ key: string; value: unknown }[]>;
    delete(key: string): Promise<void>;
  };
  shared: {
    get(type: string, id: string): Promise<SharedRow | undefined>;
    /** A new row's id gets this module's id in front ("quick-entry:abc") if it isn't there already. */
    put(type: string, id: string, data: unknown): Promise<SharedRow>;
    list(type: string): Promise<SharedRow[]>;
    delete(type: string, id: string): Promise<void>;
  };
  emit(type: string, data: unknown): Promise<void>;
  /** Call during start, so events missed while stopped are delivered too. */
  on(type: string, handler: (event: StreamEvent<any>) => unknown): void;
  people(): Promise<{ id: string; name: string; color: string }[]>;
  /** Tells this module's open views to redraw. */
  refresh(): void;
}

export interface ModuleServer {
  /** Answers requests to /modules/<id>/…; the path arrives without that prefix. */
  fetch?(request: Request): Response | Promise<Response>;
  stop?(): unknown;
}

/** What views.js gets: `export function mount(el, frame) { … return cleanup }`. */
export interface ViewFrame {
  view: string;
  size: Size;
  cols: number;
  rows: number;
  /** Cell size in pixels. Text already scales with it: 1em is 0.3 of a cell. */
  cell: number;
  /** This tile's settings: every one its view has, defaults filled in. The view is drawn again when they change. */
  settings: SettingValues;
  /**
   * True where people are looking at what a view is like, not at a tile of their own. A view that would be empty until
   * it's set up can show made-up data then.
   */
  example: boolean;
  /** Asks this module's server: GET, or POST when there is a body. Returns the JSON answer. */
  call(path: string, body?: unknown): Promise<any>;
  /** Opens this module's full page, which gets the settings of the tile that opened it. */
  openFull(): void;
  close(): void;
  onRefresh(handler: () => void): void;
  /**
   * The theme reaches CSS by itself: see Vars in themes.ts for the variables, and light-dark() follows it too. These
   * two are for views that draw another way, such as on a canvas. Following the theme is optional.
   */
  isDark(): boolean;
  onTheme(handler: () => void): void;
}

/** One view on the wall. Without a place it's in the tray: kept, but not shown. */
export interface Tile {
  id: string;
  module: string;
  view: string;
  size: Size;
  x: number | null;
  y: number | null;
  /** Only what differs from the module's defaults. */
  settings: SettingValues;
}

/** What the builder changes, saved together. */
export interface Layout {
  grid: Density;
  /** The wall's screen in pixels. Any other screen shows the same wall, scaled to fit. */
  screen: { w: number; h: number };
  tiles: Tile[];
}

/** What a signed-in screen loads. */
export interface FrameState extends Layout {
  theme: string;
  modules: InstalledModule[];
  /** Default modules that aren't installed. */
  available: { name: string; link: string }[];
  themes: InstalledTheme[];
  /** Themes that came with the frame and were removed. */
  availableThemes: { name: string; link: string }[];
}

export interface InstalledTheme {
  id: string;
  name: string;
  description: string;
  version: string;
  link: string;
  commit: string | null;
  tag: string | null;
  hash: string;
  looks: (Look & { from: number })[];
  fonts: { family: string; weight: string; style: string; url: string }[];
}

/** What's at a module's link now, when that isn't what is installed. */
export interface Newer {
  version: string;
}

export interface InstalledModule {
  id: string;
  name: string;
  description: string;
  version: string;
  link: string;
  /** The commit it was installed from, when the link is to GitHub. */
  commit: string | null;
  /** The version tag that commit had. */
  tag: string | null;
  /** Which exact files are pinned; part of their address. */
  hash: string;
  views: ViewDef[];
  settings: SettingDef[];
  hasIcon: boolean;
  /** The link without its version tag, when it was added as one version, like "@v1.2.0". It isn't offered updates then. */
  held: string | null;
  /** The version an update replaced, which people can go back to. */
  previous: string | null;
  /** Why its server half isn't running, if it isn't. */
  error: string | null;
}

export const DENSITIES = [6, 12, 24] as const;
export type Density = (typeof DENSITIES)[number];
