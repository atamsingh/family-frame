import { createHash, randomBytes } from "node:crypto";
import type { Allowed } from "../contract.ts";
import type { Access } from "./access.ts";
import { Problem } from "./errors.ts";

/**
 * How an app like Claude gets its key without anyone copying it (OAuth, as MCP asks for it): the app sends people here,
 * they sign in to their frame and choose what it may do, and the app picks up a key like any other in Settings.
 */
const CODE_MS = 5 * 60_000;
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

interface Client { name: string; to: string[] }
interface Asked { client: Client; id: string; to: string; challenge: string; state: string | null }
interface Code extends Asked { person: string; allowed: Allowed; until: number }

/** A refusal in the words of the standard, for the app and not for people. */
export class Refused extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** Where an app may have people sent back to: the web, or a program on their own computer. */
function readTarget(link: unknown): URL | null {
  if (typeof link !== "string" || link.length > 500 || !URL.canParse(link)) return null;
  const url = new URL(link);
  const fine = url.protocol === "https:" || (url.protocol === "http:" && LOCAL.includes(url.hostname));
  return fine && !url.hash && !url.username && !url.password ? url : null;
}

/** A program on someone's computer gets another port each time. */
function sameTarget(a: string, b: string) {
  const [x, y] = [readTarget(a), readTarget(b)];
  if (!x || !y) return false;
  if (x.protocol === "http:") x.port = y.port = "";
  return x.href === y.href;
}

/**
 * Any app may introduce itself, so there's nothing to keep about it: its id says what it told us. It gets nothing until
 * someone in the family says yes, on a page that shows where they'll be sent.
 */
export function register(body: Record<string, unknown>) {
  const { redirect_uris: to, client_name: name } = body;
  if (!Array.isArray(to) || !to.length || to.length > 5 || !to.every(readTarget)) throw new Refused("invalid_redirect_uri", "redirect_uris needs 1 to 5 https links, or http ones to this computer.");
  const client: Client = { name: (typeof name === "string" && name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 40)) || "An app", to };
  return {
    client_id: Buffer.from(JSON.stringify([client.name, client.to])).toString("base64url"), client_name: client.name, redirect_uris: to,
    grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none",
  };
}

function readClient(id: unknown): Client | null {
  try {
    const [name, to] = JSON.parse(Buffer.from(String(id), "base64url").toString("utf8"));
    return typeof name === "string" && name.length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(name) && Array.isArray(to) && to.length <= 5 && to.every(readTarget) ? { name, to } : null;
  } catch {
    return null;
  }
}

export const metadata = (origin: string) => ({
  issuer: origin, authorization_endpoint: `${origin}/connect`, token_endpoint: `${origin}/connect/token`, registration_endpoint: `${origin}/connect/register`,
  response_types_supported: ["code"], grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"], authorization_response_iss_parameter_supported: true,
});

export class Connect {
  /** For minutes only, so they needn't survive a restart. */
  private codes = new Map<string, Code>();
  constructor(private access: Access) {}

  private read(query: URLSearchParams, origin: string): Asked {
    const again = "Go back to the app and connect again.";
    const id = query.get("client_id") ?? "", to = query.get("redirect_uri") ?? "", challenge = query.get("code_challenge") ?? "";
    const client = readClient(id);
    if (!client || !client.to.some((t) => sameTarget(t, to))) throw new Problem(`This link isn't right, so nothing was allowed. ${again}`);
    if (query.get("response_type") !== "code" || query.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) throw new Problem(`This app asks in a way your frame doesn't know. ${again}`);
    const resource = query.get("resource");
    if (resource && resource.replace(/\/$/, "") !== `${origin}/mcp` && resource.replace(/\/$/, "") !== origin) throw new Problem(`This app asked for another address than this frame's. ${again}`);
    return { client, id, to, challenge, state: query.get("state") };
  }

  /** What the page shows: what the app calls itself, and where people go next. The second can't be made up. */
  about(query: URLSearchParams, origin: string) {
    const { client, to } = this.read(query, origin);
    const { hostname } = new URL(to);
    return { name: client.name, to: LOCAL.includes(hostname) ? null : hostname };
  }

  /** Someone chose. Gives the address to send them back to. */
  decide(query: URLSearchParams, origin: string, person: string, allowed: Allowed | null): string {
    const asked = this.read(query, origin);
    const back = new URL(asked.to);
    if (asked.state !== null) back.searchParams.set("state", asked.state);
    back.searchParams.set("iss", origin);
    if (!allowed) back.searchParams.set("error", "access_denied");
    else {
      const now = Date.now();
      for (const [code, c] of this.codes) if (c.until < now) this.codes.delete(code);
      const code = randomBytes(32).toString("base64url");
      this.codes.set(code, { ...asked, person, allowed, until: now + CODE_MS });
      back.searchParams.set("code", code);
    }
    return back.href;
  }

  /** The app trades its code for a key. Only whoever started can: they know what the challenge was made from. */
  async trade(form: URLSearchParams) {
    if (form.get("grant_type") !== "authorization_code") throw new Refused("unsupported_grant_type", "Only authorization_code is supported. Keys don't expire, so there's nothing to refresh.");
    const given = form.get("code") ?? "", code = this.codes.get(given);
    this.codes.delete(given); // one try
    const made = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    if (!code || code.until < Date.now() || code.id !== form.get("client_id") || code.to !== form.get("redirect_uri") || code.challenge !== made) throw new Refused("invalid_grant", "That code isn't right, or it's too old. Connect again.");
    const { key } = await this.access.make(code.person, { name: code.client.name, ...code.allowed });
    return { access_token: key, token_type: "Bearer" };
  }
}
