// The views: a tile with the number, and a full page with buttons. Colours and fonts come from the frame's theme.
const css = `
  button { font: inherit; color: inherit; cursor: pointer; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: -4px; }
  /* cqh and cqw are a hundredth of the tile's own height and width, so the number is as large as the tile has room for. */
  .room { height: 100%; container-type: size; }
  .tile { width: 100%; height: 100%; padding: 0 4cqw; border: 0; background: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3cqh; overflow: hidden; }
  .tile .name { max-width: 100%; font-size: max(1em, min(10cqh, 8cqw)); }
  .tile .number { font-size: min(60cqh, 84cqw / (var(--digits) * .66)); }
  .low .tile { flex-direction: row; gap: 4cqw; }
  .low .name { font-size: min(30cqh, 6cqw); }
  .low .number { font-size: min(76cqh, 50cqw / (var(--digits) * .66)); }
  .low .name[hidden] + .number { font-size: min(76cqh, 88cqw / (var(--digits) * .66)); }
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
    : `<div class="room"><button class="tile"><span class="name"></span><span class="number"></span></button></div>`);
  const find = (selector) => el.querySelector(selector);

  // What people typed goes in as text, never as HTML.
  find(".name").textContent = frame.settings.name;
  if (!full && frame.rows < 3) {
    // Low and wide: next to each other. The smallest tile only has room for the number.
    find(".room").classList.add("low");
    find(".name").hidden = frame.cols < 5;
  }
  const show = ({ count }) => {
    find(".number").textContent = count;
    find(".number").style.setProperty("--digits", String(count).length);
  };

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
