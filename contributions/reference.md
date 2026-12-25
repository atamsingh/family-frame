# What a module can use

This is contract version 1. The same as types: [src/contract.ts](../src/contract.ts). New here? Start with
[the guide](modules.md).

## Not built yet

These are planned, so don't rely on them:

| | Today |
|---|---|
| `keys`: asking for an API key | A module that lists any can't be installed |
| `setup`: a setup screen for the whole module | Accepted, but nothing opens it. Use settings, or your full page |
| `away`: a page for phones | Accepted as a size, but not shown anywhere |

## module.json

| Field | |
|---|---|
| `id` | Lowercase letters, numbers and dashes, starting with a letter. Never change it |
| `name` | What people see |
| `description` | A sentence or two for Settings, at most 300 characters. Optional |
| `version` | Like `1.0.0` |
| `contract` | `1` |
| `views` | At least one, each with an `id` and its `sizes` |
| `settings` | What can be set on each tile. Optional, at most 30 |
| `reads`, `writes` | The shared types it uses. Optional |
| `emits`, `listens` | The events it uses. Optional |
| `setup`, `keys` | Not built yet |

**Sizes** are in cells, width by height, like `6x4`. The first is the one people get when they add the view. A wall is
6, 12 or 24 cells along its short side, usually 12. The size `full` is a full page and puts the module's icon on the
bar; a module can have one. A view's id is never shown, but saved walls point at it.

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

A `lookup` is a search box. With `"from": "places"`, the frame asks your server `GET /places?q=tor` as people type, and
with an empty `q` at first. Answer with a list of `{ "value", "label" }`: people see the label, you use the value.

Settings are visible to every signed-in screen, so never put a password or key in one.

## In a view

`views.js` exports `mount(el, frame)`. Draw into `el`. You can return a function that tidies up, and `mount` can be
async. If it fails, the tile shows the error and the rest of the wall carries on.

A view is mounted again when its size, its settings or the module changes, so there's no need to watch for that.

| | |
|---|---|
| `frame.view`, `frame.size` | Which view and size to draw, like `"count"` and `"6x4"` |
| `frame.cols`, `frame.rows` | The size in cells, also for a full page |
| `frame.cell` | One cell in pixels. `1em` is already 0.3 of it |
| `frame.settings` | This tile's settings, with the defaults filled in |
| `frame.example` | `true` while people are choosing between views. Show made-up data then if you'd be empty. Never do that when it's `false` |
| `frame.call(path, body)` | Asks your server half, and gives you its JSON. A GET, or a POST when there's a body. Fails with the server's `error` message |
| `frame.onRefresh(handler)` | Runs when your server half calls `rails.refresh()`, and after a lost connection comes back |
| `frame.openFull()` | Opens your full page, which gets the settings of this tile |
| `frame.close()` | From the full page, back to the wall |
| `frame.isDark()`, `frame.onTheme(handler)` | For drawing without CSS, such as on a canvas. CSS follows the theme by itself |

Opened from the bar, a full page gets the settings of the module's first tile on the wall. On a phone cells are small,
so give a full page's text a minimum, like `font-size: max(1em, 15px)`.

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

Anyone can [make a theme](themes.md), so don't count on particular colours. Fonts differ a lot in width between themes. Leave room, or measure the text like the clock does. `icon.svg` is used as a
shape and takes its colour from the theme.

## In the server half

`server.js` has a default function, `start(rails)`, which can be async and has 10 seconds. It may return:

| | |
|---|---|
| `fetch(request)` | Answers requests to `/modules/<your id>/…`. The path arrives without that part. Return a standard `Response` |
| `stop()` | Runs when the module is updated or removed, or the app shuts down. Stop your timers |

To report a problem, answer with a status like 400 and `{ "error": "What to do about it" }`. Only signed-in screens can
reach a module, so other services can't send it anything yet.

| | |
|---|---|
| `rails.store.get(key)`, `rails.store.put(key, value)` | Private storage for any JSON. Kept through updates, deleted when the module is removed |
| `rails.store.list()`, `rails.store.delete(key)` | Everything in it as `{ key, value }`, and removing one |
| `rails.refresh()` | Tells your views on every screen to load again |
| `rails.people()` | The family, each with an `id`, `name` and `color` |
| `rails.shared`, `rails.emit`, `rails.on` | Sharing, below |

There's no scheduler: use `setInterval`, and catch up after a sleep. Keep nothing on disk, because cloud hosts wipe it.
Reading is from memory and free; every write goes to the database.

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
- **Changes are events too.** If you read `calendar.entry`, you can listen for `calendar.entry.set`, whose data is
  `{ id, data }`, and `calendar.entry.removed`, whose data is `{ id }`.
- **You don't hear yourself.** After your own change, call `rails.refresh()`.
- **An event can arrive twice**, so handling it again must be harmless. After a stop, you get what you missed.
- **You can change other modules' rows** of a type you write. The last write wins.

### Shared types

Any module can use these, and the frame checks their data. Anything else must start with your module's id, like
`my-module.done`.

| Type | Data |
|---|---|
| `calendar.entry` | `title`, and `start` like `2027-01-12T10:00` or `2027-01-12`. Optional: `end`, and `allDay` as `true` or `false` |

If a type would be useful to several modules, suggest adding it here.
