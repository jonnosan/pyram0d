/** Instrument definition files. `parse` gives what a file means and says where the Pyramid would read it otherwise (reader.ts); `format` writes
 *  only what the Pyramid reads the way it is meant. */
import type { Definition, DefinitionFiles, Problem } from "../contracts.js";
import { isRead, LINE, PLACES, unitReads, type AsRead } from "./reader.js";
import { ascii, count, label, shown } from "./text.js";

export const NAME_LEN = 8, NOTE_LEN = 4, CONTROLS = 120, NOTES = 128;
/** Sixteen full instruments are 52 KB; the rest is room for remarks. */
export const LARGEST = 256 * 1024;
const MOST = 64;

export const place = (d: Pick<Definition, "out" | "channel">) => (d.channel ? `${d.out} ${d.channel}` : `${d.out}, any other`);
const quote = (s: string) => `“${shown(s).slice(0, 40)}”`;
const some = (xs: readonly (string | number)[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");

function decode(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

interface Draft {
  name: string | null;
  out: Definition["out"] | null;
  channel: number | null;
  controls: Map<number, string>;
  notes: Map<number, string>;
  cut: string[];
  odd: number;
}
const draft = (): Draft => ({ name: null, out: null, channel: null, controls: new Map(), notes: new Map(), cut: [], odd: 0 });

function parse(bytes: Uint8Array): ReturnType<DefinitionFiles["parse"]> {
  const no = (text: string) => ({ definitions: [], rest: [], problems: [{ level: "stops" as const, text }] });
  if (bytes.length > LARGEST) return no("This is too large for a definition file. It was not opened.");
  const text = decode(bytes);
  if (text.includes("\0")) return no("This isn't a text file. It was not opened.");

  const problems: Problem[] = [];
  const warn = (t: string, at?: number) => void problems.push(at === undefined ? { level: "warn", text: t } : { level: "warn", text: t, at });
  const rest: string[] = [], drafts: Draft[] = [], past: string[] = [];
  let empty = 0, over = 0;
  for (const raw of text.split(/\r\n|\n|\r/)) {
    if (!raw.trim()) continue;
    const colon = raw.indexOf(":");
    const key = colon < 0 ? "" : raw.slice(0, colon), value = raw.slice(colon + 1).trim(), word = key.trim().toUpperCase();
    const isWord = (short: string, ...long: string[]) => long.includes(word) || [short, short.toLowerCase(), short.charAt(0) + short.slice(1).toLowerCase()].includes(key.slice(0, 3));
    const now = () => drafts[drafts.length - 1] ?? (drafts.push(draft()), drafts[0] as Draft);
    const take = (into: Draft, name: string, n: number) => {
      const l = label(name, n), whole = ascii(name).trim();
      if (whole.length > n) into.cut.push(`${whole} to ${l}`);
      if (/[^\x20-\x7e\t]/.test(name)) into.odd++;
      return l;
    };
    if (isWord("NAM", "NAME")) {
      if (drafts.length >= MOST) {
        over++;
        continue;
      }
      let d = drafts[0];
      if (drafts.length !== 1 || !d || d.name !== null) drafts.push((d = draft())); // else: lines came before the first NAME, and they are this one's
      d.name = take(d, value, NAME_LEN);
    } else if (over) continue;
    else if (isWord("CHA", "CHANNEL")) {
      const n = /^\d+$/.test(value) ? Number(value) : -1;
      const d = now();
      if (n >= 0 && n <= 16) d.channel = n;
      else {
        d.channel = unitReads([new TextEncoder().encode(`NAME:X\nCHANNEL:${ascii(value)}\n`)])[0]?.channel ?? 0;
        warn(`${quote(raw)}: channels go from 1 to 16, or 0 for any other. The Pyramid takes this for ${d.channel || "any other"}.`, drafts.length - 1);
      }
    } else if (isWord("OUT", "OUT", "OUTPUT")) {
      const m = /^(?:MIDI ?)?(A|B|U)/i.exec(value)?.[1]?.toUpperCase();
      now().out = m === "U" ? "USB" : m === "B" ? "B" : "A";
      if (!m) warn(`${quote(raw)}: the outputs are A, B and USB. The Pyramid takes this for A.`, drafts.length - 1);
    } else {
      const m = /^\s*(N\s*)?(\d{1,4})\s*$/i.exec(key), n = Number(m?.[2]);
      if (!m) rest.push(raw);
      else if (!value) empty++;
      else if (n >= (m[1] ? NOTES : CONTROLS)) {
        rest.push(raw);
        past.push(raw.trim());
      } else if (m[1]) now().notes.set(n, take(now(), value, NOTE_LEN));
      else now().controls.set(n, take(now(), value, NAME_LEN));
    }
  }

  const definitions = drafts.map((d, at): Definition => {
    if (!d.name) problems.push({ level: "stops", text: "An instrument has no name.", at });
    if (d.out === null) warn("There is no OUT line. Set to output A here: check it.", at);
    if (d.channel === null) warn("There is no CHANNEL line. Set to channel 1 here: check it.", at);
    if (d.cut.length) warn(`Names cut to ${NAME_LEN} characters, ${NOTE_LEN} for a note, which is what the Pyramid shows: ${some(d.cut.map(shown), 3)}.`, at);
    if (d.odd) warn(`${count(d.odd, "name")} had letters that aren't plain ASCII: changed.`, at);
    return { name: d.name ?? "", out: d.out ?? "A", channel: d.channel ?? 1, controls: d.controls, notes: d.notes };
  });
  if (!drafts.length) problems.push({ level: "stops", text: "There is no instrument in this file." });
  if (over) problems.push({ level: "stops", text: `This file has ${MOST + over} instruments. Only the first ${MOST} are shown.` });
  if (empty) warn(`${count(empty, "line")} with a number and no name: left out.`);
  if (past.length) warn(`Not used: ${some(past.map(shown))}. Controllers go up to ${CONTROLS - 1}, notes up to ${NOTES - 1}. Kept, at the end of the file.`);
  if (drafts.length) problems.push(...differences(definitions, unitReads([bytes]), drafts));
  const other = rest.filter((x) => !past.includes(x.trim()));
  if (other.length) warn(`${count(other.length, "line")} that name${other.length === 1 ? "s" : ""} nothing, such as ${quote(other[0] ?? "")}: kept, at the end of the file.`);
  return { definitions, rest, problems };
}

/** Where the unit would read the file as it is otherwise than it is meant. */
function differences(meant: readonly Definition[], read: readonly AsRead[], said: readonly Draft[]): Problem[] {
  const out: Problem[] = [];
  const fixed = "Saved from this page it comes out right.";
  if (read.length !== Math.min(meant.length, PLACES)) {
    out.push({ level: "warn", text: `As the file is now, the Pyramid finds ${read.length ? count(read.length, "instrument") : "no instrument"} in it, not ${meant.length}. ${fixed}` });
    return out;
  }
  let unpadded = false;
  read.forEach((r, at) => {
    const m = meant[at];
    if (!m) return;
    const wrong: string[] = [];
    if (said[at]?.out && r.out !== m.out) wrong.push(r.out ? `uses output ${r.out}, not ${m.out}` : "doesn't see its output");
    if (said[at]?.channel != null && r.channel !== m.channel) wrong.push(r.channel === null ? "doesn't see its channel" : `uses channel ${r.channel || "any other"}, not ${m.channel || "any other"}`);
    const compare = (a: ReadonlyMap<number, string>, b: ReadonlyMap<number, string>, what: string) => {
      const agree = (k: number) => {
        const is = ascii(b.get(k) ?? "").trim(), want = a.get(k) ?? "";
        return is ? want.startsWith(is) : !want; // a space before the name costs its last letter: not worth a word
      };
      const odd = [...new Set([...a.keys(), ...b.keys()])].filter((k) => !agree(k)).sort((x, y) => x - y);
      if (odd.length) wrong.push(`gives other names, or none, to ${what} ${some(odd)}`);
    };
    compare(m.controls, r.controls, "controllers");
    compare(m.notes, r.notes, "notes");
    if (wrong.length) out.push({ level: "warn", text: `As the file is now, the Pyramid ${wrong.join("; ")}. ${fixed}`, at });
    if ([r.name, ...r.controls.values(), ...r.notes.values()].some((s) => /[\r\n]/.test(s) && s.trim())) unpadded = true;
  });
  if (unpadded) out.push({ level: "warn", text: `Short names here aren't filled up with spaces, so the Pyramid takes the end of the line for part of them. ${fixed}` });
  return out;
}

/** What is wrong with one instrument as it stands, for the editor and before anything is written. */
export function faults(d: Definition): string[] {
  const bad: string[] = [];
  const plain = (s: string, n: number) => s.length <= n && /^[\x20-\x7e]*$/.test(s);
  if (!d.name.trim()) bad.push("An instrument has no name.");
  else if (!plain(d.name, NAME_LEN)) bad.push(`${quote(d.name)}: a name has at most ${NAME_LEN} plain characters.`);
  if (!["A", "B", "USB"].includes(d.out)) bad.push("The outputs are A, B and USB.");
  if (!Number.isInteger(d.channel) || d.channel < 0 || d.channel > 16) bad.push("Channels go from 1 to 16, or 0 for any other.");
  const names = (m: ReadonlyMap<number, string>, most: number, n: number, what: string) => {
    for (const [k, v] of m) if (!Number.isInteger(k) || k < 0 || k >= most || !plain(v, n)) bad.push(`${what} ${k}, ${quote(v)}: at most ${n} plain characters, numbers 0 to ${most - 1}.`);
  };
  names(d.controls, CONTROLS, NAME_LEN, "Controller");
  names(d.notes, NOTES, NOTE_LEN, "Note");
  return bad;
}

function format(definitions: readonly Definition[], rest: readonly string[] = []): Uint8Array {
  const lines: string[] = [];
  const table = (m: ReadonlyMap<number, string>, before: string, n: number) => {
    for (const [k, v] of [...m].sort(([a], [b]) => a - b)) if (v.trim()) lines.push(`${before}${k}:${v.trim().padEnd(n)}`);
  };
  for (const d of definitions) {
    const bad = faults(d);
    if (bad[0]) throw new RangeError(bad[0]);
    if (lines.length) lines.push("");
    lines.push(`NAME:${d.name.trim().padEnd(NAME_LEN)}`, `OUT:${d.out}`, `CHANNEL:${d.channel}`);
    table(d.controls, "", NAME_LEN);
    table(d.notes, "N", NOTE_LEN);
  }
  // A remark must stay one: no colon, or the unit may take it for a name, and no line that it would cut in two.
  const enc = new TextEncoder();
  for (const r of rest) {
    let line = "", size = 0;
    for (const c of r.replace(/[\r\n\0]/g, " ").replaceAll(":", ";").trimEnd()) {
      const n = enc.encode(c).length;
      if (size + n > LINE - 2) {
        lines.push(line);
        line = "";
        size = 0;
      }
      line += c;
      size += n;
    }
    if (line.trim()) lines.push(line);
  }
  return enc.encode(lines.map((l) => `${l}\r\n`).join(""));
}

function check(all: readonly { file: string; definitions: readonly Definition[] }[]): Problem[] {
  const out: Problem[] = [];
  const list = all.flatMap(({ file, definitions }) => definitions.map((d) => ({ file, d })));
  for (const { file } of all) if (!isRead(file)) out.push({ level: "stops", text: `The Pyramid doesn't read ${quote(file)}: a name ends in .txt and has no other dot.` });
  if (all.length > PLACES) out.push({ level: "stops", text: `The Pyramid reads ${PLACES} files. It leaves out ${some(all.slice(PLACES).map((f) => shown(f.file)))}.` });
  if (list.length > PLACES) out.push({ level: "stops", text: `${list.length} instruments: the Pyramid has ${PLACES} places. It leaves out ${some(list.slice(PLACES).map((x) => shown(x.d.name)))}.`, at: PLACES });
  const first = new Map<string, number>();
  list.forEach(({ d, file }, at) => {
    for (const text of faults(d)) out.push({ level: "stops", text, at });
    const p = place(d), before = first.get(p);
    if (before === undefined) return void first.set(p, at);
    const b = list[before];
    out.push({ level: "warn", text: `${shown(d.name)} (${shown(file)}) and ${shown(b?.d.name ?? "")} (${shown(b?.file ?? "")}) are both on ${p}. The Pyramid uses only the first one it reads.`, at });
  });
  return out;
}

export const definitionFiles: DefinitionFiles = { parse, format, check };
