/** What this page may do to a unit's memory: read a fixed list, follow four known pointers, write only into memory the unit's
 *  own allocator lent us, and call a fixed list with arguments that make sense. Anything else throws `Fenced` before a message
 *  is made. `Memory` asks it for every message; nothing else in the page makes messages for a unit. */
import { panelWord } from "./keys.js";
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
  get heap(): Span | null {
    return this.lent;
  }
  /** A new or restarted unit: every pointer has to be asked for again, and nothing is borrowed. */
  forget() {
    this.followed.clear();
    this.lent = null;
  }

  read(address: number, length: number) {
    if ([...READ, ...this.followed.values(), ...(this.lent ? [this.lent] : [])].some((s) => inside(s, address, length))) return;
    throw new Fenced(`reading ${hex(address)} (+${length})`);
  }
  /** `helper`: the one write of our own helper into the start of the block. */
  write(address: number, length: number, helper = false) {
    const h = this.lent;
    if (h && inside(helper ? { address: h.address, length: at.HELPER.length } : { address: h.address + at.HEAP.block, length: h.length - at.HEAP.block }, address, length)) return;
    throw new Fenced(`writing ${hex(address)} (+${length})`);
  }
  /** The calls that need no borrowed memory. MALLOC, FREE and the helper are `Memory`'s own. */
  call(target: number, a0: number, a1: number) {
    const ok = target === at.PANEL ? !!panelWord(a0, a1)
      : target === at.TOUCH ? isTouchWord(a0) && a1 === 0
      : (target === at.HW_VERSION || target === at.HEAP_LEFT) && a0 === 0 && a1 === 0;
    if (!ok) throw new Fenced(`calling ${hex(target)} with ${hex(a0)}, ${hex(a1)}`);
  }
  /** A card routine, run by the helper. An argument is a small number or an address in the borrowed block. */
  fat(name: at.FatCall, args: readonly number[]) {
    const h = this.lent;
    if (!h || !Object.hasOwn(at.FAT, name) || args.length > 4) throw new Fenced(`the card routine ${name}`);
    if (name === "sector") {
      const [drive, buffer = 0, sector = -1, count] = args;
      if (drive === 0 && count === 1 && Number.isInteger(sector) && sector >= 0 && sector < at.PAST && inside({ address: h.address + at.HEAP.data, length: h.length - at.HEAP.data }, buffer, at.SECTOR)) return;
      throw new Fenced(`sector ${sector} of the card`);
    }
    for (const a of args) if (!(Number.isInteger(a) && a >= 0 && (a < 0x10000 || inside({ address: h.address + at.HEAP.block, length: h.length - at.HEAP.block }, a, 1)))) throw new Fenced(`${name} with ${a}`);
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
