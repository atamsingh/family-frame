import type { Size, ViewDef } from "../contract.ts";
import { parseSize, rangeOf, tileSizes } from "../layout.ts";

interface Props {
  view: ViewDef;
  size: Size;
  /** The wall, which may have less room than the view's largest size. */
  shape?: { cols: number; rows: number };
  onPick(size: Size): void;
}

/** A view's own sizes, and with a range every size in between. */
export function SizePicker({ view, size, shape = { cols: 99, rows: 99 }, onPick }: Props) {
  const now = parseSize(size)!;
  const range = rangeOf(view);
  const step = (what: "w" | "h", name: string, most: number) => (
    <div class="step" role="group" aria-label={name}>
      <span>{name}</span>
      <button aria-label={`${name}: one less`} disabled={now[what] <= range!.min[what]} onClick={() => onPick(what === "w" ? `${now.w - 1}x${now.h}` : `${now.w}x${now.h - 1}`)}>−</button>
      <b aria-live="polite">{now[what]}</b>
      <button aria-label={`${name}: one more`} disabled={now[what] >= Math.min(range!.max[what], most)} onClick={() => onPick(what === "w" ? `${now.w + 1}x${now.h}` : `${now.w}x${now.h + 1}`)}>+</button>
    </div>
  );
  return (
    <div class="size-picker">
      {range && <div class="steps">{step("w", "Width", shape.cols)}{step("h", "Height", shape.rows)}</div>}
      <div class="tabs" role="group" aria-label={range ? "Suggested sizes" : "Size"}>
        {tileSizes(view).map((s) => (
          <button key={s} aria-pressed={s === size} disabled={parseSize(s)!.w > shape.cols || parseSize(s)!.h > shape.rows} onClick={() => onPick(s)}>{s.replace("x", " × ")}</button>
        ))}
      </div>
    </div>
  );
}
