import { useState } from "preact/hooks";
import type { InstalledModule, ModuleHelper } from "../contract.ts";
import { api } from "./api.ts";
import { useWork } from "./parts.tsx";

/** Programs that belong to a module and run somewhere else, like on a computer at home. */
export function HelperList({ module: m }: { module: InstalledModule }) {
  if (!m.helpers.length) return null;
  return (
    <section class="group">
      <h2>{m.helpers.length === 1 ? "Its helper" : "Its helpers"}</h2>
      <ul class="needs">{m.helpers.map((h) => <Helper key={h.id} module={m} helper={h} />)}</ul>
      <p class="hint">A helper is a small program you run yourself. It can only talk to {m.name}, and it calls your frame, so nothing at home has to be opened to the internet.</p>
    </section>
  );
}

const STATES = { new: "Not set up yet", away: "Not connected", connected: "Connected" };

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="command">
      <code>{text}</code>
      {/* Without a clipboard, on a plain http address, a press on the command selects all of it. */}
      {navigator.clipboard && <button class="quiet small" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button>}
    </div>
  );
}

function Helper({ module: m, helper: h }: { module: InstalledModule; helper: ModuleHelper }) {
  const { busy, error, run } = useWork();
  /** Only here, and only until this page closes: the frame doesn't keep it. */
  const [code, setCode] = useState<string | null>(null);
  const [sure, setSure] = useState<"new" | "off" | null>(null);
  const [copied, setCopied] = useState(false);
  const path = `/api/modules/${m.id}/helpers/${h.id}`;
  const make = () => run("make", async () => {
    setCopied(false);
    setCode((await api("POST", path)).code);
    setSure(null);
  });
  const copy = (field: HTMLInputElement) => {
    field.select();
    // Browsers have no clipboard on a plain http address; the text is selected there, ready to copy.
    void navigator.clipboard?.writeText(field.value).then(() => setCopied(true), () => {});
  };
  const steps = h.steps ?? [];
  return (
    <li>
      <div><b>{h.for}</b><small class={`state ${h.state}`} role="status">{STATES[h.state]}{h.state === "new" && h.optional && ". Optional"}</small></div>
      <div class="fields">
        {code && (
          <div>
            <label for={`code-${h.id}`}>Connection code</label>
            <input id={`code-${h.id}`} readOnly value={code} onFocus={(e) => e.currentTarget.select()} />
            <small>{h.state === "connected" ? "It's connected. You can close this page." : `${steps.length ? "Give it to the helper" : "Paste it in the helper's settings"}. It's like a password, and you only see it now.`}</small>
            <div class="last"><button class="primary" onClick={() => copy(document.getElementById(`code-${h.id}`) as HTMLInputElement)}>{copied ? "Copied" : "Copy"}</button></div>
          </div>
        )}
        {sure ? (
          <div class="sure">
            <p>{sure === "new" ? "The code it has now stops working." : "The helper can't connect any more until you give it a new code."}</p>
            <button class="danger" disabled={!!busy} onClick={() => sure === "new" ? make() : run("off", async () => (await api("DELETE", path), setSure(null), setCode(null)))}>{sure === "new" ? "Make a new code" : "Disconnect it"}</button>
            <button class="quiet" disabled={!!busy} onClick={() => setSure(null)}>Keep it</button>
          </div>
        ) : h.state === "new" ? (
          <div class="last"><button class="primary" disabled={!!busy} onClick={make}>{busy ? "Making…" : "Make a connection code"}</button></div>
        ) : !code && (
          <div class="last">
            <button class="quiet" onClick={() => setSure("new")}>New code</button>
            <button class="quiet" onClick={() => setSure("off")}>Disconnect</button>
          </div>
        )}
        {error && <p class="error" role="alert">{error}</p>}
      </div>
      {steps.length > 0 && (
        <details class="steps" open={h.state !== "connected"}>
          <summary>How to set it up</summary>
          <ol>{steps.map((s) => <li key={s.text}>{s.text}{s.run && <Command text={s.run} />}</li>)}</ol>
        </details>
      )}
    </li>
  );
}
