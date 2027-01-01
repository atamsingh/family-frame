import type { Service } from "./ai.ts";
import type { Collection, OwnDay } from "./seasons.ts";
import type { Look, Style } from "./themes.ts";

/** The contract between the rails and a module (SPEC.md, sections 3 to 6), as types. */

/** "6x4" is 6 cells wide and 4 tall. "full" is a full page on the Frame, "screensaver" covers the whole screen, "setup" is a page in Settings, "away" is a full page on a phone. */
export type Size = string;

export interface ViewDef {
  id: string;
  /** The ones to choose from. The first is what people get. */
  sizes: Size[];
  /** The smallest and largest tile, when it can also be anything in between. Both or neither. */
  min?: Size;
  max?: Size;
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
  | { type: "lookup"; default: null; from: string; several?: undefined }
  /** The same, for choosing any number of things. */
  | { type: "lookup"; default: Found[]; from: string; several: true }
);
export interface Found {
  /** For the module. */
  value: string;
  /** For people. */
  label: string;
}
/** A lookup nobody has filled in yet is null. */
export type SettingValue = string | boolean | Found | Found[] | null;
export type SettingValues = Record<string, SettingValue>;

/** An AI job a module has. People choose the key and the model for each one. */
export interface ModelDef {
  id: string;
  /** Shown to people: what it does, and how often. */
  for: string;
  /** Whether the module is useful without it. */
  optional: boolean;
  /** What the model has to be able to do: "json" for answers in an exact shape, "pictures" to look at them, "tools" for `work`. */
  needs: AiSkill[];
  /** How good a model it takes, to help people choose by budget. */
  size: "small" | "large";
  /** A model that works well, by service. */
  suggest: Partial<Record<Service, string>>;
}
export const AI_SKILLS = ["json", "pictures", "tools"] as const;
export type AiSkill = (typeof AI_SKILLS)[number];
/** A key for anything that isn't AI. The module gets it as it is. */
export interface KeyDef {
  id: string;
  for: string;
  optional: boolean;
}

/** A program people run somewhere else, like at home, that talks to this module's server half. */
export interface HelperDef {
  id: string;
  /** Shown to people: what it's for, and where to run it. */
  for: string;
  /** Whether the module is useful without it. */
  optional: boolean;
  /** How to set it up, in order, next to where people make its connection code. `run` is a command they can copy. */
  steps?: { text: string; run?: string }[];
}

/** "look" changes nothing, "change" adds or changes something, "remove" takes something away. */
export type ActionKind = "look" | "change" | "remove";
/** Something an assistant, like Claude, can do with a module. The rails check what it sends and who's allowed. */
export interface ActionDef {
  id: string;
  /** For people: what it does, like "Add an item". */
  title: string;
  /** For the assistant: what it does, when to use it, and what comes back. */
  description: string;
  kind: ActionKind;
  /** Off for every key until someone ticks it for that key: for what's private, like a picture from a camera. */
  private?: true;
  /** JSON Schema of an object. A text property with the format "person" takes a name and gives the module an id. */
  input: Record<string, any>;
}
/** `data` is base64. */
export interface Picture {
  type: "image/jpeg" | "image/png" | "image/webp";
  data: string;
}
/** What an action returns to show pictures, instead of plain JSON. */
export interface Pictures {
  /** What's in them, like which camera and when. */
  text: string;
  pictures: Picture[];
}
/** Which assistant did something, and for whom. */
export interface Actor {
  /** Whose key it uses: a person's id. */
  person: string;
  /** What that key is called, like "Claude". */
  name: string;
}

/** Something another module can tell: one of its "look" actions that isn't private. */
export interface Askable {
  /** What to give to `rails.look`, like "chores_due". */
  name: string;
  /** Which module's it is, and what people call that. */
  module: string;
  of: string;
  title: string;
  description: string;
  input: Record<string, any>;
}
/** Something AI can do while it works. */
export interface Tool {
  name: string;
  description: string;
  /** JSON Schema of an object. */
  input: Record<string, any>;
  /** Does it, and gives the answer: any JSON. An error's message goes to the AI, which can try something else. */
  run(input: any): unknown;
}
/** An action of another module that people let this one use, ready to hand to `work`. */
export type ModuleTool = Askable & Tool & { kind: ActionKind };

export const TAKES = ["pictures", "text", "json"] as const;
/** Where things outside the frame can send something to a module, once people have made a key for them. */
export interface AddressDef {
  id: string;
  /** For people: what it's for, and what happens with what arrives. */
  for: string;
  takes: (typeof TAKES)[number][];
  /** A short address of its own, like "photos" for /photos. When another module has it already, the usual one is used. */
  path: string | null;
  /** The question over a field where people say more about a sender, for the module. Without it there's no field. */
  note: string | null;
}
/** What arrived at one of a module's addresses. */
export interface Parcel {
  text: string;
  pictures: Picture[];
  /** Undefined when it wasn't JSON. */
  json?: unknown;
  from: {
    /** Stays the same when people change its name. */
    id: string;
    name: string;
    /** Who made its key: a person's id. */
    person: string;
    /** What they wrote about it, or "". */
    note: string;
  };
}

export interface Manifest {
  id: string;
  name: string;
  /** A sentence or two, shown in Settings. */
  description: string;
  version: string;
  contract: 1;
  views: ViewDef[];
  /** For each tile. What the whole module needs, such as an account, belongs in its "setup" view. */
  settings: SettingDef[];
  models: ModelDef[];
  keys: KeyDef[];
  helpers: HelperDef[];
  actions: ActionDef[];
  /** Whether it uses `rails.look`. */
  looks: boolean;
  /** Whether it uses `rails.tools`. */
  uses: boolean;
  addresses: AddressDef[];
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

export interface Asking {
  /** What the model should be or know, before the prompt. */
  system?: string;
  /** For it to look at. At most 6, and 7 MB each. */
  pictures?: Picture[];
}
/** What AI did while it worked. */
export interface Worked {
  /** What it said at the end. */
  text: string;
  /** Each tool it used, in order, with the answer or what went wrong. */
  did: { name: string; input: any; answer?: unknown; error?: string }[];
  /** False when it was stopped because it needed too many rounds. */
  done: boolean;
}
/** One of a module's AI jobs, with the key and model people chose for it. */
export interface Model {
  /** Whether a key and a model have been chosen. */
  ready: boolean;
  text(prompt: string, options?: Asking): Promise<string>;
  /** An answer in exactly this shape, given as JSON Schema. Every property is always filled in. */
  json(prompt: string, schema: object, options?: Asking): Promise<any>;
  /**
   * Lets it use tools until it's done. Each round is a question that costs money: 8 at most, or `rounds`, up to 20. When
   * it fails halfway, the error's `did` says what was done already.
   */
  work(prompt: string, options: Asking & { tools: Tool[]; rounds?: number }): Promise<Worked>;
}

/** One of a module's helpers. Views get onRefresh when it connects or goes away. */
export interface Helper {
  readonly connected: boolean;
  /** Asks it something, any JSON, and gives you its answer. Fails when it isn't there, doesn't answer, or says it can't. */
  ask(body: unknown, options?: { seconds?: number }): Promise<any>;
  /** Hears what it says by itself. What you return is its answer. */
  on(handler: (body: any) => unknown): void;
}

/** What server.js gets: `export default async function start(rails) { … return { fetch, stop } }`. */
export interface ServerRails {
  store: {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
    list(): Promise<{ key: string; value: unknown }[]>;
    delete(key: string): Promise<void>;
  };
  /** For what people give the module that opens something else, like a calendar's private link. Encrypted in the database. */
  secrets: {
    get(name: string): Promise<string | undefined>;
    put(name: string, text: string): Promise<void>;
    /** Only the names. */
    list(): Promise<string[]>;
    delete(name: string): Promise<void>;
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
  people(): Promise<Person[]>;
  /** The family's time zone, like "Asia/Kolkata". What day it is depends on it, not on where the server runs. */
  timezone(): Promise<string>;
  /** One of the AI jobs in "models". The module is started again when someone changes its key or model. */
  model(id: string): Model;
  /** The key chosen for one of "keys", or null. */
  key(id: string): Promise<string | null>;
  /** One of "helpers": a program outside the frame that belongs to this module. */
  helper(id: string): Helper;
  /** What the other modules can tell right now. Needs `"looks": true`. */
  looks(): Promise<Askable[]>;
  /** Asks one of them, and gives its answer. An error's message is written for people. */
  look(name: string, input?: object): Promise<any>;
  /**
   * What people let this module do with the others, like they choose for an assistant. Nothing until they have. Needs
   * `"uses": true`. `for` is who it's done for, like a parcel's `from.person`.
   */
  tools(options?: { for?: string }): Promise<ModuleTool[]>;
  /** Tells this module's open views to redraw. */
  refresh(): void;
}

export interface ModuleServer {
  /** Answers requests to /modules/<id>/…; the path arrives without that prefix. */
  fetch?(request: Request): Response | Promise<Response>;
  /** One for each of "actions", by id. What it returns is the answer, any JSON. An error's message goes to the assistant. */
  actions?: Record<string, (input: any, by: Actor) => unknown>;
  /** One for each of "addresses", by id. What it returns is one short line for the sender. So is an error's message. */
  addresses?: Record<string, (parcel: Parcel) => unknown>;
  stop?(): unknown;
}

/** What views.js gets: `export function mount(el, frame) { … return cleanup }`. */
export interface ViewFrame {
  view: string;
  size: Size;
  cols: number;
  rows: number;
  /** Cell size in pixels. Text already scales with it: 1em is 0.3 of a cell, times `text`. */
  cell: number;
  /**
   * How large someone wants this tile's letters, 1 being as you make them. Anything in `em` follows by itself, so it's only for
   * letters that are fitted to the room. In CSS it's `var(--text-scale)`. The view is drawn again when it changes.
   */
  text: number;
  /** This tile's settings: every one its view has, defaults filled in. The view is drawn again when they change. */
  settings: SettingValues;
  /**
   * True where people are looking at what a view is like, not at a tile of their own. A view that would be empty until
   * it's set up can show made-up data then.
   */
  example: boolean;
  /** Asks this module's server: GET, or POST when there is a body. Returns the JSON answer. */
  call(path: string, body?: unknown): Promise<any>;
  /** Opens this module's full page, which gets the settings of the tile that opened it, and `opened` as frame.opened. */
  openFull(opened?: unknown): void;
  /** In a full page: what the tile gave to openFull, or null. */
  opened: unknown;
  /** Opens this module's setup screen, in Settings. Does nothing without one. */
  openSetup(): void;
  /** False on a phone or screen with a link that doesn't let people set modules up. Leave out what belongs to your setup then. */
  maySetUp: boolean;
  /**
   * A full page goes back to the wall when nobody has touched the screen for two minutes, or ten with something half
   * written. `true` keeps it open, like while a film plays, until `false` or until it's closed.
   */
  stayOpen(stay: boolean): void;
  /**
   * From a full page: the whole screen, with the icon bar away, like for a film. It isn't mounted again, and `cols` and
   * `rows` stay as they were. `false`, or closing the page, brings the bar back.
   */
  fillScreen(fill: boolean): void;
  /** From a full page to the wall, or to the home page on a phone. From the setup screen to where it was opened. */
  close(): void;
  onRefresh(handler: () => void): void;
  /**
   * Whoever is using this screen, for saving their id with what they add. When the frame can't tell, it asks, and
   * remembers the answer for every module until the screen is left alone. Null when they skip it. `true` asks again.
   */
  who(again?: boolean): Promise<Who | null>;
  /**
   * Asks about something that's already there, like "Who wrote this?". A person's id, null for nobody, or undefined when
   * they close it. It doesn't change who the frame thinks is here.
   */
  pick(question?: string): Promise<string | null | undefined>;
  /** The family. `onRefresh` runs when it changes. */
  people(): Person[];
  /** Someone's initial on their colour, 1.5em wide. Null for an id that isn't in the family any more. */
  face(person: string | { name: string; color: string }): HTMLElement | null;
  /**
   * The theme reaches CSS by itself: see Vars in themes.ts for the variables, and light-dark() follows it too. These
   * two are for views that draw another way, such as on a canvas. Following the theme is optional.
   */
  isDark(): boolean;
  onTheme(handler: () => void): void;
}

/** Someone in the family. */
export interface Person {
  id: string;
  name: string;
  /** One of PERSON_COLORS. */
  color: string;
}
export type Member = Person & { signsIn: boolean };

/**
 * Who is using a screen, and how the frame knows: they're the only one in the family, the screen is always theirs, or
 * they tapped their face. Other ways may come, like a phone nearby, a camera or a voice. None of these is proof.
 */
export interface Who {
  id: string;
  how: "only" | "always" | "tap" | (string & {});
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
  /** How large its letters are, in percent. Not there when they're as its module makes them. */
  text?: number;
}
/** The smallest and largest letters people can choose for a tile, in percent, and the steps between them. */
export const TEXT = { least: 60, most: 160, step: 10 };

export const SIDES = ["bottom", "top", "left", "right"] as const;
/** The icon bar. Modules that aren't in `order` come after the ones that are. */
export interface Bar {
  side: (typeof SIDES)[number];
  order: string[];
  hidden: string[];
}

/** What the builder changes, saved together. */
export interface Layout {
  grid: Density;
  /** The wall's screen in pixels. Any other screen shows the same wall, scaled to fit. */
  screen: { w: number; h: number };
  tiles: Tile[];
  bar: Bar;
}

/** A phone's home page, at /m: always 6 cells wide and as long as what's on it, with the icon bar below. */
export type PhoneLayout = Pick<Layout, "tiles" | "bar">;

/** Minutes without a touch before the screensaver starts by itself; 0 is never. */
export const SAVER_AFTER = [0, 2, 5, 10, 15, 30, 60];
export interface ScreensaverChoice {
  /** A module's id, "theme:" and a theme's, ":seasons", or null for none. */
  chosen: string | null;
  after: number;
  /** By screensaver, so one that was set up stays that way while another is chosen. */
  settings: Record<string, SettingValues>;
}

/** Minutes without a touch before a page that's left open goes back to the wall; 0 is never. */
export const HOME_AFTER = [1, 2, 5, 10, 30, 0];

/** What a signed-in screen loads. */
/** What people choose about the seasons. */
export interface SeasonsChoice {
  /** Whether the wall wears the day's theme. */
  look: boolean;
  /** Whether what's new at the link comes by itself. */
  auto: boolean;
  /** The days this family doesn't keep. */
  off: string[];
  own: OwnDay[];
}
export interface Seasons extends SeasonsChoice, Omit<Collection, "screensaver"> {
  link: string;
  hash: string;
  /** Where the screensaver's script is, if there's one. */
  screensaver: string | null;
  /** The family's date, as 2026-12-29. */
  date: string;
  /** What today is, if it's anything: a day of the collection or one of their own. */
  today: { id: string; name: string; theme: string } | null;
  /** What the screensaver gets. */
  saver: { id: string; name: string; [more: string]: unknown } | null;
  /** Why the last look for something new didn't work. */
  problem: string | null;
}

/** A screen besides the wall, like a tablet in the hall. It's at /pages/ and its id. */
export interface Screen extends Layout {
  /** What's in its address. */
  id: string;
  name: string;
  /** Around the wall and between its tiles, as in `Style`. */
  space: Pick<Style, "edge" | "gap">;
  /** The modules it shows, by id. Ones that are added later aren't included. */
  pages: string[];
  /** Whether its modules can also be set up there when it's opened with a link. */
  setup: boolean;
  /** Whether there's a link that opens it without signing in. The link is only shown when it's made. */
  linked: boolean;
  /** About when its link was last used. */
  used: string | null;
}

export interface FrameState extends Layout {
  /** Whether modules can be set up here: always when someone's signed in, and with a link only if it was switched on. */
  maySetUp: boolean;
  /** All but the wall and one's own phone. */
  screens: Screen[];
  /** Null until someone arranges it: it follows the wall then (`phoneOf` in layout.ts). */
  phone: PhoneLayout | null;
  home: number;
  screensaver: ScreensaverChoice;
  /** What the wall wears now. */
  theme: string;
  /** The one people picked: what it wears when no season dresses it up. */
  ownTheme: string;
  style: Style;
  people: Member[];
  /** Null until a screen has said where it is. */
  timezone: string | null;
  modules: InstalledModule[];
  /** Default modules that aren't installed. */
  available: { name: string; link: string }[];
  themes: InstalledTheme[];
  /** Themes that came with the frame and were removed. */
  availableThemes: { name: string; link: string }[];
  /** The themes of its days are in `themes` too, with "season:" in front. `theme` is what the wall wears now. */
  seasons: Seasons | null;
}

/** Someone's phone that comes in with a link instead of a login. The link is only shown when it's made. */
export interface LinkedPhone {
  id: string;
  name: string;
  /** Whose it is. */
  person: string;
  /** The modules it can open, by id. Ones that are added later aren't included. */
  pages: string[];
  /** Whether those can also be set up there. */
  setup: boolean;
  /** Null until someone arranges it: it follows the owner's own phone then (`homeFor` in layout.ts). */
  home: PhoneLayout | null;
  /** About when it was last used. */
  used: string | null;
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
  /** Where its screensaver's script is, if it has one. */
  screensaver: string | null;
}

/** What's at a module's or theme's link now, when that isn't what is installed. */
export interface Newer {
  version: string;
}

/** A key in Settings. The key itself never leaves the server. */
export interface SavedKey {
  id: string;
  name: string;
  service: Service | "other";
  /** Its last few characters, to tell two apart. */
  ending: string;
  /** The model it uses unless a module has another. */
  model: string | null;
  /** The modules that use it, by id. */
  modules: string[];
}
/** Something a module asks for, and what was chosen. */
export type ModuleNeed = { id: string; for: string; optional: boolean; key: string | null } & (
  | { kind: "key" }
  | { kind: "model"; size: "small" | "large"; needs: AiSkill[]; suggest: Partial<Record<Service, string>>; model: string | null; using: string | null }
);

/** A key that lets an assistant use the frame. The key itself is shown once. */
export interface AccessKey {
  id: string;
  name: string;
  /** Its last few characters. */
  ending: string;
  /** Who made it: a person's id. */
  person: string;
  /** "change" is also for removing. */
  can: "look" | "change";
  /** Modules it can't use, by id. Ones that are added later it can. */
  without: string[];
  /** Private actions it may do, like "cameras_picture". Without being here, it can't. */
  also: string[];
  /** About when it was last used. */
  used: string | null;
}
/** What someone chose for an assistant, or for a module that uses others: how much it may do, and with which modules. */
export type Allowed = Pick<AccessKey, "can" | "without" | "also">;

/** Minutes between two things from one sender that are let through. 0 is all of them. */
export const EVERY = [0, 5, 15, 60, 240];
/** Something outside that may send to one of a module's addresses. Its key is shown once. */
export interface Sender {
  id: string;
  name: string;
  note: string;
  person: string;
  every: number;
  ending: string;
  used: string | null;
}
/** `at` is where to send to, like "/in/photos". */
export type ModuleAddress = AddressDef & { at: string; senders: Sender[] };

/** "new": it has no connection code yet. "away": it has one, but it isn't connected now. */
export type ModuleHelper = HelperDef & { state: "new" | "away" | "connected" };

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
  needs: ModuleNeed[];
  helpers: ModuleHelper[];
  /** What assistants can do with it. */
  actions: Pick<ActionDef, "id" | "title" | "kind" | "private">[];
  /** Whether it can ask other modules what they know. */
  looks: boolean;
  /** Whether it can use other modules, as far as people let it. */
  uses: boolean;
  /** What they let it do; null until they've chosen. */
  may: Allowed | null;
  addresses: ModuleAddress[];
  /** How much AI it has used this month: questions, and tokens in and out. */
  usage: { asked: number; in: number; out: number } | null;
  /** Why its server half isn't running, if it isn't. */
  error: string | null;
}

export const DENSITIES = [6, 12, 24] as const;
export type Density = (typeof DENSITIES)[number];
