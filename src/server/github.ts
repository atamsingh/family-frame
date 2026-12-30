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
  if (["module.json", "theme.json", "seasons.json"].includes(path.at(-1)!)) path.pop();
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
 * Every branch and tag with its commit, from the answer git itself gets: lines that start with their own length in hex.
 * A tag with a message is an object of its own; the line after it, ending in ^{}, has the commit.
 */
export function readRefs(answer: string): Map<string, string> {
  const refs = new Map<string, string>();
  for (let at = 0; at + 4 <= answer.length; ) {
    const length = parseInt(answer.slice(at, at + 4), 16);
    if (Number.isNaN(length)) break;
    const line = /^([0-9a-f]{40,64}) ([^\0\n]+)/.exec(answer.slice(at + 4, at + length));
    if (line) refs.set(line[2].replace(/\^\{\}$/, ""), line[1]);
    at += Math.max(length, 4);
  }
  return refs;
}

const MOST = 5 * 1024 * 1024;

/**
 * Finds the exact commit a link means right now, and where that commit's files are. People use tags because they can be
 * read; the commit is what's pinned, because a tag can be moved.
 *
 * It asks the way "git ls-remote" does. GitHub's API allows 60 questions an hour for each internet address, and on a
 * shared host other people's programs use those up.
 */
export async function locate(at: GitHubLink, get: typeof fetch = fetch): Promise<{ base: string; commit: string; tag: string | null }> {
  const name = `${at.owner}/${at.repo}`;
  const folder = at.path ? `${at.path.split("/").map(encodeURIComponent).join("/")}/` : "";
  const found = (commit: string, tag: string | null) => ({ base: `https://raw.githubusercontent.com/${name}/${commit}/${folder}`, commit, tag });
  if (at.ref && /^[0-9a-f]{40}$/.test(at.ref)) return found(at.ref, null);

  let r: Response;
  let answer: string;
  try {
    r = await get(`https://github.com/${name}.git/info/refs?service=git-upload-pack`, { headers: { "user-agent": "family-frame" }, signal: AbortSignal.timeout(15_000) });
    // Bytes as they are: lengths are counted in bytes, and names can have any letters.
    answer = r.ok && Number(r.headers.get("content-length") ?? 0) <= MOST ? Buffer.from(await r.arrayBuffer()).toString("latin1") : "";
  } catch {
    throw new Problem("Couldn't reach GitHub.", 502);
  }
  // For a repo that isn't there, it asks for a password.
  if (r.status === 401 || r.status === 404) throw new Problem(`GitHub has no public repo at ${name}. Private repos can't be installed.`, 404);
  if (r.status === 403 || r.status === 429) throw new Problem("GitHub is busy and asks to wait. Try again in a few minutes.", 502);
  if (!r.ok) throw new Problem(`GitHub answered ${r.status} for ${name}.`, 502);
  const refs = readRefs(answer);
  if (!refs.size) throw new Problem(answer.includes("service=git-upload-pack") ? `The repo ${name} is empty.` : `GitHub gave an answer for ${name} that makes no sense.`, 502);

  if (at.ref) {
    const ref = Buffer.from(at.ref).toString("latin1");
    const commit = refs.get(`refs/tags/${ref}`) ?? refs.get(`refs/heads/${ref}`);
    if (!commit) throw new Problem(`${name} has no version or branch called ${at.ref}. For a commit, use all 40 characters of it.`, 404);
    return found(commit, versionOf(at.ref) ? at.ref : null);
  }
  const latest = newest([...refs].filter(([ref]) => ref.startsWith("refs/tags/")).map(([ref, commit]) => ({ name: ref.slice(10), commit })));
  const commit = latest?.commit ?? refs.get("HEAD");
  if (!commit) throw new Problem(`The repo ${name} has no main branch.`, 502);
  return found(commit, latest?.name ?? null);
}
