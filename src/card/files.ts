/** Files on the card of a real or a demo Pyramid, through `Memory`: our own Python tool in the browser. The card routines are the
 *  firmware's own (FatFs), run by our helper in memory the unit lent. One `Files` lives inside one job (service.ts).
 *
 *  - Files are only ever made new. Nothing is opened for writing that is there already.
 *  - What is taken away is: a file or folder this very job made; or one the caller has a copy of, compared on the card first.
 *  - A routine's answer that got lost isn't asked for by running it again: the helper keeps its result in the block, and that is read.
 *  - Once the unit is known to be gone (`gone`), or to have been switched off and on, nothing more is sent; the error says what may be left.
 *  - Firmware that loses its way past 4 GB (before M4) opens nothing that lies there, and takes no room on the card before `ready` has seen that
 *    what it takes will lie before that place (place.ts). Nobody is asked: the card's own records say it.
 *  - During a routine the unit does nothing else, not even its MIDI clock (as in its own SAVE): no card work while clock goes out (`idle`).
 *  - From M5 on the helper calls nothing while the unit is at the card itself, also while it is still mounting it for SAVE/LOAD; from then on this
 *    job has no card any more (`taken`): it ends, and what it had begun is named. The whole start is one call and the whole end is one, so that
 *    nothing can come in between. M3 and M4 have no such guard. */
import { NoAnswer, type Exchange } from "../../kit/src/core/session.js";
import { sleep } from "../../kit/src/core/timer.js";
import { CardError, LostReply, MOST_ON_CARD, NotWhole, Restarted, type CardEntry, type CardFault, type CardJob, type CardPath, type Features, type Memory, type OpenCard, type Project } from "../contracts.js";
import { BLOCK_LEN, CHUNK, DIR_FIRST, FILE_FIRST, FILE_NOW, FILE_SIZE, HEAP, HELPER_RUN, PROJECT_SCREEN, REFUSED, SECTOR, STATE, STATE_PTR, VOLUME_PTR, type CardCall } from "../map.js";
import { crc32, u32le } from "../protocol.js";
import { Place } from "./place.js";
import { alike, checked, CORE, CORE_NEW, FOLDER, parts, projectPath, reachable, split } from "./names.js";

/** What FatFs answers with. */
const FR: Readonly<Record<number, readonly [CardFault, string]>> = {
  1: ["disk", "the card reports an error"], 2: ["disk", "the card's file system is damaged"], 3: ["no-card", "the card isn't ready"], 4: ["missing", "it isn't on the card"], 5: ["missing", "its folder isn't on the card"],
  6: ["bad-name", "the card doesn't take this name"], 7: ["full", "the card refuses: it is full, or the file is protected"], 8: ["exists", "the name is taken on the card"], 9: ["disk", "the file was closed by something else"],
  10: ["disk", "the card is write-protected"], 12: ["no-card", "the card was taken out"], 13: ["no-card", "the card has no FAT file system"],
};
const READ = 0x01, NEW = 0x02 | 0x04; // FatFs: write, create new, fail if it is there
const LABEL = 0x08;
const NOT_RUN = 0xffffffff;
const RESULT = HEAP.block + 24;
/** more entries than this in one folder: the file system goes round in a circle */
const MOST = 5000;
/** The unit is at the card itself: asked again so often, so many ms apart. A SAVE on a Pyramid that follows a clock which has stopped takes 7 s. */
const AGAIN = 200, WAIT = 50;
const TAKEN = "SAVE/LOAD was opened on the Pyramid in the middle of this, and with it the card is the Pyramid's own again. Press LIVE on the Pyramid to close SAVE/LOAD, then start this again";
/** `begin` that says 1 to 3 (no card, or its first reads failed, as some did on the unit) is asked again: so many tries in all, so many ms apart. The
 *  unit's own SAVE/LOAD page tries 4 times too. */
const MOUNTS = 4, MOUNT_WAIT = 100;
/** Errors after which it is sure that the routine was never called. */
const notCalled = (e: unknown) => e instanceof CardError && (e.fault === "busy" || e.fault === "stopped" || e.fault === "playing" || e.fault === "project-screen");
/** in a long folder: how many entries go by between two looks at the transport */
const LOOK = 4;
/** the routines that may take room on the card, and `open` for a new file: a longer folder takes some too */
const TAKES: readonly CardCall[] = ["write", "mkdir", "rename"];
/** Clusters that `room` wants free beyond what a file takes: what follows in the same job must not find that they are gone (the installer's renames). */
const SPARE = 16;
/** The ways out, for an owner: the cause is where things lie, so a card laid out anew is the cure, if new files still find room before that place. */
const layOut = (rest: string) => `Copy everything on the card to a computer, format the card there (FAT32), and copy back less than 3 GB, PyraOs.bin first: with more than that on it, a new file would lie too far up again. ${rest}Or take a card of 4 GB or less`;
export const LAY_OUT_ANEW = layOut("The rest can follow once 4.03-M6 is on the Pyramid. ");
/** ... when Squarp's firmware is to go back on: the rest stays off. */
export const LAY_OUT_STOCK = layOut("");

export interface Entry extends CardEntry {
  /** the 8.3 name, for a file whose own name has letters we can't send */ short: string;
}
interface Spot {
  folder: CardPath | "/";
  name: string;
}
const at = (folder: string, name: string): CardPath => `/${folder === "/" ? "" : `${folder.slice(1)}/`}${name}`;
const has = <E extends CardEntry>(all: readonly E[], name: string) => all.find((e) => alike(e.name, name));
const shown = (p: string) => p.slice(1);

/** An error of the layers below, in the contract's words. Anything else (a mistake in our code, a refusal) stays as it is. */
export function cardError(e: unknown): unknown {
  if (e instanceof Restarted) return new CardError("lost", "The Pyramid was switched off and on in the middle of this");
  // the last: the browser, for a port that went in this very moment
  if (e instanceof LostReply || e instanceof NoAnswer || (e instanceof DOMException && e.name === "InvalidStateError")) return new CardError("lost", "The Pyramid stopped answering");
  if (e instanceof NotWhole) return /memory/.test(e.message) ? new CardError("no-memory", "The Pyramid has not enough free memory just now. Load a smaller project, or switch it off and on") : new CardError("not-whole", "Data did not arrive whole, three times: try another USB lead or port");
  return e;
}
function also(e: unknown, left: readonly string[], text: string): unknown {
  const c = cardError(e);
  return c instanceof CardError ? new CardError(c.fault, `${c.message.replace(/\.$/, "")}. ${text}`, [...new Set([...c.left, ...left])]) : e;
}

/** More on the card than Squarp's firmware can stand, before it goes back on. */
export function tooMuch(bytes: number): CardError | null {
  if (bytes <= MOST_ON_CARD) return null;
  return new CardError("large-card", `There are ${(bytes / 1e9).toFixed(1)} GB on the card. Past 4 GB Squarp's firmware reads and writes in the wrong place, at the start of the card, so the page stops at ${MOST_ON_CARD / 1e9} GB. Nothing was changed. Copy what you need to a card with less on it`);
}
/** Is the unit stopped, off its project screen, and sends no clock? Reads only. `state` is where its state is. */
export async function idle(m: Memory, x: Exchange, state: number) {
  if ((await m.peek(x, state + STATE.playing, 1))[0]) throw new CardError("playing", "The Pyramid is playing: stop it first");
  if ((await m.peek(x, state + STATE.screen, 1))[0] === PROJECT_SCREEN) throw new CardError("project-screen", "SAVE/LOAD is open on the Pyramid: press LIVE on it to close it first");
  if (!(await m.peek(x, state + STATE.syncStop, 1))[0]) return;
  // each card routine holds the unit's clock timer up, on every version; and clock over USB cuts off answers on their way (emulator)
  if ((await m.peek(x, state + STATE.clockOut, 3)).some(Boolean))
    throw new CardError("playing", "The Pyramid sends MIDI clock although it is stopped, and gear that follows it would fall out of time during card work. On the Pyramid open SETTINGS, MIDI OUT and set SYNC STOP to MUTE CLOCK. You can set it back afterwards");
}
export async function stateOf(m: Memory, x: Exchange) {
  const s = await m.pointer(x, "state", STATE_PTR);
  if (s === null) throw new CardError("lost", "The Pyramid doesn't say whether it is playing: switch it off and on");
  return s;
}

/** what of the firmware's features matters here */
type Can = Pick<Features, "safeCard" | "guarded">;
export class Files implements OpenCard {
  /** it has stopped answering for good */
  private dead = false;
  /** the unit has mounted the card for itself: nothing of this job's can be done with it any more */
  private taken = false;
  private closed = false;
  private using = false;
  /** in the few steps that must not be left half-way, and while cleaning up: neither a stop nor PLAY counts */
  private steady = 0;
  private now = { doing: "", done: 0, total: null as number | null };
  /** the place of what is being written was looked at (`ready`); without that nothing that takes room is called */
  private seen = false;
  private where: Place | null = null;
  /** the whole card lies in the first 4 GB; null: not looked at yet */
  private small: boolean | null = null;

  /** this firmware reads and writes right past 4 GB */
  private readonly safe: boolean;
  private constructor(private readonly m: Memory, private readonly x: Exchange, private readonly base: number, private readonly state: number, private readonly o: CardJob, private readonly notes: string[], private readonly can: Can) {
    this.safe = can.safeCard;
  }
  /** The unit is off, or was: send nothing more. */
  get gone() {
    return this.dead || this.m.restarted;
  }

  /** Memory, helper, a fresh mount as the unit itself does it (the card may have been out since). If it fails, all of it is given back. */
  static async open(m: Memory, x: Exchange, state: number, o: CardJob, notes: string[], can: Can): Promise<Files> {
    let base: number;
    try {
      base = (await m.borrow(x, can.guarded)).address;
    } catch (e) {
      if (m.stranded) notes.push(LENT);
      throw e;
    }
    const f = new Files(m, x, base, state, o, notes, can);
    try {
      await f.put0(HEAP.file, HEAP.info - HEAP.file); // FatFs trusts a pointer in these
      await f.put0(HEAP.block, BLOCK_LEN); // the last word is the helper's from here on
      if (await f.mount()) throw new CardError("no-card", "There is no card in the Pyramid, or it can't be read");
      return f;
    } catch (e) {
      await f.end();
      throw e;
    }
  }
  /** Not 0: no card, or it can't be read. `begin` starts with the unmount, so it can be asked again; but only when it has said that it failed. */
  private async mount(): Promise<number> {
    if (this.can.guarded)
      for (let n = 1; ; n++) {
        const r = await this.fat("begin");
        if (r < 1 || r > 3 || n === MOUNTS) return r;
        await sleep(MOUNT_WAIT);
        await this.step(); // Stop, PLAY, SAVE/LOAD or a clock meanwhile
      }
    await this.fat("unmount", 0);
    await this.fat("off");
    await this.fat("init");
    return (await this.fat("check", 0)) || this.fat("mount", 0);
  }
  /** Unmount and give the memory back. Never throws; what it can't do is noted. */
  async end() {
    this.steady++;
    this.closed = true;
    for (let i = 0, off = false; !off && i < 3 && !this.gone && !this.taken; i++) {
      try {
        await this.settle();
        if (this.can.guarded) await this.fat("end");
        else {
          await this.fat("unmount", 0);
          await this.fat("off");
        }
        off = true;
      } catch (e) {
        if (e instanceof CardError && e.fault === "busy") break; // the unit is at the card itself, and has been for long
        // once more: nothing was sent, or it didn't run; and both do no harm when they have been done
      }
    }
    try {
      if (this.gone) throw new NoAnswer();
      await this.m.giveBack(this.x);
    } catch {
      if (!this.m.restarted) this.notes.push(LENT);
    }
  }

  // ---------------------------------------------------------------- the routines

  private stillOn() {
    if (this.gone) throw cardError(this.m.restarted ? new Restarted() : new NoAnswer());
  }
  /** Has the unit answered everything it was asked? If this fails, it is taken for gone. */
  private async settle() {
    this.stillOn();
    try {
      await this.m.settle(this.x);
    } catch (e) {
      this.dead = true;
      throw e;
    }
  }
  private async fat(routine: CardCall, ...args: number[]): Promise<number> {
    for (let i = 0; ; i++) {
      this.stillOn();
      if (this.taken) throw new CardError("busy", TAKEN);
      const r = await this.once(routine, args);
      if (!this.can.guarded || (r !== REFUSED.page && r !== REFUSED.busy && r !== REFUSED.mount)) return r;
      // nothing was called
      if (r !== REFUSED.busy) this.taken = true;
      else if (i === AGAIN) throw new CardError("busy", "The Pyramid is busy with its card. Wait a moment, then try again");
      else if (!this.steady && this.o.signal?.aborted) throw new CardError("stopped", "Stopped");
      else await sleep(WAIT);
    }
  }
  private async once(routine: CardCall, args: readonly number[]): Promise<number> {
    if (!this.safe && !this.seen && (TAKES.includes(routine) || (routine === "open" && args[2] !== READ))) throw new Error(`${routine}: nobody has looked where on the card this goes`);
    try {
      return await this.m.run(this.x, routine, args);
    } catch (e) {
      if (!(e instanceof LostReply) || e.target !== this.base + HELPER_RUN) throw e;
    }
    // It may have run or not. Once the unit answers again it is over, and the helper has left its result.
    await this.settle();
    const r = u32le(await this.m.fetch(this.x, this.base + RESULT, 4));
    if (r === NOT_RUN) throw new LostReply(this.base + HELPER_RUN);
    return r;
  }
  private ok(what: string, r: number) {
    if (!r) return;
    const [fault, why] = FR[r] ?? ["disk", `the card's file system says ${r}`];
    throw new CardError(fault, `${shown(what) || "The card"}: ${why}`);
  }
  private poke(off: number, d: Uint8Array) {
    return this.m.poke(this.x, this.base + off, d);
  }
  private put0(off: number, length: number) {
    return this.poke(off, new Uint8Array(length));
  }
  private async path(p: string, off: number = HEAP.path, drive = "0:") {
    if (/[^\x20-\x7e]/.test(p) || p.length > HEAP.path2 - HEAP.path - 3) throw new CardError("bad-name", "The card has a name that can't be used from here");
    await this.poke(off, new TextEncoder().encode(`${drive}${p}\0`));
    return this.base + off;
  }
  /** Between two blocks: stopped by the user? Has somebody pressed PLAY? */
  private async step() {
    this.stillOn();
    if (this.steady) return;
    if (this.o.signal?.aborted) throw new CardError("stopped", "Stopped");
    await idle(this.m, this.x, this.state);
  }

  // ---------------------------------------------------------------- where on the card

  private async place(): Promise<Place> {
    try {
      return await this.record();
    } catch (e) {
      if (e instanceof CardError) await this.settle(); // no record: of a unit that was restarted meanwhile it says nothing about the card
      throw e;
    }
  }
  private record() {
    const data = this.base + HEAP.data;
    return Place.read(this.m, this.x, {
      read: async (n) => this.ok("", await this.fat("sector", 0, data, n, 1)),
      crc: (from, n) => this.m.crc(this.x, data + from, n),
      bytes: (from, n) => this.m.fetch(this.x, data + from, n),
      step: () => this.step(),
    });
  }
  private async word(record: number) {
    return u32le(await this.m.fetch(this.x, this.base + record, 4));
  }
  /** The file that was just opened. */
  private async lies(place: Place) {
    return place.file(await this.word(HEAP.file + FILE_FIRST), await this.word(HEAP.file + FILE_SIZE));
  }
  /** What was just opened lies where this firmware can read it, or nothing is read from it. Uses the data's place in borrowed memory. */
  private async reach(p: string, what: "file" | "dir") {
    if (this.safe || this.small) return;
    const place = await this.place();
    if ((this.small = place.small)) return;
    const folder = what === "dir" ? await this.word(HEAP.dir + DIR_FIRST) : 0; // 0: the root
    if (!(await (what === "file" ? this.lies(place) : folder ? place.folder(folder) : place.root())))
      throw new CardError("large-card", `${shown(p) || "The card's list"} lies past the first 4 GB of the card, or can't be followed, and there this firmware reads and writes in the wrong place. ${LAY_OUT_ANEW}`);
  }
  /** Is the card's first folder one that can't grow? */
  private async fixed() {
    const p = await this.m.pointer(this.x, "volume", VOLUME_PTR), type = p === null ? 3 : (await this.m.peek(this.x, p, 1))[0];
    return type !== 3;
  }
  private async names(place: Place, names: readonly string[]) {
    if (!(await place.takes(names))) throw new CardError("full", "The card's first folder is full: on a card with FAT16 it holds only some hundred names. Take some of what lies there off the card, projects for example. Nothing was changed");
  }
  /** Before a change that takes room in `folder`: files of these lengths, and these new names there, in the order they come. In every change's own
   *  steps, so that it can't be passed over: `fat` refuses otherwise. */
  private async ready(folder: string, files: readonly number[], names: readonly string[]) {
    if (folder === "/" && (await this.fixed())) await this.names(await this.place(), names);
    this.seen = this.safe || !!this.small;
    if (this.seen) return;
    // a longer folder goes on from where it ends, so that must be low too: `reach`, in both
    for (const f of new Set(["/", folder])) await this.opendir(f);
    if (this.small) return void (this.seen = true);
    const place = await this.place();
    if (!(await place.room(place.need(files)))) throw new CardError("large-card", `The Pyramid would put this past the first 4 GB of the card, or can't be sure not to, and there its firmware writes in the wrong place, over the start of the card. Nothing was changed. ${LAY_OUT_ANEW}`);
    this.where = place;
    this.seen = true;
  }

  // ---------------------------------------------------------------- progress

  private begin(doing: string, total: number | null) {
    this.now = { doing, done: 0, total };
    this.tell();
  }
  private tick(n: number) {
    this.now.done += n;
    this.tell();
  }
  private tell() {
    if (!this.steady) this.o.progress?.({ ...this.now });
  }

  // ---------------------------------------------------------------- the parts

  private async opendir(folder: string) {
    this.ok(folder, await this.fat("opendir", this.base + HEAP.dir, await this.path(folder)));
    await this.reach(folder === "/" ? "" : folder, "dir");
  }
  async entries(folder: string): Promise<Entry[]> {
    await this.opendir(folder);
    const out: Entry[] = [];
    for (let n = 0; n < MOST; n++) {
      if (n % LOOK === LOOK - 1) await this.step();
      else if (!this.steady && this.o.signal?.aborted) throw new CardError("stopped", "Stopped");
      const ask = new Uint8Array(32), v = new DataView(ask.buffer);
      v.setUint32(24, this.base + HEAP.longName, true);
      v.setUint32(28, 0x100, true);
      await this.poke(HEAP.info, ask);
      this.ok(folder, await this.fat("readdir", this.base + HEAP.dir, this.base + HEAP.info));
      const info = await this.m.fetch(this.x, this.base + HEAP.info, 24);
      const short = text(info.subarray(9, 22));
      if (!short) return out;
      if ((info[8] ?? 0) & LABEL) continue; // the card's own name: this FatFs lists it like a file (seen in the emulator)
      let long = await this.m.fetch(this.x, this.base + HEAP.longName, 32); // most are short: don't fetch the rest for nothing
      if (!long.includes(0)) long = await this.m.fetch(this.x, this.base + HEAP.longName, 0x100);
      const name = text(long) || short;
      const dir = !!((info[8] ?? 0) & 0x10);
      if (name !== "." && name !== "..") out.push({ name, size: dir ? 0 : u32le(info), folder: dir, short });
    }
    throw new CardError("disk", `${shown(folder) || "The card"}: its list has no end. Look at the card in a computer`);
  }
  private async open(p: string, mode: number) {
    this.ok(p, await this.fat("open", this.base + HEAP.file, await this.path(p), mode));
    if (mode === READ) await this.reach(p, "file");
  }
  private async close(p: string) {
    this.ok(p, await this.fat("close", this.base + HEAP.file));
  }
  /** Up to n bytes at DATA, a sector at a time; the number moved. */
  private async io(what: "read" | "write", p: string, n: number) {
    let done = 0;
    while (done < n) {
      const k = Math.min(SECTOR, n - done);
      this.ok(p, await this.fat(what, this.base + HEAP.file, this.base + HEAP.data + done, k, this.base + HEAP.count));
      const moved = u32le(await this.m.fetch(this.x, this.base + HEAP.count, 4));
      if (moved > k) throw new CardError("disk", `${shown(p)}: the card's file system says ${moved} bytes of ${k}`);
      done += moved;
      if (moved < k) break;
    }
    return done;
  }
  private async block(p: string) {
    await this.step();
    await this.put0(HEAP.data, CHUNK); // so that nothing left in the buffer can pass for the card's data
    return this.io("read", p, CHUNK);
  }
  /** The whole file, `size` bytes by the directory. `as`: its name for messages. */
  async read(p: string, size: number, as = p): Promise<Uint8Array> {
    await this.open(p, READ);
    const out = new Uint8Array(size);
    let got = 0;
    for (let n: number; (n = await this.block(p)); this.tick(n)) {
      if (got + n <= size) out.set(await this.m.fetch(this.x, this.base + HEAP.data, n), got);
      got += n;
      if (got > size) break;
    }
    await this.close(p);
    if (got !== size) throw new CardError("disk", `${shown(as)}: ${got} bytes read, but the card's list says ${size}`);
    return out;
  }
  /** Does the card hold exactly this? Each block is compared on the unit, which is much quicker than reading it. */
  private async same(p: string, d: Uint8Array): Promise<boolean> {
    await this.open(p, READ);
    let got = 0, equal = true;
    for (let n: number; equal && (n = await this.block(p)); ) {
      equal = (await this.m.crc(this.x, this.base + HEAP.data, n)) === crc32(d.subarray(got, got + n));
      got += n;
      if (equal) this.tick(n);
    }
    // closed already or not: no matter
    if (equal) await this.close(p);
    else await this.fat("close", this.base + HEAP.file);
    return equal && got === d.length;
  }
  private async check(p: string, d: Uint8Array) {
    if (!(await this.same(p, d))) throw new CardError("not-whole", `${shown(p)}: what is on the card isn't what was sent`);
  }
  /** Makes a new file and reads it back. `made` is told as soon as it is ours. Leaves what it made when it fails. */
  private async write(p: string, d: Uint8Array, made: () => void) {
    await this.step();
    await this.open(p, NEW);
    made();
    for (let i = 0; i < d.length; i += CHUNK) {
      const part = d.subarray(i, i + CHUNK);
      await this.step();
      await this.poke(HEAP.data, part);
      if ((await this.io("write", p, part.length)) !== part.length) throw new CardError("full", `${shown(p)}: the card is full`);
      // as `ready` has worked out; if it should ever be otherwise, not one block more
      if (this.where && !this.where.below(await this.word(HEAP.file + FILE_NOW))) throw new CardError("large-card", `${shown(p)} went past the first 4 GB of the card. Look at the card in a computer before you go on`);
      this.tick(part.length);
    }
    await this.close(p);
    await this.check(p, d);
  }
  /** Takes away what this job made: `files` in `folder` in this order, and the folder itself if `whole`. True when it is all gone. If one can't
   *  be taken away, the ones after it stay: a project's core.pyr is first, so no project is left with some of its tracks. */
  private async undo(folder: string, files: readonly string[], whole: boolean): Promise<boolean> {
    this.steady++;
    try {
      for (let pass = 0; pass < 3 && !this.gone && !this.taken; pass++) {
        try {
          await this.settle();
          // at every pass: a file whose close got lost must not go while the firmware still has it open. On a closed one it does nothing.
          await this.fat("close", this.base + HEAP.file);
          let there = files;
          if (pass) {
            // look before anything is done a second time
            if (whole && !has(await this.entries(split(folder).folder), split(folder).name)) return true;
            const all = await this.entries(folder);
            there = files.filter((f) => has(all, f));
          }
          let bad = 0;
          for (const f of there) if (((bad = await this.fat("unlink", await this.path(at(folder, f)))), bad && bad !== 4)) break;
          if (bad && bad !== 4) continue;
          if (!whole) return true;
          if (!(await this.fat("unlink", await this.path(folder)))) return true;
        } catch {
          // look again, unless the unit is gone
        }
      }
      return false;
    } finally {
      this.steady--;
    }
  }
  /** `write`, and away with it if it fails. `then`: names that the same job needs in this folder afterwards. */
  private async make(p: string, d: Uint8Array, then: readonly string[] = []) {
    const { folder, name } = split(p);
    await this.ready(folder, [d.length], [name, ...then]);
    let mine = false;
    try {
      await this.write(p, d, () => (mine = true));
    } catch (e) {
      if (mine) throw (await this.undo(folder, [name], false)) ? also(e, [], `${shown(p)} was taken off the card again.`) : also(e, [p.slice(1)], `An unfinished ${shown(p)} is still on the card.`);
      const c = cardError(e);
      throw c instanceof CardError && (c.fault === "lost" || c.fault === "disk") ? await this.ours(e, folder, name) : e;
    }
  }
  /** What there is of this name now: "none", "empty" (a file without a byte, a folder without a file), "full", or "unseen" when it can't be
   *  looked at. */
  private async what(folder: string, name: string): Promise<"none" | "empty" | "full" | "unseen"> {
    if (this.gone) return "unseen";
    this.steady++;
    try {
      await this.settle();
      const e = has(await this.entries(folder), name);
      if (!e) return "none";
      return (e.folder ? (await this.entries(at(folder, e.name))).length : e.size) ? "full" : "empty";
    } catch {
      return "unseen";
    } finally {
      this.steady--;
    }
  }
  /** `name` was to be made, nothing was put in it yet, and the answer is missing: was it made or not? Never taken away on a guess. What has
   *  something in it was there before, and is the owner's. */
  private async ours(e: unknown, folder: string, name: string): Promise<unknown> {
    if (notCalled(e)) return e;
    const p = at(folder, name), is = await this.what(folder, name);
    if (is === "none") return e;
    if (is === "full") return also(e, [], `${shown(p)} was on the card before, with something in it, and was not touched.`);
    return also(e, [p.slice(1)], is === "empty" ? `There is an empty ${shown(p)} on the card now, perhaps from this.` : `If there was no ${shown(p)} on the card before, there may be an empty one now.`);
  }
  private async mv(from: string, to: string) {
    const a = await this.path(from), b = await this.path(to, HEAP.path2, ""); // the new name goes without the drive
    const r = await this.fat("rename", a, b);
    if (r === 4) throw new CardError("missing", `${shown(from)}: it isn't on the card, or the folder it goes to takes no more names`); // FatFs says the same for both
    this.ok(from, r);
  }
  private async rm(p: string) {
    this.ok(p, await this.fat("unlink", await this.path(p)));
  }

  /** One thing at a time, and only while the job is open. */
  private async one<T>(fn: () => Promise<T>): Promise<T> {
    if (this.closed) throw new Error("the card was closed: use it inside `use`");
    if (this.using) throw new Error("one thing at a time on the card: wait for the last one");
    this.using = true;
    this.seen = false;
    try {
      return await fn();
    } catch (e) {
      throw cardError(e);
    } finally {
      this.using = false;
    }
  }

  // ---------------------------------------------------------------- OpenCard

  list(folder: CardPath | "/"): Promise<CardEntry[]> {
    return this.one(async () => {
      if (folder !== "/") parts(folder);
      await this.step();
      return (await this.entries(folder)).map(({ name, size, folder: f }) => ({ name, size, folder: f }));
    });
  }
  get(p: CardPath): Promise<Uint8Array> {
    return this.one(async () => {
      const { folder, name } = split(p);
      await this.step();
      const e = has(await this.entries(folder), name);
      if (!e || e.folder) throw new CardError("missing", `${shown(p)} isn't on the card`);
      this.begin(`Reading ${shown(p)}`, e.size);
      return this.read(p, e.size);
    });
  }
  put(p: CardPath, given: Uint8Array): Promise<void> {
    return this.one(async () => {
      parts(p, true);
      const d = given.slice();
      this.begin(`Writing ${shown(p)}`, 2 * d.length);
      await this.make(p, d);
    });
  }
  replace(p: CardPath, given: Uint8Array, had: Uint8Array): Promise<void> {
    return this.one(async () => {
      parts(p, true);
      const s = split(p), d = given.slice(), was = had.slice();
      this.begin(`Replacing ${shown(p)}`, 3 * d.length + was.length);
      await this.step();
      const all = await this.entries(s.folder), live = has(all, s.name);
      if (live?.folder) throw new CardError("exists", `${shown(p)} on the card is a folder`);
      if (live && (await this.same(p, d))) return; // done before: a second try after a stop
      if (live && !(await this.same(p, was))) throw new CardError("changed", `${shown(p)} on the card isn't the file you have a copy of. Nothing was changed`);
      const beside = await this.beside(s, all, d, live);
      if (!beside.whole) {
        try {
          await this.make(at(s.folder, beside.name), d, [s.name]);
        } catch (e) {
          throw also(e, [], `${shown(p)} is as it was.`);
        }
      }
      try {
        if (!this.seen) await this.ready(s.folder, [], [s.name]); // the new file was there already: only its name takes room
        await this.step(); // the last chance to stop: what follows is two short steps
      } catch (e) {
        const clean = !beside.whole && (await this.undo(s.folder, [beside.name], false));
        throw also(e, clean ? [] : [at(s.folder, beside.name).slice(1)], `${shown(p)} is as it was${clean ? "" : `; the new one is beside it as ${beside.name}`}.`);
      }
      await this.swap(s, beside.name, d, !!live);
    });
  }
  /** Where the new file goes until it is checked: `name.new`. One that a stopped run left is used again if it is whole, taken away if it is
   *  the beginning of ours, and otherwise left alone, for it may be somebody's. */
  private async beside(s: Spot, all: readonly Entry[], d: Uint8Array, live: Entry | undefined): Promise<{ name: string; whole: boolean }> {
    const stem = s.name.replace(/\.[^.]*$/, "");
    const names = ["new", ...Array.from({ length: 8 }, (_, i) => `n${i + 2}`)].map((x) => `${stem}.${x}`).filter((n) => !alike(n, s.name));
    const there = names.filter((n) => has(all, n)), free = new Set(names.filter((n) => !there.includes(n)));
    for (const n of there) {
      const e = has(all, n), p = at(s.folder, n);
      if (!e || e.folder) continue;
      if (await this.same(p, d)) return { name: n, whole: true };
      // A rename that was cut short can leave one file under two names, and taking one away spoils the other: never one as long as ours.
      if (live && e.size < d.length && (e.size === 0 || e.size !== live.size) && (e.size === 0 || (await this.same(p, d.subarray(0, e.size))))) {
        await this.rm(p);
        free.add(n);
      } else this.notes.push(`${shown(p)} was on the card before and was left alone.`);
    }
    const name = names.find((n) => free.has(n));
    if (!live) throw new CardError(there.length ? "changed" : "missing", there.length ? `${s.name} isn't on the card; ${there.join(", ")} is, and isn't the file you chose. Nothing was changed` : `${s.name} isn't on the card`, there.map((n) => at(s.folder, n).slice(1)));
    if (!name) throw new CardError("exists", `Too many files beside ${s.name}: ${there.join(", ")}. Nothing was changed`, there.map((n) => at(s.folder, n).slice(1)));
    return { name, whole: false };
  }
  /** The old one goes, the new one takes its name. Whatever goes wrong: look at what is there, and don't leave without the file while the
   *  unit still answers. */
  private async swap(s: Spot, beside: string, d: Uint8Array, live: boolean) {
    const p = at(s.folder, s.name), fresh = at(s.folder, beside);
    this.steady++;
    try {
      let first: unknown;
      try {
        if (live) await this.rm(p);
        await this.mv(fresh, p);
      } catch (e) {
        first = e;
      }
      let there = !first;
      for (let i = 0; !there && i < 4 && !this.gone; i++) {
        try {
          await this.settle();
          const all = await this.entries(s.folder);
          if (has(all, s.name)) there = true;
          else if (!has(all, beside)) break;
          else await this.mv(fresh, p);
        } catch {
          // look again
        }
      }
      const rescue = `If ${shown(p)} isn't on the card, ${shown(fresh)} is the new one, whole: do the same again, or rename it in a computer.`;
      if (!there) throw also(first, [fresh.slice(1)], rescue);
      let good: boolean;
      try {
        good = await this.same(p, d);
        if (first && has(await this.entries(s.folder), beside)) this.notes.push(good ? `${shown(p)} and ${shown(fresh)} may be one file under two names: delete neither on the card before the card has been copied and formatted.` : `${shown(fresh)} is on the card, whole.`);
      } catch (e) {
        throw also(first ?? e, [p.slice(1), fresh.slice(1)], rescue);
      }
      if (good) return;
      if (first) throw also(first, [fresh.slice(1)], `The change of ${shown(p)} was not made; the new one is beside it, whole, as ${shown(fresh)}. Do the same again to go on.`);
      throw new CardError("not-whole", `${shown(p)} doesn't read back right. Put your copy back`, [p.slice(1)]);
    } finally {
      this.steady--;
    }
  }
  remove(p: CardPath, had: Uint8Array): Promise<void> {
    return this.one(async () => {
      const was = had.slice(), { folder, name } = split(p);
      this.begin(`Removing ${shown(p)}`, was.length);
      await this.step();
      const e = has(await this.entries(folder), name);
      if (!e) throw new CardError("missing", `${shown(p)} isn't on the card`);
      if (e.folder || !(await this.same(p, was))) throw new CardError("changed", `${shown(p)} on the card isn't the file you have a copy of. Nothing was removed`);
      await this.step();
      try {
        await this.rm(p);
      } catch (e) {
        const c = cardError(e);
        if (!(c instanceof CardError) || (c.fault !== "lost" && c.fault !== "disk")) throw e;
        const is = await this.what(folder, name);
        if (is === "none") return void this.notes.push(`${shown(p)} is off the card, but the Pyramid reported an error when it went. Look at the card in a computer soon.`);
        throw also(e, [p.slice(1)], is === "unseen" ? `${shown(p)} may be gone from the card. Your copy is whole.` : `${shown(p)} is still on the card.`);
      }
    });
  }
  rename(from: CardPath, to: CardPath): Promise<void> {
    return this.one(async () => {
      parts(from);
      parts(to, true);
      await this.step();
      await this.ready(split(to).folder, [], [split(to).name]);
      try {
        await this.mv(from, to);
      } catch (e) {
        const c = cardError(e);
        if (c instanceof CardError && (c.fault === "lost" || c.fault === "disk")) throw also(e, [from.slice(1), to.slice(1)], `${shown(from)} may be ${shown(to)} on the card now.`);
        if (c instanceof CardError && c.fault === "exists") throw new CardError("exists", `${shown(to)} is on the card already`);
        throw e;
      }
    });
  }
  folder(p: CardPath): Promise<void> {
    return this.one(async () => {
      parts(p, true);
      await this.step();
      const s = split(p), there = has(await this.entries(s.folder), s.name);
      if (there?.folder) return;
      if (!there) {
        await this.ready(s.folder, [], [s.name]);
        const r = await this.fat("mkdir", await this.path(p));
        if (r !== 8) return this.ok(p, r);
      }
      if (!has(await this.entries(s.folder), s.name)?.folder) throw new CardError("exists", `${shown(p)} on the card is a file, not a folder`);
    });
  }

  used(): Promise<number> {
    return this.one(async () => {
      this.begin("Adding up what is on the card", null);
      let sum = 0;
      const walk = async (folder: string, deep: number): Promise<void> => {
        await this.step();
        const inside: string[] = [];
        for (const e of await this.entries(folder)) {
          sum += e.size;
          if (!e.folder) continue;
          const p = at(folder, reachable(e.name) ? e.name : e.short);
          if ((!reachable(e.name) && !reachable(e.short)) || p.length > 118 || deep > 16) throw new CardError("bad-name", `The card has a folder that can't be read from here: ${p.slice(1, 80)}. So the page can't tell how much is on it. Use a card reader`);
          inside.push(p);
        }
        for (const p of inside) await walk(p, deep + 1);
      };
      await walk("/", 0);
      return sum;
    });
  }

  nothingPast(): Promise<boolean> {
    return this.one(async () => {
      await this.step();
      const place = await this.place();
      this.begin("Looking whether anything lies past the card's first 4 GB", place.beyond || null);
      return place.nothingPast(() => this.tick(1));
    });
  }
  room(bytes: number, names: readonly string[] = []): Promise<boolean> {
    return this.one(async () => {
      await this.step();
      const place = await this.place();
      await this.names(place, names);
      return place.room(place.need([bytes]) + SPARE);
    });
  }
  low(p: CardPath): Promise<boolean> {
    return this.one(async () => {
      const { folder, name } = split(p);
      await this.step();
      const e = has(await this.entries(folder), name);
      if (!e || e.folder) throw new CardError("missing", `${shown(p)} isn't on the card`);
      this.ok(p, await this.fat("open", this.base + HEAP.file, await this.path(p), READ));
      const place = await this.place(), low = (await place.root()) && (await this.lies(place));
      await this.close(p);
      return low;
    });
  }

  // ---------------------------------------------------------------- projects

  /** The projects as the unit lists them, with what is in each. */
  projects() {
    return this.one(async () => {
      await this.step();
      const all = (await this.entries("/")).filter((e) => e.folder && e.name.startsWith(FOLDER));
      this.begin("Reading the list of projects", all.length);
      const out: { name: string; files: number; bytes: number }[] = [];
      for (const e of all) {
        await this.step();
        const inside = (await this.entries(`/${reachable(e.name) ? e.name : e.short}`)).filter((f) => !f.folder);
        const name = e.name.slice(FOLDER.length);
        out.push({ name, files: inside.length, bytes: inside.reduce((n, f) => n + f.size, 0) });
        if (!has(inside, CORE)) this.notes.push(`${e.name} on the card is no whole project: it has no core.pyr.`);
        this.tick(1);
      }
      return out;
    });
  }
  getProject(name: string): Promise<Project> {
    return this.one(async () => {
      let folder = `/${FOLDER}${name}`;
      await this.step();
      if (!reachable(FOLDER + name)) {
        const e = (await this.entries("/")).find((f) => f.folder && f.name === FOLDER + name);
        if (!e) throw new CardError("missing", "This project isn't on the card");
        folder = `/${e.short}`;
      } else parts(folder);
      const all = (await this.entries(folder)).filter((e) => !e.folder);
      this.begin(`Reading ${name}`, all.reduce((n, e) => n + e.size, 0));
      const out = new Map<string, Uint8Array>();
      for (const e of all) out.set(e.name, await this.read(`${folder}/${reachable(e.name) ? e.name : e.short}`, e.size));
      return out;
    });
  }
  putProject(name: string, files: Project): Promise<void> {
    return this.one(async () => {
      const dir = projectPath(name), all = checked(files);
      this.begin(`Writing ${name}`, all.reduce((n, [f, d]) => n + (f === CORE ? 3 : 2) * d.length, 0));
      await this.step();
      await this.ready("/", all.map(([, d]) => d.length), [dir.slice(1)]);
      const made: string[] = [];
      let r: number;
      try {
        r = await this.fat("mkdir", await this.path(dir));
        if (r === 1 || r === 2) this.ok(dir, r);
      } catch (e) {
        throw await this.ours(e, "/", dir.slice(1));
      }
      if (r === 8) throw new CardError("exists", `There is a project ${name} on the card already. Nothing was changed`);
      this.ok(dir, r);
      try {
        for (const [f, d] of all) {
          const on = f === CORE ? CORE_NEW : f;
          await this.write(`${dir}/${on}`, d, () => made.push(on));
          if (f !== CORE) continue;
          await this.step();
          made.push(CORE);
          await this.mv(`${dir}/${CORE_NEW}`, `${dir}/${CORE}`);
          await this.check(`${dir}/${CORE}`, d);
        }
      } catch (e) {
        const order = (f: string) => (f === CORE ? 0 : f === CORE_NEW ? 1 : 2);
        const clean = await this.undo(dir, [...made].sort((a, b) => order(a) - order(b)), true);
        throw clean ? also(e, [], `Nothing of ${name} was left on the card.`) : also(e, [dir.slice(1)], `${shown(dir)} is still on the card, unfinished: don't load it, take it off.`);
      }
    });
  }
  removeProject(name: string, had: Project): Promise<void> {
    return this.one(async () => {
      const dir = `/${FOLDER}${name}`, was = new Map([...had].map(([n, d]) => [n, d.slice()]));
      parts(dir);
      for (const n of was.keys()) parts(`${dir}/${n}`);
      this.begin(`Removing ${name}`, [...was.values()].reduce((n, d) => n + d.length, 0));
      await this.step();
      const all = await this.entries(dir);
      const no = () => new CardError("changed", `${name} on the card isn't what you have a copy of. Nothing was removed`);
      // Fewer files are right only if core.pyr is gone too: a removal that was stopped goes on
      if (all.length !== was.size && (has(all, CORE) || all.length > was.size)) throw no();
      const sorted = [...all].sort((a, b) => +alike(b.name, CORE) - +alike(a.name, CORE));
      for (const e of sorted) {
        const d = was.get(e.name);
        if (e.folder || !d || e.size !== d.length || !(await this.same(`${dir}/${e.name}`, d))) throw no();
      }
      await this.step();
      // From the first one on it is no project any more, so Stop waits until all of it is gone. PLAY doesn't: what is left can go later.
      const left = `Some of ${shown(dir)} may still be on the card. Your copy is whole; remove it again to go on.`;
      this.steady++;
      try {
        for (const e of sorted) {
          await this.rm(`${dir}/${e.name}`);
          await idle(this.m, this.x, this.state);
        }
        await this.rm(dir);
      } catch (e) {
        if (notCalled(e)) throw also(e, [dir.slice(1)], left);
        if ((await this.what("/", dir.slice(1))) === "none") return;
        throw also(e, [dir.slice(1)], left);
      } finally {
        this.steady--;
      }
    });
  }

  // ---------------------------------------------------------------- all of it

  backUp(each: (path: CardPath, bytes: Uint8Array) => void | Promise<void>): Promise<void> {
    return this.one(async () => {
      this.begin("Reading the card's list", null);
      const files: { path: string; as: string; size: number }[] = [], renamed: string[] = [];
      const walk = async (folder: string, as: string, deep: number): Promise<void> => {
        const inside: [string, string][] = [];
        for (const e of await this.entries(folder)) {
          const plain = reachable(e.name), path = at(folder, plain ? e.name : e.short), to = at(as, plain ? e.name : e.short);
          if (e.folder && COMPUTERS.test(e.name)) continue;
          if (!plain) renamed.push(`${e.name} as ${e.short}`);
          if ((!plain && !reachable(e.short)) || path.length > 118 || (e.folder && deep > 8)) throw new CardError("bad-name", `The card has a name that can't be read from here: ${to.slice(1, 80)}. Back it up in a computer`);
          if (e.folder) inside.push([path, to]);
          else files.push({ path, as: to, size: e.size });
        }
        await this.step();
        for (const [f, a] of inside) await walk(f, a, deep + 1);
      };
      await walk("/", "/", 0);
      const total = files.reduce((n, f) => n + f.size, 0);
      let done = 0;
      for (const f of files) {
        this.now = { doing: `Reading ${shown(f.as)}`, done, total };
        this.tell();
        await each(f.as as CardPath, await this.read(f.path, f.size));
        done += f.size;
      }
      if (renamed.length) this.notes.push(`In the backup under a short name, for their letters: ${renamed.join(", ")}.`);
    });
  }
}
/** What computers put on a card for themselves: no part of a backup. */
const COMPUTERS = /^(\.Spotlight-V100|\.fseventsd|\.Trashes|\.TemporaryItems|System Volume Information)$/i;
const LENT = "The Pyramid may be short of 7 KB of its memory until it is switched off and on.";
const text = (d: Uint8Array) => {
  const end = d.indexOf(0);
  return String.fromCharCode(...(end < 0 ? d : d.subarray(0, end)));
};
