import { useEffect, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { type Allow, AllowFields } from "./AssistantsPage.tsx";
import { api } from "./api.ts";
import { useWork } from "./parts.tsx";

/** Where an app like Claude sends people, to choose what it may do here. */
export function ConnectPage({ person }: { person: { name: string } }) {
  const [asks, setAsks] = useState<{ name: string; to: string | null } | null>(null);
  const [frame, setFrame] = useState<FrameState | null>(null);
  const [allow, setAllow] = useState<Allow>({ can: "change", without: [], also: [] });
  /** Someone chose, and the browser is on its way back to the app. */
  const [done, setDone] = useState(false);
  const { busy, error, run } = useWork();
  useEffect(() => void run("load", async () => {
    setAsks(await api("GET", `/api/connect${location.search}`));
    setFrame(await api("GET", "/api/frame"));
  }), []);
  const decide = (yes: boolean) => void run("decide", async () => {
    const { to } = await api("POST", "/api/connect", { query: location.search, allow: yes, ...allow });
    setDone(true);
    location.assign(to);
  });
  const where = asks?.to ?? "a program on this computer";
  return (
    <main class="door connect">
      <h1>{asks ? `Let ${asks.name} use your frame?` : "Connect an assistant"}</h1>
      {asks && <p>It calls itself {asks.name}, and you go back to <b>{where}</b>. Only allow it if you just asked for this.</p>}
      {asks && frame && !done && (
        <form class="fields" onSubmit={(e) => { e.preventDefault(); decide(true); }}>
          <AllowFields modules={frame.modules} value={allow} onChange={setAllow} />
          <div class="last">
            <button class="primary" disabled={!!busy}>Allow</button>
            <button type="button" class="quiet" disabled={!!busy} onClick={() => decide(false)}>Don't allow</button>
          </div>
          <small>You're signed in as {person.name}. You can change or stop this in Settings, under Assistants.</small>
        </form>
      )}
      {done && <p role="status">Done. Going back to {where}…</p>}
      {error && <p class="error" role="alert">{error}</p>}
      {!asks && !error && <p class="hint">Loading…</p>}
    </main>
  );
}
