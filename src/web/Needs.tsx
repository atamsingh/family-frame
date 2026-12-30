import { SERVICES } from "../ai.ts";
import type { InstalledModule, ModuleNeed } from "../contract.ts";
import { api } from "./api.ts";
import { type KeyList, ModelField } from "./KeysPage.tsx";
import { useWork } from "./parts.tsx";

/** Whether something a module can't do without is still missing. */
export const isWaiting = (m: InstalledModule) => m.needs.some((n) => !n.optional && !(n.kind === "model" ? n.using : n.key));

/** The keys and models a module asks for, one by one. Choosing is what allows it. */
export function Needs({ module: m, keys, onAddKey }: { module: InstalledModule; keys: KeyList | null; onAddKey(): void }) {
  if (!m.needs.length || !keys) return null;
  const { usage: u } = m;
  return (
    <section class="group">
      <h2>What it can use</h2>
      <ul class="needs">{m.needs.map((n) => <Need key={n.id} module={m} need={n} keys={keys} onAddKey={onAddKey} />)}</ul>
      <p class="hint">
        {u && `This month: ${u.asked.toLocaleString()} ${u.asked === 1 ? "question" : "questions"}, ${(u.in + u.out).toLocaleString()} tokens. `}
        Its code runs with what you choose here, so only do this for modules you trust.
      </p>
    </section>
  );
}

function Need({ module: m, need: n, keys, onAddKey }: { module: InstalledModule; need: ModuleNeed; keys: KeyList; onAddKey(): void }) {
  const { busy, error, run } = useWork();
  const fitting = keys.keys.filter((k) => (k.service !== "other") === (n.kind === "model"));
  const chosen = fitting.find((k) => k.id === n.key);
  const pick = (body: object) => api("PUT", `/api/modules/${m.id}/needs/${n.id}`, body);
  const suggested = n.kind === "model" && chosen && chosen.service !== "other" ? n.suggest[chosen.service] : undefined;
  const usual = chosen?.model ? `${chosen.model} (the key's usual one)` : suggested ? `${suggested} (suggested)` : "Choose a model";
  return (
    <li>
      <div><b>{n.for}</b><small>{[n.kind === "model" ? (n.size === "small" ? "AI. A small, cheap model is enough." : "AI. Works best with a stronger model.") : "A key or private link.", n.optional && "Optional."].filter(Boolean).join(" ")}</small></div>
      <div class="fields">
        {fitting.length ? (
          <select aria-label={`Key for: ${n.for}`} value={n.key ?? ""} disabled={!!busy} onChange={(e) => {
            const to = e.currentTarget.value;
            if (to === "+") return onAddKey();
            void run("key", () => pick({ key: to || null }));
          }}>
            <option value="">No key</option>
            {fitting.map((k) => <option key={k.id} value={k.id}>{k.name}{k.service !== "other" && k.name !== SERVICES[k.service].name ? ` (${SERVICES[k.service].name})` : ""}</option>)}
            <option value="+">Add another key…</option>
          </select>
        ) : <button class="quiet" onClick={onAddKey}>Add {n.kind === "model" ? "an AI key" : "a key"}</button>}
        {n.kind === "model" && chosen && chosen.service !== "other" && (
          <ModelField key={chosen.id} keyId={chosen.id} service={chosen.service} value={n.model} usual={usual} needs={n.needs} suggested={suggested} onPick={(model) => pick({ key: chosen.id, model })} />
        )}
        {error && <p class="error" role="alert">{error}</p>}
      </div>
    </li>
  );
}
