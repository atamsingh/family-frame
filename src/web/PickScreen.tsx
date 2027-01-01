import { useEffect, useState } from "preact/hooks";
import type { FrameState } from "../contract.ts";
import { api } from "./api.ts";

/** Every screen there is, at /pages, for a device to open its own. */
export function PickScreen() {
  const [frame, setFrame] = useState<FrameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api<FrameState>("GET", "/api/frame").then(setFrame, (e) => setError(e.message)), []);
  if (!frame) return <p class="waiting">{error ?? "Loading…"}</p>;
  return (
    <nav class="door pick" aria-labelledby="pick">
      <h1 id="pick">Which screen is this?</h1>
      {[{ to: "/", name: "The wall" }, ...frame.screens.map((s) => ({ to: `/pages/${s.id}`, name: s.name })), { to: "/m", name: "My phone" }].map(({ to, name }) => <a key={to} href={to}><b>{name}</b><small>{to}</small></a>)}
    </nav>
  );
}
