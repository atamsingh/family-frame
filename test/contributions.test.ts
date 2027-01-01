import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { SERVICES } from "../src/ai.ts";
import { SHARED_TYPES } from "../src/server/stream.ts";
import { COLORS, CONTRAST, STYLES, filesOf, parseTheme } from "../src/themes.ts";
import { parseCollection } from "../src/seasons.ts";
import { files, link, open, testDb } from "./helper.ts";

const folder = new URL("../contributions/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, folder), "utf8");
const [guide, reference, themes, seasons] = [read("modules.md"), read("reference.md"), read("themes.md"), read("seasons.md")];
const contract = readFileSync(new URL("../src/contract.ts", import.meta.url), "utf8");

/** What an interface in the contract has, with "store.get" for what's inside "store". */
function members(name: string): string[] {
  const block = new RegExp(`export interface ${name}\\b[^{]*\\{\\n([\\s\\S]*?)\\n\\}`).exec(contract)?.[1];
  assert.ok(block, `the contract has no ${name}`);
  let group = "";
  return block.split("\n").flatMap((line) => {
    const [, indent, key, rest] = /^( {2}| {4})(\w+)\??([:(<].*)$/.exec(line) ?? [];
    if (!key) return [];
    if (indent.length === 4) return [`${group}.${key}`];
    group = key;
    return rest === ": {" ? [] : [key];
  });
}

test("the reference names everything a module can use", () => {
  const rails = members("ServerRails");
  const frame = members("ViewFrame");
  assert.ok(rails.includes("store.get") && rails.includes("refresh") && frame.includes("call") && frame.includes("example"));
  const settings = [...contract.matchAll(/\{ type: "(\w+)"/g)].map((m) => m[1]);
  assert.ok(settings.includes("lookup"));
  const services = Object.keys(SERVICES);
  const missing = [
    ...members("Model").map((m) => `\`ai.${m}`), ...members("ModelDef").map((m) => `\`${m}\``), ...members("Helper").map((m) => `\`home.${m}`), ...services.map((m) => `\`${m}\``),
    ...rails.map((m) => `\`rails.${m}`), ...frame.map((m) => `\`frame.${m}`), ...members("ModuleServer").filter((m) => m !== "actions" && m !== "addresses").map((m) => `\`${m}(`), ...members("ActionDef").map((m) => `\`${m}\``), ...members("Pictures").filter((m) => !m.includes(".")).map((m) => m), ...members("Actor").map((m) => `\`by.${m}\``), ...[...members("AddressDef"), ...members("Worked")].map((m) => `\`${m}\``), ...members("Parcel").filter((m) => !m.includes(".")),
    ...[...members("Manifest"), ...settings, ...Object.keys(SHARED_TYPES), ...COLORS, ...Object.keys(STYLES)].map((m) => `\`${m}\``),
  ].filter((name) => !reference.includes(name));
  assert.deepEqual(missing, []);
});

test("the guide and the reference name nothing that's gone", () => {
  const real = new Set([...members("ServerRails").flatMap((m) => [`rails.${m}`, `rails.${m.split(".")[0]}`]), ...members("ViewFrame").map((m) => `frame.${m}`), ...members("Model").map((m) => `ai.${m}`)]);
  const named = [...(guide + reference).matchAll(/(?<![\w-])(rails|frame|ai)\.([a-z]\w*(?:\.(?:get|put|list|delete))?)/g)].map((m) => `${m[1]}.${m[2]}`);
  assert.ok(named.length > 20);
  assert.deepEqual([...new Set(named)].filter((n) => !real.has(n)), []);
  for (const [, to] of (read("README.md") + guide + reference + themes + seasons).matchAll(/\]\((?!http|#)([^)#]+)/g)) assert.ok(existsSync(new URL(to, folder)), `${to} doesn't exist`);
});

test("what the frame sets around a module is in the reference, or has a name no module would use", () => {
  const set = ["Frame", "Phone", "ModuleView"].flatMap((f) => [...readFileSync(new URL(`../src/web/${f}.tsx`, import.meta.url), "utf8").matchAll(/"(--[a-z-]+)"/g)].map((m) => m[1]));
  assert.ok(set.includes("--cell") && set.includes("--ff-w"));
  // --icon is only on an icon, next to the modules.
  assert.deepEqual(set.filter((name) => name !== "--icon" && !name.startsWith("--ff-") && !reference.includes(`\`${name}\``)), []);
});

test("the starter installs, counts, and says what's wrong", async () => {
  for (const f of ["module.json", "icon.svg", "views.js", "server.js"]) files.set(`/tally/${f}`, read(`starter/${f}`));
  const f = await open(await testDb());
  await f.enter();
  assert.equal((await f.call("POST", "/api/modules", { link: link("tally") })).status, 200);
  assert.equal((await f.call("GET", "/api/frame")).body.modules.find((m: any) => m.id === "tally").error, null);
  assert.deepEqual((await f.call("GET", "/modules/tally/count")).body, { count: 0 });
  assert.deepEqual((await f.call("POST", "/modules/tally/add", { by: 2 })).body, { count: 2 });
  assert.deepEqual((await f.call("POST", "/modules/tally/add", { by: "x" })), { status: 400, body: { error: "Add a whole number." }, cookie: "" });
  assert.deepEqual((await f.call("GET", "/modules/tally/count")).body, { count: 2 });
  assert.deepEqual(await f.modules.act("tally", "add", { by: 3 }, { person: "x", name: "Claude" }), { count: 5 });
});

test("the theme guide covers every variable and font, and its example is a good theme", () => {
  const bundled = [...readFileSync(new URL("../src/web/theme.ts", import.meta.url), "utf8").matchAll(/@fontsource(-variable)?\/([a-z-]+)\//g)]
    .map(([, variable, name]) => name.replace(/(^|-)([a-z])/g, (_, dash, letter) => (dash && " ") + letter.toUpperCase()) + (variable ? " Variable" : ""));
  assert.equal(bundled.length, 5);
  assert.deepEqual([...COLORS, ...Object.keys(STYLES), ...bundled].filter((name) => !themes.includes(`\`${name}\``)), []);
  for (const least of Object.values(CONTRAST)) assert.ok(themes.includes(`at ${least} to 1`));
  const example = parseTheme(/```json\n(\{[\s\S]*?\n\})\n```/.exec(themes)![1]);
  assert.deepEqual(filesOf(example), ["waves.svg"]);
});

test("the example of seasons is a good one", () => {
  const { days, screensaver } = parseCollection(/```json\n(\{[\s\S]*?\n\})\n```/.exec(seasons)![1]);
  assert.deepEqual([days.length, screensaver], [3, "falling.js"]);
});
