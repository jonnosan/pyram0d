/** Names on the card: what may be asked for, what this page makes itself, and what a project must hold before it is sent. */
import { CardError, type CardPath, type Project } from "../contracts.js";

/** A name we make. FatFs takes `\` and `..` in a path, and a file named like that must not lead out of its folder. */
const MADE = /^[A-Za-z0-9_([][A-Za-z0-9_ ()[\]+=,;@&!#$'~.-]{0,63}$/;
/** A name that is on the card already: printable ASCII without what a path or FatFs gives a meaning. */
const FOUND = /^[^\x00-\x1f"*/:<>?\\|\x7f-\uffff]{1,255}$/;
const PROJECT = /^[A-Za-z0-9_](?:[A-Za-z0-9_ ]{0,14}[A-Za-z0-9_])?$/;
const TRACK = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,39}(?:\.[A-Za-z0-9]{1,4})?$/;
/** the longest path the helper's block has room for, `0:` included */
const LONGEST = 120;
export const CORE = "core.pyr", CORE_NEW = "core.new", FOLDER = "PYRA_";

const plain = (n: string) => !/^\.+$/.test(n) && !/[. ]$/.test(n) && !n.startsWith(" ");
/** Can a file of this name on the card be read by it? */
export const reachable = (n: string) => FOUND.test(n) && plain(n);
/** The card doesn't tell big letters from small ones. */
export const alike = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Can this path be used from here? Its length counts too. */
export function usable(path: string): boolean {
  try {
    return parts(path).length > 0;
  } catch {
    return false;
  }
}

/** The parts of a path, checked. `making`: a file or folder of that name is to be made. */
export function parts(path: string, making = false): string[] {
  const p = path.startsWith("/") ? path.slice(1).split("/") : [""];
  const ok = path.length + 2 <= LONGEST && p.every((n) => reachable(n)) && (!making || MADE.test(p[p.length - 1] ?? ""));
  if (!ok) throw new CardError("bad-name", `This name can't be used on the card: ${path.slice(0, 80)}`);
  return p;
}
export function split(path: string): { folder: CardPath | "/"; name: string } {
  const p = parts(path), name = p.pop() ?? "";
  return { folder: `/${p.join("/")}`, name };
}

/** `PYRA_NAME`'s path, for a project that is to be made. */
export function projectPath(name: string): CardPath {
  if (!PROJECT.test(name)) throw new CardError("bad-name", `Not a project name: ${name.slice(0, 40)}. 1 to 16 letters without accents, digits, _ and spaces inside.`);
  return `/${FOLDER}${name}`;
}
/** The first line a whole core.pyr begins with; a damaged one doesn't. */
const coreOk = (d: Uint8Array) => /^PYRAMID [\x20-\x7e]{1,40}\r?\n/.test(String.fromCharCode(...d.subarray(0, 64)));

/** Checks a project before anything is sent, and copies it: nobody can change it under way. core.pyr comes last. */
export function checked(files: Project): [string, Uint8Array][] {
  const names = [...files.keys()], core = files.get(CORE);
  if (!core || !coreOk(core)) throw new CardError("bad-name", "This isn't a whole project: it has no good core.pyr.");
  const bad = names.filter((n) => !TRACK.test(n) || n === CORE_NEW);
  if (bad.length) throw new CardError("bad-name", `Files with these names can't be in a project: ${bad.slice(0, 5).join(", ").slice(0, 120)}`);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new CardError("bad-name", "Two of the project's files have the same name for the card, which doesn't tell big letters from small ones.");
  return [...names.filter((n) => n !== CORE), CORE].map((n) => [n, (files.get(n) ?? new Uint8Array()).slice()]);
}
