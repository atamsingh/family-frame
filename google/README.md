# On a Nest Hub

An old screen from Google can show your frame, with touch. We've tried it on a Nest Hub Max. The other Nest Hubs should work the same way, but
we haven't tried them.

You need:

- your frame on the internet, at an address that starts with `https://`
- a computer at home that's always on, with [Docker](https://docs.docker.com/get-started/get-docker/) or Node 22 or newer. It keeps the frame on the screen
- a Google Cast developer account, which costs $5 once

Google's screens don't run apps of their own. They show a page that something at home opens on them, and only from someone who has registered.

## 1. The screen on your frame

1. In Settings, open Screens and press Add a screen. Choose Nest Hub or Nest Hub Max as its size, and the modules it shows.
2. Arrange it.
3. On its page, press Make a link, and copy it. Whoever has this link can use those modules, so only put it where the next step says.

## 2. Google

1. Sign in at [cast.google.com/publish](https://cast.google.com/publish) and pay the fee.
2. Press Add New Device. Its serial number is in the Google Home app: hold the screen's tile, then Settings, Device information.
3. Press Add New Application and choose Custom Receiver. Paste the link as its URL, and turn Guest Mode off. Don't publish it: it only has to work on your own screen.
4. Keep the Application ID it shows, 8 letters and numbers.
5. After about 15 minutes, take the screen's plug out for ten seconds.

## 3. The computer at home

1. Find the screen's address at home in the Google Home app, under Device information, like `192.168.1.30`. In your router, give it that address for good.
2. Put this folder on the computer, and in it a file called `.env`:

   ```
   SCREEN=192.168.1.30
   APP=12AB34CD
   ```

3. Run `docker compose up -d` in the folder. Without Docker: `SCREEN=192.168.1.30 APP=12AB34CD node cast.mjs`.

The frame is on the screen a few seconds later. `docker compose logs` says what it's doing.

## Good to know

- Something else that's opened on the screen, like music, goes first. The frame comes back 20 seconds after the screen has returned to its clock.
- The screen's own language decides how dates and times look, and on which day a week starts. Change it in the Google Home app.
- With a new link, paste that into the app's URL at Google too, and take the plug out again.
- Google can change what its screens allow, so this may stop working one day.

| It shows | |
|---|---|
| Its clock, and the log says the screen doesn't open the app | The app's ID or the serial number is wrong, or it hasn't restarted since. Look for O and 0, and I and 1 |
| Its clock, and the log says it can't reach the screen | It has another address now, or the computer is on another network |
| "This link doesn't work any more" | The link was replaced or removed. Make a new one |
