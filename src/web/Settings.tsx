import { useState } from "preact/hooks";
import { DENSITIES, type FrameState, type InstalledModule } from "../contract.ts";
import { THEMES } from "../themes.ts";
import { About, origin } from "./About.tsx";
import { api } from "./api.ts";

interface Props {
  frame: FrameState;
  person: { name: string };
  tray: { module: string; view: string }[];
  onClose(): void;
  onSignedOut(): void;
}

const GRID_HELP = { 6: "Small screens", 12: "Most screens", 24: "Big or sharp screens" } as const;

export function Settings({ frame, person, tray, onClose, onSignedOut }: Props) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [about, setAbout] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const shown = frame.modules.find((m) => m.id === about);
  if (shown) return <About module={shown} theme={frame.theme} onBack={() => setAbout(null)} />;

  const noRoom = (m: InstalledModule) => tray.some((t) => t.module === m.id);

  return (
    <div class="page settings">
      <header>
        <h1>Settings</h1>
        <button class="quiet" onClick={onClose}>Done</button>
      </header>

      {error && <p class="error" role="alert">{error}</p>}

      <section>
        <h2>Theme</h2>
        <div class="themes" role="group" aria-label="Theme">
          {THEMES.map((t) => {
            const look = t.look(new Date().getHours());
            return (
              <button aria-pressed={frame.theme === t.id} disabled={busy} onClick={() => run(() => api("PUT", "/api/settings", { theme: t.id }))}>
                <span class="sample" style={{ ...look.vars, background: "var(--backdrop)", "--cell": "2em" }} aria-hidden="true">
                  <span style={look.cards && { "--card": look.cards[0] }}>10:08</span>
                </span>
                <b>{t.name}</b>
                <small>{t.note}</small>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Grid</h2>
        <p class="hint">Cells along the short side of the screen.</p>
        <div class="choices" role="group" aria-label="Grid">
          {DENSITIES.map((d) => (
            <button aria-pressed={frame.grid === d} disabled={busy} onClick={() => run(() => api("PUT", "/api/settings", { grid: d }))}>
              <b>{d}</b>
              <span>{GRID_HELP[d]}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>Modules</h2>
        <ul class="modules">
          {frame.modules.map((m) => (
            <li key={m.id}>
              <div>
                <button class="name" onClick={() => setAbout(m.id)} aria-label={`About ${m.name}`}>{m.name}</button> <span class="hint">{m.version}</span>
                <small>{origin(m)}</small>
                {m.error && <small class="error">Not running: {m.error}</small>}
                {noRoom(m) && <small class="hint">Doesn't fit on the wall right now.</small>}
              </div>
              {removing === m.id ? (
                <span class="confirm">
                  <button class="danger" disabled={busy} onClick={async () => (await run(() => api("DELETE", `/api/modules/${m.id}`))) && setRemoving(null)}>
                    Remove {m.name}
                  </button>
                  <button class="quiet" onClick={() => setRemoving(null)}>Keep</button>
                </span>
              ) : (
                <button class="quiet" onClick={() => setRemoving(m.id)}>Remove</button>
              )}
            </li>
          ))}
          {frame.available.map((a) => (
            <li key={a.link}>
              <div>
                <b>{a.name}</b>
                <small>Comes with the frame. Not installed.</small>
              </div>
              <button class="quiet" disabled={busy} onClick={() => run(() => api("POST", "/api/modules", { link: a.link }))}>Add</button>
            </li>
          ))}
        </ul>
        <form
          class="install"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => api("POST", "/api/modules", { link }))) setLink("");
          }}
        >
          <label for="link">GitHub repo or link</label>
          <div>
            <input id="link" required disabled={busy} autocomplete="off" autocapitalize="off" spellcheck={false} placeholder="owner/repo" value={link} onInput={(e) => setLink(e.currentTarget.value)} />
            <button class="primary" disabled={busy}>{busy ? "Working…" : "Install"}</button>
          </div>
          <p class="hint">Only install modules you trust. A module can read and change this frame's data.</p>
        </form>
      </section>

      <section>
        <h2>Account</h2>
        <p>Signed in as {person.name}.</p>
        <button class="quiet" disabled={busy} onClick={async () => (await run(() => api("POST", "/api/sign-out"))) && onSignedOut()}>Sign out</button>
      </section>
    </div>
  );
}
