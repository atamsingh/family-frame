const css = `
  .box { height: 100%; padding: .7em; display: flex; flex-direction: column; gap: .4em; overflow: hidden; }
  .box.full { padding: 1em; height: auto; }
  h2 { margin: 0; font-size: .85em; color: var(--dim); font-weight: 600; }
  .full h2 { font-size: 1.5em; color: inherit; font-family: var(--font-display); }
  p { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: auto 1fr auto; gap: .6em; align-items: center; min-height: 1.9em; }
  .full li { border-bottom: 2px solid var(--line); min-height: 2.8em; }
  time { color: var(--accent); font-weight: 600; font-size: .85em; font-variant-numeric: tabular-nums; min-width: 9.8em; white-space: nowrap; }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .one { flex: 1; display: grid; align-content: center; }
  .none { color: var(--dim); }
  button { font: inherit; font-size: .8em; color: inherit; background: none; border: 2px solid var(--line); border-radius: .5em; padding: .3em .7em; cursor: pointer; }
`;
const HOUR = 3600e3;

function when(start) {
  const d = new Date(start.length === 10 ? `${start}T00:00` : start);
  const day = new Date(d).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  const away = Math.round((day - today) / (24 * HOUR));
  const date = away === 0 ? "Today" : away === 1 ? "Tomorrow" : d.toLocaleDateString([], away > 1 && away < 7 ? { weekday: "short" } : { month: "short", day: "numeric" });
  return start.length === 10 ? date : `${date} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
const ends = ({ start, end }) => (end ? new Date(end).getTime() : new Date(start).getTime() + (start.length === 10 ? 24 : 1) * HOUR);
const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text ?? "" });

export function mount(el, frame) {
  const full = frame.size === "full";
  // Rows of text that fit: a line is about 0.6 of a cell, after the heading.
  const room = full ? Infinity : frame.view === "b" ? 1 : Math.max(1, Math.floor((frame.rows - 1.1) / 0.6));
  let entries = [];

  const draw = () => {
    const box = make("div", `box${full ? " full" : ""}`);
    const next = entries.filter((e) => ends(e.data) > Date.now()).sort((a, b) => a.data.start.localeCompare(b.data.start));
    if (frame.view !== "b") box.append(make("h2", "", "Next up"));
    if (!next.length) box.append(make("p", "none", "Nothing coming up"));
    else {
      const list = make("ul", frame.view === "b" ? "one" : "");
      for (const e of next.slice(0, room)) {
        const li = make("li", "");
        li.append(make("time", "", when(e.data.start)), make("span", "title", e.data.title));
        if (full) {
          const b = make("button", "", "Remove");
          b.onclick = () => frame.call("remove", { id: e.id }).catch((err) => { b.textContent = err.message; });
          li.append(b);
        }
        list.append(li);
      }
      box.append(list);
    }
    el.replaceChildren(make("style", "", css), box);
  };
  const load = async () => {
    entries = await frame.call("entries");
    draw();
  };
  if (!full) el.onclick = () => frame.openFull();
  frame.onRefresh(() => load().catch((e) => console.error("next-up:", e)));
  const clock = setInterval(draw, 60e3);
  return load().then(() => () => clearInterval(clock));
}
