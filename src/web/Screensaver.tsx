import { useEffect, useRef, useState } from "preact/hooks";
import type { FrameState, SettingValues } from "../contract.ts";
import { type Saver, screenGrid } from "../layout.ts";
import { ModuleView } from "./ModuleView.tsx";

/** How long the X has to be held, so a child's tap doesn't close it. */
const HOLD = 3000;
/** How long the X shows after a touch. It can't stay: a wall screen would burn it in. */
const SHOW = 5000;

/** The screensaver over the whole screen, icon bar and all. Touches reach it; only the X or Escape leaves. */
export function Screensaver({ saver, settings, screen, cell, onClose }: { saver: Saver; settings?: SettingValues; screen: FrameState["screen"]; cell: number; onClose(): void }) {
  const [shown, setShown] = useState(true);
  const [holding, setHolding] = useState(false);
  const [touches, setTouches] = useState(0);
  const leave = useRef(onClose);
  leave.current = onClose;

  useEffect(() => {
    if (holding) {
      const timer = setTimeout(() => leave.current(), HOLD);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => setShown(false), SHOW);
    return () => clearTimeout(timer);
  }, [holding, touches]);

  useEffect(() => {
    const touch = () => {
      setShown(true);
      setTouches((n) => n + 1);
    };
    const key = (e: KeyboardEvent) => (e.key === "Escape" ? leave.current() : touch());
    addEventListener("pointerdown", touch, true);
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("pointerdown", touch, true);
      removeEventListener("keydown", key, true);
    };
  }, []);

  const letGo = () => setHolding(false);
  return (
    <div class="screensaver" role="dialog" aria-label={saver.name} onContextMenu={(e) => e.preventDefault()}>
      <ModuleView module={saver.source} view={saver.view} size="screensaver" {...screenGrid(screen, cell)} cell={cell} settings={settings} openFull={() => {}} close={() => {}} />
      <button class="leave" data-shown={shown} data-holding={holding} aria-label="Hold to close" style={{ "--hold": `${HOLD}ms` }}
        onPointerDown={() => setHolding(true)} onPointerUp={letGo} onPointerCancel={letGo} onPointerLeave={letGo}>
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" /><circle class="fill" cx="50" cy="50" r="45" pathLength="1" /><path d="M36 36l28 28M64 36L36 64" /></svg>
        <span>{holding ? "Keep holding" : "Hold to close"}</span>
      </button>
    </div>
  );
}
