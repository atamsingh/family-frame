import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import type { InstalledModule } from "../contract.ts";

const PATHS = {
  back: "M14.5 5.5L8 12l6.5 6.5",
  next: "M9.5 5.5L16 12l-6.5 6.5",
  wall: "M4 4h7v9H4zM14 4h6v5h-6zM14 12h6v8h-6zM4 16h7v4H4z",
  phone: "M8 3.500h8a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM11 17.500h2",
  themes: "M12 3.5a8.5 8.5 0 1 0 0 17c1.6 0 2-1 1.6-2-.6-1.500 0-2.700 1.700-2.700h2.200c1.900 0 3-1.300 3-3.300 0-5-3.800-9-8.500-9zM7.700 11.500v.01M10.500 7.700v.01M15 8v.01",
  modules: "M4 4h7v7H4zM13.500 13.500h6.500V20h-6.500zM4 14h6.500v6H4zM16.800 3.500v7M13.300 7h7",
  screens: "M3.500 4.500h11v9h-11zM17 8.500h3.500v11H15v-3M7 17.500h4M9 13.500v4",
  people: "M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 19.500c.6-3.300 3.200-5 6.500-5s5.900 1.700 6.500 5M15.500 4.800a3.500 3.500 0 0 1 0 6.400M18 14.900c1.900.700 3.100 2.200 3.500 4.600",
  plug: "M9 3.500v4M15 3.500v4M6.500 7.500h11v3.500a5.500 5.500 0 0 1-11 0zM12 16.500v4",
  season: "M5 19C5 10 10 5 19.500 4.500 20 14 14.500 19 8 18.500M5 20.500c1-4.500 4-8 8.500-10.500",
  moon: "M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z",
  assistant: "M5 5h14v11h-7l-4.500 3.500V16H5zM9 10.500v.01M12 10.500v.01M15 10.500v.01",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.8-3.700 3.800-5.500 7.500-5.500s6.700 1.800 7.500 5.500",
  check: "M5 12.500l4.500 4.500L19 7.500",
  plus: "M12 5v14M5 12h14",
  down: "M5.5 9.5L12 16l6.5-6.5",
  upward: "M5.5 14.5L12 8l6.5 6.5",
  key: "M14.5 9.5L4 20M4 20v-3M4 20h3M8 16l2 2M17 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** A module's own icon, in the theme's colours, or its first letter. */
export const ModuleIcon = ({ module: m }: { module: InstalledModule }) =>
  m.hasIcon ? <i class="icon" style={{ "--icon": `url(/module-files/${m.id}/${m.hash}/icon.svg)` }} /> : <span class="letter" aria-hidden="true">{m.name[0]}</span>;

/** One page of Settings. `onBack` is for pages inside another. */
export function Page({ title, back, onBack, children }: { title: string; back?: string; onBack?(): void; children: ComponentChildren }) {
  return (
    <>
      {onBack && <button class="up" onClick={onBack}><Icon name="back" /> {back}</button>}
      <h1>{title}</h1>
      {children}
    </>
  );
}

/** Where something came from, for people. */
export const origin = ({ link }: { link: string }) => (link.startsWith("builtin:") ? "Came with this frame" : link);

/** Runs one thing at a time, and keeps what went wrong. */
export function useWork() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return {
    busy, error,
    /** `what` says which button is working. */
    run: async <T,>(what: string, work: () => Promise<T>): Promise<T | undefined> => {
      setBusy(what);
      setError(null);
      try {
        return await work();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(null);
      }
    },
  };
}

/** A field for a link. One that's always there has no `onClose`. */
export function LinkForm({ action, hint, from = "", onLink, onClose }: { action: [does: string, doing: string]; hint: string; from?: string; onLink(link: string): Promise<unknown>; onClose?(): void }) {
  const [link, setLink] = useState(from);
  const { busy, error, run } = useWork();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => void (onClose && field.current!.select()), []);
  return (
    <form
      class="add-link"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run("link", async () => (await onLink(link), true))) onClose?.();
      }}
    >
      <label for="link">GitHub repo or link</label>
      <div>
        <input id="link" ref={field} required disabled={!!busy} autocomplete="off" autocapitalize="off" spellcheck={false} placeholder="owner/repo" value={link} onInput={(e) => setLink(e.currentTarget.value)} />
        <button class="primary" disabled={!!busy}>{busy ? action[1] : action[0]}</button>
        {onClose && <button type="button" class="quiet" disabled={!!busy} onClick={onClose}>Cancel</button>}
      </div>
      {error ? <p class="error" role="alert">{error}</p> : <p class="hint">{hint}</p>}
    </form>
  );
}

/** Something to paste somewhere else, like a command. */
export function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="command">
      <code>{text}</code>
      {/* Without a clipboard, on a plain http address, a press on the text selects all of it. */}
      {navigator.clipboard && <button type="button" class="quiet small" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button>}
    </div>
  );
}

/** One setting with a few answers, as a row. It's saved when it's changed. */
export function ChoiceRow({ id, label, note, children }: { id: string; label: string; note?: string; children: ComponentChildren }) {
  return (
    <li class="choice">
      <label for={id}><b>{label}</b>{note && <small>{note}</small>}</label>
      {children}
    </li>
  );
}

/** Whether modules can be set up on something that came in with a link. */
export function MaySetUp({ id, on, busy, onChange }: { id: string; on: boolean; busy: boolean; onChange(on: boolean): void }) {
  return (
    <div class="switch">
      <label for={id}><b>Modules can be set up here</b></label>
      <input id={id} type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => onChange(e.currentTarget.checked)} />
      <small>{on ? "Whoever has the link can also change accounts, calendars, cameras and the like." : "People can use them, but not change their accounts, calendars, cameras and the like."}</small>
    </div>
  );
}

/** What was picked out of a longer list, by name. The list itself opens when someone wants to change it. */
export function Picked({ label, names, none, open: start = false, children }: { label: string; names: string[]; none: string; open?: boolean; children: ComponentChildren }) {
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <b id={id}>{label}</b>
      {open ? children : (
        <div class="picks">
          {names.length ? names.map((n) => <span key={n}>{n}</span>) : <small>{none}</small>}
          <button type="button" class="quiet small" onClick={() => setOpen(true)}>Change</button>
        </div>
      )}
      {open && !start && <button type="button" class="quiet small" onClick={() => setOpen(false)}>Done</button>}
    </div>
  );
}

/** About when something was last used, for the end of a line. */
export const when = (used: string | null) => {
  if (!used) return "not used yet";
  const days = Math.floor((Date.now() - Date.parse(used)) / 86_400_000);
  return days < 1 ? "used in the last day" : `last used ${days === 1 ? "yesterday" : `${days} days ago`}`;
};

/** Asks once more before it removes. `name` is what goes. */
export function RemoveButton({ name, note, busy, onRemove }: { name: string; note?: string; busy: boolean; onRemove(): void }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button class="quiet" onClick={() => setSure(true)}>Remove {name}</button>;
  return (
    <div class="sure">
      {note && <p>{note}</p>}
      <button class="danger" disabled={busy} onClick={onRemove}>Remove {name}</button>
      <button class="quiet" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
    </div>
  );
}
