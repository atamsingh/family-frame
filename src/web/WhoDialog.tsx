import { useEffect, useRef, useState } from "preact/hooks";
import type { Person } from "../contract.ts";
import { type Question, choose, onAsk, onRemembered, remembered, saw, setAlwaysHere, skip, who } from "./who.ts";

/** Nobody answered: whoever it was has walked off. */
const GIVE_UP = 60_000;

/** Asks who's there, over whatever is open. */
export function WhoDialog({ people }: { people: Person[] }) {
  const [open, setOpen] = useState<Question | null>(null);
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
          <h2 id="who">{open.title}</h2>
          <div class="faces">
            {people.map((p) => (
              <button key={p.id} onClick={() => { if (open.pick) return choose(p.id); if (always) setAlwaysHere(p.id); saw(p.id, "tap"); }}>
                <span class="face" style={{ background: p.color }} aria-hidden="true">{[...p.name][0]}</span>
                {p.name}
              </button>
            ))}
          </div>
          <div class="foot">
            {open.pick ? <button class="quiet" onClick={() => choose(null)}>Nobody</button> : <label><input type="checkbox" checked={always} onChange={(e) => setAlways(e.currentTarget.checked)} /> Always the same person on this screen</label>}
            <button class="quiet" onClick={() => skip()}>{open.pick ? "Cancel" : "Skip"}</button>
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
    look();
    return () => {
      off();
      clearInterval(timer);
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
