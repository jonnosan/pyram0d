/** The unit's memory over the kit's Session: the only code of this page that makes messages for a real unit's add-on. Every function takes
 *  the job's own `x` (`Exchange`), so it runs inside `session.run` or `session.job` and nothing can get between its parts.
 *
 *  - A lost answer to a PEEK is asked for again, once, after a ping, so that the late answer can't pass for the next one's.
 *  - A stall in a card job (a slow card, a busy network) isn't the end of it: the ping after a missed answer waits some seconds. The doubt
 *    stands all the same, so nothing is written or called after it before the memory has been proved ours still (below).
 *  - A CALL whose answer is missed is NEVER sent again: it throws `LostReply`, and it may or may not have run. (But for a CRC, which only reads.) The next call
 *    is held back until a question that changes nothing has shown that no old answer is still on its way (`settle`).
 *  - Borrowed memory, one rule. From the moment MALLOC is asked, any missed answer and any pause (`PAUSE`) is a doubt: the unit may have been
 *    switched off and on with the port open all the while, and the place may belong to something else now. In doubt nothing goes out but pings
 *    and reads, until the memory has been proved still ours: our helper read back whole where we put it, with no pause since. If it isn't
 *    there, everything lent is forgotten (`Restarted`). Every piece of a write and every call asks this first (`doubt`). While the
 *    helper isn't in yet there is nothing to prove it by: `borrow` gives up then, frees nothing on a guess, and forgets the block (`stranded`),
 *    since a block that can't be proved would hold up every key and card job after it.
 *  - A POKE has no answer: each one is followed by a read of its first bytes, which also keeps the pace. */
import { NoAnswer, type Exchange, type Session } from "../kit/src/core/session.js";
import { sleep } from "../kit/src/core/timer.js";
import { LostReply, NotWhole, Restarted, type Borrowed, type Memory, type MemoryTimes } from "./contracts.js";
import { Fence, inRam, type Followed } from "./fence.js";
import { librarian, type Entry, type Librarian } from "./librarian.js";
import { ADDON, ADDON_SIG, DIN_ASKED, DIN_PORT, FAT, FREE, HEAP, HEAP_LEFT, HEAP_SIZE, HEAP_SPARE, HELPER, HELPER_CRC, HELPER_GUARDED, HELPER_RUN, HEAD, HEAD_LEN, HW_VERSION, BLOCK_OURS, MALLOC, OWN, WAITING, type CardCall } from "./map.js";
import { crc32, decode, encode, PEEK_MAX, POKE_MAX, u32le } from "./protocol.js";

const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);
const data = (length: number) => (m: Uint8Array) => {
  const r = decode(m);
  return r?.op === "peekData" && r.data.length === length ? r.data : undefined;
};
/** For `new Session(port, PING)`: is our add-on there? */
export const PING = {
  message: encode({ op: "peek", address: ADDON, length: ADDON_SIG.length }),
  match: (m: Uint8Array) => {
    const d = data(ADDON_SIG.length)(m);
    return d && same(d, ADDON_SIG) ? true : undefined;
  },
};
export const TIMES: MemoryTimes = { call: 1000, card: 10_000, mount: 60_000, quiet: 300 };

/** Nothing heard for longer than this (a computer that slept, a wait for the owner): look first whether it is still the same unit running. */
const PAUSE = 2000;
/** One helper does these in one call, `begin` or `end`, and must not be asked for them; the other knows only these. */
const STEPS: readonly CardCall[] = ["unmount", "off", "init", "check", "mount"];

export class UnitMemory implements Memory {
  private readonly fence = new Fence();
  private readonly times: MemoryTimes;
  /** an answer was missed, or there was a pause: an old answer may still come, or the unit may have been restarted */
  private unsure = false;
  /** the clock that goes on while the computer sleeps */
  private heardAt = 0;
  /** pauses seen so far: a proof with one inside proves nothing */
  private pauses = 0;
  /** MALLOC is asked: from here on there may be memory of ours on the unit */
  private lending = false;
  /** our helper is whole in the borrowed memory */
  private helperIn = false;
  /** the one that is, or goes, there */
  private helper = HELPER;
  restarted = false;
  stranded = false;
  private version: number | null = null;

  constructor(private readonly session: Session, times: Partial<MemoryTimes> = {}) {
    this.times = { ...TIMES, ...times };
  }
  get heap() {
    return this.fence.heap;
  }
  forget() {
    this.fence.forget();
    this.helperIn = false;
    this.version = null;
  }
  follow(which: Followed, value: number) {
    return this.fence.follow(which, value);
  }

  // ---- reading ----
  async peek(x: Exchange, address: number, length: number): Promise<Uint8Array> {
    this.fence.read(address, length);
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i += PEEK_MAX) out.set(await this.piece(x, address + i, Math.min(PEEK_MAX, length - i)), i);
    return out;
  }
  private async piece(x: Exchange, address: number, length: number) {
    const m = encode({ op: "peek", address, length });
    try {
      return this.heard(await x(m, data(length), undefined, true));
    } catch (e) {
      if (!(e instanceof NoAnswer)) throw e;
      if (this.owns) this.unsure = true;
    }
    try {
      await x(PING.message, PING.match, this.helperIn ? this.patience : undefined); // answers come in order: whatever was late is past now
      return this.heard(await x(m, data(length)));
    } catch (e) {
      this.unsure = true;
      throw e;
    }
  }
  /** One ping waits so long, and isn't sent twice: a late answer of the first could pass for that of a PEEK of 4 bytes. */
  private get patience() {
    return 3 * this.times.call;
  }
  private heard<T>(v: T): T {
    this.doubt(); // a read may be the first thing after a long pause: it must not hide it
    this.heardAt = Date.now();
    return v;
  }

  // ---- the unit's own SysEx pages ----
  get pages() {
    return this.fence.librarian;
  }
  async librarian(x: Exchange): Promise<Librarian | null> {
    const l = librarian(await this.peek(x, HEAD, HEAD_LEN));
    this.fence.adopt(l);
    return l;
  }
  /** Does it hear this page at MIDI IN, and so answer on MIDI A? Asked for two places in turn, its MIDI IN remembers just those two only if that
   *  is where the questions came in: what is left there from another time can't be both. */
  async onDin(x: Exchange): Promise<boolean> {
    if (!this.pages) return false;
    const first = u32le(await this.peek(x, DIN_PORT, 8), 4);
    return u32le(await this.peek(x, DIN_ASKED, 4)) === DIN_ASKED && first === DIN_PORT;
  }
  async enter(x: Exchange, which: Entry, a0 = 0): Promise<number> {
    const target = this.fence.enter(which, a0);
    await this.calm(x);
    return this.ask(x, target, a0, 0, this.times.call, (v) => v);
  }
  async calm(x: Exchange): Promise<void> {
    if (this.owns) throw new Error("not while memory is borrowed");
    if (!this.unsure) return;
    // An old answer may still be on its way. While the unit listens at USB only questions may be asked, and none of `settle`'s. A call may still
    // wait for the unit to be done with its card; once it has begun, its answer is there within the pause, and before the second question's.
    if (this.pages)
      for (const end = performance.now() + this.times.card; ; await sleep(this.times.quiet / 4)) {
        let waits = 0;
        for (const a of WAITING) waits += (await this.peek(x, a, 1))[0] ?? 0;
        if (!waits) break;
        if (performance.now() > end) throw new NoAnswer();
      }
    await x(PING.message, PING.match, 3 * this.times.call);
    await sleep(this.times.quiet);
    await x(PING.message, PING.match, 3 * this.times.call);
    this.unsure = false;
  }
  async nameFile(x: Exchange, name: string, free: () => Promise<void>): Promise<void> {
    const address = this.fence.name(name), bytes = Uint8Array.from([...name, "\0"], (c) => c.charCodeAt(0));
    for (let tries = 0; tries < 3; tries++) {
      await free(); // to a dump that comes in over USB a POKE is a part of it
      this.session.port.send(encode({ op: "poke", address, data: bytes }));
      if (same(await this.peek(x, address, bytes.length), bytes)) return;
    }
    throw new NotWhole("the file's name did not arrive whole");
  }

  // ---- calling ----
  async call(x: Exchange, target: number, a0 = 0, a1 = 0, ms = this.times.call): Promise<number> {
    this.fence.call(target, a0, a1);
    const v = await this.once(x, target, a0, a1, ms);
    if (target === HW_VERSION) this.version = v;
    return v;
  }
  private async once(x: Exchange, target: number, a0: number, a1: number, ms: number) {
    while (this.doubt()) await this.settle(x);
    return this.ask(x, target, a0, a1, ms, (v) => v);
  }
  /** One call now, whatever was missed and whatever still waits, and nobody waits for its answer: for a key let go as the page closes. */
  atOnce(target: number, a0 = 0, a1 = 0): void {
    this.fence.call(target, a0, a1);
    this.session.port.send(encode({ op: "call", target, a0, a1 }));
  }
  private get owns() {
    return this.lending || this.fence.heap !== null;
  }
  /** Asked before anything that isn't a read (then `settle`), and at every answer. */
  private doubt() {
    if (this.owns && Math.abs(Date.now() - this.heardAt) > PAUSE) {
      this.unsure = true;
      this.pauses++;
      this.heardAt = Date.now(); // this pause is counted
    }
    return this.unsure;
  }
  private async ask(x: Exchange, target: number, a0: number, a1: number, ms: number, good: (v: number) => number | undefined): Promise<number> {
    try {
      return this.heard(await x(encode({ op: "call", target, a0, a1 }), (m) => {
        const r = decode(m);
        return r?.op === "callResult" ? good(r.value) : undefined;
      }, ms));
    } catch (e) {
      if (!(e instanceof NoAnswer)) throw e;
      this.unsure = true;
      throw new LostReply(target);
    }
  }
  async settle(x: Exchange): Promise<void> {
    const h = this.fence.heap;
    if (h) {
      if (!this.helperIn) throw new LostReply(MALLOC); // nothing of ours is there to know it by
      for (let n = 1; n <= 20; n++) {
        try {
          // it may be busy with a slow card, or off: a ping, and nothing but a ping, until it answers
          this.heard(await x(PING.message, PING.match, 3 * this.times.call));
          const pauses = this.pauses;
          if (!(await this.helperThere(x, h.address))) {
            this.forget();
            this.restarted = true;
            throw new Restarted();
          }
          this.doubt();
          if (this.pauses !== pauses) continue; // it may have been restarted since: the proof begins anew
          // each question has its own answer, so an old one can't pass
          const want = crc32(this.helper.subarray(0, n));
          await this.ask(x, h.address + HELPER_CRC, h.address, n, 3 * this.times.call, (v) => (v === want ? v : undefined));
          if (this.pauses !== pauses) continue;
          this.unsure = false;
          return;
        } catch (e) {
          if (e instanceof Restarted || !(e instanceof LostReply || e instanceof NoAnswer) || this.gone) throw e;
        }
      }
      throw new LostReply(HELPER_CRC);
    }
    if (this.pages && !this.owns) return this.calm(x); // it may be catching a dump over USB, and a call would go into it
    await x(PING.message, PING.match, 3 * this.times.call);
    await sleep(this.times.quiet);
    await this.ask(x, HW_VERSION, 0, 0, 3 * this.times.call, (v) => (this.version === null || v === this.version ? v : undefined));
    await sleep(this.times.quiet); // should that have been the answer of an earlier such question, its own comes now
    this.unsure = false;
  }
  /** Read twice before it is said not to be there. */
  private async helperThere(x: Exchange, address: number) {
    for (let i = 0; i < 2; i++) if (same(await this.peek(x, address, this.helper.length), this.helper)) return true;
    return false;
  }
  private get gone() {
    const p = this.session.status.phase;
    return p === "closed" || p === "unplugged";
  }

  // ---- memory lent by the unit ----
  async borrow(x: Exchange, guarded = false): Promise<Borrowed> {
    const length = HEAP_SIZE;
    if (this.fence.heap) throw new Error("memory is borrowed already");
    this.restarted = this.stranded = false;
    this.helper = guarded ? HELPER_GUARDED : HELPER;
    if ((await this.once(x, HEAP_LEFT, 0, 0, this.times.call)) < length + HEAP_SPARE) throw new NotWhole("not enough free memory on the unit");
    while (this.doubt()) await this.settle(x);
    this.lending = true;
    this.heardAt = Date.now();
    try {
      const address = await this.once(x, MALLOC, length, 0, this.times.call);
      if (address % 4 || !inRam(address, length)) throw new NotWhole("the unit has no memory to lend");
      this.fence.lend({ address, length });
      this.helperIn = false;
      this.fence.write(address, this.helper.length, true);
      for (let tries = 0; !this.helperIn; tries++) {
        if (tries === 3) throw new NotWhole("the helper did not arrive whole");
        // Written only while there has been no doubt since MALLOC, or none that `write` hasn't cleared up. So wherever it is found whole later, it is the memory we were lent.
        await this.write(x, address, this.helper);
        this.helperIn = same(await this.peek(x, address, this.helper.length), this.helper); // all of it read back before it is run
      }
      return { address, length };
    } catch (e) {
      let back = !(e instanceof LostReply && e.target === MALLOC);
      await this.giveBack(x).catch(() => (back = false)); // not given back on a guess: in doubt this throws before anything is sent
      this.stranded = !back && !this.restarted;
      this.fence.lend(null);
      throw e;
    } finally {
      this.lending = false;
    }
  }
  async giveBack(x: Exchange): Promise<void> {
    const h = this.fence.heap;
    if (!h) return;
    while (this.doubt()) await this.settle(x);
    this.fence.lend(null); // before it is sent: whatever comes back, it is not ours any more
    this.helperIn = this.lending = false;
    await this.once(x, FREE, h.address, 0, this.times.call);
  }
  async poke(x: Exchange, address: number, bytes: Uint8Array): Promise<void> {
    if (!bytes.length) return;
    this.fence.write(address, bytes.length);
    if (!this.helperIn) throw new Error("no helper on the unit");
    const want = crc32(bytes);
    for (let tries = 0; tries < 3; tries++) {
      await this.write(x, address, bytes);
      if ((await this.crc(x, address, bytes.length)) === want) return;
    }
    throw new NotWhole("data did not arrive whole");
  }
  /** No fence here: `borrow` and `poke` have asked it. */
  private async write(x: Exchange, address: number, bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i += POKE_MAX) {
      while (this.doubt()) { // before every piece: a pause may have fallen since the last
        const pauses = this.pauses;
        // Our helper half-way in: if what went before is still there, this is the memory we were lent, as when it is whole. The doubt stands until then.
        if (!this.helperIn && i && same(await this.peek(x, address, i), bytes.subarray(0, i)) && (this.doubt(), this.pauses === pauses)) break;
        await this.settle(x);
      }
      this.session.port.send(encode({ op: "poke", address: address + i, data: bytes.subarray(i, i + POKE_MAX) }));
      await this.piece(x, address + i, Math.min(4, bytes.length - i)); // the pace: the next goes when this one has been taken
    }
  }
  async crc(x: Exchange, address: number, length: number): Promise<number> {
    const h = this.fence.heap;
    if (!h || !this.helperIn) throw new Error("no helper on the unit");
    this.fence.read(address, length);
    const target = h.address + HELPER_CRC;
    try {
      return await this.once(x, target, address, length, this.times.call);
    } catch (e) {
      if (!(e instanceof LostReply) || e.target !== target || this.gone) throw e;
      try {
        await x(PING.message, PING.match, this.patience);
      } catch {
        throw e;
      }
    }
    return this.once(x, target, address, length, this.times.call); // there is doubt now, so it is settled first
  }
  async fetch(x: Exchange, address: number, length: number): Promise<Uint8Array> {
    const want = await this.crc(x, address, length);
    for (let tries = 0; tries < 3; tries++) {
      const d = await this.peek(x, address, length);
      if (crc32(d) === want) return d;
      while (this.doubt()) await this.settle(x); // restarted meanwhile: then it says so, and it isn't the lead
    }
    throw new NotWhole("data did not come back whole");
  }
  async run(x: Exchange, routine: CardCall, args: readonly number[] = []): Promise<number> {
    this.fence.fat(routine, args);
    const h = this.fence.heap;
    if (!h || !this.helperIn) throw new Error("no helper on the unit");
    const own = routine === "begin" || routine === "end";
    if (this.helper === HELPER_GUARDED ? STEPS.includes(routine) : own) throw new Error(`${routine}: not with this helper`); // the other would call address 0
    const block = new Uint8Array(BLOCK_OURS); // the word after it is the helper's own
    const v = new DataView(block.buffer);
    [own ? OWN[routine] : FAT[routine], args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0, h.address + HEAP.stackTop, 0xffffffff].forEach((n, i) => v.setUint32(4 * i, n, true));
    await this.poke(x, h.address + HEAP.block, block);
    return this.once(x, h.address + HELPER_RUN, h.address + HEAP.block, 0, routine === "mount" || routine === "begin" ? this.times.mount : this.times.card);
  }

  /** The pointer at `address`, followed. */
  async pointer(x: Exchange, which: Followed, address: number): Promise<number | null> {
    const v = u32le(await this.peek(x, address, 4));
    return this.follow(which, v) ? v : null;
  }
}
