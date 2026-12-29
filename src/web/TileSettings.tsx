import { useEffect, useMemo, useState } from "preact/hooks";
import type { Found, SettingDef, SettingValue, SettingValues } from "../contract.ts";
import { MAX_SEVERAL, MAX_TEXT, isFound } from "../settings.ts";
import { api } from "./api.ts";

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

/** `empty` is what no choice is called; without it, there has to be one. */
export function TimeZones({ id, label, value, empty, onChange }: { id: string; label?: string; value: string; empty?: string; onChange(value: string): void }) {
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
    <select id={id} aria-label={label} value={current(value)} onChange={(e) => onChange(e.currentTarget.value)}>
      {empty && <option value="">{empty}</option>}
      {groups.map(([area, zones]) => (
        <optgroup key={area} label={area}>{zones.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}</optgroup>
      ))}
    </select>
  );
}

/** A search box whose answers come from the module's server. */
function Lookup({ id, address, value, not, onChange }: { id: string; address: string; value: Found | null; not?: Found[]; onChange(value: Found | null): void }) {
  /** What's being typed; null when they aren't searching. */
  const [query, setQuery] = useState<string | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (query === null) return;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        const answer = await api<unknown>("GET", `${address}?q=${encodeURIComponent(query.trim())}`);
        if (gone) return;
        setFound(Array.isArray(answer) ? answer.filter(isFound).slice(0, 50) : []);
        setError(null);
      } catch (e) {
        if (!gone) setError((e as Error).message);
      }
    }, query ? 300 : 0);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, address]);

  const left = found?.filter((f) => !not?.some((n) => n.value === f.value));
  const stop = () => {
    setQuery(null);
    setFound(null);
    setError(null);
  };
  const pick = (f: Found | null) => {
    onChange(f);
    stop();
  };
  return (
    <>
      <div class="search">
        <input
          id={id} type="search" autocomplete="off" spellcheck={false} placeholder={not ? "Add" : "Search"} value={query ?? value?.label ?? ""}
          onFocus={(e) => {
            e.currentTarget.select();
            if (query === null) setQuery("");
          }}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && left?.length) pick(left[0]);
            else if (e.key === "Escape") stop();
          }}
        />
        {value && <button class="quiet" onClick={() => pick(null)}>Clear</button>}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      {!error && left && (left.length > 0 || query?.trim()) && (
        <ul class="found" aria-label="Found">
          {left.map((f) => <li key={f.value + f.label}><button onClick={() => pick(f)}>{f.label}</button></li>)}
          {!left.length && <li class="hint">Nothing found.</li>}
        </ul>
      )}
    </>
  );
}

/** The same search, for a list of things. */
function Several({ id, address, value, onChange }: { id: string; address: string; value: Found[]; onChange(value: Found[]): void }) {
  return (
    <>
      {value.length > 0 && (
        <ul class="several">
          {value.map((f) => (
            <li key={f.value}><button class="quiet" aria-label={`Remove ${f.label}`} onClick={() => onChange(value.filter((v) => v.value !== f.value))}>{f.label} <span aria-hidden="true">×</span></button></li>
          ))}
        </ul>
      )}
      {/* A new one each time, so the box is empty again. */}
      {value.length < MAX_SEVERAL && <Lookup key={value.length} id={id} address={address} value={null} not={value} onChange={(f) => f && onChange([...value, f])} />}
    </>
  );
}

/** The form for one tile's settings, drawn from what its module says it has. */
export function TileSettings({ module, tile, defs, values, onChange }: {
  module: string; tile: string; defs: SettingDef[]; values: SettingValues; onChange(id: string, value: SettingValue): void;
}) {
  return (
    <div class="fields">
      {defs.map((d) => {
        const id = `setting-${tile}-${d.id}`;
        const value = values[d.id];
        const set = (v: SettingValue) => onChange(d.id, v);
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
            {d.type === "timezone" && <TimeZones id={id} empty="Same as this screen" value={value as string} onChange={set} />}
            {d.type === "lookup" && d.several && <Several id={id} address={`/modules/${module}/${d.from}`} value={value as Found[]} onChange={set} />}
            {d.type === "lookup" && !d.several && <Lookup id={id} address={`/modules/${module}/${d.from}`} value={value as Found | null} onChange={set} />}
            {d.hint && <small>{d.hint}</small>}
          </div>
        );
      })}
    </div>
  );
}
