import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import "./styles.css";
import { api } from "./api.ts";
import { ConnectPage } from "./ConnectPage.tsx";
import { Frame } from "./Frame.tsx";
import { Phone } from "./Phone.tsx";
import { wearLast } from "./theme.ts";

/** phone.html, at /m. */
const PHONE = document.documentElement.dataset.on === "phone";

interface Me {
  isNew: boolean;
  person: { id: string; name: string } | null;
}

function Door({ isNew, onIn }: { isNew: boolean; onIn(): void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget as HTMLFormElement));
    setBusy(true);
    setError(null);
    try {
      // The wall starts out in the shape of the screen it's set up on, unless that's a phone.
      const { clientWidth: w, clientHeight: h } = document.documentElement;
      await api("POST", isNew ? "/api/sign-up" : "/api/sign-in", { ...fields, ...(!PHONE && { screen: { w, h } }), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      onIn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form class="door" onSubmit={submit}>
      <h1>{isNew ? "Set up your frame" : "Sign in"}</h1>
      {isNew && <p class="hint">This is the first account. It looks after the frame.</p>}
      {isNew && <label>Your name<input name="name" autocomplete="name" required /></label>}
      <label>Email<input name="email" type="email" autocomplete="email" required /></label>
      <label>Password<input name="password" type="password" autocomplete={isNew ? "new-password" : "current-password"} required /></label>
      {error && <p class="error" role="alert">{error}</p>}
      <button class="primary" disabled={busy}>{isNew ? "Create account" : "Sign in"}</button>
    </form>
  );
}

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Me>("GET", "/api/me").then(setMe, (e) => {
      setError(e.message);
      setTimeout(load, 5000);
    });
  }, []);
  useEffect(load, [load]);
  if (!me) return <p class="waiting">{error ?? "Loading…"}</p>;
  if (me.person && location.pathname === "/connect") return <ConnectPage person={me.person} />;
  const Signed = PHONE ? Phone : Frame;
  return me.person ? <Signed person={me.person} onSignedOut={load} /> : <Door key={String(me.isNew)} isNew={me.isNew} onIn={load} />;
}

wearLast();
render(<App />, document.getElementById("app")!);
