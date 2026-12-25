# Family Frame

A family wall board made of rails (this repo) and modules (anything you install from a link). The design is in
[SPEC.md](SPEC.md).

A new frame comes with one module, the clock. Its views, sizes and themes are shown in its own repo:
[atamsingh/family-frame-module-clock](https://github.com/atamsingh/family-frame-module-clock).

## Run it

Needs Node 20.19 or newer.

```bash
npm install
npm run build
npm start          # http://localhost:4800
```

The first visit creates the account and puts a clock on the wall. Data goes in `.data/`, using an embedded Postgres; set `DATABASE_URL` to use any
other Postgres. The other settings are listed at the top of `src/server/main.ts`.

To try the example modules, run `npm run examples` as well, then add these in Settings, under Modules:

- `http://localhost:4801/quick-entry` writes calendar entries
- `http://localhost:4801/next-up` shows them
- `http://localhost:4801/tally` counts; it's the [starter](contributions/starter/) for new modules

## Run it in the cloud

You need two free accounts: [Neon](https://neon.com) for the database and [Render](https://render.com) for the app.

1. In Neon, create a project in US East (Ohio) and copy its connection string. For another region, change `region` in
   `render.yaml` to the nearest one before the next step.
2. In Render, choose New, then Blueprint, and pick this repo. Paste the connection string where it asks for
   `DATABASE_URL`.
3. Open the address Render gives you **straight away** and create your account. Until you do, anyone who finds the
   address could.

Treat the connection string like a password. On the free plan the app sleeps when no screen is open, and the next visit
takes about a minute to wake it.

The same container runs anywhere Docker does: `docker build -t family-frame .`, then run it with `DATABASE_URL` set.

## Add modules and themes

In Settings, open Modules or Themes, press Add, and paste a link or a GitHub repo, like
`atamsingh/family-frame-module-weather` or `atamsingh/family-frame-theme-christmas`. Add a tag to stay on one version:
`atamsingh/family-frame-module-clock@v1.2.0`. To get newer ones after all, press Switch to the newest on the module's
page. You can also change where a module comes from there, and keep its tiles and what it saved.

Nothing updates by itself. When a module has a newer version, Modules says so, and its page has an Update button. What it
saved stays, and you can go back to the version you had.

## Arrange the wall

In Settings, press Arrange the wall. Press a view to add it, drag tiles to move them, and drag a tile's corner to resize
it. Nothing changes on the wall until you save.

Press a tile to see its settings. Each tile has its own, so the same view can be there twice, like two clocks in
different time zones.

## Make a module or a theme

[contributions/](contributions/README.md) has a guide for each, a list of everything a module can use, and a starter to
copy.

## Work on it

`npm run dev` restarts the server when its code changes; for changes in `src/web`, run `npm run build` and reload.
`npm test` and `npm run typecheck` check everything. Set `TEST_DATABASE_URL` to run the tests on a real Postgres; each
test makes its own database there.
