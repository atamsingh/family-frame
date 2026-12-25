import assert from "node:assert/strict";
import { test } from "node:test";
import { autoPlace, gridFor } from "../src/layout.ts";

test("the grid matches the spec's table", () => {
  const shape = (w: number, h: number, d: 6 | 12 | 24) => {
    const g = gridFor(w, h, d);
    return `${g.cols}x${g.rows} ${g.cell}px`;
  };
  assert.equal(shape(1080, 1920, 6), "6x10 180px");
  assert.equal(shape(1080, 1920, 12), "12x21 90px");
  assert.equal(shape(1080, 1920, 24), "24x42 45px");
  assert.equal(shape(1920, 1080, 6), "10x6 180px");
  assert.equal(shape(1920, 1080, 12), "21x12 90px");
  assert.equal(shape(1920, 1080, 24), "42x24 45px");
});

test("odd screens keep the chosen number of cells on the short side", () => {
  for (const [w, h] of [[390, 844], [1366, 1024], [811, 1337], [700, 700]])
    for (const d of [6, 12, 24] as const) {
      const g = gridFor(w, h, d);
      assert.equal(Math.min(g.cols, g.rows), d);
      assert.ok(g.cols * g.cell <= w && g.rows * g.cell <= h, `${w}x${h} at ${d} overflows`);
    }
});

test("each module gets one tile, tiles never overlap, and what doesn't fit goes to the tray", () => {
  const modules = [
    { id: "a", views: [{ id: "page", sizes: ["full"] }, { id: "one", sizes: ["12x4", "6x5"] }, { id: "two", sizes: ["1x1"] }] },
    { id: "b", views: [{ id: "one", sizes: ["6x2"] }] },
    { id: "c", views: [{ id: "page", sizes: ["full", "away"] }] },
    { id: "d", views: [{ id: "one", sizes: ["9x9"] }] },
  ];
  const six = autoPlace(modules, 6, 9);
  assert.deepEqual(six.tiles.map((t) => [t.module, t.view, t.size, t.x, t.y]), [["a", "one", "6x5", 0, 0], ["b", "one", "6x2", 0, 5]]);
  assert.deepEqual(six.tray, [{ module: "d", view: "one" }]);
  const twelve = autoPlace(modules, 12, 20);
  assert.equal(twelve.tray.length, 0);
  const cells = twelve.tiles.flatMap((t) => Array.from({ length: t.w * t.h }, (_, i) => `${t.x + (i % t.w)},${t.y + Math.floor(i / t.w)}`));
  assert.equal(new Set(cells).size, cells.length);
});
