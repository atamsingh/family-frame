# Make a theme

A theme is one file, `theme.json`, plus any pictures and fonts it uses. Every module on the wall picks up its colours and
fonts by itself. The only code a theme can have is [a screensaver](#a-screensaver).

## 1. Write theme.json

You need Node 22 or newer, and a copy of this repo:

```bash
git clone https://github.com/atamsingh/family-frame && cd family-frame && npm install
```

Make a folder next to it, like `../my-theme`, with this in it:

```json
{
  "id": "seaside",
  "name": "Seaside",
  "description": "Sand, salt and a wide blue sky",
  "version": "1.0.0",
  "contract": 1,
  "dark": false,
  "vars": {
    "--backdrop": "url(waves.svg) bottom / 100% 30% no-repeat, linear-gradient(#7cc4e8, #f3e3bd)",
    "--bg": "#fdf6e6",
    "--card": "#fffdf8",
    "--field": "#f2e8d0",
    "--ink": "#173042",
    "--dim": "#4b6170",
    "--line": "#d9cfb8",
    "--accent": "#0b5f8a",
    "--on-accent": "#ffffff",
    "--danger": "#a3271b",
    "--font-display": "Bricolage Grotesque Variable"
  }
}
```

| Field | |
|---|---|
| `id` | Lowercase letters, numbers and dashes. Never change it |
| `name`, `description` | What people see. At most 40 and 100 characters |
| `version`, `contract` | Like `1.0.0`, and `1` |
| `dark` | `true` when text is light on dark |
| `vars` | The variables below |
| `cards` | Optional: up to 12 colours that tiles take in turn. `--card` is still needed: the icon bar uses it |
| `looks` | Optional: [changing with the hour](#change-with-the-hour) |
| `fonts` | Optional: [fonts of your own](#3-fonts), at most 8 |
| `screensaver` | Optional: [a script that draws one](#a-screensaver) |

### Colours, all required

Write them as `#1b4f9c`, `#1b4f9c80` or `rgb(27 79 156 / 0.5)`.

| Variable | For | Has to be readable on |
|---|---|---|
| `--bg` | Full pages, like Settings | |
| `--card` | Tiles | |
| `--field` | Inputs and quiet buttons | |
| `--ink` | Text | Pages, cards and fields, at 7 to 1 |
| `--dim` | Quieter text | Pages, cards and fields, at 4.5 to 1 |
| `--accent` | What to notice: numbers, bars, main buttons | Pages and cards, at 4.5 to 1 |
| `--on-accent` | Text on top of `--accent` | `--accent`, at 4.5 to 1 |
| `--danger` | Errors | Pages and cards, at 4.5 to 1 |
| `--line` | Dividers, and the empty part of a bar | |

A wall is read from across a room, so **a frame refuses a theme whose text is too faint**, and says which colours to fix.
With `cards`, text has to be readable on every one of them. A see-through card has to work on black and on white, since
anything could be behind it.

### Styles, all optional

These take any CSS value that fits, but not `;`, `{ }`, `@`, `\`, `//` or `image-set`.

| Variable | For | Without it |
|---|---|---|
| `--backdrop` | Behind the wall: a colour, gradients, pictures, or layers of them | `--bg` |
| `--card-border` | Like `3px dashed #6f8270` | None |
| `--card-shadow` | Like `0 6px 24px rgb(0 0 0 / 0.2)` | None |
| `--radius` | Corners of tiles. Use `calc(var(--cell, 60px) * 0.2)`, so they grow with the grid | A little round |
| `--font` | Text. Pick something easy to read | Atkinson Hyperlegible |
| `--font-display` | Clocks, big numbers and headings. The place for character | Atkinson Hyperlegible |

## 2. The picture behind the wall

Put pictures next to `theme.json` and name them in `--backdrop`, like `url(waves.svg)`. SVG is best: it's small, and
sharp on any screen. PNG, JPG and WebP work too, up to 3 MB each. Pictures can't come from other sites. File names can have letters, numbers,
dashes and underscores, and a theme can have 20 files, fonts included.

- **Tiles cover most of it.** They go almost to the edges: about 5 pixels are left on a 1080 by 1920 wall, unless
  people ask for more. You see the backdrop between tiles and where there are none. Make shapes big and
  calm, and don't count on a border along an edge.
- **It has to work tall, wide and on a phone.** There are two good ways to place a picture:

  | | For | In the SVG |
  |---|---|---|
  | `bottom / 100% 30% no-repeat` | One that may stretch, like hills | `preserveAspectRatio="none"` |
  | `bottom / auto 24% repeat-x` | One that must keep its shape, like trees | Leave that out, or it gets squashed |

- **Keep it still.** The wall is on all day.

## 3. Fonts

These come with every frame. Use the name exactly:

| Name | |
|---|---|
| `Atkinson Hyperlegible Next Variable` | Very clear. Good for all text |
| `Bricolage Grotesque Variable` | Sturdy headings and numbers |
| `Fredoka Variable` | Round and friendly |
| `Patrick Hand` | Neat handwriting |
| `Cabin Sketch` | Chalk letters, bold only |

To bring your own, add the woff2 file, up to 3 MB, and list it. Its licence has to allow sharing it, as the Open Font
License does.

```json
"fonts": [{ "family": "Seaside Script", "file": "seaside.woff2", "weight": "400 700" }]
```

`weight` is `400` unless you say otherwise. Then use the name in `--font-display`. Check that it has digits: clocks need
them.

## Change with the hour

A theme can have several `looks`. Each starts at its hour and lasts until the next one. It only needs what's different;
everything else comes from the top of the file. Before the first hour, the last look carries on from the evening. A look
can also have its own `cards`.

```json
"looks": [
  { "from": 7, "dark": false, "vars": { "--bg": "#fdf6e6" } },
  { "from": 19, "dark": true, "vars": { "--bg": "#0d2030" } }
]
```

[Sky](../themes/sky/theme.json) has four. [Midnight](../themes/midnight/theme.json) is the simplest theme to start from.

## A screensaver

A theme can bring a screensaver, like falling snow. Put one script next to `theme.json` and name it:

```json
"screensaver": "snow.js"
```

The script works like a module's view: it exports `mount(el, frame)`. [What a screensaver can do](reference.md#screensavers)
is the same, but it has no settings, no server, and `frame.people()` is empty.

People choose their screensaver separately, so yours joins their list and can run with any theme on. Its colours, like
`var(--accent)`, are those of the theme that's on, so write your own where it matters. Draw pictures inside the script, as SVG
or on a canvas: it can't use the other files of your theme.

## What people can change

In Settings, under Look, people can make any theme their own. Your theme gets all of this without doing anything, but it
helps to know:

- **Tiles and full pages can be made see-through**, up to 90%. The frame then dims or lightens what's behind each tile, and moves
  `--dim`, `--accent` and `--danger` closer to `--ink` where they'd be hard to read. Leave `--card` solid unless glass is
  the point of your theme, so people start from something clear.
- **Your backdrop can be used with another theme's tiles**, and theirs with yours. So don't draw anything in it that
  only makes sense with your own card colours.
- **The space around the wall and between tiles is theirs to choose** while arranging it, from none to wide. So corners may touch, or a lot of your
  backdrop may show.
- **A wall can be always light or always dark.** Then only your looks with that `dark` value are used, still by the hour.
  A theme with both kinds works for everyone. One with a single kind shows that one whatever people pick.

## 4. Look at it

This checks your theme the way a frame does, then draws a tall wall and a wide one in each of its looks, so you can see
the evening at noon. It needs Chrome.

```bash
npm run pictures -- ../my-theme
```

Open `docs/theme.png` in your folder. Is everything easy to read from a few steps back? Do the tiles stand out from the
backdrop?

To see it on a real wall, run each of these in its own terminal. If a port is taken, put `PORT=4900` in front.

```bash
npm run dev
```

```bash
npm run examples -- ../my-theme
```

Open `http://localhost:4800`. The first time, it asks you to create an account, which stays on your computer. Then go to
Settings, Modules, Add, and paste `http://localhost:4801/<your id>`. Then press it under Look. After a change, open Modules, where it says Update, or add the same
link again.

## 5. Share it

1. Put the folder in a **public** GitHub repo, with `theme.json` at the top. Name it `family-frame-theme-<id>`, so people
   can tell what it is, and add a README with your picture.
2. Tag the commit with the version, like `v1.0.0`.
3. People add it by pasting `you/your-repo`. They keep that exact version, and Modules
   tells them when you've tagged a newer one.
