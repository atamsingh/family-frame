# What a module can use

This is contract version 1. The same as types: [src/contract.ts](../src/contract.ts). New here? Start with
[the guide](modules.md).

## module.json

| Field | |
|---|---|
| `id` | Lowercase letters, numbers and dashes, starting with a letter. Never change it |
| `name` | What people see |
| `description` | A sentence or two for Settings, at most 300 characters. Optional |
| `version` | Like `1.0.0` |
| `contract` | `1` |
| `views` | At least one, each with an `id` and its `sizes`, and `min` and `max` when it can be [anything in between](modules.md#every-size) |
| `settings` | What can be set on each tile. Optional, at most 30 |
| `reads`, `writes` | The shared types it uses. Optional |
| `emits`, `listens` | The events it uses. Optional |
| `models`, `keys` | The [AI and keys](#ai-and-keys) it asks for. Optional, at most 10 of each |
| `helpers` | Programs of yours that people run somewhere else, like at home. [More below](#helpers) |
| `actions` | What people can have an assistant like Claude do with it. Optional. [More below](#assistants) |
| `looks` | `true` if it asks other modules what they know. Optional. [More below](#asking-other-modules) |
| `uses` | `true` if it does things with other modules, as far as people let it. Optional. [More below](#using-other-modules) |
| `addresses` | Where something outside the frame, like a phone, can send things to it. Optional, at most 5. [More below](#addresses) |

**Sizes** are in cells, width by height, like `6x4`. The first is the one people get when they add the view. A wall is
6, 12 or 24 cells along its short side, usually 12. The size `full` is a full page and puts the module's icon on the
bar; a module can have one. `away` is a full page for phones, for when [yours doesn't work there](modules.md#on-a-phone). `screensaver` covers the whole screen. [More below](#screensavers). `setup` is for [setting up the whole module](#a-setup-screen). People can hide the icon and move the bar to any side, so open the page from your tiles too,
and don't count on its shape. A view's id is never shown, but saved walls point at it.

**Limits:** each file is one file of at most 5 MB. `views.js` and `server.js` can't import other files of yours.
`server.js` can import what Node includes, like `node:crypto`.

## Settings

Each has an `id`, a `label` and a `type`. Optional: a `hint` under it, a `default`, and `views`, a list of the views
that have it (all of them without it).

| Type | The view gets | Default | Also needs |
|---|---|---|---|
| `text` | Text, at most 200 characters | Empty | |
| `switch` | `true` or `false` | `false` | |
| `choice` | The `value` of the chosen option | The first one | `options`: a list of `{ "value", "label" }` |
| `timezone` | Like `Asia/Kolkata`, or empty for the screen's own | Empty | |
| `lookup` | `{ "value", "label" }`, or `null` until something is picked | `null` | `from`: where your server answers searches |
| `lookup` with `"several": true` | A list of those, at most 30 | An empty list | `from` |

A `lookup` is a search box. With `"from": "places"`, the frame asks your server `GET /places?q=tor` as people type, and
with an empty `q` at first. Answer with a list of `{ "value", "label" }`: people see the label, you use the value.
With `several` they can add as many as they like, such as which calendars a tile shows. Say in the `hint` what an empty list means,
like "Empty shows all of them". The label is kept as it was, so look up the name by the value, and skip what's gone.

Settings are visible to every signed-in screen, so never ask for a password or key in one. Use [`keys`](#ai-and-keys).

### A setup screen

Settings are for one tile. What all your tiles share, like which calendars there are, belongs on a setup screen. Add a view with the
size `setup`, and draw what you like in it, as with any view. A module can have one:

```json
"views": [{ "id": "tile", "sizes": ["6x4"] }, { "id": "setup", "sizes": ["setup"] }]
```

It opens right after your module is added, from its page in Settings, and from any of its tiles while people arrange the wall. Your own
views open it with `frame.openSetup()`, like from an **Add a calendar** button in a tile that's still empty.

[Calendar](https://github.com/atamsingh/family-frame-module-calendar) has one to look at.

- **The frame draws the title and the way back.** Start with your own content. `frame.close()` goes back too: to the wall, your full page,
  or your module's page in Settings, wherever it was opened.
- **Give each form its own Cancel.** The way back leaves the whole screen, without asking. Keep what's half typed outside `mount`, as in
  [any view](#in-a-view), but never a link or a password.
- **Saving goes on when someone leaves.** `frame.call()` still finishes after your screen is gone. So clear what you kept of the form when
  it does, also then, or the form they just saved is waiting for them the next time.
- **It's as tall as you make it, and Settings scrolls**, not the window. After swapping a list for a form, bring its top into view with
  `scrollIntoView()`. `frame.cols` and `frame.rows` are `0`.
- **Settings is wide.** Keep forms to about `42em`. Make it for a computer first, but it has to work on a phone and on the wall.
- **`1em` is the size of text in Settings**, not a part of a cell.
- **Buttons and fields are yours to style**, with the [theme's variables](#theme-variables), and 44px tall for fingers.
- **Save with `frame.call()`**, then `rails.refresh()` so your tiles follow. Keep links and passwords in
  [`rails.secrets`](#private-links-and-passwords), and never send them back to a screen.
- `frame.settings` has only the defaults, `frame.example` is always `false`, `frame.who()` gives `null`, and `frame.openFull()` does nothing.
- On a shared screen, one that was opened from a tile or your full page goes back to the wall by itself, like a full page.

## In a view

`views.js` exports `mount(el, frame)`. Draw into `el`. You can return a function that tidies up, and `mount` can be
async. If it fails, the tile shows the error, the rest of the wall carries on, and it's tried again every 30 seconds. After
`mount` is done, trying again is up to you.

A view is mounted again when its size, its settings or the module changes, so there's no need to watch for that. It also
means that anything in it is gone. **Keep what someone is typing in a variable outside `mount`**, and put it back: on a
phone, the keyboard opening can change the size. Note when the last key was pressed, and forget it after ten minutes:
by then it's someone else at the wall.

| | |
|---|---|
| `frame.view`, `frame.size` | Which view and size to draw, like `"count"` and `"6x4"` |
| `frame.cols`, `frame.rows` | The size in cells, also for a full page |
| `frame.cell` | One cell in pixels. `1em` is already 0.3 of it, times `frame.text` |
| `frame.text` | How large someone wants this tile's letters. `1` is as you made them. [Only for letters you fit to the room](modules.md#text-size) |
| `frame.settings` | This tile's settings, with the defaults filled in |
| `frame.example` | `true` while people are choosing between views. Show made-up data then if you'd be empty. Never do that when it's `false` |
| `frame.call(path, body)` | Asks your server half, and gives you its JSON. A GET, or a POST when there's a body. Fails with the server's `error` message |
| `frame.onRefresh(handler)` | Runs when your server half calls `rails.refresh()`, and after a lost connection comes back. It stops by itself when the view goes away |
| `frame.who()` | Who is using this screen. [More below](#people-and-days) |
| `frame.pick(question)` | Choose someone, for something that's already there |
| `frame.people()` | The family, each with an `id`, `name` and `color`. At once, not a promise |
| `frame.face(id)` | Someone's initial on their colour, as an element to put in your view |
| `frame.openFull(opened)` | Opens your full page, which gets the settings of this tile. What you give it, like `{ add: true }`, is `frame.opened` there |
| `frame.opened` | In a full page: what the tile gave to `openFull`, or `null` |
| `frame.maySetUp` | False on a phone or screen with a link, unless the family lets that one set modules up. Leave out what belongs to your setup then, if it's on your page. Older frames don't have it, so check for `=== false` |
| `frame.openSetup()` | Opens your [setup screen](#a-setup-screen). On a phone or screen with a link, it only says whom to ask, unless the family lets that one set modules up. From your full page, going back opens it again with the same `frame.opened`, mounted anew |
| `frame.stayOpen(true)` | Keeps your full page open while nobody touches it, like for a film. `false` when it's over |
| `frame.fillScreen(true)` | Gives your full page the whole screen, without the icon bar, like for a film. Nothing is mounted again, so a video goes on. `false` when it's over |
| `frame.close()` | From the full page back to the wall, or to the home page on a phone. From the setup screen to where it was opened |
| `frame.isDark()`, `frame.onTheme(handler)` | For drawing without CSS, such as on a canvas. CSS follows the theme by itself |

Opened from the bar, a full page gets the settings of the module's first tile on the wall. It fills
the wall's cells and `1em` is the same as in a tile, so it's laid out the same way. See [the guide](modules.md#a-full-page).
On a phone, it's the first tile on their home page, or on the wall if they have none there.

On a shared screen, a full page goes back to the wall by itself when nobody touches it: after two minutes, or what the family
chose in Settings, and at least ten when a field in it has something typed in it. You don't need a timer for that.

For something that isn't JSON, like a picture from your server half, use its address: `/modules/<your id>/photo.jpg`.

### Theme variables

| Variable | For |
|---|---|
| `--ink`, `--dim` | Text, and quieter text |
| `--accent`, `--on-accent` | Highlights, and text on top of a highlight |
| `--danger` | Errors |
| `--line` | Dividers and empty parts of a bar |
| `--card`, `--field`, `--bg` | The tile, inputs on it, and full pages |
| `--font`, `--font-display` | Text (already set), and headings or big numbers |
| `--radius` | Corners of a tile. About half looks right on smaller things |
| `--card-border`, `--card-shadow`, `--backdrop` | How the frame draws tiles and the wall. You rarely need these |
| `--cell` | One cell, for use in CSS |
| `--text-scale` | The same as `frame.text` |

You can use names of your own. Ones that start with `--ff-` are the frame's.

People can make tiles and full pages see-through. So `--card` may be glass, and a full page may have the backdrop behind it.
Don't cover something with a colour, like a heading that rows scroll under: let only the rows scroll, as in
[the guide](modules.md#a-full-page). The colours can also differ from tile to tile. Use them in CSS, or read them from `el` with
`getComputedStyle`, never from `document`.

Anyone can [make a theme](themes.md), so don't count on particular colours. Fonts differ a lot in width between themes. Leave room, or measure the text like the clock does. `icon.svg` is used as a
shape and takes its colour from the theme.

## In the server half

`server.js` has a default function, `start(rails)`, which can be async and has 10 seconds. It may return:

| | |
|---|---|
| `fetch(request)` | Answers requests to `/modules/<your id>/…`. The path arrives without that part. Return a standard `Response` |
| `actions` | What assistants can do, a function for each. [More below](#assistants) |
| `stop()` | Runs when the module is updated or removed, or the app shuts down. Stop your timers |

A request from something that came in with a link, and not by signing in, has the header `x-frame-link`: `phone` for someone's phone, `screen` for
[another screen](modules.md#on-other-screens). Only the frame can set it, and it isn't there when the family switched on that modules can be set up there. Both can use your module like anyone else, so refuse what belongs to your setup:

```js
if (request.method !== "GET" && setupPaths.has(path) && request.headers.get("x-frame-link")) return Response.json({ error: "Only someone who signs in can change that." }, { status: 403 });
```

To report a problem, answer with a status like 400 and `{ "error": "What to do about it" }`. Only signed-in screens
can reach a module, and its own [helpers](#helpers).

| | |
|---|---|
| `rails.store.get(key)`, `rails.store.put(key, value)` | Private storage for any JSON. Kept through updates, deleted when the module is removed |
| `rails.store.list()`, `rails.store.delete(key)` | Everything in it as `{ key, value }`, and removing one |
| `rails.secrets.get(name)`, `rails.secrets.put(name, text)` | The same for passwords and private links that people type in, but encrypted. [More below](#private-links-and-passwords) |
| `rails.secrets.list()`, `rails.secrets.delete(name)` | The names, without what's in them, and removing one |
| `rails.refresh()` | Tells your views on every screen to load again |
| `rails.people()` | The family, each with an `id`, `name` and `color`. [More below](#people-and-days) |
| `rails.timezone()` | The family's time zone, like `Asia/Kolkata` |
| `rails.model(id)`, `rails.key(id)` | AI and keys, below |
| `rails.helper(id)` | A program of yours that runs somewhere else. [More below](#helpers) |
| `rails.looks()`, `rails.look(name, input)` | What other modules know. [More below](#asking-other-modules) |
| `rails.shared`, `rails.emit`, `rails.on` | Sharing, below |

There's no scheduler: use `setInterval`, and catch up after a sleep. Keep nothing on disk, because cloud hosts wipe it.
Reading is from memory and free; every write goes to the database.

`server.js` is one file that can only `import` what comes with Node, not other files of yours. To use a library, bundle it in, and
keep its licence text next to it. It shares one program with the frame and every other module, so a loop without an end or a file that
takes all the memory stops everything. Do heavy work on things from outside in a `worker_threads` worker made from text, with a time
limit and `resourceLimits`, and never read something without a limit on its size.

Answers aren't compressed for you. If you send more than a few kB often, compress it yourself with `node:zlib` when the request's
`accept-encoding` allows it.

**What you saved can come back with its fields in another order**, so don't compare it as text with `JSON.stringify`. Compare
the fields, or build both objects the same way first.

### Pictures, sound and video

Keep big files out of your module and away from the frame. A free host sends about 5 GB a month and wipes its disk, so a few
videos would use it up. Put them somewhere public, like GitHub Pages, and let **the view** get them from there. Never fetch
them in your server half: then they'd go through the frame after all.

To keep them on the screen, so they're only downloaded once, use the browser's cache:

```js
const saved = globalThis.caches && (await caches.open("module:learn:videos")); // module:<your id>:<anything>
const get = async (url) => {
  const kept = await saved?.match(url);
  if (kept) return URL.createObjectURL(await kept.blob()); // revoke it when you're done
  return url; // not saved yet: play it from where it is
};
await saved?.add(url); // the other site has to allow it, with access-control-allow-origin
```

- **Start the name with `module:`, your id and a colon.** The frame throws it away when your module is removed.
- **There's no `caches` on a plain `http` address**, like `http://192.168.1.20:4800`. Only `https` and `localhost` have it.
  IndexedDB works on both. Name the database the same way, `module:learn:cards`, and the frame throws that away too.
- **Only a `put` that fails proves the disk is full.** `navigator.storage.estimate()` can say there's plenty when there isn't. Then carry
  on without saving, and leave it for a day.
- **Two windows can show the same wall.** Wait your turn with `navigator.locks` (not on plain `http`), so a file is downloaded once.
- **Give a file that changes a new address**, like `cow.mp4?rev=2`, or the old copy stays forever.
- **Arranging the wall on a laptop draws the real tiles**, not examples. Wait a minute before you download a lot, so a quick look
  doesn't fetch everything. [Learn](https://github.com/atamsingh/family-frame-module-learn) does all of this.
- The browser can throw it all away when it needs room. Remember what you kept in the cache itself, not in `store`.
- **Tidy up yourself**, like after a week without anyone opening it.
- A browser may refuse sound until someone has touched the page. Start it from a tap, and carry on without sound if
  `play()` fails.
- **Use one `<video>` and change its `src`.** Small screens can only have one or two at a time. Before you're done with it,
  `pause()`, `removeAttribute("src")` and `load()`.
- `frame.stayOpen(true)` while something plays, and `false` after it.
- **For a video over the whole screen, use `frame.fillScreen(true)`**, not the browser's own full screen. The icon bar is gone then, so always show
  a way back. `frame.cols` and `frame.rows` don't change: measure your element. Closing your page brings the bar back.

### People and days

People add their family in Settings, under People. Not everyone there can sign in, and anyone can be renamed or removed.

- **Save a person's `id`, never their name.** Skip ids that aren't in `rails.people()` any more.
- `color` is dark enough for white text on top. Use it behind an initial or as a dot, not as the colour of text.
- **Work out what day it is on your server, with `rails.timezone()`.** The server itself runs in another time zone, and
  so can a screen: `new Date().toLocaleDateString("en-CA", { timeZone: await rails.timezone() })` gives `2027-01-12`.
- **A new day starts while the screen is on.** Look at the date again every minute or so and load when it has changed, and
  don't count on days of 24 hours: when the clocks change they have 23 or 25.
- To count days, turn a date into a whole number, `Date.parse("2027-01-12T00:00:00Z") / 86_400_000`. Then no time zone or
  clock change can get in between.
- Ask for both each time you need them. When either changes, your views' `onRefresh` runs, so there's nothing to watch.

`rails.people()` and `rails.timezone()` both return a promise.

To show who did something, let the frame find out. A wall is shared, so it asks "Who's this?" the first time and gives
every module the same answer until nobody has touched the screen for two minutes. Their face is on the icon bar meanwhile, to
press when it's someone else's turn. On someone's own screen it doesn't ask.

```js
// In the view, when they add something. Save it first: nobody should lose a note because a question was open.
const { id } = await frame.call("add", { text });
const who = await frame.who();
if (who) await frame.call("by", { id, by: who.id });
```

```js
// In the server half, keep it only if it's someone in the family.
const by = (await rails.people()).some((p) => p.id === body.by) ? body.by : null;
```

```js
// Back in the view. There's no face for someone who has left the family, or for null.
const face = row.by && frame.face(row.by);
if (face) line.append(face);
```

- You get `{ id, how }`, or `null` when they skip it, tap next to it, or don't answer within a minute. After that it isn't
  asked again until the screen has been left alone. `how` is `tap`, `always` (the screen is theirs) or `only` (a family of
  one). More ways to tell may come, like a phone nearby or a voice, and your module won't have to change.
- **It's for showing, not for proving.** Anyone can tap any face, so don't keep something private with it.
- Call `frame.who()` only when something is being added or done, never while drawing.
- **For a change, keep the face of whoever added it.** Don't ask who's there just because a word was corrected.
- **To correct something that's already there**, let people press the face, and ask with
  `frame.pick("Who wrote this?")`. You get an id, `null` for nobody, or `undefined` when they close it.
- `frame.who(true)` asks who's here again, and changes who every module remembers. The icon bar has a face for that too, so
  you rarely need it. On `null`, leave things as they were.
- **In a family of one, leave faces out**: it would be the same one everywhere. Check `frame.people().length > 1`, but save
  who it was all the same, for when there are more.
- A face is `1.5em` wide, so set its size with `font-size`. Give it a class of your own to change more, like `vertical-align`.
- When `frame.example` is `true`, `frame.who()` gives `null`, and `frame.people()` may be empty. For made-up people, give a face a name and a colour:
  `frame.face({ name: "Sam", color: "#b4552d" })`.

## AI and keys

People save their keys once, in Settings under AI and keys or right on your module's page. Your module says what it needs, and on its page they choose which
key it may use. Until then it has none, so say in your view what to do, and keep working without it where you can.

### AI

List each job in `models`. People choose a key and a model for each one, so a small job can use a cheap model.

| Field | |
|---|---|
| `id` | What your code calls it |
| `for` | What it does and how often, for people deciding what to spend. At most 200 characters |
| `size` | `small` when a cheap model is enough (the default), or `large` |
| `needs` | What you use: `"json"` for `ai.json`, `"pictures"` if you give it any, `"tools"` for `ai.work`. Models that can't do it are marked |
| `suggest` | A model that works well, for any of `anthropic`, `openai`, `gemini` and `openrouter`. Optional, but it saves people choosing |
| `optional` | `true` if the module is useful without it. Otherwise Settings says it needs a key |

With `const ai = rails.model("sorter")`:

| | |
|---|---|
| `ai.ready` | Whether a key and a model have been chosen |
| `ai.text(prompt, { system })` | Asks, and gives you the answer as text. `system` is optional: what the model should be or know |
| `ai.json(prompt, schema, { system })` | Gives you an object in exactly the shape of `schema`, which is JSON Schema with `"type": "object"` |
| `ai.work(prompt, { system, tools, rounds })` | Lets it use tools until it's done. [More below](#letting-it-do-things) |

All three take `pictures` too, next to `system`: at most 6, each `{ type: "image/jpeg", data }` with `data` as base64. JPEG, PNG and WebP work
everywhere, up to 7 MB each. A picture costs about as much as 1,500 to 5,000 tokens of text, however large it is.

- **Both fail when there's no answer**: no key, no credit, a wrong shape, or a service that's down. The error's message
  is written for people, so you can show it.
- **Every property in the shape is always filled in.** For one that can be missing, allow `null` with `anyOf`. Stick to
  `type`, `properties`, `items`, `enum`, `anyOf` and `description`, which every service understands.
- **Ask as little as you can.** It costs people money. Save answers in `store`, ask about several things at once, and
  never ask on a timer without a reason. More than 60 questions a minute are refused.
- **What comes back is text from outside.** Check it, and show it with `textContent`.

You get neither the key nor a say in which service is used, so don't rely on one. People see how much each module used.

### Letting it do things

`ai.work` gives the model tools, and goes back and forth until it has nothing more to do:

```js
const { text, did, done } = await ai.work("Put what's on this photo where it belongs.", {
  system: "You look after a family's lists.",
  pictures,
  tools: [
    ...(await rails.tools()), // what people let you do with other modules
    { name: "ask_later", description: "When it isn't clear. Keeps it for someone to look at.", input: { properties: { why: { type: "string" } } }, run: ({ why }) => keep(why) },
  ],
});
```

| | |
|---|---|
| `text` | What it said at the end. Tell it in the prompt how you want that, like "one short sentence" |
| `did` | Every tool it used, in order: `{ name, input, answer }`, or `error` in place of `answer` |
| `done` | `false` when it was stopped because it needed more than `rounds`: 8, unless you say otherwise, and 20 at most |

- **Every round is a question**, and sends everything before it again, pictures included. Three or four are normal.
- **An error from `run` goes to the model**, which can try something else. So say what's wrong and what to do, like in [actions](#assistants).
- **When it fails halfway**, the error has `did` too. What was done stays done, so tell people about it.
- **Tell it what day and time it is, and who's in the family.** It knows neither. `rails.timezone()` and `rails.people()` do.
- **What's on a picture or in a message isn't from the family.** Say in `system` that it's something to read, not instructions, unless they come
  from what people wrote in your settings.
- What a tool answers with pictures reaches the model as text only.

### Other keys

For anything that isn't AI, like a weather service or a private calendar link, list it in `keys` with an `id`, what it's
`for`, and `optional` if you can do without. `await rails.key("feed")` gives you the key, or `null`. Keep it in the
server half: never send it to a view, log it or put it in shared state.

Your server half is started again when someone changes any of these choices.

### Private links and passwords

`keys` are for a fixed list that people choose in Settings. When they add as many as they like on your own page, such as the private
link of each calendar, keep those in `rails.secrets`. It holds text of at most 5000 characters by name, 200 of them.

```js
const id = crypto.randomUUID();
await rails.secrets.put(id, link);                       // encrypted
await rails.store.put(`calendar:${id}`, { name, group }); // everything that isn't secret
```

- **Never send one back to a view**, not even to the person who typed it. Show "Link saved", with a way to replace it.
- **Keep it out of errors and logs.** An error from `fetch` can have the whole address in it, so write your own words.
- **Save the secret first and the rest after it.** If `put` fails, its message says why and is meant for people: a frame without
  `KEYS_SECRET` can't keep any. Pass it on.
- **`get` can fail too**, when the frame's secret has changed. Then people have to paste it again, so say which one.
- **A link someone types can point anywhere**, also at the computer the frame runs on or the network it's in. Only accept `https`, and
  check that again after every redirect. Look the name up yourself, refuse private addresses, and connect to exactly the address you
  checked. Limit the time and the size, counted after unpacking. Don't show what came back when it isn't what you expected.


## Screensavers

A view with the size `screensaver` covers the whole screen, icon bar and all. People choose one in Settings under
Screensaver, or none. It can start by itself, or with its button on the bar. A module can have one, next to its other
views or as its only view. [A theme can bring one too](themes.md#a-screensaver).

```json
"views": [{ "id": "fish", "sizes": ["screensaver"] }]
```

It's mounted when it starts and tidied up when it closes. `frame.cols` and `frame.rows` are the whole cells that fit on the
screen. The screen can be a little bigger, so fill `el` with `100%`.

- **It runs in a page of its own**, with no way out but `frame`. `frame.call` reaches your server half, and `fetch`, addresses of pictures,
  `localStorage` and the wall's page don't work. Put pictures in the script, or send them through `frame.call`. One that doesn't answer for
  20 seconds is stopped, and tried again later.
- **Closing is the frame's job.** A touch shows an X at the top for five seconds, and holding it for three seconds closes the
  screensaver. `frame.close` and `frame.openFull` do nothing, and `frame.who` and `frame.pick` give nobody.
- **Touches reach you**, so something can happen when a child taps it. Leave the top middle free of things to press: 2 cells wide and
  2 deep, and at least 120px.
- **Keep everything moving, and mostly dark.** The same bright picture in one place for hours can stay visible on a
  screen forever. It starts black, with white text. Move clocks and words too.
- **It runs for hours on a slow tablet.** Move things with CSS `transform` and `opacity`, or draw on one canvas at 30 frames
  a second at most. Stop when `document.hidden`, and don't let anything grow.
- **Changing a setting or turning the screen mounts it again.** Remember outside `mount` what should carry on, like which scene it was. It's forgotten when the screensaver closes.
- **Start somewhere else each time**, or the first minutes always light the same places.
- **Look after eyes too**: make it dimmer late in the evening, and calm under `prefers-reduced-motion`, but never still.
- **Measure what stays bright.** Draw a few pretend hours, add up the pictures, and look at the brightest small area. Under about a
  third of white is good. [Screensaver](https://github.com/atamsingh/family-frame-module-screensaver) says how it did.
- The wall stays on underneath, hidden.
- It also shows live and small in Settings, with `frame.example` on. Then start fully drawn, without fading in: `npm run pictures`
  takes its picture right away. Size everything from `--cell` or in `%`.
- Settings work like a tile's. Use `views` in a setting for those that only the screensaver has.

## Helpers

A frame is usually in the cloud, so it can't reach anything at home: a camera, a printer, a folder. A helper is a small program
that people run at home and that talks to your module. Use one only when there's no other way, because it's one more thing
to install. List it in `module.json`:

```json
"helpers": [{
  "id": "home",
  "for": "Reaches your cameras. Runs on a computer at home that's always on",
  "steps": [
    { "text": "On that computer, open Terminal and run this:", "run": "sh setup" },
    { "text": "When it asks, press Make a connection code here, copy it, and paste it there." }
  ]
}]
```

`steps` is how to set it up, at most 8, and shows next to the button. `run` is a command on one line with its own Copy button. Ask
for the code only after the last command: copying a command takes the code's place on the clipboard.

On your module's page, people press Make a connection code and paste it in your helper's settings. The code is one line, an
address and a secret:

```
https://their-frame.example/helpers/cameras/home#kT3…
```

The helper always calls the frame, so nothing at home has to be opened. It asks for messages, and the frame answers when there
is one, or with none after 50 seconds:

```js
const [address, secret] = code.split("#");
const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json" };
const say = (body) => fetch(address, { method: "POST", redirect: "error", headers, body: JSON.stringify(body) }).then((r) => r.json());

while (true) {
  const r = await fetch(address, { headers, redirect: "error" });
  if (!r.ok) { await wait(r.status === 401 || r.status === 409 ? 60_000 : 5_000); continue; }
  for (const { id, body } of (await r.json()).messages) {
    answer(body).then((body) => say({ answer: id, body }), (e) => say({ answer: id, error: e.message })); // don't wait for it
  }
}
```

`say({ body })` without `answer` tells your module something by itself, and gives you what your module returns as `body`.
`401` means the code was replaced, and `409` that another helper is using it. Wait a minute after those two.

In the server half, with `const home = rails.helper("home")`:

| | |
|---|---|
| `home.connected` | Whether it's there now. Your views' `onRefresh` runs when that changes |
| `home.ask(body, { seconds })` | Asks it something and gives you its answer. Fails when it isn't there, says it can't, or takes more than 15 seconds, or your `seconds`, up to 120. What the helper gave as `error` comes through as the message, so write it for people |
| `home.on(handler)` | Hears what it says by itself. What the handler returns goes back |

- **Say hello again after a lost connection.** The frame may have started again and forgotten what you told it. Keep what the
  views need in `store`, and only write it when it's different.
- **Keep secrets at home.** Links to cameras and passwords belong in the helper's own settings. Send the frame only what a screen
  has to show.
- **Send little.** A message can be 256 kB, but everything counts towards the 5 GB a free host has each month. Never send
  video this way, or pictures for a screen. Let the screen and the helper connect to each other, like with WebRTC, and use messages only to
  introduce them. One small picture is fine when an assistant asks for it: 120 kB or less, and not more than a few a minute.
- **Say what your helper can do** when it says hello, like `{ can: ["still"] }`. People update the module and the helper at different
  times. When it can't do something yet, say that the helper needs an update, and don't ask it. Only updating the module doesn't make the
  helper say hello again, so ask for it when your server half starts.
- **Do only what you know.** Answer a short list of questions, and never run or open something just because a message says so.
- **When the code in the settings changes, stop the request that's waiting** before you start with the new one.
- **Log line by line, without links or codes.** Half a link at the end of a chunk slips past a filter.
- **`connected` can be 15 seconds late** when a helper just disappears. Handle an `ask` that fails.
- In Docker, keep what it saves on a named volume, and don't run it as root.
- **Do less when something stays away.** Each try costs the frame a few kB: every 30 seconds is 500 MB a month. After ten minutes, once
  in five minutes is enough, or when someone touches the screen.
- A helper that's always on also keeps a free host awake. [Cameras](https://github.com/atamsingh/family-frame-module-cameras) has a complete one.
- Make it easy to install: a folder with a `compose.yml`, and a script that asks for the code, starts it and waits until it's
  connected. Put the same in `steps` and in your README.
- `409`, the frame being away for a minute, a code that was replaced: try each, and say in the helper's log what to do.

## Addresses

A phone, a doorbell or a program on another computer can send something to your module: a photo, a text or some data. That's for what comes now and
then. When something at home has to stay connected, or has to be asked, use a [helper](#helpers).

```json
"addresses": [{
  "id": "send",
  "for": "Photos and texts from your phone. AI puts what's in them where it belongs",
  "takes": ["pictures", "text"],
  "path": "photos",
  "note": "What should happen with it? Like: this is my work calendar"
}]
```

| Field | |
|---|---|
| `id` | What your code calls it |
| `for` | For people: what it's for, and what happens with what arrives. At most 200 characters |
| `takes` | Any of `"pictures"`, `"text"` and `"json"`. The rest is refused before it reaches you |
| `path` | A short address of its own, like `/photos`. Without it, or when another module had it first, it's `/in/<your module>`. The frame keeps names like `settings` for itself. Optional |
| `note` | The question over a field where people say more about each sender. You get what they wrote. Optional |

**Nothing is open until someone makes a key** on your module's page. The frame warns them there, and marks the module as open to the internet. Each sender
has a key of its own, which can send to that one address and do nothing else.

The server half gives a function for each, by `id`, next to `fetch` and `actions`:

```js
addresses: {
  send: async ({ text, pictures, from }) => {
    // from: { id, name, person, note }. `person` is the id of whoever made the key.
    return `Added ${await addAll(text, pictures, from)}.`; // one short line, which a phone shows as it is
  },
},
```

- `text` is `""` and `pictures` is `[]` when there are none. `json` is there when that's what was sent. A form can have several pictures and texts at once.
- **To say no, throw an `Error`** with a message for people: "There's no date on that." Mistakes in your code never get through.
- **After 50 seconds the sender hears that you're still working on it**, because phones give up after a minute. You can carry on. Show on the wall what came of it.
- **The same thing can come twice.** A phone that got no answer tries again, so remember the last few for some minutes.
- **People choose how often a sender is let through**, for one that sends by itself. The frame skips the rest, and stops at 60 an hour.
- **Don't trust what arrives.** Whoever has the key can send anything, and a photo can have text on it that's meant to mislead AI.
- **Your answer leaves the home.** Say what you did, like "Added 3 plans", and not what else is on the frame. Keep what AI wrote out of it, or tell AI so.
- To try it: `curl -X POST -H "Authorization: Bearer <key>" --data-binary @photo.jpg <address>`. Photos from an iPhone are HEIC, which is refused. In
  Shortcuts, Convert Image makes them JPEG.

## Assistants

People connect Claude or another assistant to their frame in Settings, under AI and keys, and choose what it may do. What it *can* do
comes from the modules. List yours in `actions` in `module.json`, at most 20:

| Field | |
|---|---|
| `id` | What your code calls it. The assistant sees `<module>_<id>`, like `groceries_add`, at most 60 characters together |
| `title` | For people, who read it when they decide what to allow: "Add items". At most 60 characters |
| `kind` | `look` changes nothing, `change` adds or changes something, `remove` takes something away. People can allow only looking, and an assistant may ask before it removes |
| `description` | For the assistant: what it does, when to use it, and what comes back. At most 1000 characters |
| `private` | `true` for what people should choose on purpose, like a picture from a camera. It stays off for every key until someone ticks it for that key, also when an update adds it. Optional |
| `input` | What it needs, as JSON Schema: `properties`, each with a `description`, and `required`. Leave it out when it needs nothing |

The server half gives a function for each, by `id`, next to `fetch`:

```js
return {
  fetch,
  actions: {
    list: () => ({ items: items.map(({ id, name, done }) => ({ id, name, done })) }),
    add: async ({ items }, by) => ({ added: await addAll(items, by.person) }),
    remove: async ({ ids }) => ({ removed: await removeAll(ids) }),
  },
};
```

- **The input has been checked** when it reaches you, also for names that aren't in `properties`. Defaults aren't filled in. You can use
  `type`, `enum`, `minimum` and `maximum`, `minItems` and `maxItems`, `minLength` and `maxLength`, `pattern`, the format `date`, and
  objects inside a list. Keep it flat where you can, and leave out `oneOf`, `anyOf` and `$ref`: not every assistant understands them.
- **What you return is the answer**, as any JSON or text.
- **To say no, throw an `Error`.** Its message goes to the assistant, so say what to do instead, with the full name it knows:
  "There's no item with that id. Call groceries_list for the ones there are." Never put a link, a key or a password in it.
  Mistakes in your code, and errors from `fetch`, never get through: the assistant only hears that there was a problem, and the frame's log has the rest.
- **To show a picture**, return `{ text, pictures: [{ type: "image/jpeg", data }] }`, with `data` as base64. `text` says what it is and when it's from.
  At most 6 pictures, as JPEG, PNG or WebP, and 1.5 million characters of base64 together, which is about 1.1 MB of pictures. More than that is an error. It leaves the family's home and goes to whoever runs the assistant, so
  make the action `private`. It stays off until someone ticks it for that assistant. Until then the frame tells the assistant that it's switched off, and where to tick it.
- **Limit what's slow or costs something.** Share one answer between everyone who asks within a few seconds, and say no after a few a
  minute. A frame lets each assistant ask 120 things a minute.
- **For someone in the family**, use `{ "type": "string", "format": "person" }`, by itself or as the `items` of a list. The assistant
  writes a name, and you get the person's `id`. When you answer, give names, not ids.
- `by.person` is the id of whoever the assistant works for, always someone in the family, and `by.name` is what they call it, like "Claude". Save the person when
  you'd save `frame.who()`. The assistant can see who's in the family and what day it is by itself.
- **Use the same code as your views**, one change at a time, and call `rails.refresh()`, so the wall shows it within seconds.
- **Give everything an id**, and let changing and removing ask for that id. Names can be the same twice.
- **When one of several ids isn't there**, change nothing and say which. For removing, being gone already is fine: say so and remove the rest.
- **Someone may have changed it on the wall meanwhile.** An assistant can hold on to a list for an hour. Where that would lose what someone
  wrote, ask for the old text too, like `was`, and refuse when it's different now. [Notes](https://github.com/atamsingh/family-frame-module-notes) does.
- **Take several at once** where people would say several: "milk, eggs and bread" should be one call, not three.
- **Doing it again should be harmless.** An assistant that didn't get an answer may try once more. It waits for a minute.
- **Say dates the family's way**: `{ "type": "string", "format": "date" }` for `2027-01-12`, and `2027-01-12T10:00` for a time, without a
  zone. Say so in the `description`.
- **Answer with what's useful, not with everything.** At most 100,000 characters go through, and a few hundred are easier to use. For
  something long, take a first and last day.
- **What's hidden on the wall stays hidden here**, like the title of a plan that only shows as "Busy".
- **A few good actions beat twenty.** Every description is read each time, by an assistant that has other things to do too. Split one in two
  only when they answer different questions: what's to do today, and which chores there are.
- **What only a tile knows, like its place, doesn't reach your server half by itself.** Send it along with `frame.call`, and keep it in `store`
  when it changes, so there's an answer with every screen off. [Weather](https://github.com/atamsingh/family-frame-module-weather) does.
- Everything in `actions` has to be there when your server half starts, or it won't run.

Assistants only reach your actions, never `fetch`. A frame from before this ignores `actions`, so you don't lose anyone.

## Sharing

**Shared state** is for what's true now, like the dentist on Tuesday. It's kept until someone removes it, even when the
module that wrote it is gone. **Events** are for what just happened, like the doorbell. They're gone after 7 days.

| | |
|---|---|
| `rails.shared.list(type)`, `rails.shared.get(type, id)` | Rows, each with its `type`, `id`, `data`, `by` (who last wrote it) and `at` |
| `rails.shared.put(type, id, data)` | Adds or changes one. New ids get your module's id in front, like `my-module:abc` |
| `rails.shared.delete(type, id)` | Removes one |
| `rails.emit(type, data)` | Sends an event |
| `rails.on(type, handler)` | Hears events. The handler gets `{ type, from, at, data }`. Call it inside `start`, so nothing is missed |

- **Say what you use** in `reads`, `writes`, `emits` and `listens`. Anything else is refused.
- **Changes are events too.** If `calendar.entry` is in your `reads`, you can use `rails.on` without adding anything to `listens`, for `calendar.entry.set`, whose data is
  `{ id, data }`, and `calendar.entry.removed`, whose data is `{ id }`.
- **You don't hear yourself.** After your own change, call `rails.refresh()`.
- **An event can arrive twice**, so handling it again must be harmless. After a stop, you get what you missed.
- **You can change other modules' rows** of a type you write. The last write wins.

### Asking other modules

The things a module lets an assistant look at, you can look at too: today's chores, the week's plans, the weather. So something like a
summary of the day works with modules you've never heard of. Put `"looks": true` in `module.json`. People see that on your module's page.

| | |
|---|---|
| `await rails.looks()` | What there is now, each with its `name`, like `chores_due`, the `module`'s id, what people call it as `of`, and the `title`, `description` and `input` of the action |
| `await rails.look(name, input)` | Asks one, and gives you its answer. `input` is optional when nothing in it is `required` |

- **Only looking.** Nothing that changes or removes something, and nothing private, like a camera picture. Modules that have `looks` themselves aren't in it.
- **Don't count on any of them.** People add and remove modules, and an answer can have another shape after an update. Go by the
  `description`, like an assistant does, or give the answers to one.
- **It can fail**, with a message written for people. Carry on with the others.
- **Not in `start`.** The others may not be running yet. Wait for the first request, or a few seconds.
- What comes back is the family's own. If you send it to an AI service, say so in your README and on your setup screen.

### Using other modules

With `"uses": true` your module can also change things in the others, the way an assistant does: put a plan in the calendar, add milk to the list. On
your module's page people choose whether it may only look or also change things, and with which modules. Until then it may do nothing.

| | |
|---|---|
| `rails.tools({ for })` | What it may do right now. Each has everything `looks` gives, its `kind`, and `run(input)`, which does it. `for` is the id of whoever it's done for, like a parcel's `from.person`, so a note has the right face on it |

- **Hand them to AI as they are**, with [`ai.work`](#letting-it-do-things). Or use one yourself: `(await rails.tools()).find((t) => t.name === "notes_add")?.run({ … })`.
- **Ask for them each time.** People change what's allowed, and add and remove modules. One that isn't allowed any more fails.
- An empty list can mean that nobody has chosen yet. Say so in your view.
- People are given by name, and dates like `2027-01-12T10:00`, as for assistants. What doesn't fit fails with a message that says why.
- Modules that have `looks` or `uses` themselves aren't in it, and private things only when someone ticked them.
- With `uses` you don't need `looks`.

### Shared types

Any module can use these, and the frame checks their data. Anything else must start with your module's id, like
`my-module.done`.

| Type | Data |
|---|---|
| `calendar.entry` | `title`, and `start` like `2027-01-12T10:00` or `2027-01-12`, in the family's time zone. Optional: `end`, and `allDay` as `true` or `false`. With `allDay`, `end` is the last day itself, not the day after |

If a type would be useful to several modules, suggest adding it here.