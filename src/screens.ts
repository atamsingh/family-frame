import type { FrameState, Screen } from "./contract.ts";

/** The screens every frame has: the wall, and one's own phone. Their addresses under /pages/ can't be anything else. */
export const MAIN = ["wall", "m"];

/** A name as an address: "Nest Hub" is nest-hub. */
export const addressOf = (name: string) => name.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 30).replace(/-+$/, "");

/** The frame as one of its other screens shows it: with its tiles and spacing, and only its modules. */
export function frameOn<F extends FrameState>(frame: F, { pages, space, grid, screen, tiles, bar }: Screen): F {
  const shows = (id: string) => pages.includes(id);
  return {
    ...frame, grid, screen, bar: { ...bar, order: bar.order.filter(shows), hidden: bar.hidden.filter(shows) }, tiles: tiles.filter((t) => shows(t.module)),
    style: { ...frame.style, ...space }, modules: frame.modules.filter((m) => shows(m.id)),
  };
}
