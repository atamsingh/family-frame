// The views: a tile with the number, and a full page with buttons. Colours and fonts come from the frame's theme.
const css = `
  button { font: inherit; color: inherit; cursor: pointer; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: -4px; }
  .tile { width: 100%; height: 100%; border: 0; background: none; display: grid; place-content: center; gap: .3em; overflow: hidden; }
  .name { color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .number { font: 700 3em/1 var(--font-display); color: var(--accent); }
  .page { padding: 1em; display: grid; gap: 1em; justify-items: center; }
  .page .number { font-size: 6em; }
  .page button { min-height: 2.2em; padding: .4em 1.2em; border: 0; border-radius: .6em; background: var(--field); }
  @media (pointer: coarse) { .page { font-size: max(1em, 16px); } .page button { min-height: 44px; } }
  .page .back { justify-self: start; }
  .page .add { background: var(--accent); color: var(--on-accent); }
  .problem { color: var(--danger); }
`;

export function mount(el, frame) {
  const full = frame.view === "page";
  el.innerHTML = `<style>${css}</style>` + (full
    ? `<div class="page">
         <button class="back">Back</button>
         <div class="name"></div><div class="number"></div>
         <button class="add">Add one</button>
         <div class="problem" role="alert"></div>
       </div>`
    : `<button class="tile"><span class="name"></span><span class="number"></span></button>`);
  const find = (selector) => el.querySelector(selector);

  // What people typed goes in as text, never as HTML. The smallest tile only has room for the number.
  find(".name").textContent = frame.settings.name;
  find(".name").hidden = !full && frame.rows < 3;
  const show = ({ count }) => { find(".number").textContent = count; };

  if (full) {
    find(".back").onclick = () => frame.close();
    find(".add").onclick = async () => {
      try {
        show(await frame.call("add", { by: 1 }));
        find(".problem").textContent = "";
      } catch (e) {
        find(".problem").textContent = e.message;
      }
    };
  } else find(".tile").onclick = () => frame.openFull();

  // Where people are choosing between views, show what it could look like.
  if (frame.example) return show({ count: 12 });

  const load = async () => show(await frame.call("count"));
  frame.onRefresh(() => load().catch((e) => console.error("tally:", e)));
  return load(); // if this fails, the frame shows why in the tile
}
