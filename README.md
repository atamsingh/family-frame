# Family Frame

A family wall board made of rails (this repo) and modules (anything you install from a link). The design is in
[SPEC.md](SPEC.md).

A new frame comes with one module, the clock. Its views, sizes and themes are shown in its own repo:
[atamsingh/family-frame-module-clock](https://github.com/atamsingh/family-frame-module-clock).

## Run it

Needs Node 22 or newer.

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

1. In Neon, create a project in US East (Ohio) and copy its connection string. For another region, make your own copy of this repo
   first, change `region` in its `render.yaml` to the nearest one, and in Render choose New, then Blueprint, and pick your copy.
2. Press [Deploy to Render](https://render.com/deploy?repo=https://github.com/atamsingh/family-frame), and paste the connection
   string where it asks for `DATABASE_URL`.
3. Open the address Render gives you **straight away** and create your account. Until you do, anyone who finds the
   address could.

Treat the connection string like a password. On the free plan the app sleeps when no screen is open, and the next visit
takes about a minute to wake it.

The same container runs anywhere Docker does: `docker build -t family-frame .`, then run it with `DATABASE_URL` set.

## Add modules and themes

In Settings, open Modules and press Add. Ready-made modules, themes and seasons are there to add with one press. For any other, paste a link or a GitHub repo, like
`atamsingh/family-frame-module-weather` or `atamsingh/family-frame-theme-christmas`. Add a tag to stay on one version:
`atamsingh/family-frame-module-clock@v1.2.0`. To get newer ones after all, press Switch to the newest on the module's
page. You can also change where a module comes from there, and keep its tiles and what it saved.

Nothing updates by itself, except seasons, unless you turn that off. When a module or theme has a newer version, Modules says so. Press Update all there, or
Update on one module's page. What it saved stays, and each page has a way back to the version before.

Under Look, press Adjust to make tiles and full pages see-through, put another theme's background behind them, and keep the wall
always light or always dark. Text stays readable whatever you pick.

## On your phone

Open your frame's address with `/m` at the end on your phone, and sign in. You get a home page that's yours to arrange, and every
module's page behind an icon at the bottom. Arrange it in Settings under Screens, on a computer or on the phone. Until
you do, it shows what's on the wall. The wall doesn't change.

To keep it like an app on an iPhone, press Share, then Add to Home Screen. On Android, it's in the browser's menu.

## On more screens

Have a tablet or an old monitor left over? In Settings, open Screens and press Add a screen. Give it a name and its size, choose the modules it shows, and
arrange it like the wall. Then open its address on that device, like `/pages/kitchen`, and sign in. If nobody can sign in there, make a link for it:
that opens only this screen and its modules. `/pages` lists all your screens.

A Google Nest Hub works too, with touch. It takes some more steps: [On a Nest Hub](google/README.md).

## On other people's phones

In Settings, open People, press someone's name, choose what their phone can open, and send them the link. They don't need an
account. They can use those pages fully, and nothing else. Whoever has the link can open them, so send it only to that person. You can change
what it opens, make a new link, or remove it at any time, and the old one stops working right away.

## Your family

Under People, add everyone that modules should know about, with a colour each. They don't need to sign in. The time zone
there decides when a new day starts.

## Keys and AI

Some modules use AI, or another service that needs a key. Save your keys in Settings, under AI and keys: Claude, OpenAI, Gemini
and OpenRouter for AI, or anything else a module asks for. Or add one right on the page of the module that asks for it. There you choose which key it may use and
with which model. A module that isn't given a key can't use one, and you can see how much AI each one used this month.

Keys are encrypted in the database. What opens them is `KEYS_SECRET`, which Render makes for you. At home it's in the
file `.data/db-keys-secret`; keep it with your backups. If it's lost, paste your keys and private links in again.

If it says there that a frame on Render can't keep keys yet, it was set up before keys existed: open its Blueprint in Render and
sync it once.

## Arrange the wall

In Settings, under Screens, press Arrange the wall. Press a view to add it, drag tiles to move them, and drag a tile's corner to resize
it. Nothing changes on the wall until you save.

Screen and spacing is for the screen's shape, the size of the grid, and the space around the edge and between tiles.

Press the icon bar to move it to another side, hide icons, or change their order.

Press a tile to see its settings. Each tile has its own, so the same view can be there twice, like two clocks in
different time zones.

## Make a module or a theme

[contributions/](contributions/README.md) has a guide for each, a list of everything a module can use, and a starter to
copy.

## Work on it

`npm run dev` restarts the server when its code changes; for changes in `src/web`, run `npm run build` and reload.
`npm test` and `npm run typecheck` check everything. Set `TEST_DATABASE_URL` to run the tests on a real Postgres; each
test makes its own database there.

## Licence

[MIT](LICENSE). Modules and themes have their own.
