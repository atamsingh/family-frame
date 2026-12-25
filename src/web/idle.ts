import { touched } from "./who.ts";

/** When anyone last touched this screen: a tap, a key or a scroll. */
let last = Date.now();
export const idleFor = () => Date.now() - last;
export const stir = () => {
  last = Date.now();
  touched();
};
for (const sign of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(sign, stir, { capture: true, passive: true });

/** An open page goes back to the wall after this long untouched, or longer with something half written. */
export const HOME = 2 * 60_000;
export const HOME_WRITING = 10 * 60_000;

/** Whether a page's own fields have something in them that would be lost. */
export function isWriting(root: ParentNode | null | undefined) {
  return [...(root?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea") ?? [])].some((f) => !["checkbox", "radio", "range", "button", "submit"].includes(f.type) && f.value.trim() !== "");
}
