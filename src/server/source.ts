import { Problem } from "./errors.ts";
import { locate, parseGitHub } from "./github.ts";

/** Where a module's or theme's files are right now. */
export interface Source {
  /** Ends in "/". */
  base: string;
  /** The commit and version tag behind a GitHub link. */
  commit: string | null;
  tag: string | null;
}

const MB = 1024 * 1024;
const FETCH_MS = 15_000;
const NOT_A_LINK = "Paste a GitHub repo, like owner/repo, or a full link that starts with http.";

export async function findSource(link: string): Promise<Source> {
  const github = parseGitHub(link);
  if (github) return locate(github);
  let base: URL;
  try {
    base = new URL(link);
  } catch {
    throw new Problem(NOT_A_LINK);
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") throw new Problem(NOT_A_LINK);
  base.pathname = `${base.pathname.replace(/\/(module|theme|seasons)\.json$/, "").replace(/\/$/, "")}/`;
  return { base: base.href, commit: null, tag: null };
}

/** One file, or undefined if there's nothing there. */
export async function download({ base }: Source, name: string, most = 5): Promise<Buffer | undefined> {
  const at = new URL(name, base);
  let r: Response;
  let body: Buffer;
  const tooBig = new Problem(`${name} is over ${most} MB.`);
  try {
    r = await fetch(at, { signal: AbortSignal.timeout(FETCH_MS), cache: "no-store" });
    if (Number(r.headers.get("content-length") ?? 0) > most * MB) throw tooBig;
    body = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (e === tooBig) throw e;
    throw new Problem(`Couldn't reach ${at.host}.`, 502);
  }
  if (r.status === 404) return undefined;
  if (r.status === 429) throw new Problem(`${at.host.endsWith("githubusercontent.com") ? "GitHub" : at.host} is busy and asks to wait. Try again in a few minutes.`, 502);
  if (!r.ok) throw new Problem(`${at.host} answered ${r.status} for ${name}.`, 502);
  if (body.length > most * MB) throw tooBig;
  return body;
}

/** What a link is for. */
export async function kindAt(link: string): Promise<"module" | "theme" | "seasons"> {
  const source = await findSource(link);
  for (const kind of ["module", "theme", "seasons"] as const) if (await download(source, `${kind}.json`, 1)) return kind;
  throw new Problem("There's no module.json, theme.json or seasons.json at that link.", 404);
}

/** The link of something that was added with its version tag, without the tag. */
export function heldLink({ link, tag }: { link: string; tag: string | null }) {
  const at = parseGitHub(link);
  return at && tag && at.ref === tag ? [at.owner, at.repo, at.path].filter(Boolean).join("/") : null;
}

/** How long to remember what GitHub said, so opening Settings doesn't ask about everything again. */
export const CHECK_MS = 10 * 60_000;

/** Runs what it's given one at a time, in order. */
export function inLine() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next;
  };
}
