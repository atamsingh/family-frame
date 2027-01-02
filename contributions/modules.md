# Build a module

Everything on the wall is a module: a folder with a few plain JavaScript files, installed from a link. There's nothing
to build and no package to add. This guide takes you from a copy of the [starter](starter/) to something others can
install. [reference.md](reference.md) lists everything a module can use.

## What's in a module

| File | |
|---|---|
| `module.json` | Its name, its views and their sizes, its settings. Required |
| `views.js` | Draws the views, in the browser. Required |
| `icon.svg` | Its icon on the bar, for a module with a full page |
| `server.js` | Saves things, talks to other services, runs on a schedule. Optional |

The frame looks after the grid, sign-in, themes, installing and saving. What a module shows and does is all its own.

## 1. See the starter work

You need Node 22 or newer. In this repo, run each of these in its own terminal:

```bash
npm install && npm run dev
```

```bash
npm run examples
```

Open `http://localhost:4800` and create an account. In Settings, press Modules, then Add, and paste
`http://localhost:4801/tally`. A tile with a count appears on the wall; tap it for its full page, and press Add one.

## 2. Make it yours

Copy `contributions/starter` to a folder next to this repo, like `../my-module`. In its `module.json`, change `id` and
`name`. The id is lowercase letters, numbers and dashes, and must be one nobody else uses. Then serve your folder too:

```bash
npm run examples -- ../my-module
```

It's now at `http://localhost:4801/<your id>`.

If a port is taken, put `PORT=4900` in front of either. A second frame on one computer also needs its own
`DATA_DIR=.data/two`.

**To see a change, open the module in Settings and press Update.** A frame always runs the copy it installed, so editing
the file isn't enough. The button is there whenever your files are different, and what the module saved stays.

## 3. Draw a view

```js
export function mount(el, frame) {
  el.innerHTML = `<style>b { color: var(--accent); }</style><b>Hello</b>`;
}
```

- **A tile isn't exactly its number of cells.** People choose the space between tiles, and cells can be a tenth longer than wide.
  Fill the element you get, and use `min()` or `aspect-ratio` for what has to stay round.
- **Draw to fit.** `frame.cols` and `frame.rows` are the size in cells, and `1em` is 0.3 of a cell. Sized in `em`, a
  view looks the same on every screen.
- **Let people choose the size of the letters.** Every tile has a slider for it, which changes what `1em` is. [What to do](#text-size) when you fit
  letters to the room.
- **Work at every size in between.** Give each view the smallest and largest tile it looks right at, as `min` and `max`, and people can
  drag it to anything from one to the other. [More below](#every-size).
- **Use the theme's colours and fonts**, like `var(--ink)`. It's optional, but then your module matches every wall.
- **Look inside `el`, not `document`.** Each view is in its own shadow root, so your styles can't reach other modules.
- **Tidy up.** If you start a timer, return a function that stops it.
- **Make buttons in a tile big enough to press.** Aim for a cell, and at least 32px under
  `@media (pointer: coarse)`: on a phone, a cell is only about 32px.
- **Don't redraw under a finger.** Replacing a button between touching and letting go loses the tap. Wait for `pointerup`,
  or change only what's different.
- **Keep text readable on a phone**, where `1em` in a tile is about 9px: `font-size: max(1em, 13px)` under
  `@media (pointer: coarse)`.
- **Measure again when fonts arrive**, if you fit text by measuring it: `document.fonts` tells you with `loadingdone`.
- **Turning or resizing the screen mounts a view again**, also when a phone's keyboard opens. Keep what's half written, but never
  a password or a link with one.
- **`event.composedPath()` goes on past your own `el`**, into the frame's page. Stop looking at `el`, or a check like "was it inside a `section`" can be true for the frame's own.
- **A tile stays there, hidden, while a full page is open.** Pause what nobody sees: `el.checkVisibility({ visibilityProperty: true })`
  tells you.

### Text size

People can make a tile's letters smaller or larger, from 60 to 160 percent. Whatever you size in `em` follows by itself. So do `max(1em, 13px)` and
container queries in `em`. What doesn't is a size you work out from the room, by measuring or with `cqw` and `cqh`. **Work it out as if nobody
changed anything, then multiply by `frame.text`:**

```js
const scale = frame.text ?? 1; // a frame from before this doesn't have it
root.style.fontSize = `calc(1em / ${scale})`; // as you made it
const size = fitToRoom(); // what you had already
root.style.fontSize = ""; // headings and spaces follow the slider again
let mine = size * scale;
while (mine > size * 0.5 && !fits(mine)) mine -= size * 0.05; // larger, as far as it goes. Headings take more room now, so always look
```

Only multiplying at the end isn't enough: a smaller heading leaves more room, so the letters under it would come out larger than asked.

- **Smaller has to be smaller**, also when there's room for more. Then show more, or leave the room empty: they asked for it.
- **A step up is never smaller.** Go through 60 to 160 in steps of 10: a layout that changes at each step can make letters jump back and forth.
- **Buttons stay at least 32px for a finger**, also at 60 percent.
- **Larger goes as far as it fits.** Show fewer things or shorter ones before you stop growing, but never cut a line in half.
- At 100 percent nothing changes, and a full page always has the normal size. On a phone the smallest letters stay readable, so less changes there.
- Look at 60, 80, 130 and 160 percent with `export const text = 0.6` in the [data for `npm run sizes`](#every-size).

### A full page

Add a view with the size `full`. Tiles open it with `frame.openFull()`, and it goes back to the wall with `frame.close()`.
It's a big tile, so lay it out on the grid too:

- **Size everything in `em`**, or in cells with `var(--cell)`. Then the page is as big as the tiles next to it, on a wall
  and in a small window. Fixed sizes like `44px` are what makes a page look huge on a small screen.
- **Keep the top to one row, about one cell**, with Back, the title and the main buttons. The rest is for what people came
  to see.
- **Use the width.** A wall is usually 12 cells wide, which is room for two columns of 6.
- **To keep the top in view, scroll only what's under it.** People can make pages see-through, so a top that rows slide
  under would need a solid colour, and look like a bar across the glass:

```css
.page { height: 100%; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); }
.page .list { overflow: auto; }
```

- **Make it bigger only for fingers.** Cells on a phone are too small to press:

```css
@media (pointer: coarse) {
  .page { font-size: max(1em, 16px); }
  .page button { min-height: 44px; }
}
```


### On a phone

People open the frame on their phone at `/m`. It has a home page they arrange like the wall, 6 cells wide, and your icon on a bar at the
bottom, which opens your full page. You don't need anything special for either:

- **Your tiles show at 6 wide or less.** Offer a size like that, or a `min` that's small enough. A cell is about 60px there.
- **Your full page gets 6 cells by about 11**, so `1em` is about 18px. Put columns under each other when `frame.cols` is small.
- **Give every grid `minmax(0, 1fr)` for its columns, not `1fr` or nothing.** Otherwise one long word or a row of buttons makes the page wider than the phone, and Save is out of sight.
- **It's someone's own.** `frame.who()` answers with whose phone it is, without asking. Nothing goes back to the wall or home by itself, so don't close your page on a timer either: someone may be shopping with it.
- **The keyboard covers the lower half.** Keep a field at the top, or in a part that scrolls. Letters in a field under 16px make an iPhone zoom in.
- **Don't say "the wall" where it could be a phone.** "Press this tile while arranging" is right on both.
- **It may be someone without an account.** The family can send a link that opens only some modules. There, `frame.openSetup()` says who to ask instead of
  opening anything, and your server half can [tell](reference.md#in-the-server-half). Refuse what belongs to your setup, like adding an account or a private link.
- **Leave swipes from the edges alone.** The phone uses them to go back, and that closes your page.

If a phone needs a different page, give a view the size `away`. The phone uses that one instead of `full`. One view can have both,
`"sizes": ["full", "away"]`, and look at `frame.size`.

To try it, open `/m` in a phone-sized window. `npm run pictures` also draws the page as on a phone, in `phone.png`.

### On other screens

A family can have more screens than the wall, like a tablet or a small display in the kitchen, each with its own size and tiles. Your module works there as it does on
the wall, with nothing to add:

- **The same module may be on several at once**, at other sizes. What's saved is the same everywhere, so call `rails.refresh()` after a change.
- **Most are wide and low**, like 1280 by 800 or 1024 by 600. At 12 cells high, a cell is 50 to 67px there, and your full page is about 19 cells by 11.
- **Some come in with a link**, without anyone signed in. That's the same as [for a phone](#on-a-phone): `frame.openSetup()` says who to ask, and your server half refuses setup.
  It's still everyone's screen, so `frame.who()` asks.

### A screensaver

Add a view with the size `screensaver`. It covers the whole screen while nobody's using it. [What to know](reference.md#screensavers)

## 4. Let people set it up

List what can be set in `module.json`:

```json
"settings": [{ "id": "name", "label": "Name", "type": "text" }]
```

The builder shows the form, and your view reads `frame.settings.name`. Every tile has its own, so the same view can be
on the wall twice. When the choices come from somewhere else, like a list of cities, use a
[`lookup`](reference.md#settings).

That's for one tile. What the whole module needs, like an account or a list of calendars, goes on a
[setup screen](reference.md#a-setup-screen): a view with the size `setup` that you draw yourself. People get to it from your module's page
in Settings and from its tiles while arranging the wall.

## 5. Add a server half

Only if you need one: to save things, to use another service, or to do something on a schedule.

```js
export default function start(rails) {
  const timer = setInterval(check, 10 * 60_000);
  return {
    fetch: (request) => Response.json({ hello: "wall" }), // answers frame.call("anything")
    stop: () => clearInterval(timer),
  };
}
```

**Two screens can do something at the same moment**, and answers can arrive in another order than they were asked for. If a
change reads something first and then saves it, do one change at a time. And let each request say how things should be,
like `{ "done": true }`, not "the other way".

**When a row changes because of another screen, ignore taps on it for about a second.** Someone who was about to tick it off
would otherwise undo what was just done.

**Let problems go away.** Nobody stands at a wall to close a message, so clear it after about ten seconds.

When something changes, call `rails.refresh()`. Views that asked with `frame.onRefresh` then load again, on every screen.

All tiles of a module share one server half. If each needs something different, send it along from its settings, like the
weather does with `frame.call("forecast?place=…")`.

Two habits matter in the cloud, where a free host sleeps when no screen is open:

- **Catch up when you're asked.** Timers stop during sleep. Check how old your data is when a view asks for it.
- **Don't save on a timer.** Keep what you can fetch again in memory. Regular writes would use up a free database.

## 6. Use AI, or a key

Say what for in `module.json`. People choose the key and the model on your module's page, so you never handle either:

```json
"models": [{
  "id": "sorter", "for": "Picks an emoji for each new item. Once per item.", "needs": ["json"],
  "suggest": { "anthropic": "claude-haiku-5-5" }
}]
```

```js
const ai = rails.model("sorter");
const shape = { type: "object", properties: { emoji: { type: "string" } } };
const { emoji } = await ai.json(`Pick an emoji for: ${item}`, shape);
```

Each answer costs people a little, so save it. Before anyone has chosen a key, `ai.ready` is `false`: say so in your
view, and carry on without it if you can. For services that aren't AI, see [other keys](reference.md#other-keys).

To try it without spending anything, start the frame with stand-ins for the AI services. The key is in the file. They answer
"Hello", or something made up in the shape you asked for. For better answers, import a file of your own that sets
`pretend.answer`:

```bash
npm run build && npx tsx --import ./test/pretend-ai.ts src/server/main.ts
```

**Something at home**, like a camera? Your module can have a [helper](reference.md#helpers): a small program people run themselves.

**Something people send**, like a photo from their phone? Your module can have an [address](reference.md#addresses) for it, AI can look at
pictures, and it can [put what it finds in other modules](reference.md#using-other-modules).

## 7. Share with other modules

Modules never call each other. They share through the frame, by naming what they share: one module writes a
`calendar.entry`, and any module that reads those can show it. See [sharing](reference.md#sharing).

**Who added it?** `frame.who()` finds out who is using the screen and `frame.face(id)` draws them. The answer is shared
too: someone who said who they are in one module isn't asked again by the next. See [people and days](reference.md#people-and-days).

## 8. Let assistants use it

People can connect Claude or another assistant to their frame, and then just ask: "add milk", "what's on this Friday?". List what
yours can do in `module.json`, and do it in the server half. The frame takes care of the rest: connecting, keys, who's allowed, and
checking what's sent. It works with any assistant that knows MCP.

```json
"actions": [{
  "id": "add", "title": "Add items", "kind": "change",
  "description": "Puts things on the shopping list. Something that's already on it isn't added twice.",
  "input": {
    "properties": { "items": { "type": "array", "items": { "type": "string" }, "maxItems": 50, "description": "One product each, like \"2 l milk\"" } },
    "required": ["items"]
  }
}]
```

```js
return {
  fetch,
  actions: { add: async ({ items }) => ({ added: await addAll(items) }) }, // the same addAll that your views use
};
```

Start with looking, adding and removing. [What to know](reference.md#assistants)

### Every size

```json
{ "id": "list", "sizes": ["6x4", "4x4", "12x4"], "min": "3x2", "max": "12x12" }
```

`sizes` are the ones people are offered, and the first is what they get. With at least one 6 wide or less, it fits every grid.

- **Only promise what looks right.** A month squeezed into 2x2 is no good to anyone, so start at the smallest tile that's still useful,
  and stop where more room adds nothing. A wall is 6, 12 or 24 cells along its short side, usually 12. The icon bar takes one row of that, so
  a 1080x1920 wall has room for 12x20 and a 1920x1080 one for 21x11.
- **Go by the room, not by a list of sizes.** Decide from `frame.cols` and `frame.rows`, or container queries, what fits: a low, wide tile
  can put things next to each other, a tall one below each other, and a small one shows only what matters most.
- **Use the room for more to see.** A larger tile should tell more than a smaller one, not the same in larger letters. Once the letters are
  easy to read from a few metres, about a quarter of `frame.cell`, show more: more rows, a second column, what comes after today. Only when there's
  nothing more to tell do the letters grow, up to what's pleasant.
- **Small tiles too.** Before you write "and 6 more", try a second column, one line for each thing, less air and no heading. What can be pressed
  stays at least 44px.
- **Never lost in a large tile.** A few words in the middle of a lot of nothing look unfinished, also when there's nothing to show yet.
- **Move a playing `<video>` with CSS only.** Taken out of the page and put back, it stops.
- **Cut nothing in half.** Leave out a row that doesn't fit, and say how many more there are.
- A frame from before this ignores `min` and `max`, and offers only `sizes`.

To see all of them at once, and a list of what's cut off, scrolls, is tiny or leaves a tile empty (needs Chrome):

```bash
npm run sizes -- ../my-module data.mjs out
```

`data.mjs` stands in for your server half, and runs in the browser, so it can't read files: `export const call = async (path, body) => ({ … })`, and if you like `people`, `settings` and `text`. Without it, views
show their example. Make a few: nothing yet, one thing, a normal day, far too much and very long words. Look at the pictures too, because the list
can't tell whether it's nice. What still scrolls or has a lot of room on purpose may stay in the list.

## 9. Check it

- `node --test` in your folder. The starter has a [test](starter/server.test.mjs) with a stand-in for `rails`.
- [Every size](#every-size), from the smallest to the largest, and in every theme: open your module in Settings.
- Nothing in it, one thing, far too many, and very long words. Two windows changing it at once. The frame stopped and
  started again.
- With the tiles see-through, in Settings under Look, Adjust.
- A new tile that isn't set up yet, a key that hasn't been chosen, and the server half failing. Each should say what to do.
- The full page: on a wall, in a small window next to its tiles, and [on a phone](#on-a-phone), at `/m`.
- Its actions, with a real assistant. In Settings under AI and keys, press Connect an assistant, Something else, make a key and copy the line for Claude Code. Or paste this in the
  console, with the key: `await fetch("/mcp", { method: "POST", headers: { authorization: "Bearer ff_…", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "my-module_add", arguments: { items: ["Milk"] } } }) }).then((r) => r.json())`
- Text you got from people or other services goes in with `textContent`, never `innerHTML`.

To set up a frame for this quickly, sign in once and paste this in the browser's console. From a script, first
`POST /api/sign-up` with `{ name, email, password }` on an empty frame, or `/api/sign-in` with the last two, and send the cookie you get along:

```js
const send = (method, path, body) => fetch(`/api/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
await send("POST", "people", { name: "Sam", color: "#b4552d" }); // or #2f7d6b, #5b5fc7, #a23b72, #8a6d1a, #2b6cb0, #3f7d3a, #c0392b, #7a4fb5, #5d6470
await send("PUT", "timezone", { timezone: "Asia/Kolkata" });
await send("POST", "modules", { link: "http://localhost:4801/my-module" }); // also puts its first view on the wall
await send("POST", "modules/my-module/update"); // after you change your files
const { grid, screen, bar } = await fetch("/api/frame").then((r) => r.json());
await send("PUT", "layout", { grid, screen, bar, tiles: [{ id: "one", module: "my-module", view: "tile", size: "6x4", x: 0, y: 0, settings: {} }] }); // the whole wall
const { key } = await send("POST", "access", { name: "Test", can: "change", also: [] }); // for /mcp; private actions go in also, like "my-module_look"
await send("PUT", "theme", { theme: "blocks" });
await send("PUT", "style", { clear: 50, backdrop: null, mode: "dark" }); // see-through, 0 to 90; mode: auto, light or dark
await send("PUT", "style", { edge: 6, gap: 30 }); // the least room for tiles: space around the wall, 0 to 6, and between tiles, 0 to 30
```

To make pictures of every size and theme for your README (needs Chrome):

```bash
npm run pictures -- ../my-module
```

## 10. Share it

1. Put the folder in a **public** GitHub repo, with `module.json` at the top. Name it `family-frame-module-<id>`, so
   people can tell what it is.
2. Tag the commit with the version from `module.json`, like `v1.0.0`.
3. People install it by pasting `you/your-repo`. They get the newest version tag, pinned to that exact commit.

For a new version, change `version`, commit, and add a new tag. People see that there's an update when they open Modules,
and nothing changes until they press Update. Someone who added an exact version, like `@v1.0.0`, isn't offered new ones
until they press Switch to the newest.

If your module moves, such as from `localhost` to GitHub, people can press More on its page, then Change under From, and paste the
new link. It has to have the same `id`.

Either way, their tiles and saved data stay, and they can go back to the version before. So:

- Keep view and setting ids the same between versions, because saved walls point at them.
- Your new code finds what the old one kept in `store`. If someone goes back, the old code finds what the new one kept.

There are [more modules to learn from](README.md#made-so-far).
