/** The demo unit's card and the routines that work on it, called the way the real ones are: numbers and pointers in, a FatFs result out
 *  (0 good, 1 disk, 3 not ready, 4 no file, 5 no path, 6 bad name, 7 denied, 8 exists, 9 bad object, 12 not mounted). What a real unit
 *  would crash or hang on throws `Crash`. What stock's driver does wrong without a word (more than a sector a call) is noted.
 *
 *  The card itself is a Map from path to bytes. A folder is there as long as something is in it; an empty one is the key "/NAME/". */
import type { CardPath, DemoFaults } from "../contracts.js";
import { DIR_FIRST, FAT, FILE_FIRST, FILE_NOW, FILE_SIZE, SECTOR, VOLUME, VOLUME_LEN, type FatCall } from "../map.js";

export class Crash extends Error {}
export interface FatHost {
  /** throws `Crash` outside the memory that a card routine may use */
  read(address: number, length: number): Uint8Array;
  write(address: number, bytes: ArrayLike<number>): void;
  note(mistake: string): void;
  /** the time it takes, ms */
  spend(ms: number): void;
  readonly faults: DemoFaults;
  /** M4's driver gives up on a card that doesn't answer; before it, it waits for ever */
  readonly safe: boolean;
}
interface Open {
  id: number;
  path: CardPath;
  data: Uint8Array;
  length: number;
  at: number;
  reads: boolean;
  writes: boolean;
  failed: boolean;
}
type Name = { path: CardPath; is: "file" | "folder" | null; parent: boolean };
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
const w32 = (b: Uint8Array, at = 0) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
const bytesOf = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 255);
/** the first word of an open file or folder: where the real one points to its file system */
export const FS = 0x2000f000;
/** How the card is laid out, as far as anybody asks: 32 KB a cluster; those below `FILES` are taken, each a folder of its own, from there to
 *  `USED` one long file, the others free. 1 GB; or 16 GB and once full, so that the firmware looks for room past 4 GB (`faults.wasFull`). */
const LAYOUT = { per: 64, fat: 8224, data: 16_384, entries: 32_000, large: 524_000, next: 4000, far: 200_000 } as const;
const FILES = 400, USED = 4000;
const GOOD = 0, DISK = 1, NOT_READY = 3, NO_FILE = 4, NO_PATH = 5, BAD_NAME = 6, DENIED = 7, EXISTS = 8, BAD_OBJECT = 9, NOT_MOUNTED = 12;

export class CardDrive {
  private mounted = false;
  /** the number of the mounting that is up */
  mounts = 7;
  private up = false;
  private files = new Map<number, Open>();
  private folders = new Map<number, { names: string[]; path: CardPath; at: number }>();
  private made = 1;
  private sectors = 0;

  constructor(readonly card: Map<CardPath, Uint8Array>, private readonly host: FatHost) {}

  /** The unit was switched off: what wasn't closed is not on the card. */
  forget() {
    this.mounted = this.up = this.page = false;
    this.steps = [];
    this.files.clear();
    this.folders.clear();
  }
  /** The unit itself mounts the card anew, for its SAVE/LOAD, and lets go of it when that closes: asked for now, and then done a step at a time, in the
   *  order of the real one. The card's start comes first, while the mounting that was up still is; the page is up only after the last step. */
  forItself(open: boolean) {
    if (open)
      this.steps.push(
        { ms: 1, does: () => (this.up = false) },
        { ms: 120, does: () => (this.up = !this.host.faults.cardOut) },
        { ms: 1, does: () => this.forgetMount(false) },
        { ms: 2, does: () => void ((this.mounted = this.up && !this.host.faults.cardOut) && this.mounts++) },
        { ms: 30, does: () => (this.page = true) },
      );
    else this.steps.push({ ms: 1, does: () => this.forgetMount(false) }, { ms: 1, does: () => ((this.up = false), (this.page = false)) });
  }
  private steps: { ms: number; does: () => void }[] = [];
  /** its SAVE/LOAD has the card */
  page = false;
  /** How long its next step at the card takes, or null: it isn't at it, nor asked to be. */
  get next(): number | null {
    return this.steps[0]?.ms ?? null;
  }
  step() {
    this.steps.shift()?.does();
  }
  /** FatFs's record of the mounted card, or null. */
  volume(): Uint8Array | null {
    if (!this.mounted) return null;
    const b = new Uint8Array(VOLUME_LEN), v = new DataView(b.buffer), { wasFull } = this.host.faults;
    b[VOLUME.type] = 3;
    b[VOLUME.per] = LAYOUT.per;
    v.setUint16(VOLUME.mount, this.mounts, true);
    for (const [at, n] of [[VOLUME.next, wasFull ? LAYOUT.far : LAYOUT.next], [VOLUME.entries, wasFull ? LAYOUT.large : LAYOUT.entries], [VOLUME.fat, LAYOUT.fat], [VOLUME.root, 2], [VOLUME.data, LAYOUT.data]] as const) v.setUint32(at, n, true);
    return b;
  }
  /** Of the card's bare sectors only the table is there. */
  private sector(drive: number, buffer: number, sector: number, count: number): number {
    if (drive !== 0 || count !== 1) throw new Crash("a sector was asked for as no real unit takes it");
    const bad = this.disk(1), first = (sector - LAYOUT.fat) * 128;
    if (bad) return bad;
    const d = new Uint8Array(SECTOR), v = new DataView(d.buffer);
    for (let i = 0; i < 128; i++) if (first >= 0 && first + i < USED) v.setUint32(4 * i, first + i < FILES || first + i === USED - 1 ? 0x0fffffff : first + i + 1, true);
    this.host.write(buffer, d);
    return GOOD;
  }
  call(routine: number, a: readonly number[]): number {
    const name = (Object.keys(FAT) as FatCall[]).find((k) => FAT[k] === routine);
    if (!name) throw new Crash(`the helper was sent to 0x${routine.toString(16)}`);
    const [a0 = 0, a1 = 0, a2 = 0, a3 = 0] = a;
    const { faults } = this.host;
    if (name === "unmount" || name === "off") return (this.forgetMount(name === "off"), GOOD);
    if (name === "init") return (this.host.spend(120), (this.up = !faults.cardOut), GOOD);
    if (name === "check") return this.up && !faults.cardOut ? GOOD : 1;
    if (name === "mount") {
      if (!this.up || faults.cardOut) return NOT_READY;
      const bad = faults.badMounts > 0 ? (faults.badMounts--, NOT_READY) : this.disk(2);
      this.mounted = !bad;
      this.mounts++;
      return bad;
    }
    if (name === "read" || name === "write") return this.move(name, a0, a1, a2, a3);
    if (name === "close") return this.close(a0);
    if (name === "readdir") return this.readdir(a0, a1);
    if (!this.mounted) return NOT_MOUNTED;
    if (name === "sector") return this.sector(a0, a1, a2, a3);
    if (name === "open") return this.open(a0, this.name(a1), a2);
    if (name === "opendir") return this.opendir(a0, this.name(a1));
    if (name === "unlink") return this.unlink(this.name(a0));
    if (name === "mkdir") return this.mkdir(this.name(a0));
    return this.rename(this.name(a0), this.string(a1));
  }
  private forgetMount(off: boolean) {
    this.mounted = false;
    if (off) this.up = false;
    this.files.clear();
    this.folders.clear();
  }
  /** `n` sectors go by: time, a card that is out, a sector that fails. */
  private disk(n: number, write = false): number {
    const { faults, safe } = this.host;
    for (let i = 0; i < n; i++) {
      const bad = faults.badSector > 0 && --faults.badSector === 0;
      if (faults.cardOut) this.up = false;
      if (faults.cardOut || bad || !this.up) {
        if (!safe) throw new Crash("the card didn't answer, and this firmware waits for it for ever");
        this.host.spend(100);
        return DISK;
      }
      this.host.spend(write ? (++this.sectors % 400 === 0 ? 187 : 2.5) : 0.6);
    }
    return GOOD;
  }

  // ---- names ----
  private string(at: number): string {
    let s = "";
    for (let i = 0; i < 256; i++) {
      const c = this.host.read(at + i, 1)[0] ?? 0;
      if (!c) return s;
      s += String.fromCharCode(c);
    }
    throw new Crash("a name without an end");
  }
  private name(at: number): Name | null {
    return this.resolve(this.string(at).replace(/^0:/, ""));
  }
  /** Finds a path whatever its case, as the card does; null if it can't be a name. `..` and `\` work, as in FatFs. */
  private resolve(raw: string): Name | null {
    const parts: string[] = [];
    for (const p of raw.split(/[/\\]+/)) {
      if (p === "" || p === ".") continue;
      if (p === "..") parts.pop();
      else if (/["*:<>?|\x00-\x1f\x7f]/.test(p) || /[. ]$/.test(p)) return null;
      else parts.push(p);
    }
    let path = "";
    for (const [i, p] of parts.entries()) {
      const here = this.names(`${path}/` as CardPath).find((n) => n.name.toLowerCase() === p.toLowerCase());
      const last = i === parts.length - 1;
      if (!here || (!last && !here.folder)) return { path: `${path}/${p}` as CardPath, is: null, parent: last };
      path += `/${here.name}`;
      if (last) return { path: path as CardPath, is: here.folder ? "folder" : "file", parent: true };
    }
    return { path: "/", is: "folder", parent: false };
  }
  /** What is in a folder (given with its last "/"), in the card's order. */
  names(folder: CardPath): { name: string; folder: boolean; size: number }[] {
    const out = new Map<string, { name: string; folder: boolean; size: number }>();
    for (const [p, b] of this.card) {
      if (!p.startsWith(folder) || p.length === folder.length) continue;
      const [name = "", ...rest] = p.slice(folder.length).split("/");
      if (!out.has(name)) out.set(name, { name, folder: rest.length > 0, size: rest.length ? 0 : b.length });
    }
    return [...out.values()];
  }
  private folderOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1) as CardPath;
  /** Something is in it now, or nothing any more. */
  private keepFolder(folder: CardPath) {
    if (folder === "/") return;
    const mark = this.card.has(folder), empty = this.names(folder).length === 0;
    if (empty && !mark) this.card.set(folder, new Uint8Array(0));
    if (!empty && mark) this.card.delete(folder);
  }
  /** a sector for each 16 names there: what looking for one costs */
  private look(n: Name) {
    return this.disk(1 + (this.names(this.folderOf(n.path)).length >> 4));
  }

  // ---- files ----
  private object<T>(at: number, among: Map<number, T>): T | null {
    const b = this.host.read(at, 8);
    if (w32(b) === 0) return null;
    const o = w32(b) === FS ? among.get(w32(b, 4)) : undefined;
    if (!o) throw new Crash("a file or folder object that was never opened");
    return o;
  }
  private open(at: number, n: Name | null, mode: number): number {
    this.host.write(at, u32(0));
    if (!n) return BAD_NAME;
    const bad = this.look(n);
    if (bad) return bad;
    if (!n.is && !n.parent) return NO_PATH;
    const writes = (mode & 2) !== 0, makes = (mode & 0x1c) !== 0;
    if (n.is === "folder") return makes ? DENIED : NO_FILE;
    if (n.is && mode & 4) return EXISTS;
    if (!n.is && !makes) return NO_FILE;
    if (makes && (!n.is || mode & 8)) {
      if (this.host.faults.cardRoom <= 0) return DENIED;
      const b = this.disk(2, true);
      if (b) return b;
      this.card.set(n.path, new Uint8Array(0));
      this.keepFolder(this.folderOf(n.path));
    }
    const was = this.card.get(n.path) ?? new Uint8Array(0);
    const f: Open = { id: this.made++, path: n.path, data: writes ? was.slice() : was, length: was.length, at: 0, reads: (mode & 1) !== 0, writes, failed: false };
    this.files.set(f.id, f);
    this.host.write(at, [...u32(FS), ...u32(f.id)]);
    for (const o of [FILE_FIRST, FILE_NOW]) this.host.write(at + o, u32(f.length ? FILES : 0));
    this.host.write(at + FILE_SIZE, u32(f.length));
    return GOOD;
  }
  private move(name: "read" | "write", at: number, buffer: number, n: number, count: number): number {
    const f = this.object(at, this.files);
    this.host.write(count, u32(0));
    if (!f) return BAD_OBJECT;
    if (f.failed) return DISK;
    if (name === "read" ? !f.reads : !f.writes) return DENIED;
    if (n > SECTOR) {
      this.host.note(`${name} of ${n} bytes: the card's driver moves one sector and says nothing`);
      n = SECTOR;
    }
    if (name === "read") {
      const d = f.data.slice(f.at, Math.min(f.length, f.at + n));
      const bad = d.length ? this.disk(1) : GOOD;
      if (bad) return ((f.failed = true), bad);
      this.host.write(buffer, d);
      f.at += d.length;
      this.host.write(count, u32(d.length));
      return GOOD;
    }
    const d = this.host.read(buffer, n).slice(0, Math.max(0, Math.min(n, this.host.faults.cardRoom)));
    const bad = this.disk(1, true);
    if (bad) return ((f.failed = true), bad);
    if (f.at + d.length > f.data.length) {
      const more = new Uint8Array(Math.max(8192, 2 * f.data.length));
      more.set(f.data);
      f.data = more;
    }
    f.data.set(d, f.at);
    f.at += d.length;
    f.length = Math.max(f.length, f.at);
    this.host.faults.cardRoom -= d.length;
    this.host.write(count, u32(d.length));
    return GOOD;
  }
  private close(at: number): number {
    const f = this.object(at, this.files);
    if (!f) return BAD_OBJECT;
    if (f.failed) return DISK;
    if (f.writes) {
      const bad = this.disk(1, true);
      if (bad) return ((f.failed = true), bad);
      if (this.card.has(f.path)) this.card.set(f.path, f.data.slice(0, f.length)); // only now does the folder say how long it is
    }
    this.files.delete(f.id);
    this.host.write(at, u32(0));
    return GOOD;
  }

  // ---- folders ----
  private opendir(at: number, n: Name | null): number {
    this.host.write(at, u32(0));
    if (!n) return BAD_NAME;
    const bad = this.look(n);
    if (bad) return bad;
    if (n.is !== "folder") return NO_PATH;
    const path = (n.path === "/" ? "/" : `${n.path}/`) as CardPath;
    const id = this.made++;
    this.folders.set(id, { path, at: 0, names: [...(path === "/" ? [] : [".", ".."]), ...this.names(path).map((e) => e.name)] });
    this.host.write(at, [...u32(FS), ...u32(id)]);
    this.host.write(at + DIR_FIRST, u32(path === "/" ? 0 : 3 + (id % 300)));
    return GOOD;
  }
  /** 24 bytes: size, date, time, what it is, the short name; then, given by the caller, where the long name goes and how much fits. */
  private readdir(at: number, info: number): number {
    const d = this.object(at, this.folders);
    if (!d) return BAD_OBJECT;
    const bad = d.at % 8 === 0 ? this.disk(1) : GOOD;
    if (bad) return bad;
    const tail = this.host.read(info + 24, 8);
    const long = w32(tail), room = w32(tail, 4);
    const name = d.names[d.at++];
    const put = (s: string) => long && this.host.write(long, [...bytesOf(s), 0]);
    if (name === undefined) {
      d.at--;
      this.host.write(info, new Uint8Array(24));
      put("");
      return GOOD;
    }
    const e = this.names(d.path).find((x) => x.name === name);
    const folder = name.startsWith(".") ? name === "." || name === ".." || !!e?.folder : !!e?.folder;
    const short = /^[A-Z0-9_-]{1,8}(\.[A-Z0-9_-]{1,3})?$/.test(name) || name === "." || name === "..";
    const [stem = "", end = ""] = [name.replace(/\.[^.]*$/, ""), /\.([^.]*)$/.exec(name)?.[1] ?? ""].map((s) => s.toUpperCase().replace(/[^A-Z0-9_-]/g, ""));
    const eight = short ? name : `${stem.slice(0, 6)}~1${end ? `.${end.slice(0, 3)}` : ""}`;
    this.host.write(info, [...u32(e?.size ?? 0), 0x21, 0x5d, 0, 0x60, folder ? 0x10 : 0x20, ...bytesOf(eight.padEnd(13, "\0"))]);
    put(short || name.length >= room ? "" : name);
    return GOOD;
  }
  private unlink(n: Name | null): number {
    if (!n) return BAD_NAME;
    const bad = this.look(n) || (n.is ? this.disk(2, true) : GOOD);
    if (bad) return bad;
    if (!n.is) return n.parent ? NO_FILE : NO_PATH;
    if (n.is === "folder") {
      if (n.path === "/") return BAD_NAME;
      const mark = `${n.path}/` as CardPath;
      if (!this.card.has(mark)) return DENIED; // something is in it
      this.card.delete(mark);
    } else {
      if ([...this.files.values()].some((f) => f.path === n.path)) this.host.note(`${n.path} was deleted while it was open`);
      this.host.faults.cardRoom += this.card.get(n.path)?.length ?? 0;
      this.card.delete(n.path);
    }
    this.keepFolder(this.folderOf(n.path));
    return GOOD;
  }
  private mkdir(n: Name | null): number {
    if (!n) return BAD_NAME;
    const bad = this.look(n);
    if (bad) return bad;
    if (n.is) return EXISTS;
    if (!n.parent) return NO_PATH;
    if (this.host.faults.cardRoom <= 0) return DENIED;
    const b = this.disk(3, true);
    if (b) return b;
    this.card.set(`${n.path}/` as CardPath, new Uint8Array(0));
    this.keepFolder(this.folderOf(n.path));
    return GOOD;
  }
  /** The new name comes without the drive: `/NAME`. */
  private rename(from: Name | null, to: string): number {
    const n = this.resolve(to);
    if (!from || !n || from.path === "/") return BAD_NAME;
    const bad = this.look(from) || this.look(n);
    if (bad) return bad;
    if (!from.is) return from.parent ? NO_FILE : NO_PATH;
    if (n.is && !(n.path.toLowerCase() === from.path.toLowerCase())) return EXISTS;
    if (!n.is && !n.parent) return NO_PATH;
    const b = this.disk(2, true);
    if (b) return b;
    if ([...this.files.values()].some((f) => f.path === from.path || f.path.startsWith(`${from.path}/`))) this.host.note(`${from.path} was renamed while it was open`);
    // the same place in the card's order
    const target = n.is ? (`${this.folderOf(n.path)}${to.split(/[/\\]/).pop() ?? ""}` as CardPath) : n.path;
    const all = [...this.card];
    this.card.clear();
    for (const [p, d] of all) this.card.set((p === from.path || p.startsWith(`${from.path}/`) ? target + p.slice(from.path.length) : p) as CardPath, d);
    this.keepFolder(this.folderOf(from.path));
    this.keepFolder(this.folderOf(target));
    return GOOD;
  }
}
