// The time, the way this screen's own settings write it (10:08 PM or 22:08).
const css = `
  .digital { height: 100%; display: flex; align-items: center; justify-content: space-between; gap: .1em 4%; padding: 0 5%; }
  .stack { flex-direction: column; justify-content: center; text-align: center; }
  .time { font-family: var(--font-display); font-weight: 700; line-height: 1; flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .half { font-size: .32em; margin-left: .25em; color: var(--accent); }
  .date { flex: none; line-height: 1.2; white-space: nowrap; }
  .day { display: block; font-family: var(--font-display); font-weight: 700; font-size: 1.35em; color: var(--accent); }
  .wide .date { text-align: right; }
  svg { display: block; width: 100%; height: 100%; padding: 6%; }
`;
const make = (tag, className) => Object.assign(document.createElement(tag), { className });

function digital(el, { cols, rows, cell }) {
  const wide = cols >= 10;
  const small = rows <= 2;
  const box = make("div", `digital ${wide ? "wide" : "stack"}`);
  const time = make("div", "time");
  const clock = make("span", "");
  const half = make("span", "half");
  const date = make("div", "date");
  const day = make("span", "day");
  const rest = make("span", "");
  time.append(clock, half);
  date.append(day, rest);
  box.append(time, ...(small ? [] : [date]));
  el.append(box);

  // As big as the height allows, then smaller until it fits the width: every theme's font has its own.
  const fit = () => {
    const size = (k) => {
      time.style.fontSize = `${rows * (small ? 0.62 : wide ? 0.55 : 0.42) * cell * k}px`;
      date.style.fontSize = `${rows * (wide ? 0.105 : 0.095) * cell * k}px`;
    };
    size(1);
    const room = cols * cell * 0.86;
    const [t, d] = [time.offsetWidth, date.offsetWidth];
    const need = wide ? t + d + cell * 0.5 : Math.max(t, d);
    if (need > room) size(room / need);
  };
  let shown = "";
  return (now) => {
    const parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).formatToParts(now);
    clock.textContent = parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim();
    half.textContent = parts.find((p) => p.type === "dayPeriod")?.value ?? "";
    day.textContent = now.toLocaleDateString([], { weekday: "long" });
    rest.textContent = now.toLocaleDateString([], { month: "long", day: "numeric" });
    // Also when the font changes, which is when a theme's font arrives or the theme is switched.
    const looks = box.textContent + getComputedStyle(time).fontFamily + document.fonts.status;
    if (looks !== shown) fit();
    shown = looks;
  };
}

function face(el) {
  const ticks = Array.from({ length: 12 }, (_, i) =>
    `<line x1="50" y1="${i % 3 ? 6 : 4}" x2="50" y2="${i % 3 ? 10 : 13}" stroke="var(${i % 3 ? "--dim" : "--ink"})" stroke-width="${i % 3 ? 1.4 : 2.6}" transform="rotate(${i * 30} 50 50)"/>`).join("");
  const hand = (name, y, width, color) => `<line data-hand="${name}" x1="50" y1="${name === "second" ? 58 : 50}" x2="50" y2="${y}" stroke="var(${color})" stroke-width="${width}"/>`;
  const art = make("div", "");
  art.style.height = "100%";
  art.innerHTML = `<svg viewBox="0 0 100 100" role="img" stroke-linecap="round">${ticks}
    ${hand("hour", 27, 5, "--ink")}${hand("minute", 14, 3.4, "--ink")}${hand("second", 11, 1.3, "--accent")}<circle cx="50" cy="50" r="3.2" fill="var(--accent)"/></svg>`;
  el.append(art);
  const turn = (name, degrees) => art.querySelector(`[data-hand=${name}]`).setAttribute("transform", `rotate(${degrees} 50 50)`);
  return (now) => {
    const [h, m, s] = [now.getHours(), now.getMinutes(), now.getSeconds()];
    turn("hour", h * 30 + m / 2);
    turn("minute", m * 6 + s / 10);
    turn("second", s * 6);
    art.firstElementChild.setAttribute("aria-label", now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
  };
}

export function mount(el, frame) {
  el.append(Object.assign(document.createElement("style"), { textContent: css }));
  const draw = (frame.view === "face" ? face : digital)(el, frame);
  draw(new Date());
  const timer = setInterval(() => draw(new Date()), 1000);
  return () => clearInterval(timer);
}
