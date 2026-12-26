/** The Pyramid's card in this computer, as a folder that the owner chose (Chrome and Edge: showDirectoryPicker). Puts the firmware files on it
 *  and reads them back. Nothing on the card is lost by it: a file with one of our names and something else in it is kept under another name first,
 *  and nothing is ever deleted. The browser writes a file beside the old one and swaps them when it is whole, so there is no half PyraOs.bin.
 *  Where on the card a file lies can't be seen from here. */

/** The parts of FileSystemDirectoryHandle that this file uses, so that tests can do without a browser. */
export interface FolderLike {
  readonly name: string;
  keys(): AsyncIterable<string>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{
    getFile(): Promise<{ readonly size: number; arrayBuffer(): Promise<ArrayBuffer> }>;
    createWritable(): Promise<{ write(d: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
  }>;
}
export interface CardFile {
  name: string;
  bytes: Uint8Array;
}
export type OnCard = { is: "done"; text: string } | { is: "ask"; text: string } | { is: "bad"; text: string };

export const LIVE = "PyraOs.bin";
/** more than any PyraOs.bin */
const LARGEST = 4_000_000;
/** what computers leave on every card */
const NOISE = /^\.|^System Volume Information$|^\$RECYCLE\.BIN$/i;
/** what is found only at the top of a card or disk, and mostly not in a copy of one */
const TOP = /^(System Volume Information|\.Spotlight-V100|\.fseventsd|\.Trashes)$/i;
const INSIDE = /^(PYRA_.*|BACKUP|SYX)$/i;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A file of the folder: null if there is none, or an empty one (what a write that was cut off leaves), "large" if it is no firmware by its size.
 *  A card that has just gone also says "not found", so that counts only if the folder's list doesn't have the name either. */
async function read(dir: FolderLike, name: string): Promise<Uint8Array | "large" | null> {
  let f;
  try {
    f = await (await dir.getFileHandle(name)).getFile();
  } catch (e) {
    if (!(e instanceof Error && e.name === "NotFoundError")) throw e;
    for await (const n of dir.keys()) if (n.toLowerCase() === name.toLowerCase()) throw new Error(`${name} is there but can't be read`);
    return null;
  }
  if (!f.size) return null;
  return f.size > LARGEST ? "large" : new Uint8Array(await f.arrayBuffer());
}
async function write(dir: FolderLike, name: string, bytes: Uint8Array) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(new Uint8Array(bytes));
    await w.close();
  } catch (e) {
    await w.abort?.().catch(() => undefined);
    throw e;
  }
  const back = await read(dir, name);
  if (!(back instanceof Uint8Array) || !same(back, bytes)) throw new Error(`${name} doesn't read back right`);
}

/** `PyraOs-old.bin`: `PyraOs-old2.bin`, and so on. */
const nth = (name: string, n: number) => (n > 1 ? name.replace(/\.bin$/i, `${n}.bin`) : name);

/** Puts these on the card. The first is PyraOs.bin, what the Pyramid takes; the others are to be kept beside it. `keep`: the name for a PyraOs.bin
 *  that is there and is none of them. `sure`: the owner has said that this folder is the card. */
export async function putInFolder(dir: FolderLike, files: readonly [CardFile, ...CardFile[]], keep: string, sure = false): Promise<OnCard> {
  const done: string[] = [], called = !dir.name || /^[\\/]$/.test(dir.name) ? "what you chose" : dir.name;
  try {
    const names: string[] = [];
    let top = false;
    for await (const n of dir.keys()) {
      if (TOP.test(n)) top = true;
      if (!NOISE.test(n)) names.push(n);
    }
    if (INSIDE.test(dir.name)) return { is: "bad", text: `${dir.name} is a folder on the card. Choose the card itself. Nothing was written.` };
    // a copy of the card on the computer looks just like the card, and an empty folder like a formatted one
    if (!top && !sure)
      return { is: "ask", text: `Is ${called} the card itself, and not a folder or a copy of it on this computer? ${names.length ? `In it: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}` : "It is empty"}. Nothing was written yet.` };

    const [live, ...rest] = files, there = await read(dir, LIVE);
    if (there === "large") return { is: "bad", text: `${LIVE} on the card is too large to be firmware. Rename it, then choose the card again. Nothing was written.` };
    /** Under this name, or the next one that is free or holds the same already. Never over something else. */
    const beside = async (name: string, bytes: Uint8Array) => {
      for (let n = 1; n < 100; n++) {
        const as = nth(name, n), now = await read(dir, as);
        if (now === null) await write(dir, as, bytes);
        else if (now === "large" || !same(now, bytes)) continue;
        return as;
      }
      throw new Error(`there are too many files called ${name}`);
    };
    let kept = "";
    if (there && ![...files].some((f) => same(f.bytes, there))) {
      kept = await beside(keep, there);
      done.push(kept);
    }
    // On an empty card PyraOs.bin comes first, to lie as low as it can. Where there is one, it goes last: until then the old one is in place.
    const others: string[] = [];
    const more = async () => {
      for (const f of rest) {
        const as = await beside(f.name, f.bytes);
        others.push(as);
        done.push(as);
      }
    };
    if (there) await more();
    if (!there || !same(there, live.bytes)) await write(dir, LIVE, live.bytes);
    done.push(LIVE);
    if (!there) await more();
    // Nothing but firmware files: perhaps formatted, and then the card isn't to be ejected yet
    const bare = names.every((n) => /^PyraOs/i.test(n));
    return { is: "done", text: `${[LIVE, ...others].join(" and ")} ${others.length ? "are" : "is"} on ${called}, and read${others.length ? "" : "s"} back right.${kept ? ` The PyraOs.bin that was there is kept as ${kept}.` : ""}${bare ? " If you formatted the card, copy your own files back now, all but the PyraOs.bin in your copy." : ""} ${bare ? "Then" : "Now"} eject it before you pull it out: only then is all of it on the card.` };
  } catch (e) {
    const name = e instanceof Error ? e.name : "", why = e instanceof Error ? e.message : String(e);
    const on = done.length ? ` On the card so far: ${done.join(", ")}.` : "";
    if (name === "NotAllowedError" || name === "NoModificationAllowedError") return { is: "bad", text: `Writing there wasn't allowed. Choose the card again and allow it when the browser asks. If the card has a small lock, slide it open. On a Mac, look at System Settings > Privacy & Security > Files and Folders: the browser needs Removable Volumes.${on}` };
    if (name === "QuotaExceededError") return { is: "bad", text: `The card is full: 2 MB must be free.${on}` };
    return { is: "bad", text: `It didn't work: ${why}. Is the card still in? Choose it again: it goes on from what is there.${on}` };
  }
}

type Picker = (o: { id?: string; mode?: "read" | "readwrite" }) => Promise<FolderLike>;
/** Can this browser do it? */
export const canPickFolder = () => typeof (globalThis as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker === "function";
/** Asks for the card, straight from a click. Null: the visitor changed their mind. */
export async function pickFolder(): Promise<FolderLike | null> {
  try {
    return await (globalThis as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: "pyramid-card", mode: "readwrite" });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return null;
    throw e;
  }
}
