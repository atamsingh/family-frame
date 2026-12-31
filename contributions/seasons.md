# Make seasons and holidays

A wall can dress up for the time of year, and go back by itself afterwards. A collection of seasons is a `seasons.json` with dates,
a theme for each day, and one screensaver that goes with all of them.

A frame has one collection. It looks for a new version once a day and takes it by itself, unless people switched that off. So what you
publish reaches walls without anyone looking: **a day you add shows up next year on its own, and a mistake does too.**

Read [themes.md](themes.md) first. Every day here is a theme like any other.

## 1. Write seasons.json

```json
{
  "name": "Seasons",
  "description": "The four seasons and a few holidays",
  "version": "1.0.0",
  "contract": 1,
  "screensaver": "falling.js",
  "days": [
    { "id": "winter", "name": "Winter", "when": "12-01 to 02-29", "theme": "winter", "show": { "falls": "snow" } },
    { "id": "new-year", "name": "New Year", "when": "12-31 to 01-01", "theme": "new-year", "show": { "falls": "sparks" } },
    { "id": "easter", "name": "Easter", "when": { "2027": "03-26 to 03-29", "2028": "04-14 to 04-17" }, "theme": "easter" }
  ]
}
```

| Field | |
|---|---|
| `name`, `description` | What people see. At most 40 and 100 characters |
| `version`, `contract` | Like `1.0.0`, and `1` |
| `days` | 1 to 60 of them |
| `screensaver` | Optional: [a script next to seasons.json](#3-the-screensaver) |

For each day:

| Field | |
|---|---|
| `id` | Lowercase letters, numbers and dashes. **Never change it**: it's how a frame remembers which days a family keeps |
| `name` | At most 40 characters |
| `when` | `"12-25"` or `"12-01 to 12-26"`, month first, for every year. It may go past New Year |
| `theme` | The name of a folder with a `theme.json` in it. Days can share one |
| `show` | Optional: whatever your screensaver needs to know about this day, at most 4,000 characters |

- **A day that moves**, like Easter or Diwali, has its dates for each year, by the year it starts in. Look them up, don't work them out, and
  give at least five years. In a year that isn't there, the day doesn't happen.
- **The shortest one wins** when several are on, so Christmas goes before winter, and winter is back afterwards. Of two that are equally long, the
  first in the list does, so give days that can meet a different length.
- **Have the whole year covered**, or not at all. On a day with nothing, the wall wears the theme people picked.
- **Families keep different days.** They untick the ones that aren't theirs. Draw a holiday the way people who keep it would. Leave out
  religious pictures and texts you aren't sure about: lamps for Diwali are fine, a god as decoration isn't.
- People can add days of their own, like a birthday, with any of your themes.

## 2. The themes

One folder for each, with its `theme.json`, pictures and fonts, as in [themes.md](themes.md). The name people see is the day's. A `screensaver` in
such a theme isn't used.

- **One wide scene works best as a backdrop**: a square SVG with `preserveAspectRatio="xMidYMax slice"` and the size `100% 100%` fills a tall wall, a wide one
  and a phone without squashing. Give other sizes in `%`: pixels look huge in the small pictures in Settings. The bar can cover the lowest part.
- **Make each one feel like its day at a glance**, from across the room, with nothing but colours and the backdrop.
- **They're worn for weeks.** A season is calmer than a holiday that lasts a day.
- **Have a light look by day and a dark one in the evening.** People can choose to always have one of the two.
- All files together can be 15 MB. SVG keeps it far below that.

## 3. The screensaver

One script draws all days. It works like [any other screensaver](reference.md#screensavers), and what it gets is the day:

```js
export function mount(el, frame) {
  const { day } = frame.settings; // { id, name, ...show }, or null when nothing is on
}
```

- It's mounted again when another day begins.
- Expect `day` to be null, and a `day.id` you don't know. Draw something calm then.
- It runs in a page of its own, without a network and without anything about the family. That's why it may update by itself.

## 4. Look at it

This checks everything the way a frame does and draws each day, on a tall wall and a wide one, and its screensaver. It needs Chrome.

```bash
npm run pictures -- ../my-seasons
```

Open the `docs` folder. For only a few days, put their ids after it: `npm run pictures -- ../my-seasons winter easter`.

To see it on a real wall, run `npm run dev` in one terminal and this in another:

```bash
npm run examples -- ../my-seasons
```

Then go to Settings, Modules, Add, and paste `http://localhost:4801/seasons`. To see a day that isn't today, change its `when` for a moment and press
"Look for new ones now", which is there under Modules, in the row of your seasons, when "Get new ones by themselves" is off.

## 5. Share it

1. Put the folder in a **public** GitHub repo with `seasons.json` at the top, and add a README with your pictures.
2. Tag the commit with the version, like `v1.0.0`. **Frames take the newest tag**, so nothing goes out until you tag it. Look at every picture first.
3. People add it by pasting `you/your-repo` in Settings under Modules, Add. With a version, like `you/your-repo@v1.0.0`, theirs stays as it is.
