import assert from "node:assert/strict";
import { test } from "node:test";
import { locate, newest, parseGitHub } from "../src/server/github.ts";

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

test("pins the exact commit behind a tag, branch or repo, and explains what went wrong", async () => {
  const [a, b] = ["a".repeat(40), "b".repeat(40)];
  const asked: string[] = [];
  /** A pretend GitHub: answers by the end of the address. */
  const hub = (answers: Record<string, [number, string]>) =>
    (async (url: string) => {
      const path = url.split("/repos/pat/modules/")[1];
      asked.push(path);
      const [status, body] = answers[path] ?? [404, ""];
      return new Response(body, { status });
    }) as unknown as typeof fetch;
  const at = { owner: "pat", repo: "modules", path: "kids/learn" };
  const raw = (sha: string) => `https://raw.githubusercontent.com/pat/modules/${sha}/kids/learn/`;
  const tags = JSON.stringify([{ name: "v1.0.0", commit: { sha: b } }, { name: "v1.1.0", commit: { sha: a } }]);

  assert.deepEqual(await locate(at, hub({ "tags?per_page=100": [200, tags] })), { base: raw(a), commit: a, tag: "v1.1.0" });
  assert.deepEqual(await locate(at, hub({ "tags?per_page=100": [200, "[]"], "commits/HEAD": [200, b] })), { base: raw(b), commit: b, tag: null });
  assert.deepEqual(await locate({ ...at, ref: "v1.0.0" }, hub({ "commits/v1.0.0": [200, b] })), { base: raw(b), commit: b, tag: "v1.0.0" });
  assert.deepEqual(await locate({ ...at, ref: "feature/x" }, hub({ "commits/feature%2Fx": [200, b] })), { base: raw(b), commit: b, tag: null });
  await assert.rejects(locate({ ...at, ref: "v9" }, hub({})), /no public repo at pat\/modules with a version called v9\. Private/);
  await assert.rejects(locate(at, hub({ "tags?per_page=100": [403, ""] })), /Try again in an hour/);
  await assert.rejects(locate({ ...at, ref: "main" }, hub({ "commits/main": [200, "<html>"] })), /makes no sense/);
});
