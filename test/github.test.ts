import assert from "node:assert/strict";
import { test } from "node:test";
import { locate, newest, parseGitHub, readRefs } from "../src/server/github.ts";

const show = (link: string) => {
  const g = parseGitHub(link);
  return g && `${g.owner}/${g.repo} ${g.path || "."} ${g.ref ?? "main"}`;
};

test("reads the ways people write a GitHub repo", () => {
  assert.equal(show("pat/clock"), "pat/clock . main");
  assert.equal(show("pat/clock@v1.2"), "pat/clock . v1.2");
  assert.equal(show("pat/modules/kids/learn@main"), "pat/modules kids/learn main");
  assert.equal(show("https://github.com/pat/clock"), "pat/clock . main");
  assert.equal(show("https://github.com/pat/clock.git"), "pat/clock . main");
  assert.equal(show("https://www.github.com/pat/clock/"), "pat/clock . main");
  assert.equal(show("https://github.com/pat/modules/tree/v2/learn"), "pat/modules learn v2");
  assert.equal(show("https://github.com/pat/modules/blob/main/learn/module.json"), "pat/modules learn main");
  for (const other of ["http://localhost:4801/next-up", "https://example.com/pat/clock", "builtin:clock", "hello", "../etc/x", "pat/../x", ""]) assert.equal(show(other), null, other);
  assert.throws(() => parseGitHub("https://github.com/pat/clock/issues/4"), /repo itself/);
  assert.throws(() => parseGitHub("https://github.com/pat"), /not a link to a GitHub repo/);
});

test("the newest version tag goes by number, not by name or order", () => {
  const pick = (...names: string[]) => newest(names.map((name) => ({ name })))?.name;
  assert.equal(pick("v1.9.0", "v1.10.0", "v1.2.0"), "v1.10.0");
  assert.equal(pick("1.0", "v0.9.9", "nightly", "v2.0.0-beta"), "1.0");
  assert.equal(pick("nightly", "stable"), undefined);
});

const [a, b, c] = ["a", "b", "c"].map((l) => l.repeat(40));
/** What GitHub answers git with: each line has its own length in front. */
const lines = (...refs: [string, string][]) => {
  const line = (text: string) => { const bytes = Buffer.from(text).toString("latin1"); return (bytes.length + 4).toString(16).padStart(4, "0") + bytes; };
  return `${line("# service=git-upload-pack\n")}0000${refs.map(([sha, ref], i) => line(`${sha} ${ref}${i ? "" : "\0multi_ack agent=git/github"}\n`)).join("")}0000`;
};

test("reads GitHub's list of branches and tags, with the commit behind a tag that has a message", () => {
  const refs = readRefs(lines([a, "HEAD"], [a, "refs/heads/main"], [c, "refs/tags/v1.0.0"], [b, "refs/tags/v1.0.0^{}"]));
  assert.deepEqual([...refs], [["HEAD", a], ["refs/heads/main", a], ["refs/tags/v1.0.0", b]]);
  for (const odd of ["", "<html>", "0000", "0004", "ffff", "0009" + a]) assert.equal(readRefs(odd).size, 0, odd);
});

test("pins the exact commit behind a tag, branch or repo, and explains what went wrong", async () => {
  const asked: string[] = [];
  const hub = (body: string, status = 200) => (async (url: string) => (asked.push(url), new Response(Buffer.from(body, "latin1"), { status }))) as unknown as typeof fetch;
  const at = { owner: "pat", repo: "modules", path: "kids/learn" };
  const raw = (sha: string) => `https://raw.githubusercontent.com/pat/modules/${sha}/kids/learn/`;
  const all = hub(lines([c, "HEAD"], [b, "refs/heads/feature/x"], [a, "refs/heads/été"], [c, "refs/heads/main"], [b, "refs/tags/v1.0.0"], [a, "refs/tags/v1.1.0"]));

  assert.deepEqual(await locate(at, all), { base: raw(a), commit: a, tag: "v1.1.0" });
  assert.deepEqual(await locate({ ...at, ref: "v1.0.0" }, all), { base: raw(b), commit: b, tag: "v1.0.0" });
  assert.deepEqual(await locate({ ...at, ref: "feature/x" }, all), { base: raw(b), commit: b, tag: null });
  assert.equal((await locate({ ...at, ref: "été" }, all)).commit, a);
  assert.deepEqual(await locate(at, hub(lines([b, "HEAD"], [b, "refs/heads/main"]))), { base: raw(b), commit: b, tag: null });
  assert.deepEqual([...new Set(asked)], ["https://github.com/pat/modules.git/info/refs?service=git-upload-pack"], "one question each, and never to the API");
  const before = asked.length;
  assert.deepEqual(await locate({ ...at, ref: c }, all), { base: raw(c), commit: c, tag: null });
  assert.equal(asked.length, before, "a whole commit needs no question");

  await assert.rejects(locate({ ...at, ref: "v9" }, all), /no version or branch called v9/);
  await assert.rejects(locate(at, hub("", 401)), /no public repo at pat\/modules\. Private/);
  await assert.rejects(locate(at, hub("", 429)), /Try again in a few minutes/);
  await assert.rejects(locate(at, hub("<html>")), /makes no sense/);
  await assert.rejects(locate(at, hub(lines())), /is empty/);
});
