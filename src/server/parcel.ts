import type { AddressDef, Parcel, Picture } from "../contract.ts";
import { Problem } from "./errors.ts";
import { MOST_IN_PICTURE, MOST_PICTURES } from "./keys.ts";

const MOST_TEXT = 100_000;
type Contents = Pick<Parcel, "text" | "pictures" | "json">;

/** What a file is, from its first bytes. What a phone says it is can't be counted on. */
function pictureType(b: Uint8Array): Picture["type"] | "heic" | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (text(4, 8) === "ftyp" && /^(hei|hev|mif1|msf1|avi)/.test(text(8, 12))) return "heic";
  return null;
}

function words(b: Uint8Array): string {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    if (!text.includes("\0")) return text;
  } catch {}
  throw new Problem("That isn't a picture or text this can read. Send a JPEG, PNG or WebP.", 415);
}

/** Reads what was sent: one picture or text by itself, JSON, or a form with several of them. Its errors are for whoever sent it. */
export async function readParcel(request: Request, takes: AddressDef["takes"]): Promise<Contents> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const got: Contents = { text: "", pictures: [] };
  const take = (what: AddressDef["takes"][number], name: string) => {
    if (!takes.includes(what)) throw new Problem(`This address doesn't take ${name}, only ${takes.map((t) => (t === "json" ? "JSON" : t)).join(" and ")}.`, 415);
  };
  const add = (b: Uint8Array) => {
    if (!b.length) return;
    const kind = pictureType(b);
    if (kind === "heic") throw new Problem("That's a HEIC picture, which most AI can't read. Convert it to JPEG first. In Shortcuts, that's Convert Image.", 415);
    if (!kind) return say(words(b));
    take("pictures", "pictures");
    if (b.length > MOST_IN_PICTURE) throw new Problem("That picture is over 7 MB. Make it smaller first. In Shortcuts, that's Resize Image.", 413);
    if (got.pictures.length === MOST_PICTURES) throw new Problem(`Send at most ${MOST_PICTURES} pictures at a time.`, 413);
    got.pictures.push({ type: kind, data: Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64") });
  };
  const say = (text: string) => {
    if (!text.trim()) return;
    take("text", "text");
    got.text = [got.text, text.trim()].filter(Boolean).join("\n");
    if (got.text.length > MOST_TEXT) throw new Problem("That's too much text.", 413);
  };

  if (type === "multipart/form-data") {
    const form = await request.formData().catch(() => { throw new Problem("That form couldn't be read."); });
    for (const [, value] of form) typeof value === "string" ? say(value) : add(new Uint8Array(await value.arrayBuffer()));
  } else {
    const all = new Uint8Array(await request.arrayBuffer());
    if (type === "application/json" && !pictureType(all)) {
      take("json", "JSON");
      try {
        got.json = JSON.parse(words(all));
      } catch (e) {
        throw e instanceof Problem ? e : new Problem("That isn't valid JSON.");
      }
    } else add(all);
  }
  if (!got.text && !got.pictures.length && got.json === undefined) throw new Problem("There was nothing in it.");
  return got;
}
