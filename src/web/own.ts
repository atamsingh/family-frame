/** The address of something on a module's own server, or null for anything else, however it's written. */
export function ownPath(id: string, path: string): string | null {
  const own = `/modules/${id}/`;
  const at = new URL(own + path.replace(/^\/+/, ""), "http://frame");
  return at.host === "frame" && at.pathname.startsWith(own) ? at.pathname + at.search : null;
}
