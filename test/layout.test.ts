import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tile } from "../src/contract.ts";
import { PHONE, arrangePhone, addView, arrange, boxOf, closeUp, fitGrid, gridFor, hasSize, isPlaced, nearestSize, onBar, phoneOf, phoneView, settle, type Placed, wallFor } from "../src/layout.ts";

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

const tile = (id: string, size: string, x: number | null, y: number | null): Tile => ({ id, module: "m", view: "v", size, x, y, settings: {} });
const wall = { cols: 12, rows: 10 };
const at = (tiles: Tile[] | null) => tiles && Object.fromEntries(tiles.map((t) => [t.id, isPlaced(t) ? `${t.x},${t.y} ${t.size}` : "tray"]));
const sound = (tiles: Tile[], shape: { cols: number; rows: number }) => {
  const cells = tiles.filter(isPlaced).map(boxOf).flatMap((b) => {
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= shape.cols && b.y + b.h <= shape.rows, "off the wall");
    return Array.from({ length: b.w * b.h }, (_, i) => `${b.x + (i % b.w)},${b.y + Math.floor(i / b.w)}`);
  });
  assert.equal(new Set(cells).size, cells.length, "overlap");
};

test("a view is added at the first of its sizes that has room", () => {
  const view = { id: "v", sizes: ["full", "12x4", "6x3"] };
  const one = addView([], "m", view, "a", wall)!;
  const two = addView(one, "m", view, "b", wall)!;
  assert.deepEqual(at(two), { a: "0,0 12x4", b: "0,4 12x4" });
  assert.equal(addView(two, "m", view, "c", wall), null); // two rows left: neither size fits
  assert.deepEqual(at(addView(two, "m", view, "c", { cols: 12, rows: 11 }))!.c, "0,8 6x3");
  assert.equal(addView([], "m", { id: "p", sizes: ["full"] }, "x", wall), null);
});

test("dropping a tile on another swaps them, or moves the other to the nearest free spot", () => {
  const tiles = [tile("a", "6x4", 0, 0), tile("b", "6x4", 6, 0), tile("c", "12x2", 0, 4)];
  assert.deepEqual(at(arrange(tiles, { ...tiles[0], x: 6, y: 0 } as Placed, wall)), { a: "6,0 6x4", b: "0,0 6x4", c: "0,4 12x2" });
  // Growing "a" pushes "b" down past "c".
  assert.deepEqual(at(arrange(tiles, { ...tiles[0], size: "12x4" } as Placed, wall)), { a: "0,0 12x4", b: "6,6 6x4", c: "0,4 12x2" });
  // Past the edge means against the edge.
  assert.equal(at(arrange([tiles[0]], { ...tiles[0], x: 40, y: -3 } as Placed, wall))!.a, "6,0 6x4");
  // No room for the one in the way.
  assert.equal(arrange([tile("a", "12x5", 0, 0), tile("b", "12x5", 0, 5)], { ...tile("a", "12x6", 0, 0) } as Placed, wall), null);
  assert.equal(arrange(tiles, { ...tiles[0], size: "13x1" } as Placed, wall), null);
});

test("changing the grid keeps every tile and its size, using the tray when there's no room", () => {
  const tiles = [tile("a", "12x5", 0, 0), tile("b", "6x4", 6, 5), tile("c", "4x4", 0, 5)];
  assert.deepEqual(at(settle(tiles, { cols: 6, rows: 9 })), { a: "tray", b: "0,1 6x4", c: "0,5 4x4" });
  assert.deepEqual(at(settle(tiles, { cols: 24, rows: 40 })), at(tiles));
  assert.deepEqual(at(settle([tile("a", "4x4", null, null)], wall)), { a: "0,0 4x4" }); // comes back from the tray
});

test("whatever is moved where, tiles stay on the wall and never overlap", () => {
  let seed = 7;
  const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const sizes = ["12x3", "6x4", "6x2", "4x4", "3x3", "2x2", "4x2"];
  for (const shape of [wall, { cols: 6, rows: 14 }, { cols: 21, rows: 11 }]) {
    let tiles: Tile[] = [];
    let moved = 0;
    for (let i = 0; i < 1000; i++) {
      const before = tiles.length;
      if (roll(4) === 0 && tiles.length < 12) tiles = addView(tiles, "m", { id: "v", sizes: [sizes[roll(7)]] }, `t${i}`, shape) ?? tiles;
      else if (tiles.length) {
        const next = arrange(tiles, { ...tiles[roll(tiles.length)], size: sizes[roll(7)], x: roll(24) - 1, y: roll(16) - 1 } as Placed, shape);
        if (next) (tiles = next), moved++;
      }
      assert.ok(tiles.length >= before, "lost a tile");
      sound(tiles, shape);
    }
    assert.ok(moved > 150, `only ${moved} moves worked`);
    for (const other of [{ cols: 6, rows: 9 }, { cols: 24, rows: 40 }]) {
      const settled = settle(tiles, other);
      sound(settled, other);
      assert.deepEqual(settled.map((t) => t.size), tiles.map((t) => t.size));
    }
  }
});

test("the icon bar takes its cells from the side it's on", () => {
  const shape = (side: "bottom" | "top" | "left" | "right", w: number, h: number, grid: 6 | 12 | 24) => {
    const { cols, rows } = wallFor({ grid, screen: { w, h }, bar: { side, order: [], hidden: [] } });
    return `${cols}x${rows}`;
  };
  assert.deepEqual([shape("bottom", 1080, 1920, 12), shape("top", 1080, 1920, 12), shape("left", 1080, 1920, 12), shape("right", 1920, 1080, 24)], ["12x20", "12x20", "11x21", "40x24"]);
});

test("icons are in the chosen order, and new ones come last", () => {
  const modules = ["a", "b", "c", "d", "tiles"].map((id) => ({ id, views: [{ id: "v", sizes: [id === "tiles" ? "1x1" : "full"] }] })) as any;
  const ids = (order: string[], hidden: string[]) => onBar(modules, { side: "bottom", order, hidden }).map((m) => m.id).join("");
  assert.deepEqual([ids([], []), ids(["c", "gone", "a"], []), ids(["c"], ["a", "c"])], ["abcd", "cabd", "bd"]);
});

test("space around the edge is as asked on every side, and never moves a tile to another cell", () => {
  const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
  for (const [w, h] of [[1080, 1920], [1920, 1080], [1280, 800], [800, 1280]]) for (const d of [12, 24] as const) for (const edge of [0, 0.5, 3, 6]) for (const gap of [0, 14, 30]) {
    const g = gridFor(w, h, d), fit = fitGrid({ w, h }, g, { edge, gap }), where = `${w}x${h}, ${d}, edge ${edge}, gap ${gap}`;
    assert.deepEqual([fit.cols.length, fit.rows.length], [g.cols, g.rows]);
    const want = (Math.min(w, h) * edge) / 100;
    for (const [length, cells] of [[w, fit.cols], [h, fit.rows]] as const) {
      // From the edge of the screen to the first tile, which keeps half a gap inside its cell.
      const space = (length - sum(cells) + (fit.cell * gap) / 100) / 2;
      assert.ok(Math.abs(space - want) <= 1, `${where}: ${space} instead of ${want}`);
      assert.ok(cells.every((c) => Number.isInteger(c) && c >= fit.cell && c <= fit.cell * 1.1 + 1), where);
    }
  }
  assert.equal(fitGrid({ w: 1080, h: 1920 }, gridFor(1080, 1920, 12), { edge: 0.5, gap: 14 }).cell, 90, "as big as before there was a choice");
  // A screen with another shape than the wall's: nothing is pulled out of shape to fill it.
  const phone = fitGrid({ w: 390, h: 844 }, { cols: 21, rows: 12 }, { edge: 0.5, gap: 14 });
  assert.ok(sum(phone.cols) <= 390 && sum(phone.rows) < 250);
});

test("a view with a smallest and largest size can be anything in between", () => {
  const any = { id: "v", sizes: ["6x4", "12x4"], min: "3x2", max: "12x8" }, listed = { id: "v", sizes: ["full", "6x4", "12x4"] };
  assert.deepEqual(["3x2", "7x5", "12x8", "2x2", "3x1", "13x4", "12x9", "full"].map((s) => hasSize(any, s)), [true, true, true, false, false, false, false, false]);
  assert.deepEqual(["6x4", "7x5", "full"].map((s) => hasSize(listed, s)), [true, false, false]);
  assert.equal(nearestSize(any, { w: 7.4, h: 4.6 }), "7x5");
  assert.equal(nearestSize(any, { w: 1, h: 30 }), "3x8");
  assert.equal(nearestSize(any, { w: 12, h: 8 }, { cols: 6, rows: 5 }), "6x5");
  assert.equal(nearestSize(any, { w: 3, h: 2 }, { cols: 2, rows: 9 }), null);
  assert.equal(nearestSize(listed, { w: 10, h: 4 }), "12x4");
  assert.equal(nearestSize(listed, { w: 10, h: 4 }, { cols: 11, rows: 9 }), "6x4");
  // With no room for the ones it offers, it goes up as small as it can be.
  assert.deepEqual(at(addView([], "m", any, "a", { cols: 5, rows: 5 })), { a: "0,0 3x2" });
});

test("a phone's home page follows the wall until it's arranged", () => {
  const view = (id: string, sizes: string[], range = {}) => ({ id, sizes, ...range });
  const modules = [{ id: "clock", views: [view("big", ["12x4"], { min: "3x1", max: "12x8" })] }, { id: "list", views: [view("list", ["6x4"])] }, { id: "wide", views: [view("wide", ["12x3"])] }] as any;
  const tile = (id: string, module: string, view: string, size: string, x: number | null, y: number | null) => ({ id, module, view, size, x, y, settings: { of: id } });
  const tiles = [tile("4", "wide", "wide", "12x3", 0, 9), tile("3", "list", "list", "6x4", 6, 4), tile("2", "list", "list", "6x4", 0, 4), tile("1", "clock", "big", "12x4", 0, 0), tile("5", "gone", "x", "6x4", 0, 13), tile("6", "clock", "big", "12x4", null, null)];
  const bar = { side: "left" as const, order: ["list"], hidden: ["clock"] };
  const made = phoneOf({ phone: null, tiles, modules, bar });
  assert.deepEqual(made.tiles.map((t) => `${t.id} ${t.module} ${t.size} ${t.x},${t.y} ${t.settings.of}`), ["1 clock 6x2 0,0 1", "2 list 6x4 0,2 2"], "one of each, as wide as fits, and nothing that can't be that narrow");
  assert.deepEqual(made.bar, { ...bar, side: "bottom" });
  const phone = { tiles: [], bar: made.bar };
  assert.equal(phoneOf({ phone, tiles, modules, bar }), phone, "an empty one can be what they want");
});

const on = (id: string, size: string, x: number | null, y: number | null) => ({ id, module: "m", view: "v", size, x, y, settings: {} });
const rows = (tiles: Tile[] | null) => tiles && Object.fromEntries(tiles.map((t) => [t.id, t.y === null ? null : `${t.x},${t.y}`]));

test("tiles on a phone close up, also next to each other and with some in the tray", () => {
  assert.deepEqual(rows(closeUp([on("a", "6x2", 0, 3), on("b", "3x2", 0, 9), on("c", "3x4", 3, 8), on("d", "6x1", null, null)])), { a: "0,0", b: "0,2", c: "3,2", d: null });
});

test("a tile that's moved on a phone goes past the next one, not to a free spot far away", () => {
  const tiles = [on("a", "6x2", 0, 0), on("b", "6x3", 0, 2), on("c", "6x4", 0, 5), on("d", "3x2", 0, 9), on("e", "3x2", 3, 9), on("z", "6x1", null, null)];
  const move = (id: string, to: object) => rows(arrangePhone(tiles, { ...(tiles.find((t) => t.id === id) as Placed), ...to }));
  const same = rows(tiles);
  assert.deepEqual(move("b", { y: 3 }), same, "not far enough");
  assert.deepEqual(move("b", { y: 4 }), { a: "0,0", c: "0,2", b: "0,6", d: "0,9", e: "3,9", z: null }, "past half of the next one");
  assert.deepEqual(move("c", { y: 2 }), { a: "0,0", c: "0,2", b: "0,6", d: "0,9", e: "3,9", z: null });
  assert.deepEqual(move("d", { y: 0 }), { d: "0,0", a: "0,2", b: "0,4", c: "0,7", e: "3,11", z: null });
  assert.deepEqual(move("a", { y: 90 }), { b: "0,0", c: "0,3", d: "0,7", e: "3,7", a: "0,9", z: null }, "to the end");
  assert.deepEqual(move("d", { x: 3 }), { ...same, d: "3,9", e: "0,9" }, "to the side they swap");
  assert.deepEqual(move("b", { size: "6x5" }), { a: "0,0", b: "0,2", c: "0,7", d: "0,11", e: "3,11", z: null }, "larger, and the rest goes down");
  assert.equal(arrangePhone(tiles, { ...(tiles[1] as Placed), size: "7x2" }), null);
  assert.equal(arrangePhone([...tiles, on("long", "6x88", 0, 11)], { ...(tiles[1] as Placed), size: "6x5" }), null, "there's an end to it");
  // Whatever is done, nothing overlaps, sticks out or is lost.
  let now: Tile[] = tiles;
  for (let i = 0; i < 400; i++) {
    const t = now[(i * 7) % 5] as Placed, size = `${1 + ((i * 5) % 6)}x${1 + ((i * 3) % 5)}`;
    now = arrangePhone(now, i % 3 ? { ...t, x: (i * 11) % 7, y: (i * 13) % 20 } : { ...t, size })!;
    const boxes = now.filter(isPlaced).map(boxOf);
    assert.ok(now.length === 6 && boxes.length === 5 && boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 6));
    assert.ok(boxes.every((a, m) => boxes.every((b, n) => m === n || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)), `step ${i}`);
  }
});

test("a phone shows the page that's made for it, or else the wall's", () => {
  const of = (...sizes: string[][]) => phoneView({ views: sizes.map((s, i) => ({ id: String(i), sizes: s })) })?.id;
  assert.deepEqual([of(["6x4"], ["full"], ["away"]), of(["6x4"], ["full"]), of(["6x4"]), of(["full", "away"])], ["2", "1", undefined, "0"]);
});
