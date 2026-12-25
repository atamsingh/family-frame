// The server half: keeps the number, and tells every screen when it changes.
export default async function start(rails) {
  let count = (await rails.store.get("count")) ?? 0;

  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/count") return Response.json({ count });
      if (request.method === "POST" && pathname === "/add") {
        const { by } = await request.json();
        if (!Number.isInteger(by)) return Response.json({ error: "Add a whole number." }, { status: 400 });
        count += by;
        await rails.store.put("count", count);
        rails.refresh();
        return Response.json({ count });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  };
}
