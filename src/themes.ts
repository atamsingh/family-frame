/**
 * Themes. A theme is only data: values for the variables below, which every module's view can use too. To add one, add
 * an entry to THEMES; test/themes.test.ts checks that its text is readable.
 */
export interface Vars {
  /** Behind the wall: any CSS background. */
  "--backdrop": string;
  /** The solid colour of full pages. */
  "--bg": string;
  "--card": string;
  "--card-border": string;
  "--card-shadow": string;
  /** Corners of tiles. Smaller things look right at about half of it. */
  "--radius": string;
  /** Inputs and quiet buttons on a card. */
  "--field": string;
  "--ink": string;
  "--dim": string;
  "--line": string;
  "--accent": string;
  "--on-accent": string;
  "--danger": string;
  "--font": string;
  /** Clocks and headings. */
  "--font-display": string;
}

export interface Look {
  dark: boolean;
  vars: Vars;
  /** Tiles take these in turn, in place of --card. */
  cards?: string[];
}

export interface Theme {
  id: string;
  name: string;
  note: string;
  look(hour: number): Look;
}

const READABLE = '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif';
const BRICOLAGE = `"Bricolage Grotesque Variable", ${READABLE}`;

/** Two rows of hills along the bottom. */
const hills = (far: string, near: string) => {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 400' preserveAspectRatio='none'><path fill='${far}' d='M0 190C150 90 290 60 440 130S760 250 900 140 1110 60 1200 110V400H0Z'/><path fill='${near}' d='M0 290C180 200 330 250 520 300S860 330 1000 250 1140 220 1200 230V400H0Z'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") bottom / 100% 34% no-repeat`;
};
const star = (x: number, y: number, size: number) => `radial-gradient(circle at ${x}% ${y}%, #fff 0 ${size}px, transparent ${size + 0.6}px)`;
const stars = [[8, 6, 1.4], [19, 17, 1], [31, 5, 1.8], [44, 22, 1], [57, 9, 1.3], [66, 27, 1.6], [73, 4, 1], [84, 15, 1.9], [93, 24, 1.1], [12, 34, 1.5], [37, 39, 1.1], [52, 45, 1.5], [79, 41, 1.2], [95, 48, 1.6], [4, 52, 1], [26, 55, 1.4]]
  .map(([x, y, s]) => star(x, y, s)).join(", ");

const skyBase = { "--radius": "calc(var(--cell, 60px) * 0.2)", "--card-border": "0 solid transparent", "--font": READABLE, "--font-display": BRICOLAGE };
const SKY = {
  dawn: {
    dark: false,
    vars: {
      ...skyBase,
      "--backdrop": `${hills("#c08a96", "#8d6480")}, radial-gradient(circle at 59% 76%, #fff1cf 0 5%, #fbd9a880 13%, transparent 32%), linear-gradient(#8ea6d8, #eebfb6 48%, #fbdcae 74%)`,
      "--bg": "#fbeae0", "--card": "#fffaf6", "--card-shadow": "0 6px 24px rgb(92 52 80 / 0.16)", "--field": "#f7e4da",
      "--ink": "#33223f", "--dim": "#6a526d", "--line": "#e3c9c3", "--accent": "#a83c2b", "--on-accent": "#ffffff", "--danger": "#a3182f",
    },
  },
  day: {
    dark: false,
    vars: {
      ...skyBase,
      "--backdrop": `${hills("#8fc58c", "#549a68")}, radial-gradient(circle at 59% 73%, #fffbe2 0 5%, #fff3b880 9%, transparent 24%), linear-gradient(#5aaae6, #bfe2f6 72%)`,
      "--bg": "#e9f5fc", "--card": "#ffffff", "--card-shadow": "0 6px 24px rgb(16 62 96 / 0.15)", "--field": "#e4f1f9",
      "--ink": "#10303f", "--dim": "#48656f", "--line": "#c4dde9", "--accent": "#0a62a3", "--on-accent": "#ffffff", "--danger": "#a92a1f",
    },
  },
  dusk: {
    dark: true,
    vars: {
      ...skyBase,
      "--backdrop": `${hills("#5a2f60", "#321c42")}, radial-gradient(circle at 59% 78%, #ffd08a 0 5%, #ff9d5c80 13%, transparent 34%), linear-gradient(#2c2b63, #97497c 46%, #f0915a 74%)`,
      "--bg": "#2b1b3f", "--card": "#2f1f47", "--card-shadow": "0 6px 24px rgb(20 8 34 / 0.3)", "--field": "#46305f",
      "--ink": "#fff0e4", "--dim": "#d3b6c8", "--line": "#5d4474", "--accent": "#ffb36b", "--on-accent": "#2a1638", "--danger": "#ff9c94",
    },
  },
  night: {
    dark: true,
    vars: {
      ...skyBase,
      "--backdrop": `${hills("#152349", "#0b1431")}, ${stars}, radial-gradient(circle at 59% 74%, #f7edcf 0 4%, #f7edcf30 4.3%, transparent 15%), linear-gradient(#070e28, #24386c 78%)`,
      "--bg": "#0e1733", "--card": "#17234a", "--card-shadow": "0 6px 24px rgb(0 0 0 / 0.3)", "--field": "#26366a",
      "--ink": "#eaf0ff", "--dim": "#adbbe0", "--line": "#33467e", "--accent": "#f5d47c", "--on-accent": "#1a2142", "--danger": "#ffa19a",
    },
  },
} satisfies Record<string, Look>;

const fixed = (look: Look) => () => look;

export const THEMES: Theme[] = [
  {
    id: "sky", name: "Sky", note: "Changes from dawn to night",
    look: (h) => (h >= 5 && h < 8 ? SKY.dawn : h >= 8 && h < 17 ? SKY.day : h >= 17 && h < 20 ? SKY.dusk : SKY.night),
  },
  {
    id: "blocks", name: "Blocks", note: "Bright as a toy box",
    look: fixed({
      dark: false,
      cards: ["#ffd449", "#8fe3b8", "#ffb0cf", "#a9d9ff", "#ffb08a"],
      vars: {
        "--backdrop": "#2a56c6", "--bg": "#dfe9ff", "--card": "#ffffff", "--card-border": "0 solid transparent", "--card-shadow": "0 0.12em 0 #14213d40", "--radius": "calc(var(--cell, 60px) * 0.32)",
        "--field": "#ffffffa6", "--ink": "#14213d", "--dim": "#36425f", "--line": "#14213d38", "--accent": "#14213d", "--on-accent": "#ffffff", "--danger": "#8c0f24",
        "--font": '"Fredoka Variable", system-ui, sans-serif', "--font-display": '"Fredoka Variable", system-ui, sans-serif',
      },
    }),
  },
  {
    id: "chalkboard", name: "Chalkboard", note: "Green slate and chalk",
    look: fixed({
      dark: true,
      vars: {
        "--backdrop": "radial-gradient(ellipse at 20% 15%, #ffffff12, transparent 45%), radial-gradient(ellipse at 80% 60%, #ffffff0f, transparent 50%), repeating-linear-gradient(115deg, #ffffff05 0 2px, transparent 2px 5px), #26382d",
        "--bg": "#26382d", "--card": "#2b3f33", "--card-border": "3px dashed #6f8270", "--card-shadow": "none", "--radius": "calc(var(--cell, 60px) * 0.1)", "--field": "#3a5143",
        "--ink": "#f3f0e4", "--dim": "#c3cab9", "--line": "#6f8270", "--accent": "#f2c45a", "--on-accent": "#26382d", "--danger": "#ffb09a",
        "--font": `"Patrick Hand", ${READABLE}`, "--font-display": '"Cabin Sketch", "Patrick Hand", system-ui, sans-serif',
      },
    }),
  },
  {
    id: "notebook", name: "Notebook", note: "Ruled paper and ink",
    look: fixed({
      dark: false,
      vars: {
        "--backdrop": "linear-gradient(90deg, transparent 3.2%, #d65e5e80 3.2% 3.5%, transparent 3.5%), repeating-linear-gradient(transparent 0 calc(var(--cell, 60px) / 2 - 2px), #7896cd45 calc(var(--cell, 60px) / 2 - 2px) calc(var(--cell, 60px) / 2)), #f5f0e3",
        "--bg": "#f5f0e3", "--card": "#fdfbf4", "--card-border": "1px solid #dcd6c5", "--card-shadow": "0 3px 10px #22304a26", "--radius": "calc(var(--cell, 60px) * 0.04)", "--field": "#eee8d8",
        "--ink": "#22304a", "--dim": "#566178", "--line": "#c9cfdc", "--accent": "#1b4f9c", "--on-accent": "#ffffff", "--danger": "#a5281f",
        "--font": READABLE, "--font-display": `"Patrick Hand", ${READABLE}`,
      },
    }),
  },
  {
    id: "midnight", name: "Midnight", note: "Black, for a dark room",
    look: fixed({
      dark: true,
      vars: {
        "--backdrop": "#000000", "--bg": "#0b0b0c", "--card": "#161618", "--card-border": "0 solid transparent", "--card-shadow": "none", "--radius": "calc(var(--cell, 60px) * 0.16)", "--field": "#29292c",
        "--ink": "#f1efe8", "--dim": "#a3a19a", "--line": "#3a3a3d", "--accent": "#f0a834", "--on-accent": "#1c1203", "--danger": "#ff9184",
        "--font": READABLE, "--font-display": READABLE,
      },
    }),
  },
];

export const DEFAULT_THEME = "sky";
export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];
