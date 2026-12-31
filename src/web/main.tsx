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
/** What's in the address of a phone that comes in with a link. It stays there, so the page can come in again from a home screen. */
const LINK = /^\/p\/([^/]+)/.exec(location.pathname)?.[1];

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

/** Comes in with a link, every time the page opens. */
function Guest({ link }: { link: string }) {
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [asking, setAsking] = useState<{ here: { name: string }; person: { name: string } } | null>(null);
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const enter = useCallback((instead = false) => {
    fetch("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: link, instead }) }).then(async (r) => {
      const said = await r.json();
      setPerson(r.ok ? said.person : null);
      setAsking(r.status === 409 ? said : null);
      setError(r.ok || r.status === 409 ? null : { message: said.error, gone: r.status === 401 });
      if (r.status >= 500) throw new Error();
    }).catch(() => {
      setError({ message: "Can't reach the frame. Trying again…", gone: false });
      setTimeout(enter, 5000, instead);
    });
  }, [link]);
  useEffect(() => enter(), [enter]);
  if (person) return <Phone key={person.id} linked person={person} onSignedOut={() => (setPerson(null), enter())} />;
  if (asking) return (
    <div class="door">
      <h1>This is {asking.person.name}'s link</h1>
      <p>You're signed in here as {asking.here.name}. It's meant for their phone. Opening it here signs you out in this browser.</p>
      <button class="primary" onClick={() => location.replace("/m")}>Stay signed in</button>
      <button class="quiet" onClick={() => enter(true)}>Open {asking.person.name}'s pages</button>
    </div>
  );
  if (error?.gone) return <div class="door"><h1>This link doesn't work any more</h1><p>Ask whoever sent it for a new one.</p></div>;
  return <p class="waiting">{error?.message ?? "Loading…"}</p>;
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
render(LINK ? <Guest link={LINK} /> : <App />, document.getElementById("app")!);
