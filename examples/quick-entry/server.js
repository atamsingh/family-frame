// Writes calendar entries to shared state. Knows nothing about who shows them.
const json = (data, status = 200) => Response.json(data, { status });

export default async function start(rails) {
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/recent") return json((await rails.store.get("recent")) ?? []);
      if (request.method === "POST" && pathname === "/entries") {
        const { title, start } = await request.json();
        if (typeof title !== "string" || !title.trim()) return json({ error: "Enter what it is." }, 400);
        if (typeof start !== "string" || !start) return json({ error: "Pick a day and time." }, 400);
        const name = title.trim().slice(0, 80);
        await rails.shared.put("calendar.entry", crypto.randomUUID(), { title: name, start, allDay: false });
        // Private to this module: the last few titles, offered as shortcuts.
        const recent = ((await rails.store.get("recent")) ?? []).filter((t) => t !== name);
        await rails.store.put("recent", [name, ...recent].slice(0, 3));
        rails.refresh();
        return json({ ok: true });
      }
      return json({ error: "Not found" }, 404);
    },
  };
}
