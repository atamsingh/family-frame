import { type OutputUnit, type Schema, Validator } from "@cfworker/json-schema";
import type { ActionDef, Person } from "../contract.ts";
import { Problem } from "./errors.ts";

/** What an assistant sees as its name: "groceries_add". Services allow 64 characters. */
export const toolName = (module: string, action: string) => `${module}_${action}`;

type Props = Record<string, any>;
const isObject = (v: unknown): v is Props => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string => typeof v === "string" && !!v.trim() && v.length <= max;

/** Reads "actions" from a manifest. `bad` makes the error. */
export function parseActions(list: unknown, module: string, bad: (what: string) => Problem): ActionDef[] {
  if (!Array.isArray(list) || list.length > 20) throw bad('"actions" must be a list of at most 20');
  const seen = new Set<string>();
  return list.map((a): ActionDef => {
    if (typeof a?.id !== "string" || !/^[a-z][a-z0-9-]{0,40}$/.test(a.id)) throw bad("every action needs an id of lowercase letters, numbers and dashes");
    const no = (what: string) => bad(`action "${a.id}" ${what}`);
    if (seen.has(a.id)) throw bad(`two actions have the id "${a.id}"`);
    seen.add(a.id);
    if (toolName(module, a.id).length > 60) throw no("has an id that's too long together with the module's");
    if (!isText(a.title, 60)) throw no("needs a title of at most 60 characters, for people");
    if (!isText(a.description, 1000)) throw no("needs a description of at most 1000 characters, for the assistant");
    if (!["look", "change", "remove"].includes(a.kind)) throw no('needs a kind: "look", "change" or "remove"');
    if (a.private !== undefined && typeof a.private !== "boolean") throw no('has a "private" that isn\'t true or false');
    const input = a.input ?? {};
    if (!isObject(input) || (input.type ?? "object") !== "object" || !isObject(input.properties ?? {})) throw no('has an "input" that isn\'t JSON Schema for an object');
    if (JSON.stringify(input).length > 8000) throw no("has an input of more than 8000 characters");
    if (/"\$(ref|dynamicRef|recursiveRef)"/.test(JSON.stringify(input))) throw no('has an "input" with "$ref", which assistants don\'t all understand');
    for (const [name, p] of Object.entries<any>(input.properties ?? {})) {
      if (!/^[A-Za-z][\w-]{0,40}$/.test(name) || !isObject(p)) throw no(`has a strange property "${name}"`);
      for (const at of [p, p.items]) if (at?.format === "person" && at.type !== "string") throw no(`: "${name}" can only be a "person" with the type "string"`);
    }
    // Without this, a name that's spelled wrong would be left out without a word.
    return { id: a.id, title: a.title.trim(), description: a.description.trim(), kind: a.kind, ...(a.private && { private: true }), input: { additionalProperties: false, ...input, type: "object", properties: input.properties ?? {} } };
  });
}

/** Where a property takes someone in the family: itself, or everything in its list. */
const personAt = (p: any) => (p?.format === "person" ? "one" : p?.type === "array" && p.items?.format === "person" ? "list" : null);
const without = ({ format, ...rest }: Props) => rest;

/** The shape an assistant gets. It writes people's names, so it's told which there are. */
export function shapeFor(input: Props, people: Person[]): Props {
  const names = `One of the family, by name: ${people.map((p) => p.name).join(", ")}.`;
  return {
    ...input,
    properties: Object.fromEntries(Object.entries<any>(input.properties).map(([name, p]) => {
      const at = personAt(p);
      if (!at) return [name, p];
      const description = [p.description?.trim().replace(/[^.!?:]$/, "$&."), names].filter(Boolean).join(" ");
      return [name, at === "one" ? { ...without(p), description } : { ...p, description, items: without(p.items) }];
    })),
  };
}

const KINDS: Record<string, string> = { array: "a list", string: "text", integer: "a whole number", number: "a number", boolean: "true or false", object: "an object", null: "null" };

/** The checker's own words are for programmers. These say what to send instead. */
function inWords(errors: OutputUnit[], shape: Props): string {
  const said = new Set<string>();
  for (const { keyword, instanceLocation, keywordLocation, error } of errors) {
    const path = instanceLocation.replace(/^#\/?/, "").replaceAll("/", ".");
    const quoted = /"([^"]*)"/.exec(error)?.[1];
    // What the schema says at that spot. The first part of the address is the "#".
    const at = keywordLocation.split("/").slice(1).reduce<any>((o, k) => o?.[k.replaceAll("~1", "/").replaceAll("~0", "~")], shape);
    const what = path ? `"${path}"` : "The input";
    if (["properties", "items", "prefixItems", "false"].includes(keyword)) continue; // only that something inside is wrong, or said already
    else if (keyword === "additionalProperties") said.add(`There's no "${path ? `${path}.` : ""}${quoted}"${path ? "" : `. There's ${Object.keys(shape.properties).join(", ") || "nothing to fill in"}`}.`);
    else if (keyword === "required") said.add(`"${path ? `${path}.` : ""}${quoted}" is missing.`);
    else if (keyword === "type") said.add(`${what} has to be ${[at].flat().map((t) => KINDS[t] ?? t).join(" or ")}.`);
    else if (keyword === "enum") said.add(`${what} has to be one of: ${(at as unknown[])?.map((v) => JSON.stringify(v)).join(", ")}.`);
    else if (keyword === "minItems" || keyword === "maxItems") said.add(`${what} needs at ${keyword === "minItems" ? "least" : "most"} ${at}.`);
    else if (keyword === "minLength" || keyword === "maxLength") said.add(`${what} needs at ${keyword === "minLength" ? "least" : "most"} ${at} characters.`);
    else if (keyword === "minimum" || keyword === "maximum") said.add(`${what} has to be at ${keyword === "minimum" ? "least" : "most"} ${at}.`);
    else if (keyword === "format") said.add(`${what} isn't a ${at}${at === "date" ? " like 2027-01-12" : ""}.`);
    else said.add(`${what}: ${error}`);
  }
  return [...said].slice(0, 5).join(" ");
}

/** Checks what an assistant sent, and turns people's names into their ids. Throws a Problem that tells it what to do. */
export function readInput(def: ActionDef, given: unknown, people: Person[]): Props {
  const input = structuredClone(given ?? {}) as Props;
  if (!isObject(input)) throw new Problem("Send an object.");
  const shape = shapeFor(def.input, people);
  const { valid, errors } = new Validator(shape as Schema, "2020-12", false).validate(input);
  if (!valid) throw new Problem(`That doesn't fit, so nothing was done. ${inWords(errors, shape)}`);
  const idOf = (who: unknown) => {
    if (typeof who !== "string") return who; // null, where that's allowed
    const found = people.find((p) => p.id === who || p.name.toLowerCase() === who.trim().toLowerCase());
    if (!found) throw new Problem(`There's nobody called "${who.slice(0, 60)}" in the family. There's ${people.map((p) => p.name).join(", ")}.`);
    return found.id;
  };
  for (const [name, p] of Object.entries<any>(def.input.properties)) {
    if (input[name] === undefined) continue;
    const at = personAt(p);
    if (at === "one") input[name] = idOf(input[name]);
    else if (at === "list" && Array.isArray(input[name])) input[name] = input[name].map(idOf);
  }
  return input;
}
