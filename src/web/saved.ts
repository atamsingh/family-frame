/** What a module may keep on a screen, like videos: caches and databases with this at the start of their name. */
const mine = (name: string) => /^module:([a-z][a-z0-9-]*):/.exec(name)?.[1];

/** Throws away what modules kept that aren't installed any more. Browsers have no caches on a plain http address. */
export async function forgetRemoved(installed: string[], store: CacheStorage | undefined = globalThis.caches, databases: IDBFactory | undefined = globalThis.indexedDB): Promise<void> {
  const removed = (name = "") => { const id = mine(name); return id && !installed.includes(id); };
  for (const name of (await store?.keys()) ?? []) if (removed(name)) await store!.delete(name);
  for (const { name } of (await databases?.databases?.()) ?? []) if (removed(name)) databases!.deleteDatabase(name!);
}
