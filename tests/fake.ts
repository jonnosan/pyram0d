/** The least that answers like our firmware: memory, an allocator, the helper's two entries. For tests of what sits on memory.ts until (and
 *  beside) the demo unit; `fat` stands in for the card's routines. No delays but `after`. */
import type { Port } from "../kit/src/core/port.js";
import { Session } from "../kit/src/core/session.js";
import { ADDON, ADDON_SIG, FAT, FREE, HEAP_LEFT, HELPER, HELPER_CRC, HELPER_GUARDED, HW_VERSION, MALLOC, OWN, PANEL, STATE_PTR, TOUCH, VERSION_AT, type CardCall } from "../src/map.js";
import { PING, UnitMemory } from "../src/memory.js";
import { crc32, decode, encode, u32le } from "../src/protocol.js";

export const LENT = 0x20010000, STATE_AT = 0x2000026c;
export class FakeUnit implements Port {
  name = "fake unit";
  readonly mem = new Map<number, number>();
  /** every message sent to it, decoded */
  readonly heard: NonNullable<ReturnType<typeof decode>>[] = [];
  calls: [number, number, number][] = [];
  /** answers to drop: called with the message's number (from 1) */
  drop: (m: NonNullable<ReturnType<typeof decode>>, n: number) => boolean = () => false;
  /** an answer's delay, ms */
  after: (m: NonNullable<ReturnType<typeof decode>>, n: number) => number = () => 0;
  /** a poke arrives damaged */
  spoil = 0;
  heapLeft = 160_000;
  lent = false;
  fat: (routine: CardCall, args: number[], unit: FakeUnit) => number = () => 0;
  private ears = new Set<(m: Uint8Array) => void>();

  constructor(version = "4.03-M4") {
    this.set(ADDON, ADDON_SIG);
    this.set(VERSION_AT, new TextEncoder().encode(`${version}\0`));
    this.set(STATE_PTR, [0x6c, 0x02, 0x00, 0x20]);
  }
  private due = 0;
  set(at: number, d: ArrayLike<number>) {
    Array.from(d).forEach((b, i) => this.mem.set(at + i, b));
  }
  get(at: number, n: number) {
    return Uint8Array.from({ length: n }, (_, i) => this.mem.get(at + i) ?? 0);
  }
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  close() {}
  send(raw: Uint8Array) {
    const m = decode(raw);
    if (!m) throw new Error("not a message of ours");
    const n = this.heard.push(m);
    let reply: Uint8Array | null = null;
    if (m.op === "peek") reply = encode({ op: "peekData", data: this.get(m.address, m.length) });
    if (m.op === "poke") {
      const d = m.data.slice();
      if (this.spoil > 0 && this.spoil--) d[d.length - 1] = (d[d.length - 1] ?? 0) ^ 1;
      this.set(m.address, d);
    }
    if (m.op === "call") reply = encode({ op: "callResult", value: this.called(m.target, m.a0, m.a1) });
    if (reply && !this.drop(m, n)) {
      const r = reply, now = performance.now();
      this.due = Math.max(this.due, now + this.after(m, n)); // one queue: a later answer never overtakes a late one
      setTimeout(() => this.ears.forEach((e) => e(r)), this.due - now);
    }
  }
  private called(target: number, a0: number, a1: number): number {
    this.calls.push([target, a0, a1]);
    if (target === HW_VERSION) return 0x84;
    if (target === HEAP_LEFT) return this.heapLeft;
    if (target === MALLOC) return this.lent ? 0 : ((this.lent = true), LENT);
    if (target === FREE) return a0 === LENT ? ((this.lent = false), 0) : 1;
    if (target === PANEL || target === TOUCH) return 0;
    if (![HELPER, HELPER_GUARDED].some((h) => !Buffer.compare(Buffer.from(this.get(LENT, h.length)), Buffer.from(h)))) throw new Error("the helper isn't there: this would have crashed the unit");
    if (target === LENT + HELPER_CRC) return crc32(this.get(a0, a1));
    if (target === LENT) {
      const w = Array.from({ length: 5 }, (_, i) => u32le(this.get(a0 + 4 * i, 4)));
      const name = (Object.entries({ ...FAT, ...OWN }) as [CardCall, number][]).find(([, a]) => a === w[0])?.[0];
      if (!name) throw new Error("the helper was sent to an unknown routine");
      return this.fat(name, w.slice(1), this);
    }
    throw new Error(`a call to 0x${target.toString(16)}: this would have crashed the unit`);
  }
}
export function rig(version?: string) {
  const unit = new FakeUnit(version);
  const session = new Session(unit, PING, 40);
  const memory = new UnitMemory(session, { call: 40, card: 60, mount: 80, quiet: 5 });
  return { unit, session, memory };
}
