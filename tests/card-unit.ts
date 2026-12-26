/** For the card's tests: a unit's memory behind the messages, and a card that behaves as FatFs does on the points that matter when something
 *  stops half-way. No delays: an answer comes at once or never, so tests run on fake timers (`finish`).
 *
 *  As FatFs: names don't tell big letters from small ones; a file's length is on the card only once it is closed; a folder with something in it
 *  can't go; a rename never takes a taken name; two names can point at the same clusters after a rename cut short, and taking one
 *  away then spoils the other (`Chain.freed`). As the unit's driver: one sector a call.
 *
 *  From 4.03-M5 on it takes only the helper that has the guard, and before that only the other; `opens` is SAVE/LOAD opened by somebody, at once or in
 *  the steps that the real one takes, `busy` how often the unit has a card command of its own waiting.
 *
 *  Where things lie: every file and folder has its clusters, taken as FatFs takes them (`take`), and the page can read the table. As it is made the
 *  card is a small one; `laidOut` makes it another, `fat16` one whose
 *  first folder has a fixed number of entries, of which a name takes some side by side. Before M4 a sector past 4 GB is one at the start of the card: `mistakes` has it. */
import { vi } from "vitest";
import type { Port } from "../kit/src/core/port.js";
import { Session } from "../kit/src/core/session.js";
import type { CardService, Unit } from "../src/contracts.js";
import { ADDON, ADDON_SIG, BLOCK_OURS, DIR_FIRST, FAT, FILE_FIRST, FILE_NOW, FILE_SIZE, FREE, HEAP, HEAP_LEFT, HEAP_SIZE, HELPER, HELPER_CRC, HELPER_GUARDED, HW_VERSION, MALLOC, OUR_MOUNT, OWN, PAST, REFUSED, STATE, STATE_PTR, VERSION_AT, VOLUME, VOLUME_PTR, type CardCall, type FatCall } from "../src/map.js";
import { PING, UnitMemory } from "../src/memory.js";
import { cardService } from "../src/card/index.js";
import { crc32, decode, encode, u32le } from "../src/protocol.js";

interface Chain {
  data: Uint8Array;
  freed: boolean;
  clusters: number[];
}
/** FAT32. `next`: where FatFs looks from. `taken`: stretches that belong to nobody here, [from, to). */
export interface Layout {
  per: number;
  fat: number;
  data: number;
  entries: number;
  next: number;
  taken: readonly (readonly [number, number])[];
}
const END = 0x0fffffff, RECORD = 0x2002f000;
interface Item {
  path: string;
  short: string;
  /** null: a folder */ chain: Chain | null;
  /** what the directory says */ size: number;
  /** a folder's own */ cluster?: number;
  /** the card's own name, which the firmware lists like a file, and no routine finds */ label?: boolean;
}
export interface Called {
  /** the nth CALL, from 1 */ n: number;
  target: number;
  routine: CardCall | null;
  /** its paths, for a card routine that has them */ paths: string[];
}
/** What may go wrong at a CALL. "request": it never arrives. "reply": it runs, its answer is lost. "dead before/after": nothing answers any
 *  more. For card routines: "error": reports a disk error, nothing was done; "error done": the same, but it was; "half": a rename leaves both names. */
export type Fault = "request" | "reply" | "dead before" | "dead after" | "error" | "error done" | "half";
export const CHANGES: readonly FatCall[] = ["write", "unlink", "mkdir", "rename"];
const text = (d: Uint8Array) => String.fromCharCode(...d.subarray(0, d.indexOf(0) < 0 ? d.length : d.indexOf(0)));
const low = (s: string) => s.toLowerCase();
/** 13 letters of a long name in each, and one for the short name; a plain short name has no more than that */
const entriesOf = (path: string) => { const n = path.slice(path.lastIndexOf("/") + 1); return /^[A-Z0-9_]{1,8}(\.[A-Z0-9_]{1,3})?$/.test(n) ? 1 : Math.ceil(n.length / 13) + 1; };

export class CardUnit implements Port {
  name = "a unit with a card";
  readonly heard: NonNullable<ReturnType<typeof decode>>[] = [];
  /** what a real unit would have hung or crashed on, or what must never be done */
  readonly mistakes: string[] = [];
  readonly calls: Called[] = [];
  items: Item[] = [];
  mounted = false;
  lent = 0;
  dead = false;
  /** in clusters' worth of bytes: what still fits */ room = Infinity;
  playing = 0;
  syncStop = 0;
  clocks = [0, 0, 0];
  screen = 0;
  /** the number of the mounting that is up */ mounts = 7;
  /** so many times the card's first reads fail, and `mount` says 3 */ badMounts = 0;
  /** so often the unit has a card command of its own waiting (M5 and later) */ busy = 0;
  /** the unit has the card for itself, since SAVE/LOAD was opened */ theirs = false;
  /** what is left of the unit's own mounting or unmounting, which it does between the page's messages, and how many of those pass for each step */
  private steps: (() => void)[] = [];
  private pace = 0;
  private passed = 0;
  private mounting = false;
  /** the helper has run since the memory was lent */ private ran = false;
  /** what the helper refused because the unit was at the card, and how many steps were left then */ readonly refused = new Set<string>();
  /** the card is out: routines that touch it say disk error (M4) */ out = false;
  /** a rename or removal of what the page couldn't know to be its own or copied would show here */
  fault: (c: Called) => Fault | undefined = () => undefined;
  /** the nth PEEK's answer is lost */ losePeek = 0;
  /** the nth POKE arrives damaged */ spoilPoke = 0;
  /** after each change of the card */ changed: () => void = () => undefined;
  /** every new name makes its folder longer by a cluster: the worst case */ grows = false;
  /** sectors read and written past 4 GB */ past = 0;
  /** FAT16: the first folder's entries, whose each is; null: FAT32 */ slots: (string | null)[] | null = null;
  private lay: Layout = { per: 8, fat: 8224, data: 16_384, entries: 200_000, next: 2, taken: [] };
  private table = new Map<number, number>([[2, END]]);
  /** before each CALL */ before: (c: Called) => void = () => undefined;
  private peeks = 0;
  private pokes = 0;
  private ram = new Uint8Array(0x30000);
  private flash = new Map<number, number>();
  private file: { item: Item; at: number; write: boolean; chain: Chain } | null = null;
  private listing: Item[] = [];
  private listed = 2;
  private ears = new Set<(m: Uint8Array) => void>();
  private readonly stateAt = 0x20000400;

  constructor(readonly version = "4.03-M4", readonly lends = 0x20010000) {
    const put = (at: number, d: ArrayLike<number>) => Array.from(d).forEach((b, i) => this.flash.set(at + i, b));
    put(ADDON, ADDON_SIG);
    put(VERSION_AT, new TextEncoder().encode(`${version}\0`));
    put(STATE_PTR, [0x00, 0x04, 0x00, 0x20]);
  }
  // ---- the card, as a card reader sees it
  /** Gives the card a name. */
  named(label: string) {
    this.items.unshift({ path: `/${label}`, short: label, chain: { data: new Uint8Array(), freed: false, clusters: [] }, size: 0, label: true });
    return this;
  }
  laidOut(l: Partial<Layout>) {
    this.lay = { ...this.lay, ...l };
    return this;
  }
  /** Its first folder has room for `free` entries more, all of them at its end. */
  fat16(free: number) {
    const mine = this.items.filter((i) => i.path.lastIndexOf("/") === 0).flatMap((i) => Array<string>(entriesOf(i.path)).fill(low(i.path)));
    this.slots = [...mine, ...Array<string>(512 - free - mine.length).fill("somebody's"), ...Array<null>(free).fill(null)];
    return this;
  }
  /** FatFs's dir_register. */
  private register(path: string): boolean {
    if (!this.slots || path.lastIndexOf("/") > 0) return true;
    const n = entriesOf(path), at = this.slots.findIndex((_, i, all) => i + n <= all.length && all.slice(i, i + n).every((s) => s === null));
    if (at < 0) return false;
    this.slots.fill(low(path), at, at + n);
    return true;
  }
  private unregister(path: string) {
    this.slots = this.slots?.map((s) => (s === low(path) ? null : s)) ?? null;
  }
  /** FatFs's create_chain: the first free one after `after`, or after the last one taken when something new begins. 0: the card is full. */
  take(after = 0): number {
    const { next, entries, taken } = this.lay, from = after || (next < 2 || next >= entries ? 1 : next);
    for (let n = 0, c = from + 1; n < entries; n++, c++) {
      if (c >= entries) c = 2;
      if (this.table.has(c) || taken.some(([a, b]) => c >= a && c < b)) continue;
      this.table.set(c, END);
      if (after) this.table.set(after, c);
      this.lay.next = c;
      return c;
    }
    return 0;
  }
  /** The card's table is damaged: after this cluster comes that one. */
  link(cluster: number, next: number) {
    this.table.set(cluster, next);
    return this;
  }
  private sectorOf = (cluster: number) => this.lay.data + (cluster - 2) * this.lay.per;
  /** A sector of this cluster is read or written. */
  private touch(cluster: number, what: string) {
    if (this.sectorOf(cluster) + this.lay.per <= PAST) return;
    this.past++;
    if (this.version === "4.03-M3") this.mistakes.push(`${what} past 4 GB: the start of the card`);
  }
  /** The first cluster of a file or folder. */
  firstOf = (path: string) => { const i = this.find(path); return i?.chain ? i.chain.clusters[0] : i?.cluster; };
  private long(d: Uint8Array): number[] {
    const out: number[] = [];
    for (let n = 0; n < d.length; n += 512 * this.lay.per) out.push(this.take(out.at(-1)));
    return out;
  }
  private lengthened(folder: string) {
    if (!this.grows) return;
    const at = folder ? this.find(folder)?.cluster : 2;
    let last = at ?? 2;
    for (let n; (n = this.table.get(last) ?? END) !== END; ) last = n;
    this.touch(this.take(last), "a longer folder written");
  }
  /** What FatFs keeps about the mounted card, where the page reads it. */
  private record() {
    this.words(VOLUME_PTR, this.mounted || this.mounting ? RECORD : 0);
    if (!this.mounted && !this.mounting) return;
    this.ram.set([this.mounting ? 0 : this.slots ? 2 : 3, 0, this.lay.per, 2, 0, 0, this.mounts & 255, this.mounts >> 8], RECORD - 0x20000000);
    for (const [k, v] of [["next", this.lay.next], ["entries", this.lay.entries], ["fat", this.lay.fat], ["root", this.slots ? this.lay.data - 32 : 2], ["data", this.lay.data]] as const) this.words(RECORD + VOLUME[k], v);
  }
  add(path: string, d: Uint8Array | null, short?: string) {
    const up = path.slice(0, path.lastIndexOf("/"));
    if (up && !this.find(up)) this.add(up, null);
    this.items.push({ path, short: short ?? path.slice(path.lastIndexOf("/") + 1), chain: d && { data: d.slice(), freed: false, clusters: this.long(d) }, size: d?.length ?? 0, ...(d ? {} : { cluster: this.take() }) });
    return this;
  }
  /** What reading each file gives. A file whose clusters are another's now gives rubbish. */
  files(): Map<string, Uint8Array> {
    return new Map(this.items.flatMap((i) => (i.chain && !i.label ? [[i.path, i.chain.freed ? Uint8Array.of(0xde, 0xad) : i.chain.data.slice(0, i.size)] as const] : [])));
  }
  folders() {
    return this.items.filter((i) => !i.chain).map((i) => i.path);
  }
  /** SAVE/LOAD opened at the unit, or closed: the unit mounts the card anew for it, or lets go of it. The page's file is no longer open. All at once; or
   *  with `pace` in the real one's steps, with so many messages of the page before each: the card's driver is started first, while the page's own
   *  mounting is still up under its number, and the screen says so only at the end. */
  opens(open: boolean, pace = 0) {
    const gone = () => ((this.mounted = false), (this.file = null));
    if (open) this.steps.push(() => (this.theirs = true), gone, () => (this.mounts++, (this.mounting = true)), () => ((this.mounting = false), (this.mounted = true)), () => (this.screen = 4));
    else this.steps.push(gone, () => ((this.theirs = false), (this.screen = 0)));
    this.pace = pace;
    this.passed = 0;
    if (!pace) this.settled();
  }
  /** Time goes by: the unit has done all that it was asked. */
  settled() {
    while (this.steps.length) this.step();
  }
  private step() {
    this.steps.shift()?.();
    this.record();
  }
  get guarded() {
    return this.version !== "4.03-M3" && this.version !== "4.03-M4";
  }
  /** Switched off and on: memory gone, card kept. */
  restart() {
    this.ram.fill(0);
    Object.assign(this, { steps: [], mounting: false, ran: false, dead: false, mounted: false, lent: 0, file: null, out: false, playing: 0, screen: 0, busy: 0, badMounts: 0, theirs: false, losePeek: 0, spoilPoke: 0, room: Infinity });
    this.fault = () => undefined;
    this.before = () => undefined;
    this.changed = () => undefined;
  }

  // ---- the port
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  close() {}
  send(raw: Uint8Array) {
    const m = decode(raw);
    if (!m) throw new Error("not a message of ours");
    this.heard.push(m);
    if (this.dead) return;
    if (this.steps.length && this.passed++ % this.pace === 0 && this.passed > 1) this.step();
    if (m.op === "peek") {
      const d = this.get(m.address, m.length);
      if (++this.peeks !== this.losePeek) this.say(encode({ op: "peekData", data: d }));
    } else if (m.op === "poke") {
      const d = m.data.slice();
      if (++this.pokes === this.spoilPoke) d[0] = (d[0] ?? 0) ^ 0x40;
      if (!this.lent || m.address < this.lent || m.address + d.length > this.lent + HEAP_SIZE) this.mistakes.push(`a write outside lent memory at 0x${m.address.toString(16)}`);
      else this.ram.set(d, m.address - 0x20000000);
      const own = this.lent + HEAP.block + BLOCK_OURS;
      if (this.ran && m.address < own + 4 && m.address + d.length > own) this.mistakes.push("the helper's own word was written over");
    } else if (m.op === "call") this.call(m.target, m.a0, m.a1);
    else this.mistakes.push(`${m.op}: never sent for the card`);
  }
  private say(m: Uint8Array) {
    queueMicrotask(() => this.ears.forEach((e) => e(m)));
  }
  private get(at: number, n: number): Uint8Array {
    if (at === this.stateAt + STATE.playing) return Uint8Array.of(this.playing);
    if (at === this.stateAt + STATE.syncStop) return Uint8Array.of(this.syncStop);
    if (at === this.stateAt + STATE.clockOut) return Uint8Array.from(this.clocks);
    if (at === this.stateAt + STATE.screen) return Uint8Array.of(this.screen);
    if (at >= 0x20000000 && at + n <= 0x20030000) return this.ram.slice(at - 0x20000000, at - 0x20000000 + n);
    return Uint8Array.from({ length: n }, (_, i) => this.flash.get(at + i) ?? 0);
  }
  private call(target: number, a0: number, a1: number) {
    const isRun = this.lent !== 0 && target === this.lent;
    const w = isRun ? Array.from({ length: 8 }, (_, i) => u32le(this.get(a0 + 4 * i, 4))) : [];
    const routine = (Object.entries(this.guarded ? { ...FAT, ...OWN } : FAT) as [CardCall, number][]).find(([, a]) => a === w[0])?.[0] ?? null, helper = this.guarded ? HELPER_GUARDED : HELPER;
    const c: Called = { n: this.calls.length + 1, target, routine, paths: routine ? this.paths(routine, w.slice(1, 5)) : [] };
    this.calls.push(c);
    this.before(c);
    if (this.dead) return;
    const f = this.fault(c);
    if (f === "dead before") this.dead = true;
    if (f === "request" || f === "dead before") return;
    let v: number;
    if (isRun || target === this.lent + HELPER_CRC) {
      if (this.get(this.lent, helper.length).some((b, i) => b !== helper[i])) return void (this.mistakes.push("the helper was called and isn't there"), (this.dead = true));
      if (isRun) {
        if (!routine) return void (this.mistakes.push("an unknown routine"), (this.dead = true));
        this.ran = true;
        const no = this.guarded ? this.refuses(routine, w[7] ?? 0) : 0;
        v = no ? no : (f === "error" && routine !== "end") || (this.out && !["unmount", "off", "init", "end"].includes(routine)) ? 1 : this.fat(routine, w.slice(1, 5), f === "half");
        if (!no && (f === "error done" || f === "half")) v = 1;
        if (!no && (routine === "begin" || routine === "end")) this.words(a0 + 28, routine === "begin" && !v ? OUR_MOUNT + this.mounts : 0);
        this.words(a0 + 24, v);
      } else v = crc32(this.get(a0, a1));
    } else if (target === HW_VERSION) v = 0x84;
    else if (target === HEAP_LEFT) v = 160_000;
    else if (target === MALLOC) (v = this.lent = this.lends), (this.ran = false);
    else if (target === FREE) {
      if (a0 !== this.lent) this.mistakes.push("gave back what wasn't lent");
      if (this.mounted && !this.theirs && !this.steps.length) this.mistakes.push("memory given back with the card still mounted");
      this.lent = v = 0;
    } else return void (this.mistakes.push(`a call to 0x${target.toString(16)}`), (this.dead = true));
    if (f === "dead after") this.dead = true;
    if (f === "reply" || f === "dead after") return;
    this.say(encode({ op: "callResult", value: v }));
  }

  /** What the helper of M5 and later looks at before it calls anything. */
  private refuses(routine: CardCall, mount: number): number {
    if (this.steps.length) this.refused.add(`${routine}, ${this.steps.length} left`);
    if (this.screen === 4 || this.steps.length) return REFUSED.page;
    if (this.busy > 0) return this.busy--, REFUSED.busy;
    if (routine === "begin" || (routine === "end" && !mount)) return 0;
    return !this.mounted || mount !== OUR_MOUNT + this.mounts ? REFUSED.mount : 0;
  }
  // ---- FatFs
  private words(at: number, ...n: number[]) {
    const v = new DataView(this.ram.buffer);
    n.forEach((x, i) => v.setUint32(at - 0x20000000 + 4 * i, x, true));
  }
  private path(at: number) {
    return text(this.get(at, 128));
  }
  private paths(r: CardCall, a: number[]) {
    const at = r === "open" || r === "opendir" ? [a[1]] : r === "rename" ? [a[0], a[1]] : r === "unlink" || r === "mkdir" ? [a[0]] : [];
    const p = at.map((x) => this.path(x ?? 0));
    p.forEach((s, i) => {
      if (!(r === "rename" && i === 1 ? /^\/[^:]+$/ : /^0:\/[^:]*$/).test(s) || /\.\.|\\/.test(s)) this.mistakes.push(`a path of ${r}: ${s}`);
    });
    return p.map((s) => s.replace(/^0:/, ""));
  }
  private find(p: string) {
    const up = p.lastIndexOf("/"), folder = low(p.slice(0, up)), n = low(p.slice(up + 1));
    return this.items.find((i) => !i.label && low(i.path.slice(0, i.path.lastIndexOf("/"))) === folder && (low(i.path.slice(i.path.lastIndexOf("/") + 1)) === n || low(i.short) === n));
  }
  private full(p: string) {
    // a path by a folder's short name goes to the folder
    const up = p.slice(0, p.lastIndexOf("/")), f = up ? this.find(up) : null;
    return f ? f.path + p.slice(p.lastIndexOf("/")) : p;
  }
  private fat(r: CardCall, a: number[], half: boolean): number {
    const steps: readonly FatCall[] = r === "begin" ? ["unmount", "off", "init", "check", "mount"] : r === "end" ? ["unmount", "off"] : [r];
    const v = steps.reduce((bad, s) => bad || this.fatfs(s, a, half), 0);
    this.record();
    return v;
  }
  private fatfs(r: FatCall, a: number[], half: boolean): number {
    const [a0 = 0, a1 = 0, a2 = 0, a3 = 0] = a;
    if (this.theirs) this.mistakes.push(`${r} while the card is the unit's own`);
    if (r === "mount") this.mounts++;
    if (r === "mount" && this.badMounts > 0) return this.badMounts--, (this.mounted = false), (this.file = null), 3;
    if (r === "unmount" || r === "mount") return (this.mounted = r === "mount"), (this.file = null), 0;
    if (r === "off" || r === "init" || r === "check") return 0;
    if (!this.mounted) return 12;
    const folderOf = (p: string) => p.slice(0, p.lastIndexOf("/"));
    const noFolder = (p: string) => folderOf(p) !== "" && this.find(folderOf(p))?.chain !== null;
    switch (r) {
      case "sector": {
        if (a0 !== 0 || a3 !== 1) return this.mistakes.push("a sector asked for wrongly"), 1;
        if (a2 >= PAST) this.mistakes.push("a sector past 4 GB");
        const from = (a2 - this.lay.fat) * 128, entry = (a2 - (this.lay.data - 32)) * 16;
        if (this.slots && entry >= 0) {
          for (let i = 0; i < 16; i++) this.ram.set(new Uint8Array(32).fill(this.slots[entry + i] ? 0x41 : i % 2 ? 0xe5 : 0), a1 + 32 * i - 0x20000000);
          return 0;
        }
        this.words(a1, ...Array.from({ length: 128 }, (_, i) => this.table.get(from + i) ?? (this.lay.taken.some(([x, y]) => from + i >= x && from + i < y) ? END : 0)));
        return 0;
      }
      case "opendir": {
        const p = this.path(a1).slice(2), d = p === "/" ? null : this.find(p);
        if (p !== "/" && d?.chain !== null) return 5;
        const under = d ? d.path : "";
        this.words(a0 + DIR_FIRST, d?.cluster ?? 0);
        this.listed = d?.cluster ?? 2; // nothing is read yet
        this.listing = this.items.filter((i) => folderOf(i.path) === under);
        return 0;
      }
      case "readdir": {
        this.touch(this.listed, "a folder read");
        const i = this.listing.shift(), long = i ? i.path.slice(i.path.lastIndexOf("/") + 1) : "";
        this.words(a1, i?.size ?? 0, 0);
        const rest = new Uint8Array(14);
        rest[0] = i?.label ? 0x28 : i && !i.chain ? 0x10 : 0;
        rest.set(Array.from((i?.short ?? "").slice(0, 12), (c) => c.charCodeAt(0)), 1);
        this.ram.set(rest, a1 + 8 - 0x20000000);
        this.ram.set([...Array.from(long, (c) => c.charCodeAt(0)), 0], u32le(this.get(a1 + 24, 4)) - 0x20000000);
        return 0;
      }
      case "open": {
        const p = this.full(this.path(a1).slice(2));
        let i = this.find(p);
        this.file = null;
        if (noFolder(p)) return 5;
        if (a2 & 4) {
          if (i) return 8;
          if (!this.register(p)) return 7;
          this.items.push((i = { path: p, short: p.slice(p.lastIndexOf("/") + 1), chain: { data: new Uint8Array(), freed: false, clusters: [] }, size: 0 }));
          this.lengthened(folderOf(p));
          this.changed();
        } else if (a2 & 2) this.mistakes.push(`${p} opened for writing, not as a new file`);
        if (!i?.chain) return 4;
        this.file = { item: i, at: 0, write: !!(a2 & 2), chain: i.chain };
        this.words(a0 + FILE_SIZE, i.size, i.chain.clusters[0] ?? 0, 0);
        return 0;
      }
      case "close":
        if (!this.file) return 9;
        if (this.file.write) (this.file.item.size = this.file.chain.data.length), this.changed();
        this.file = null;
        return 0;
      case "read": case "write": {
        const f = this.file;
        if (!f) return 9;
        if (a2 > 512) this.mistakes.push("more than a sector at once");
        const cluster = (at: number) => f.chain.clusters[Math.floor(at / (512 * this.lay.per))] ?? 0;
        if (r === "read") {
          const all = f.chain.freed ? new Uint8Array(f.item.size).fill(0xdd) : f.chain.data.subarray(0, f.item.size), d = all.subarray(f.at, f.at + a2);
          this.ram.set(d, a1 - 0x20000000);
          if (d.length && !f.chain.freed) this.words(a0 + FILE_NOW, cluster(f.at)), this.touch(cluster(f.at), `${f.item.path} read`);
          f.at += d.length;
          this.words(a3, d.length);
        } else {
          if (!f.write) return 7;
          const n = Math.min(a2, this.room), d = new Uint8Array(f.chain.data.length + n), was = f.chain.data.length;
          if (n && was % (512 * this.lay.per) === 0) f.chain.clusters.push(this.take(f.chain.clusters.at(-1)));
          if (n) this.words(a0 + FILE_NOW, cluster(was)), this.touch(cluster(was), `${f.item.path} written`);
          this.room -= n;
          d.set(f.chain.data);
          d.set(this.get(a1, n), f.chain.data.length);
          f.chain.data = d;
          this.words(a3, n);
          this.changed();
        }
        return 0;
      }
      case "mkdir": {
        const p = this.path(a0).slice(2);
        if (this.find(p)) return 8;
        if (!this.register(p)) return 7;
        this.add(p, null);
        this.touch(this.items.at(-1)?.cluster ?? 2, `the folder ${p} written`);
        this.lengthened(folderOf(p));
        this.changed();
        return 0;
      }
      case "unlink": {
        const p = this.path(a0).slice(2), i = this.find(p);
        if (!i) return 4;
        if (!i.chain && this.items.some((j) => folderOf(j.path) === i.path)) return 7;
        if (i.chain) i.chain.freed = true;
        for (let c = i.chain ? i.chain.clusters[0] : i.cluster, n; c && (n = this.table.get(c)); c = n === END ? 0 : n) this.table.delete(c);
        this.items = this.items.filter((j) => j !== i);
        this.unregister(i.path);
        this.changed();
        return 0;
      }
      case "rename": {
        const i = this.find(this.path(a0).slice(2)), to = this.full(this.path(a1));
        if (!i) return 4;
        if (this.find(to)) return 8;
        if (noFolder(to)) return 5;
        if (!this.register(to)) return 4;
        if (!half) this.unregister(i.path);
        this.lengthened(folderOf(to));
        this.items = [...this.items.filter((j) => half || j !== i), { ...i, path: to, short: to.slice(to.lastIndexOf("/") + 1) }];
        this.changed();
        return 0;
      }
    }
    return 11;
  }
}

/** The unit, its card service, and the memory under it. */
export function cardRig(unit = new CardUnit()): { unit: CardUnit; card: CardService; memory: UnitMemory; session: Session } {
  const session = new Session(unit, PING), memory = new UnitMemory(session);
  return { unit, session, memory, card: cardService({ session, memory } as unknown as Unit) };
}
/** Runs a promise to its end on fake timers: time only passes when nothing else can happen. */
export async function finish<T>(p: Promise<T>): Promise<T> {
  let over = false;
  p.then(() => (over = true), () => (over = true));
  while (!over) await vi.advanceTimersToNextTimerAsync();
  return p;
}
/** Two changes of the card alike, with no look at the card between them, would be a call sent twice. */
export function twice(calls: readonly Called[]): string[] {
  const bad: string[] = [];
  let last = "";
  for (const c of calls) {
    if (c.routine === "opendir" || c.routine === "open") last = "";
    if (c.routine !== "unlink" && c.routine !== "mkdir" && c.routine !== "rename") continue;
    const now = `${c.routine} ${c.paths.join(" ")}`;
    if (now === last) bad.push(now);
    last = now;
  }
  return bad;
}
