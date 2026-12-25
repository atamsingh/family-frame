import { useMemo } from "preact/hooks";
import type { SettingDef, SettingValues } from "../contract.ts";
import { MAX_TEXT } from "../settings.ts";

/** Browsers still list these places under old names. Both names work everywhere. */
const RENAMED: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara", "America/Godthab": "America/Nuuk", "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Atlantic/Faeroe": "Atlantic/Faroe", "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton", "Pacific/Ponape": "Pacific/Pohnpei", "Pacific/Truk": "Pacific/Chuuk",
};
const current = (zone: string) => RENAMED[zone] ?? zone;
const place = (zone: string) => zone.split("/").slice(1).reverse().join(", ").replaceAll("_", " ") || zone;

function offsetNow(zone: string) {
  const name = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts().find((p) => p.type === "timeZoneName")!.value;
  return name.replace("GMT", "") || "+0";
}

function TimeZones({ id, value, onChange }: { id: string; value: string; onChange(value: string): void }) {
  const groups = useMemo(() => {
    const all = new Set(Intl.supportedValuesOf("timeZone").map(current));
    if (value) all.add(current(value));
    const by = new Map<string, { zone: string; label: string }[]>();
    for (const zone of all) {
      const area = zone.includes("/") ? zone.split("/")[0] : "Other";
      by.set(area, [...(by.get(area) ?? []), { zone, label: `${place(zone)} (${offsetNow(zone)})` }]);
    }
    for (const list of by.values()) list.sort((a, b) => a.label.localeCompare(b.label));
    return [...by].sort(([a], [b]) => a.localeCompare(b));
  }, [value]);
  return (
    <select id={id} value={current(value)} onChange={(e) => onChange(e.currentTarget.value)}>
      <option value="">Same as this screen</option>
      {groups.map(([area, zones]) => (
        <optgroup key={area} label={area}>{zones.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}</optgroup>
      ))}
    </select>
  );
}

/** The form for one tile's settings, drawn from what its module says it has. */
export function TileSettings({ tile, defs, values, onChange }: { tile: string; defs: SettingDef[]; values: SettingValues; onChange(id: string, value: string | boolean): void }) {
  return (
    <div class="fields">
      {defs.map((d) => {
        const id = `setting-${tile}-${d.id}`;
        const value = values[d.id];
        const set = (v: string | boolean) => onChange(d.id, v);
        return (
          <div key={id} class={d.type}>
            <label for={id}>{d.label}</label>
            {d.type === "switch" && <input id={id} type="checkbox" role="switch" checked={value as boolean} onChange={(e) => set(e.currentTarget.checked)} />}
            {d.type === "text" && <input id={id} value={value as string} maxLength={MAX_TEXT} autocomplete="off" onInput={(e) => set(e.currentTarget.value)} />}
            {d.type === "choice" && (
              <select id={id} value={value as string} onChange={(e) => set(e.currentTarget.value)}>
                {d.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
            {d.type === "timezone" && <TimeZones id={id} value={value as string} onChange={set} />}
            {d.hint && <small>{d.hint}</small>}
          </div>
        );
      })}
    </div>
  );
}
