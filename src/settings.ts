import type { Found, SettingDef, SettingValue, SettingValues } from "./contract.ts";

/** "" is a time zone too: the screen's own. */
export function isTimeZone(zone: string) {
  if (!zone) return true;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export const MAX_TEXT = 200;
/** How many things one setting can have. */
export const MAX_SEVERAL = 30;

export const isFound = (v: any): v is Found => [v?.value, v?.label].every((s) => typeof s === "string" && s && s.length <= MAX_TEXT);

const bare = ({ value, label }: Found): Found => ({ value, label });

export function fits(def: SettingDef, value: unknown): value is SettingValue {
  switch (def.type) {
    case "switch": return typeof value === "boolean";
    case "text": return typeof value === "string" && value.length <= MAX_TEXT;
    case "choice": return def.options.some((o) => o.value === value);
    case "lookup":
      if (!def.several) return value === null || isFound(value);
      return Array.isArray(value) && value.length <= MAX_SEVERAL && value.every(isFound) && new Set(value.map((v) => v.value)).size === value.length;
    case "timezone": return typeof value === "string" && value.length <= 60 && isTimeZone(value);
  }
}

/** The settings a tile showing this view can have. */
export const settingsOf = (module: { settings: SettingDef[] }, view: string) => module.settings.filter((s) => !s.views || s.views.includes(view));

/**
 * What to keep of a tile's settings: only what differs from the module's defaults, so the rest follows the module when
 * it changes. Anything the module doesn't have (any more) is dropped.
 */
export function keepSettings(defs: SettingDef[], values: unknown): SettingValues {
  const given = (values && typeof values === "object" ? values : {}) as Record<string, unknown>;
  return Object.fromEntries(defs.flatMap((d) => {
    const v = Object.hasOwn(given, d.id) ? given[d.id] : undefined;
    if (!fits(d, v) || v === d.default || (Array.isArray(v) && !v.length)) return [];
    return [[d.id, Array.isArray(v) ? v.map(bare) : isFound(v) ? bare(v) : v]];
  }));
}

/** What the view gets: every setting it has, with defaults for those nobody changed. */
export const fillSettings = (defs: SettingDef[], values: unknown): SettingValues =>
  ({ ...Object.fromEntries(defs.map((d) => [d.id, d.default])), ...keepSettings(defs, values) });
