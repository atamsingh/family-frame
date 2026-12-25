/** What a module may keep on a screen, like videos: caches with this at the start of their name. */
const mine = (name: string) => /^module:([a-z][a-z0-9-]*):/.exec(name)?.[1];

/** Throws away what modules kept that aren't installed any more. Browsers have no caches on a plain http address. */
export async function forgetRemoved(installed: string[], store: CacheStorage | undefined = globalThis.caches): Promise<void> {
  if (!store) return;
  for (const name of await store.keys()) {
    const id = mine(name);
    if (id && !installed.includes(id)) await store.delete(name);
  }
}
