import { touched } from "./who.ts";

/** When anyone last touched this screen: a tap, a key or a scroll. */
let last = Date.now();
export const idleFor = () => Date.now() - last;
export const stir = () => {
  last = Date.now();
  touched();
};
for (const sign of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(sign, stir, { capture: true, passive: true });

/** How long Settings, or a page with something half written, stays open at least when nobody touches it. */
const PATIENT = 10 * 60_000;
/** Whether what's open was left behind. `home` is the family's choice in minutes, 0 for never. */
export const isLeft = (home: number, patient: boolean, idle = idleFor()) => home > 0 && idle > Math.max(home * 60_000, patient ? PATIENT : 0);

/** Whether a page's own fields have something in them that would be lost. */
export function isWriting(root: ParentNode | null | undefined) {
  return [...(root?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea") ?? [])].some((f) => !["checkbox", "radio", "range", "button", "submit"].includes(f.type) && f.value.trim() !== "");
}
