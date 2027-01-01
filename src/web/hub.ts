/**
 * On a screen from Google, like a Nest Hub, the frame runs as a Cast app: a page that something at home opens there (google/cast.mjs).
 * Such a screen only passes touches on while the app is playing something, and stops counting a picture as that after about ten
 * minutes. So this "plays" a picture of one black dot, and starts it again before then. Nobody ever sees it.
 */
const SDK = "https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js";
const AGAIN = 9 * 60_000;

/** Whether this browser is one of theirs. */
const isHub = () => /\bCrKey\//.test(navigator.userAgent);

export function onHub() {
  if (!isHub()) return;
  const script = document.createElement("script");
  script.src = SDK;
  script.onload = start;
  // Without it, the screen closes the page after a while, and it's opened again then.
  script.onerror = () => console.error("Google's part for its screens didn't load");
  document.head.append(script);
}

function start() {
  const { framework } = (globalThis as any).cast;
  const style = document.createElement("style");
  // Its player has to be there. So does what it lays over the page to control it by touch, but that would take every touch.
  style.textContent = "cast-media-player, touch-controls { display: none !important; }";
  document.head.append(style);
  document.body.append(document.createElement("cast-media-player"));

  const context = framework.CastReceiverContext.getInstance();
  const play = () => {
    const media = Object.assign(new framework.messages.MediaInformation(), { contentId: new URL("/dot.png", location.href).href, contentType: "image/png", streamType: "NONE" });
    const request = Object.assign(new framework.messages.LoadRequestData(), { media, autoplay: true, requestId: 0 });
    context.getPlayerManager().load(request).catch((e: unknown) => console.error("keeping touch on:", e));
  };
  context.addEventListener(framework.system.EventType.READY, () => {
    setTimeout(play, 1000);
    setInterval(play, AGAIN);
  });
  const uiConfig = Object.assign(new framework.ui.UiConfig(), { touchScreenOptimizedApp: true });
  context.start(Object.assign(new framework.CastReceiverOptions(), { disableIdleTimeout: true, uiConfig }));
}
