import { Problem } from "./errors.ts";

export interface GitHubLink {
  owner: string;
  repo: string;
  /** A tag, branch or commit. None means the newest version tag, or the latest commit if there are no version tags. */
  ref?: string;
  /** The folder the module is in; empty for the top of the repo. */
  path: string;
}

const NAME = "[A-Za-z0-9][A-Za-z0-9_.-]*";
const SHORT = new RegExp(`^(${NAME})/(${NAME})((?:/${NAME})*)(?:@([^\\s@]+))?$`);

/**
 * Reads the ways people point at a repo: "owner/repo", "owner/repo/folder", either with "@v1.2", and the address of a
 * repo or one of its folders on github.com. Returns null for anything that isn't GitHub.
 */
export function parseGitHub(link: string): GitHubLink | null {
  const short = SHORT.exec(link);
  if (short) return { owner: short[1], repo: short[2], path: short[3].slice(1), ref: short[4] };
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const [owner, repo, kind, ref, ...path] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (!owner || !repo) throw new Problem("That's not a link to a GitHub repo.");
  if (kind && !(["tree", "blob"].includes(kind) && ref)) throw new Problem("Link to the repo itself, or to a folder in it.");
  if (path.at(-1) === "module.json" || path.at(-1) === "theme.json") path.pop();
  return { owner, repo: repo.replace(/\.git$/, ""), ref, path: path.join("/") };
}

const versionOf = (tag: string) => /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(tag)?.slice(1).map((n) => Number(n ?? 0));

/** The tag with the highest version number: v1.10.0 beats v1.9.0. Tags that aren't plain versions don't count. */
export function newest<T extends { name: string }>(tags: T[]): T | undefined {
  let best: { tag: T; version: number[] } | undefined;
  for (const tag of tags) {
    const version = versionOf(tag.name);
    if (!version) continue;
    const ahead = best ? version.map((n, i) => n - best!.version[i]).find((d) => d !== 0) ?? 0 : 1;
    if (ahead > 0) best = { tag, version };
  }
  return best?.tag;
}

/**
 * Finds the exact commit a link means right now, and where that commit's files are. People use tags because they can be
 * read; the commit is what's pinned, because a tag can be moved.
 */
export async function locate(at: GitHubLink, get: typeof fetch = fetch): Promise<{ base: string; commit: string; tag: string | null }> {
  const name = `${at.owner}/${at.repo}`;
  const ask = async (path: string, accept: string) => {
    let r: Response;
    try {
      r = await get(`https://api.github.com/repos/${name}/${path}`, {
        headers: { accept, "user-agent": "family-frame" },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Problem("Couldn't reach GitHub.", 502);
    }
    if (r.status === 404 || r.status === 422)
      throw new Problem(`GitHub has no public repo at ${name}${at.ref ? ` with a version called ${at.ref}` : ""}. Private repos can't be installed.`, 404);
    if (r.status === 403 || r.status === 429) throw new Problem("GitHub is limiting how often this frame can ask. Try again in an hour.", 502);
    if (!r.ok) throw new Problem(`GitHub answered ${r.status} for ${name}.`, 502);
    return r;
  };
  const latest = at.ref ? undefined : newest((await (await ask("tags?per_page=100", "application/vnd.github+json")).json()) as { name: string; commit: { sha: string } }[]);
  const commit = latest?.commit.sha ?? (await (await ask(`commits/${encodeURIComponent(at.ref ?? "HEAD")}`, "application/vnd.github.sha")).text()).trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Problem(`GitHub gave an answer for ${name} that makes no sense.`, 502);
  const folder = at.path ? `${at.path.split("/").map(encodeURIComponent).join("/")}/` : "";
  const tag = latest?.name ?? (at.ref && versionOf(at.ref) ? at.ref : null);
  return { base: `https://raw.githubusercontent.com/${name}/${commit}/${folder}`, commit, tag };
}
