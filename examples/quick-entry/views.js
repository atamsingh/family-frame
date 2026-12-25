const css = `
  form { height: 100%; padding: .7em; display: grid; gap: .45em; align-content: center; }
  .row { display: flex; gap: .45em; }
  input, button { font: inherit; color: inherit; border-radius: .4em; min-width: 0; padding: .35em .55em; }
  input { flex: 1; border: 2px solid var(--line); background: var(--field); }
  ::placeholder { color: var(--dim); opacity: 1; }
  button { border: 0; cursor: pointer; }
  .add { background: var(--accent); color: var(--on-accent); font-weight: 600; }
  .recent { min-height: 1.9em; overflow: hidden; }
  .recent button { background: var(--field); font-size: .8em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .note { font-size: .8em; min-height: 1.35em; color: var(--dim); }
  .note.bad { color: var(--danger); }
  :focus-visible { outline: 3px solid var(--accent); outline-offset: 1px; }
`;

const pad = (n) => String(n).padStart(2, "0");
function tomorrowAtTen() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

export function mount(el, frame) {
  el.innerHTML = `<style>${css}</style>
    <form>
      <input name="title" aria-label="What" placeholder="What's happening?" maxlength="80" autocomplete="off">
      <div class="row">
        <input name="start" type="datetime-local" aria-label="When">
        <button class="add">Add</button>
      </div>
      <div class="row recent"></div>
      <div class="note" role="status"></div>
    </form>`;
  const form = el.querySelector("form");
  const { title, start } = form.elements;
  const recent = el.querySelector(".recent");
  const note = el.querySelector(".note");
  start.value = tomorrowAtTen();

  const say = (text, bad = false) => {
    note.textContent = text;
    note.classList.toggle("bad", bad);
  };
  const showRecent = async () => {
    const titles = await frame.call("recent");
    recent.replaceChildren(...titles.map((t) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t;
      b.onclick = () => { title.value = t; title.focus(); };
      return b;
    }));
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await frame.call("entries", { title: title.value, start: start.value });
      say(`Added ${title.value.trim()}.`);
      title.value = "";
    } catch (err) {
      say(err.message, true);
    }
  };
  frame.onRefresh(() => showRecent().catch((e) => say(e.message, true)));
  return showRecent();
}
