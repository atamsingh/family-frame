/** Thrown for any answer that isn't OK; the message is fit to show. */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError("Can't reach the server.", 0);
  }
  const text = await r.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    if (r.ok) throw new ApiError("The answer wasn't JSON.", r.status);
  }
  if (!r.ok) throw new ApiError(json?.error ?? `The server answered ${r.status}.`, r.status);
  return json;
}

/** Views waiting to hear that their module's server changed something. */
const refreshers = new Map<string, Set<() => void>>();

export function onRefresh(module: string, handler: () => void) {
  const set = refreshers.get(module) ?? new Set();
  refreshers.set(module, set.add(handler));
  return () => void set.delete(handler);
}

const refresh = (module: string) => {
  for (const handler of refreshers.get(module) ?? []) {
    try {
      handler();
    } catch (e) {
      console.error(`module ${module}:`, e);
    }
  }
};

/** Every view on this screen draws again. */
export const refreshAll = () => [...refreshers.keys()].forEach(refresh);

/**
 * Keeps a live line to the server. `onFrame` runs when the frame itself changed, and after every reconnect, since
 * something may have been missed while the line was down.
 */
export function goLive(onFrame: () => void, onLine: (up: boolean) => void) {
  let source: EventSource;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  let build: string | undefined;
  const open = () => {
    source = new EventSource("/api/live");
    source.addEventListener("hello", (e) => {
      if (build !== undefined && build !== e.data) return location.reload();
      build = e.data;
      onLine(true);
      if (!first) {
        onFrame();
        refreshAll();
      }
      first = false;
    });
    source.onmessage = (e) => {
      const n = JSON.parse(e.data);
      if (n.what === "frame") onFrame();
      if (n.what === "refresh") refresh(n.module);
    };
    source.onerror = () => {
      onLine(false);
      // The browser retries a dropped line by itself, but gives up on one that was refused.
      if (source.readyState === EventSource.CLOSED) {
        onFrame();
        retry = setTimeout(open, 5000);
      }
    };
  };
  open();
  // Free cloud hosts sleep after a while without requests, and don't count the live line. This costs the database nothing.
  const awake = setInterval(() => void fetch("/api/health").catch(() => {}), 10 * 60_000);
  return () => {
    clearInterval(awake);
    clearTimeout(retry);
    source.close();
  };
}
