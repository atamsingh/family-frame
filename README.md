# Family Frame

A family wall board made of rails (this repo) and modules (anything you install from a link). The design is in
[SPEC.md](SPEC.md).

A new frame comes with one module, the clock. Its views, sizes and themes are shown in its own repo:
[atamsingh/family-frame-clock](https://github.com/atamsingh/family-frame-clock).

## Run it

Needs Node 20.19 or newer.

```bash
npm install
npm run build
npm start          # http://localhost:4800
```

The first visit creates the account and puts a clock on the wall. Data goes in `.data/`, using an embedded Postgres; set `DATABASE_URL` to use any
other Postgres. The other settings are listed at the top of `src/server/main.ts`.

To try the example modules, run `npm run examples` as well, then paste these into Settings:

- `http://localhost:4801/quick-entry` writes calendar entries
- `http://localhost:4801/next-up` shows them

## Run it in the cloud

You need two free accounts: [Neon](https://neon.com) for the database and [Render](https://render.com) for the app.

1. In Neon, create a project and copy its connection string.
2. In Render, choose New, then Blueprint, and pick this repo. Paste the connection string where it asks for
   `DATABASE_URL`.
3. Open the address Render gives you **straight away** and create your account. Until you do, anyone who finds the
   address could.

Treat the connection string like a password. On the free plan the app sleeps when no screen is open, and the next visit
takes about a minute to wake it.

The same container runs anywhere Docker does: `docker build -t family-frame .`, then run it with `DATABASE_URL` set.

## Install a module

In Settings, paste a GitHub repo, like `atamsingh/family-frame-clock`, or a link. Add a tag to choose a version:
`atamsingh/family-frame-clock@v1.2.0`. Press a module's name to see all its views in any theme.

## Arrange the wall

In Settings, press Arrange the wall. Press a view to add it, drag tiles to move them, and drag a tile's corner to resize
it. Nothing changes on the wall until you save.

Press a tile to see its settings. Each tile has its own, so the same view can be there twice, like two clocks in
different time zones.

## Write a module

Copy one of the folders in `examples/`. [Clock](https://github.com/atamsingh/family-frame-clock) is a fuller example, in
a repo of its own, and [Weather](https://github.com/atamsingh/family-frame-weather) also has a server half, with a
schedule and a search. The exact functions a module gets are in `src/contract.ts`.

- `views.js` exports `mount(el, frame)`. It draws into `el` and may return a cleanup function. `1em` is 0.3 of a cell.
  The theme arrives as CSS variables, listed in SPEC.md section 3. Use them or don't.
- `settings` in `module.json` lists what people can set on each tile. The builder shows the form, and the answers arrive
  in `frame.settings`. SPEC.md section 4 has the types.
- `server.js`, if there is one, has a default function `start(rails)`. It may return `fetch(request)` to answer requests
  and `stop()` to tidy up. It must be one file: it can import what Node includes, but not other files.

A module stays at the version you installed. To pick up a change, remove it and install it again; there's no Update
button yet.

To make pictures of every view and theme for a module's README, run `npm run pictures -- <its folder>` (needs Chrome).

## Work on it

`npm run dev` restarts the server when its code changes; for changes in `src/web`, run `npm run build` and reload.
`npm test` and `npm run typecheck` check everything. Set `TEST_DATABASE_URL` to run the tests on a real Postgres; each
test makes its own database there.
