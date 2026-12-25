// Shows calendar entries from shared state, whoever wrote them.
export default async function start(rails) {
  rails.on("calendar.entry.set", () => rails.refresh());
  rails.on("calendar.entry.removed", () => rails.refresh());
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/entries") return Response.json(await rails.shared.list("calendar.entry"));
      if (request.method === "POST" && pathname === "/remove") {
        const { id } = await request.json();
        await rails.shared.delete("calendar.entry", String(id));
        rails.refresh(); // our own changes don't come back to us as events
        return Response.json({ ok: true });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  };
}
