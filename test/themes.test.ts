import assert from "node:assert/strict";
import { test } from "node:test";
import { THEMES } from "../src/themes.ts";

type Rgb = [number, number, number];
/** Reads "#rrggbb", "#rrggbbaa" and "rgb(r g b / a)", laid over `under`. */
function over(color: string, under: Rgb): Rgb {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  const fn = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(color);
  assert.ok(hex || fn, `can't read ${color}`);
  const rgb = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : [1, 2, 3].map((i) => Number(fn![i]));
  const alpha = hex ? (hex[2] ? parseInt(hex[2], 16) / 255 : 1) : Number(fn![4] ?? 1);
  return rgb.map((c, i) => c * alpha + under[i] * (1 - alpha)) as Rgb;
}
const light = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test("text is readable in every theme at every hour, on every card and page", () => {
  const seen = new Set<unknown>();
  for (const theme of THEMES) {
    for (let hour = 0; hour < 24; hour++) {
      const look = theme.look(hour);
      if (seen.has(look)) continue;
      seen.add(look);
      const v = look.vars;
      const behind = [...v["--backdrop"].replaceAll("%23", "#").matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((m) => over(m[0], [0, 0, 0]));
      const page = over(v["--bg"], [0, 0, 0]);
      const cards = [v["--card"], ...(look.cards ?? [])].flatMap((c) => [page, ...behind].map((u) => over(c, u)));
      const fields = [page, ...cards].map((c) => over(v["--field"], c));
      for (const surface of [page, ...cards, ...fields])
        for (const [name, least] of [["--ink", 7], ["--dim", 4.5], ["--accent", 4.5], ["--danger", 4.5]] as const) {
          if (name !== "--ink" && fields.includes(surface)) continue;
          const c = contrast(over(v[name], surface), surface);
          assert.ok(c >= least, `${theme.id} at ${hour}:00, ${name} on ${surface.map(Math.round)}: ${c.toFixed(2)}, needs ${least}`);
        }
      const onAccent = contrast(over(v["--on-accent"], page), over(v["--accent"], page));
      assert.ok(onAccent >= 4.5, `${theme.id} at ${hour}:00, --on-accent: ${onAccent.toFixed(2)}`);
    }
  }
  assert.equal(seen.size, 8); // four skies and four fixed looks
});
