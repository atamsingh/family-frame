// The server half: keeps the number, and tells every screen when it changes.
export default async function start(rails) {
  let count = (await rails.store.get("count")) ?? 0;

  async function add(by) {
    count += by;
    await rails.store.put("count", count);
    rails.refresh();
    return { count };
  }

  return {
    // What assistants can do. The frame has checked what they send, as module.json says.
    actions: { count: () => ({ count }), add: ({ by }) => add(by) },
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/count") return Response.json({ count });
      if (request.method === "POST" && pathname === "/add") {
        const { by } = await request.json();
        if (!Number.isInteger(by)) return Response.json({ error: "Add a whole number." }, { status: 400 });
        return Response.json(await add(by));
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  };
}
