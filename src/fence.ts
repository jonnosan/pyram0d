/** What this page may do to a unit's memory: read a fixed list, follow four known pointers, write only into memory the unit's
 *  own allocator lent us (and, for SysEx, one file name into the place our firmware keeps for it), and call a fixed list with arguments that make sense. Anything else throws `Fenced` before a message
 *  is made. `Memory` asks it for every message; nothing else in the page makes messages for a unit. */
import { panelWord } from "./keys.js";
import { canName, NAME_LEN, RECEIVING_LEN, SENDING_LEN, type Entry, type Librarian } from "./librarian.js";
import * as at from "./map.js";

export class Fenced extends RangeError {
  constructor(what: string) {
    super(`${what} is not on the page's list: refused, nothing sent`);
    this.name = "Fenced";
  }
}
export interface Span {
  address: number;
  length: number;
}
const hex = (n: number) => `0x${n.toString(16)}`;
const inside = (s: Span, address: number, length: number) => Number.isInteger(address) && Number.isInteger(length) && length > 0 && address >= s.address && address + length <= s.address + s.length;
export const inRam = (address: number, length = 1) => inside({ address: at.RAM.from, length: at.RAM.to - at.RAM.from }, address, length);

const READ: readonly Span[] = [
  { address: at.ADDON, length: 16 },
  { address: at.HEAD, length: at.HEAD_LEN },
  { address: at.SCREEN, length: at.SCREEN_LEN },
  { address: at.DRAWING, length: at.SCREEN_LEN },
  { address: at.LAMPS, length: at.LAMPS_LEN },
  ...Object.values(at.PINS).map((address) => ({ address, length: 2 })),
  { address: at.STATE_PTR, length: 4 },
  { address: at.VOLUME_PTR, length: 4 },
  { address: at.PROJECT, length: at.PROJECT_LEN },
  { address: at.LOADED, length: at.LOADED_LEN },
  { address: at.HELD, length: at.HELD_LEN },
  { address: at.DEFS, length: at.DEFS_LEN },
  { address: at.DEF_NAMES, length: at.DEF_NAMES_EACH * at.DEF_PLACES },
];
/** Pointers that may be followed, and how far. */
const FOLLOW = {
  state: { offset: 0, length: at.STATE_LEN },
  track: { offset: at.TRACK_NUMBER, length: 1 },
  sequence: { offset: 0, length: 1 },
  volume: { offset: 0, length: at.VOLUME_LEN },
} as const;
export type Followed = keyof typeof FOLLOW;

export class Fence {
  private followed = new Map<Followed, Span>();
  private lent: Span | null = null;
  private lib: Librarian | null = null;

  /** The unit said this pointer holds `value`. False (and no way there) unless it points into main memory. */
  follow(which: Followed, value: number): boolean {
    const f = FOLLOW[which];
    const s = { address: value + f.offset, length: f.length };
    const ok = inRam(s.address, s.length);
    if (ok) this.followed.set(which, s);
    else this.followed.delete(which);
    return ok;
  }
  /** Memory the unit's allocator lent us, or null when it was given back or the unit was off. */
  lend(block: Span | null) {
    if (block && (block.address % 4 !== 0 || !inRam(block.address, block.length))) throw new Fenced(`borrowed memory at ${hex(block.address)}`);
    this.lent = block;
  }
  /** The unit's own list of where its SysEx pages are (`librarian` has looked at it). Null: it has none. */
  adopt(l: Librarian | null) {
    this.lib = l;
  }
  get librarian(): Librarian | null {
    return this.lib;
  }
  private get pages(): Span[] {
    const l = this.lib;
    return l ? [...at.WAITING.map((address) => ({ address, length: 1 })), { address: at.DIN_PORT, length: 8 }, { address: l.sending, length: SENDING_LEN }, { address: l.name, length: NAME_LEN }, ...(l.receiving === null ? [] : [{ address: l.receiving, length: RECEIVING_LEN }])] : [];
  }
  get heap(): Span | null {
    return this.lent;
  }
  /** A new or restarted unit: every pointer has to be asked for again, and nothing is borrowed. */
  forget() {
    this.followed.clear();
    this.lent = null;
    this.lib = null;
  }

  read(address: number, length: number) {
    if ([...READ, ...this.pages, ...this.followed.values(), ...(this.lent ? [this.lent] : [])].some((s) => inside(s, address, length))) return;
    throw new Fenced(`reading ${hex(address)} (+${length})`);
  }
  /** `helper`: the one write of our own helper into the start of the block. Nothing else goes there. */
  write(address: number, length: number, helper = false) {
    const h = this.lent;
    if (h && inside(helper ? { address: h.address, length: at.HELPER_GUARDED.length } : { address: h.address + at.HEAP.file, length: h.length - at.HEAP.file }, address, length)) return;
    throw new Fenced(`writing ${hex(address)} (+${length})`);
  }
  /** Where a file's name goes, before SEND. Only a name, only there. */
  name(name: string): number {
    if (!this.lib || !canName(name)) throw new Fenced(`the file name ${name.slice(0, 20)}`);
    return this.lib.name;
  }
  /** The address of one of the SysEx pages' entries. Over USB nothing is sent: those bytes would come back to this page. */
  enter(which: Entry, a0: number): number {
    const target = this.lib && Object.hasOwn(this.lib.entries, which) ? this.lib.entries[which] : undefined;
    if (target === undefined || !(which === "send" || which === "listen" ? a0 === 1 || a0 === 2 : a0 === 0)) throw new Fenced(`the SysEx page's ${which} with ${a0}`);
    return target;
  }
  /** The calls that need no borrowed memory. MALLOC, FREE and the helper are `Memory`'s own. */
  call(target: number, a0: number, a1: number) {
    const ok = target === at.PANEL ? !!panelWord(a0, a1)
      : target === at.TOUCH ? isTouchWord(a0) && a1 === 0
      : (target === at.HW_VERSION || target === at.HEAP_LEFT) && a0 === 0 && a1 === 0;
    if (!ok) throw new Fenced(`calling ${hex(target)} with ${hex(a0)}, ${hex(a1)}`);
  }
  /** A card routine, run by the helper. An argument is a small number or an address in the borrowed block. */
  fat(name: at.CardCall, args: readonly number[]) {
    const h = this.lent;
    if (h && Object.hasOwn(at.OWN, name) && !args.length) return;
    if (!h || !Object.hasOwn(at.FAT, name) || args.length > 4) throw new Fenced(`the card routine ${name}`);
    if (name === "sector") {
      const [drive, buffer = 0, sector = -1, count] = args;
      if (drive === 0 && count === 1 && Number.isInteger(sector) && sector >= 0 && sector < at.PAST && inside({ address: h.address + at.HEAP.data, length: h.length - at.HEAP.data }, buffer, at.SECTOR)) return;
      throw new Fenced(`sector ${sector} of the card`);
    }
    for (const a of args) if (!(Number.isInteger(a) && a >= 0 && (a < 0x10000 || inside({ address: h.address + at.HEAP.file, length: h.length - at.HEAP.file }, a, 1)))) throw new Fenced(`${name} with ${a}`);
    if ((name === "read" || name === "write") && !((args[2] ?? 0) >= 1 && (args[2] ?? 0) <= at.SECTOR && inside({ address: h.address + at.HEAP.data, length: h.length - at.HEAP.data }, args[1] ?? 0, args[2] ?? 0)))
      throw new Fenced(`${name} of ${args[2]} bytes`);
  }
}

// ---- the touchpad's words (emulator only: nothing was tried on a unit) ----
const seven = (n: number, least = 0) => {
  if (!Number.isInteger(n) || n < least || n > 127) throw new RangeError(`${n}: ${least} to 127`);
  return n;
};
export const slideX = (x: number) => 0x00f5bb00 + seven(x);
export const slideY = (y: number) => 0x01f5bb00 + seven(y);
export const padOn = (note: number, velocity: number) => seven(velocity, 1) * 0x1000000 + 0xf51800 + seven(note);
export const padOff = (note: number) => 0x00f51900 + seven(note);
export function isTouchWord(w: number) {
  if (!Number.isInteger(w) || w < 0 || w > 0xffffffff || (w & 0x80) !== 0) return false;
  const rest = Math.floor(w / 0x100), top = Math.floor(w / 0x1000000);
  return rest === 0x00f5bb || rest === 0x01f5bb || rest === 0x00f519 || (rest % 0x10000 === 0xf518 && top >= 1 && top <= 127);
}
