/** Colours for people. White text is easy to read on every one of them, and they show on light and dark. */
export const PERSON_COLORS = {
  Teal: "#2f7d6b", Rust: "#b4552d", Indigo: "#5b5fc7", Plum: "#a23b72", Ochre: "#8a6d1a",
  Blue: "#2b6cb0", Green: "#3f7d3a", Red: "#c0392b", Purple: "#7a4fb5", Slate: "#5d6470",
} as const;
/** How `frame.face()` looks inside a module. Anything a module's own style says wins. */
export const FACE_CSS = ":where(.ff-face){flex:none;display:inline-grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;color:#fff;vertical-align:middle}:where(.ff-face>span){font:700 .85em/1 var(--font);text-transform:uppercase}";
export const MAX_PEOPLE = 20;
export const MAX_NAME = 40;
