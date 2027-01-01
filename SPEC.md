# Family Frame: rails and module contract

This is the design, including parts that aren't built yet. To build a module, start with
[contributions/](contributions/README.md), which covers what works today.

**The goal:** any family can set up a wall of its own in the cloud, with free accounts and nobody's help.

## 1. What the rails do

The test for anything new: would a family with no chores still need it? If not, it's a module.

| The rails own | The rails don't know about |
|---|---|
| The grid and the builder | Chores, calendars, weather, lists |
| Accounts: create one, sign in | What a module asks an AI, or does with the answer |
| Installing and removing modules, opening their setup | What a module draws |
| Keys, and talking to AI services with them | Timers and scheduled jobs |
| Private save and load for each module | What a module saves |
| Shared state | What a module does with shared state |
| The event stream | What a module does with an event |
| Themes | Whether a module follows the theme |
| Letting assistants in, and what each may do | What a module's actions do |
| The surfaces: the wall (`/`), one's own phone (`/m`) and other screens (`/pages/…`), and who may come in | |

## 2. The grid

- Cells are always square. The short side of the screen is **6, 12 or 24** cells. The default is 12.
- The long side is however many whole cells fit. Leftover pixels make cells up to a tenth longer, so the space around the wall is
  the same on every side.
- The icon bar takes one row or column of the grid (two at 24), at the bottom unless it's moved to the top or a side.
  Tiles can't use it.

| Screen | 6 | 12 | 24 |
|---|---|---|---|
| 1080x1920 portrait | 6x10, 180px cells | 12x21, 90px cells | 24x42, 45px cells |
| 1920x1080 landscape | 10x6 | 21x12 | 42x24 |

- Sizes are always in cells, so a 4x4 is four cells by four on any grid. On the same screen, a 4x4 at 24 is half as
  wide as a 4x4 at 12. Use 24 for big or high-resolution screens and 6 for small ones.
- Modules size their text from the cell, not in fixed pixels, so a view looks the same at any density.
- Changing the density keeps each tile's size in cells. Tiles that no longer fit go to a tray in the builder; nothing
  is deleted.
- The builder only offers sizes that fit. A module that wants to work everywhere should offer something 6 wide or less.

### The builder

Opened from Settings. Setting up is a job for a computer: typing and dragging on a screen on the wall isn't practical.
Settings and the builder are laid out for one, and still work on the wall and on a phone. The wall itself, and modules'
full pages, are for touch.

- The wall has the shape of the screen it was set up on, which can be changed. Opened on a screen of another shape, it's scaled to fit.
  [Other screens](#other-screens) have a size and tiles of their own, in the same builder.
- Press a view to add it. Drag a tile to move it, or its corner to resize it. A tile can also switch to another of its
  module's views.
- Tiles never overlap. One that's in the way swaps places if it can, or moves to the nearest free spot. If there's no
  room, nothing changes and the builder says so.
- The icon bar has an icon for every module with a full page. Any of them can be hidden, or moved along the bar. A hidden
  one's page still opens from its tile. Settings and the wall's own icon always stay.
- Nothing reaches the wall until Save. Then every screen updates.
- A view offers a few sizes, and can say its smallest and largest tile. Then people can drag its corner to anything in between, or go
  one cell at a time. After an update that allows less, a tile gets the closest size there is.
- A newly installed module goes on the wall by itself if there's room. One that's removed and installed again goes back
  where it was.

### Settings

Five pages, in this order: **Screens** (the wall, the owner's phone and other screens to arrange, and what a screen does when nobody touches it), **Modules**,
**Look** (themes, and behind a row each: adjusting them, seasons, the screensaver), **People** (the family, their phones, the time zone, signing out)
and **AI and keys** (saved keys, and assistants).

- A page shows how things are now. What's needed to change something opens from its row, and explanations are only there until there's something to show.
- A choice is saved when it's made. Only what's typed has a Save button. Removing something asks once.
- New settings go where people would look for the thing, not on a page of their own.

### The phone

`/m` is the frame on someone's own phone: the same app and the same data, with a home page and an icon bar at the bottom.

- **The home page is arranged like the wall**, in the same builder, with the same views, settings and text size. It's always 6 cells wide,
  so letters are as large as in a tile on a wall seen from close by, and it scrolls, so there's always room. Empty rows close up.
- **It's separate from the wall.** Until someone arranges it, it follows the wall: one tile of each module, in the same order.
- **Everything else is a page**, the module's `away` or else its `full`. The phone's own way back goes to the home page.
- **It's always one person's.** Modules that ask who's there get whoever signed in. Nothing closes by itself and there's no screensaver.

**Someone else's phone comes in with a link**, made in Settings under People, on that person's row. There's no account and no password.

- A link belongs to someone in the family, and opens the modules that were ticked for it. One with a private action, like a camera, isn't
  ticked until someone does it, and modules added later aren't included.
- **The server decides, not the page.** A phone gets the frame with only its own modules in it, their files and their requests, and changes in them
  as they happen. Everything else is refused, so what's added to the rails later is closed until it's opened on purpose (`visitors` in `src/server/app.ts`).
- With a module, it can do what anyone can on that module's page. The frame doesn't open a setup screen for it, and tells the module's server half
  that a request came from a phone with a link, so the module can refuse what belongs to its setup. People can switch on, for each phone or screen with a link, that
  modules can be set up there. Then it's like a signed-in one for its own modules. The frame's own Settings never open with a link.
- **The link is `/p/` and a secret, and works until it's replaced or removed**, which takes effect right away. It can be opened again on purpose: an
  iPhone starts an app from its home screen without the browser's cookies, so it comes in again each time. Only a hash is kept, so the link is shown once.
- Its home page follows the owner's, with only its own modules, until it gets one of its own in the same builder.
- The secret takes the session's place in the cookie, so a browser is either signed in or someone's phone. One that's signed in is asked first.

### Other screens

A frame can have up to 30 more screens, like a tablet in the hall, each with its own size, grid, tiles, icon bar, spacing and modules.

- **Each has an address**, `/pages/` and a name people choose. A device picks what it is by what it opens: `/pages` lists them all. `/` is always the wall and
  `/m` one's own phone, also as `/pages/wall` and `/pages/m`, so those two names are taken. An address can't be changed, because a device somewhere has it open.
- **It behaves like the wall**: pages go back to its tiles, the screensaver starts, and modules ask who's there. The theme and those times are the whole frame's.
- **It shows the modules that were ticked for it**, on its tiles and its bar. One with a private action isn't ticked until someone does it, and modules
  added later aren't included. It starts with a tile of each, as far as they fit.
- **Someone who signs in can open any of them.** Where nobody can sign in, a screen can have a link: `/s/` and a secret, which opens that screen and
  nothing else. It's kept to the same rules as [a phone's](#the-phone), by the same gate, and has no Settings. It works until it's replaced or removed.
- **A Nest Hub shows one through its link**, as a Cast app. A program at home, `google/cast.mjs`, opens it there, holds the line, because the screen may close an app
  when whoever opened it hangs up, and opens it again after music or a question. The page does what such a screen needs to pass touches on (`src/web/hub.ts`). In any other browser that does nothing.
- On the server they're in `src/server/screens.ts`. `frameOn` in `src/screens.ts` turns the whole frame into what one of them shows, so the wall, the
  builder and the small pictures draw all of them the same way.

### Back to the wall

- A page that's left open goes back to the wall, so the wall is what people see when they walk by. After two minutes without a touch,
  or what the family chooses in Settings under Screens: 1 to 30 minutes, or never.
- Settings, and pages with something typed in them, stay for at least ten minutes. The builder stays, because what's in it isn't
  saved yet. So does a page that asked to, like a film, and any page on a screen that's always one person's.

### The screensaver

- It covers the whole screen, icon bar and all. It comes from a module's `screensaver` view or from a theme, and people choose
  one in Settings under Look, or none. The choice doesn't depend on the theme that's on.
- With one chosen, its button is on the icon bar next to Settings. It can also start by itself, 2 to 60 minutes after the last
  touch. That's off at first, only happens from the wall, and never on a screen that's always one person's.
- The rails close it, the same way for all of them: touch the screen, then hold the X at the top for three seconds. A child's
  tap doesn't. Escape works too. Other touches go to the screensaver.

## 3. Themes

A theme is data: colours, fonts, corners and a backdrop. The frame wears one, chosen in Settings. A theme is a
`theme.json` with any pictures and fonts it uses, added from a repo or link the same way as a module, and pinned like one.

- **The rails pass the theme on to every view** as CSS variables, plus whether it is light or dark. Views redraw by
  themselves when it changes. A view that draws another way, such as on a canvas, can ask and be told.
- **Following it is optional.** A module can use all of it, some of it or none, and look however it likes inside its tile.
- A module's `icon.svg` is used as a shape. The theme gives it its colour, so it shows on light and dark.
- Every theme must keep text readable. The rails measure it, and refuse one that's too faint.
- A theme's own values can't load anything from other sites. Its only code is a screensaver, if it brings one.
- **Every screensaver runs in a box**: a page of its own without an address, a sign-in or a network. It gets the theme, its settings and
  the touches on it. A module's can also ask its own server half. So its code can't read or change anything else on the frame, and one
  that gets stuck is stopped while the wall goes on.
- Five themes come with the rails, in the same format. Any theme can be removed except the one that's on, so there's
  always one. The ones that came with the frame can be added back.
- A theme has nothing saved to lose, so updating one is adding its link again. Modules shows when there's a newer one, and offers to.
- **People's own changes go on top of any theme**, in Settings, Look, Adjust: how see-through the tiles, full pages and Settings are (0 to 90%), which
  backdrop is behind them (any theme's, or plain), whether it's always light, always dark or follows the time, and how much space
  there is around the wall and between tiles, which is set while arranging the wall. Spacing is people's choice, not the theme's, because it depends on their screen. It
  never changes how many cells there are, so nothing on the wall moves.
  Picking another theme brings back that theme's own backdrop and keeps the rest.
- **Text stays readable on glass, whatever is behind it.** The rails work out how bright (or, on a light look, how dark)
  the backdrop may get for `--ink` to keep 7 to 1, and the glass never lets more through. Quieter colours move towards
  `--ink` only as far as they must. A test tries every theme that comes with the frame at every step.

| Variables | For |
|---|---|
| `--ink`, `--dim`, `--line` | Text, quieter text, dividers |
| `--accent`, `--on-accent`, `--danger` | Highlights, text on a highlight, errors |
| `--card`, `--field`, `--bg` | The tile, inputs on it, full pages |
| `--font`, `--font-display` | Text, and clocks or headings |
| `--radius` | Corners of a tile |

### Seasons

A frame can have one collection of seasons: a `seasons.json` from a link, with dates, a theme for each day and one screensaver for all.

- **The server picks the day** by the family's time zone, and tells the screens when another begins. When several are on, the shortest wins.
- **It brings itself up to date**, once a day, code and all. That's fine here and not for modules, because a theme is only data and a
  screensaver runs in a box. A new version comes as a whole or not at all, and people can switch this off.
- **People untick the days they don't keep**, and add their own, which go before all others.
- Picking a theme by hand switches the dressing up off. On a day with nothing, the wall wears the theme people picked.
- A new day is on by itself, because someone who adds a collection wants what's in it.

## 4. A module

A module is a folder of already-built files. Installing means pasting where it is:

| Paste | You get |
|---|---|
| `owner/repo` | The newest version tag, or the latest commit if the repo has no version tags |
| `owner/repo@v1.2.0` | That tag, branch or commit |
| `owner/repo/folder` | A module in a folder of the repo |
| A GitHub link | The same as above |
| Any other link | Whatever is at that address |

GitHub repos have to be public.

**Asking GitHub without its API.** GitHub's API allows 60 questions an hour for each internet address. On a host like Render many
people's programs share an address, so a frame can be refused without having asked much itself: "GitHub is limiting how
often this frame can ask", seen on 2026-12-29 when adding a screensaver. So the rails read a repo's tags and branches the way
`git ls-remote` does, from `github.com/owner/repo.git/info/refs`. That's one question instead of two, needs no key, and
doesn't count towards that limit. Files come from `raw.githubusercontent.com`, which can ask to wait too, but rarely.

- What it costs: a short commit (`@2ff3794`) no longer works, only all 40 characters. Tags and branches work as before.
- An optional GitHub key in Settings was considered: 5,000 questions an hour, and no permissions needed for public repos. It's
  not built, because this way nobody needs one. It would be the next step if GitHub limits this too, or for private repos.

```
module.json    the manifest
icon.svg       used on the bar
views.js       draws the views (runs in the browser)
server.js      optional (runs in the frame's container, JavaScript only)
```

```json
{
  "id": "calendar",
  "name": "Calendar",
  "description": "What the family has coming up.",
  "version": "1.0.0",
  "contract": 1,
  "views": [
    { "id": "a", "sizes": ["6x4", "12x4"] },
    { "id": "b", "sizes": ["6x4"] },
    { "id": "c", "sizes": ["full"] },
    { "id": "d", "sizes": ["away"] },
    { "id": "e", "sizes": ["setup"] }
  ],
  "models": [],
  "keys": [],
  "reads": ["calendar.entry"],
  "writes": ["calendar.entry"],
  "emits": [],
  "listens": []
}
```

### Default modules

The rails ship with a short list of modules that every new frame starts with, so the wall isn't empty. For now it's just
Clock. They use the same contract as any other module, with no special access, and can be removed and added back from
Settings.

### Versions

- People choose a version by its tag, because it can be read. The rails pin the commit behind it, because a tag can be
  moved.
- Installing pins the exact version. The rails save that copy of the files in the database and always run it, even if
  the link later points at something newer.
- **One Add button takes everything.** It has a ready-made list (`src/catalog.ts`), and a field for any other link, where the frame finds out itself
  whether that's a module, a theme or seasons. All of them are also updated and removed under Modules. Which theme or screensaver is on is chosen under Look.
- Modules never update themselves. When Settings shows the modules, the rails check each link for something different,
  and offer an Update button, and one for all of them. One that can't be updated doesn't hold up the others. A module installed with its version tag, like `@v1.2.0`, stays on it. Its page says
  so, and has a button to switch to the newest.
- A module can be moved to another link that has the same module, such as from a computer to GitHub. That's an update
  too: data and tiles stay, and it can be undone.
- An update keeps the module's saved data and its tiles. A tile whose size is gone gets the view's first size.
- The rails keep the previous version's files, so an update that breaks can be undone from the same page. This puts the old code back; it
  doesn't undo changes the new version made to saved data.

### Views

- A view is an id and the sizes it can draw. Several views can share a size, and one view can have several sizes.
- The id is never shown. It keeps a saved wall pointing at the same view after the module updates.
- Each module has a page in Settings. What it needs from people comes first: its setup, keys, a helper, which modules it may use. Then every
  view at every size, live, in any theme, with the same previews as the builder. Its version, where it's from and removing it are behind More.
- Four sizes are special:
  - **`full`** is a full page on the Frame. Having one puts the module's icon on the bar.
  - **`away`** is a full page made for a phone. Without one, the phone shows `full`, which already has to work 6 cells wide.
  - **`screensaver`** covers the whole screen while nobody uses it.
  - **`setup`** is where people set up the whole module, in Settings.
- At most one of each per module.

### Settings for each tile

The same view can be on the wall more than once, set up differently: two clocks in two time zones.

The module says what can be set, in `module.json`. The rails do the rest: they draw the form in the builder, keep the
answers with the tile, and give them to the view.

```json
"settings": [
  { "id": "timezone", "label": "Time zone", "type": "timezone" },
  { "id": "name", "label": "Name", "type": "text", "hint": "Shown above the time." },
  { "id": "hours", "label": "Hours", "type": "choice", "views": ["digital"],
    "options": [{ "value": "12", "label": "12 hour" }, { "value": "24", "label": "24 hour" }] },
  { "id": "date", "label": "Show the date", "type": "switch", "default": true }
]
```

| Type | The view gets | Default if none is given |
|---|---|---|
| `text` | Text, at most 200 characters | Empty |
| `switch` | `true` or `false` | `false` |
| `choice` | The chosen option's `value` | The first option |
| `timezone` | A name like `Asia/Kolkata`, or empty for the screen's own | Empty |
| `lookup` | What was picked, as `{ "value", "label" }`, or `null` | `null` |

A `lookup` is a search box, for lists only the module knows: places, calendars, playlists. It names an address on the
module's own server, like `"from": "places"`. The rails ask `places?q=…` with what was typed, which is empty at first,
and the server answers with a list of `{ "value", "label" }`. People see the label; the module uses the value.

- The view reads `frame.settings`. Every setting it has is there, so it never has to check for a missing one. It is
  drawn again when one changes, and the builder shows changes live before anything is saved.
- `views` limits a setting to some views. Without it, all of them have it. Switching a tile to another view keeps the
  settings both have.
- Only what differs from the defaults is saved. When an update changes a default, tiles that never touched it follow.
- When an update drops a setting or an option, tiles fall back to the default instead of breaking.
- These are for how one tile looks, and every signed-in screen can see them. What the whole module needs, such as an
  account, belongs in its setup, and keys are chosen on its page.
- A full page gets the settings of the tile that opened it. Opened from the bar, it gets those of the module's first
  tile on the wall, from the top left.
- Where people are choosing between views, `frame.example` is true. A view that needs setting up first can show made-up
  data there. It must never do that on the wall.

### Setup

One tile's settings are in the builder. What the whole module needs is on its setup screen, a view with the size `setup`.
The module draws all of it and keeps the answers. The rails only give it a place and a way in:

- right after installing,
- from the module's page in Settings,
- from any of its tiles in the builder, on top of it, so a wall that isn't saved yet stays,
- from the module's own tiles and full page, with `frame.openSetup()`.

A module without one shows none of this.

### Keys

- People save keys in Settings, under **AI and keys**. AI keys are for Claude, OpenAI, Gemini or OpenRouter and can have a usual
  model. Other keys are for anything else.
- A module says what it needs and what for, such as "Reads your screenshots". It never names a saved key.
- On the module's page people choose a key for each need. **Choosing is the approval.** One key can be used by several
  modules, and a module can't use one that wasn't chosen for it. A key can also be added right there, and then it's chosen for that need.
- Keys are encrypted in the database, and the secret that opens them is kept outside it. Browsers only ever get a key's
  name and last four characters.
- An AI key is tried when it's saved, so a wrong one is noticed right away.
- **Private links and passwords that people type into a module** are encrypted the same way, for that module alone. It's for
  lists that people make themselves, like the private link of each calendar. Removing the module deletes them.
- Another key is handed to the module's server code as it is. An AI key never is: the module asks the rails.

### AI

Modules that need AI shouldn't each bring their own way to reach it. A module lists its AI jobs in `models`, with what
each is for, how good a model it takes and models that work well. People choose the key and the model per job, by budget.

- **The model used** is the first there is: the one chosen for that job, the key's usual one, the module's suggestion.
- **A module gets text, or an object in exactly the shape it asked for.** The rails check the shape.
- **LangChain is how the rails reach the services.** It stays inside the rails (`src/server/ai.ts`) and only the services
  in use are loaded. Modules never see it, so it can be replaced without changing any of them.
- **It costs money**, so the rails count each module's use per month, and stop one that asks more than 60 times a minute.
- **It can look at pictures, and use tools.** The rails go back and forth with the model, so no module needs to know how each service does that.
  A module gives the tools, its own or what people let it do with other modules.
- Sound comes when a module needs it.

## 5. Sharing between modules

There are two ways to share, and both go through the rails:

| | Shared state | Event stream |
|---|---|---|
| Answers | What is true now? | What just happened? |
| Example | The dentist is on January 12 at 10:00 | Someone pressed the doorbell |
| Kept | Until removed | 7 days at most |

If a module installed next month would still need it, it belongs in shared state.

### Shared state

One table for the whole family. Each row has a type, an id and its data.

```json
{
  "type": "calendar.entry",
  "id": "ai-screenshots:dentist-0112",
  "by": "ai-screenshots",
  "at": "2026-12-24T20:40:00Z",
  "data": { "title": "Dentist", "start": "2027-01-12T10:00", "end": "2027-01-12T10:30", "allDay": false }
}
```

- **Rows belong to the family, not the module.** Uninstalling a module removes its private data and leaves shared rows
  alone. The admin can clear them.
- **Any module that declares it writes a type can change any row of that type.** So the calendar can fix an entry that
  came from a screenshot. The last write wins, and `by` says who made it.
- **Ids start with the id of the module that created the row**, so two modules can't clash by accident.
- **Every change goes on the event stream by itself**, as `<type>.set` or `<type>.removed`. Modules that read the type
  get these without asking.

### The event stream

Modules emit events and subscribe to event types. What a module does with an event is its own business.

- **Events are kept for 7 days at most**, then deleted. A module that was stopped first gets what it missed in that
  time. Shared state covers anything older.
- **A newly installed module starts from now.** It finds everything older in shared state.
- **An event can arrive twice.** Handling it again must be harmless. One a module fails to handle is logged and skipped.
- **A module never gets its own events back**, and shouldn't write or emit again what it just heard, so two modules
  can't loop.

### Names and access

- Shared types are listed in this spec. Anything else starts with the module's own id, like `ai-screenshots.failed`.
- `reads`, `writes`, `emits` and `listens` are declared from day one and everything passes through the rails. An on/off
  switch per module and type can be added later without changing any module. Using a type that wasn't declared is an
  error.

### Shared types, version 1

| Type | Data |
|---|---|
| `calendar.entry` | `title`, `start`, `end`, `allDay` |

"Event" always means something on the stream. A thing on a calendar is an "entry".

### Example: AI screenshots

1. Your phone sends an image to the module's [address](#addresses).
2. It reads the image with the AI key you picked, and writes a `calendar.entry`.
3. The rails put `calendar.entry.set` on the stream. The calendar hears it and redraws.

Neither module knows the other exists. If the calendar is installed a month later, the entry is still there.

## 6. What the rails give a module

| To server code | What it does |
|---|---|
| `store` | Save, load, list and delete. Private to the module, removed when it is uninstalled. |
| `shared` | Save, load, list and delete shared rows of the types it declared. They stay when it is uninstalled. |
| `emit`, `on` | Use the event stream |
| `model` | Ask the AI model chosen for one of its jobs, for text, for an object of a given shape, or to work with tools. With pictures if there are any |
| `looks`, `look` | Ask the other modules what they know |
| `tools` | Use the other modules, as far as people let it |
| `key` | The key chosen for something that isn't AI |
| `people` | Everyone in the family, with or without a login: id, name, colour |
| `timezone` | The family's time zone, so every module agrees on when a day starts |
| `refresh` | Tell the module's open views to redraw |
| A web address | `/modules/<id>/…` goes to the module. Signed-in people and screens only. For anything else, see [addresses](#addresses). |

| To a view | What it does |
|---|---|
| Its view id, its size in cells, and the cell size in pixels | Draw to fit |
| `settings` | This tile's settings, defaults filled in |
| `call` | Talk to its own server code |
| `example` | Whether it's only being looked at, before it's on the wall |
| `openFull`, `opened`, `close` | Open its full page with something to start from, or leave it |
| `stayOpen` | Keep its full page open while nobody touches it |
| `onRefresh` | Redraw when its server says so |
| `who`, `pick` | Who is using this screen, or who something older belongs to |
| `people`, `face` | The family, and how someone looks |
| `isDark`, `onTheme` | Follow the theme without CSS |

The rails promise:

- A view that fails shows an error in its own tile. The rest of the wall carries on.
- One module's styles can't affect another's.

A module promises:

- To run its own timers, and to catch up on start. A free cloud host sleeps, and timers stop with it.
- To keep nothing on disk. Cloud hosts wipe it.

**Known limit:** installing a module means trusting it. Server code shares one process, so a badly broken module could
slow or stop the whole app. A dishonest one could reach the others' data and keys. The rails need a way to start with a module switched off.

### Assistants

Agreed 2026-12-29: anything a module can do, an assistant should be able to do too, through the rails. So "add milk" works from
a phone, and a later module that reads plans from a photo can use the same actions.

- **A module lists its actions** in `module.json`, and its server half does them. The rails know nothing about what they mean.
- **The rails offer all of them at one address, `/mcp`**, in the protocol assistants share. Modules never see the protocol, so a new
  version of it changes no module. It's written out in `src/server/mcp.ts`, without a library: it's four questions and answers.
- **Every assistant has its own key**, made in Settings under AI and keys, like `ff_7Kq2…`. It's shown once and only a hash is kept. It opens `/mcp` and
  nothing else: not Settings, and not a module's own server.
- **People choose per key** whether it may only look or also change things, and which modules it may use. Modules added later are
  included. Removing a key stops it at once.
- **Some things need a yes of their own.** A module can mark an action `private`, like a still from a camera. It's off for every key, also ones that
  exist already, until someone ticks it for that key.
- **The Claude app can't be given a key by hand**, so it gets one by sending people to `/connect`. They sign in, choose the same
  things, and it shows up in the same list. That's OAuth, as small as the standard allows: apps introduce themselves and nothing is kept about
  them, the page says where people will be sent back to, and a code works once, for five minutes, for whoever started.
- **Keys don't expire.** A key that's renewed by itself is safer when one leaks, but it also breaks a connection when an answer gets lost, and people
  can see and remove each one. The sign-in of a screen lasts a year too.
- **What the rails check**: the shape of what's sent, names of people, 120 questions a minute for each key, and how long an answer is.
  Assistants are told that what's in the lists is information, not instructions.
- **A module can look at what the others know**, through the same actions, with `"looks": true`. Only the ones that look, and nothing private.
- **A module can also use the others like an assistant does**, with `"uses": true` and the same choices, on its own page. Agreed 2026-12-30: one set of
  switches is easier to understand than a second kind of permission. It may do nothing until someone has chosen. Modules that use or look at others can't
  be used themselves by another module, so two can't keep each other busy.

### Addresses

Agreed 2026-12-30. An assistant covers what people ask for, and a helper what has to stay connected. Some things just send now and then, like a
phone's Shortcut with a photo. The rails don't know what a photo is for: they give a module an address, and the module does the rest.

| Address | Who it's for |
|---|---|
| `/`, `/api`, `/modules`, and the files of modules and themes | Signed-in people |
| `/mcp`, `/connect` | Assistants, each with a key |
| `/helpers` | Helpers, each with a connection code |
| `/in/<module>`, `/in/<module>/<address>` | Whatever has a key for that one address |
| `/<path>` | The same, when a module asked for a short one |

- **The frame's own come first.** A module can't ask for a name the frame uses or may want later (`RESERVED` in `src/server/modules.ts`). If the frame
  needs one after all, the module's address moves to `/in/…`, which always works. The module that was there first keeps a short one.
- **Nothing is open until someone makes a key**, after a warning. The module is marked in Settings from then on.
- **A key is for one sender and one address.** It can only send, and gets one line back. It's shown once, only a hash is kept, and removing it works at once. It goes in a
  header, not in the address, because addresses end up in logs and histories.
- **What the rails check**: the key first, then the size, what it really is by its first bytes, and how often. The answer to a wrong key never says
  whether a module is there.
- **What arrives acts at once.** Nobody has to approve it on the wall: people chose who may send, and what the module may do with the others.

## 7. People and accounts

- Someone can be in the family without a login, like a baby or a grandparent. An account is a person who also has a
  password.
- The first visit creates the first account, then open sign-up closes. That account adds everyone else, in Settings under
  People. They're people without a login for now. Someone with a login can't be removed.
- The family has one time zone. It starts as the first screen's, and is changed there too. When people or the time zone
  change, every module's open views redraw.
- **Who's there.** A wall is signed in once but used by everyone, so its login doesn't say who added something. When a
  module needs to know, the rails ask, and every module gets the same answer until nobody has touched the screen for two
  minutes. The icon bar shows whom it remembers, and pressing that changes it. A screen can also always be one person's.
- **Other ways to know who's there can be added in the rails** (`saw` in `src/web/who.ts`) without changing a module: a
  phone nearby, a camera, a voice. The answer says which one it was. It's for showing, not for security: anyone can tap
  any face, and a screen could claim anything. Something that has to be proof needs its own check on the server.
- Email and password. No email checks, resets or password rules yet. Ten wrong passwords in a row means a ten-minute wait.

## 8. Where it runs

- One container on Render's free tier, with a free Neon database. Any Postgres works.
- All state is in the database, including the pinned files of installed modules. The container can be thrown away.
- Render's free tier sleeps after 15 minutes without a request, so an open screen checks in every 10.
- Neon's free compute has a monthly cap, so the rails answer screens from memory and use the database only when
  something changes.
- Home install uses the same container and comes later.

## 9. What's next

- **A simple install at home**, with the same container.

Not planned yet: access switches, sandboxing, a module directory, signing in with Google, password resets.
