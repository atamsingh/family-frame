import { useEffect, useRef, useState } from "preact/hooks";
import type { Person } from "../contract.ts";
import { onAsk, onRemembered, remembered, saw, setAlwaysHere, skip, touched, who } from "./who.ts";

/** Nobody answered: whoever it was has walked off. */
const GIVE_UP = 60_000;

/** Asks who's there, over whatever is open. */
export function WhoDialog({ people }: { people: Person[] }) {
  const [open, setOpen] = useState(false);
  const [always, setAlways] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => onAsk(setOpen), []);
  useEffect(() => {
    if (!open) return;
    setAlways(false);
    const dialog = box.current!;
    dialog.showModal();
    const timer = setTimeout(() => skip(), GIVE_UP);
    return () => {
      clearTimeout(timer);
      dialog.close();
    };
  }, [open]);
  return (
    <dialog ref={box} class="who" aria-labelledby="who" onCancel={() => skip()} onClick={(e) => e.target === box.current && skip()}>
      {open && (
        <div>
          <h2 id="who">Who's this?</h2>
          <div class="faces">
            {people.map((p) => (
              <button key={p.id} onClick={() => { if (always) setAlwaysHere(p.id); saw(p.id, "tap"); }}>
                <span class="face" style={{ background: p.color }} aria-hidden="true">{[...p.name][0]}</span>
                {p.name}
              </button>
            ))}
          </div>
          <div class="foot">
            <label><input type="checkbox" checked={always} onChange={(e) => setAlways(e.currentTarget.checked)} /> Always the same person on this screen</label>
            <button class="quiet" onClick={() => skip()}>Skip</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** On the icon bar: whom the frame remembers, until nobody has touched the screen for a while. Press it to change. */
export function WhoButton({ people }: { people: Person[] }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const look = () => setId(remembered()?.id ?? null);
    const off = onRemembered(look);
    const timer = setInterval(look, 5000);
    const signs = ["pointerdown", "keydown", "wheel", "touchmove"];
    for (const s of signs) addEventListener(s, touched, { capture: true, passive: true });
    look();
    return () => {
      off();
      clearInterval(timer);
      for (const s of signs) removeEventListener(s, touched, { capture: true });
    };
  }, []);
  const person = people.find((p) => p.id === id);
  if (!person) return null;
  return (
    <button class="me" aria-label={`Adding as ${person.name}. Change`} title={person.name} onClick={() => void who(true)}>
      <span class="face" style={{ background: person.color }} aria-hidden="true">{[...person.name][0]}</span>
    </button>
  );
}
