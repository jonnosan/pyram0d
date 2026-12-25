/** Where things lie on the card: in its first 4 GB, or past them, where Squarp's firmware, our M3 and the start-up updater read and write in the
 *  wrong place (map.ts, `PAST`). Worked out from the card's own records and nothing else: how FatFs, in the unit, has it mounted, and the table
 *  that says for each cluster whether it is free and which one follows. How much is on a card doesn't tell where a new file goes: the
 *  firmware looks for room from wherever the last one ended, and a card that was full once may have that far up.
 *
 *  FatFs takes the first free cluster after its last one (a new file, a new folder) or after the end of what it lengthens. So if a stretch
 *  just below 4 GB is wholly free and both of these lie before it, as many clusters as the stretch has can be taken without going past. */
import type { Exchange } from "../../kit/src/core/session.js";
import { CardError, type Memory } from "../contracts.js";
import { PAST, SECTOR, VOLUME, VOLUME_LEN, VOLUME_PTR } from "../map.js";
import { crc32, u32le } from "../protocol.js";

/** One sector of the card, read into borrowed memory, and what is to be known of it. */
export interface Sector {
  read(sector: number): Promise<void>;
  /** CRC-32 of a part of it */ crc(from: number, length: number): Promise<number>;
  bytes(from: number, length: number): Promise<Uint8Array>;
  /** asked every now and then on a long way: throws when the owner stops it */ step(): Promise<void>;
}
/** A folder holds 65536 entries of 32 bytes at the most: one that goes on longer leads back into itself. */
const LONGEST = 65_536 * 32;
/** sectors, or clusters, between two `step`s */
const LOOK = 16;
interface Volume {
  type: number;
  per: number;
  next: number;
  entries: number;
  fat: number;
  root: number;
  data: number;
}
const FREE_CRC = new Map<number, number>();
const zeros = (n: number) => FREE_CRC.get(n) ?? (FREE_CRC.set(n, crc32(new Uint8Array(n))), FREE_CRC.get(n) ?? 0);

export class Place {
  /** the first cluster that isn't wholly in the first 4 GB */
  private readonly end: number;
  /** the whole card is: then there is nothing to ask */
  readonly small: boolean;
  /** bytes in one entry of the table; 0: a table this page can't read */
  private readonly width: number;
  /** the sector that is in borrowed memory now */
  private loaded = -1;

  private constructor(private readonly v: Volume, private readonly s: Sector) {
    this.end = v.data >= PAST ? 2 : 2 + Math.floor((PAST - v.data) / v.per);
    this.small = v.entries <= this.end;
    this.width = v.type === 3 ? 4 : v.type === 2 ? 2 : 0;
  }
  /** As it is mounted now. */
  static async read(m: Memory, x: Exchange, s: Sector): Promise<Place> {
    const p = await m.pointer(x, "volume", VOLUME_PTR);
    const b = p === null ? null : await m.fetch(x, p, VOLUME_LEN);
    const at = (o: number) => u32le(b ?? [], o);
    const v = { type: b?.[VOLUME.type] ?? 0, per: b?.[VOLUME.per] ?? 0, next: at(VOLUME.next), entries: at(VOLUME.entries), fat: at(VOLUME.fat), root: at(VOLUME.root), data: at(VOLUME.data) };
    if (v.type < 1 || v.type > 3 || !v.per || (v.per & (v.per - 1)) !== 0 || v.entries < 3 || v.data <= v.fat || v.entries * v.per + v.data > 0xffffffff)
      throw new CardError("disk", "The Pyramid doesn't say how its card is laid out, so the page can't tell where a file would go. Switch it off and on");
    return new Place(v, s);
  }
  private clusters(bytes: number) {
    return Math.ceil(bytes / (this.v.per * SECTOR));
  }
  /** What new files of these lengths, their names in the folders and a folder take at the most. */
  need(files: readonly number[]) {
    return files.reduce((n, b) => n + this.clusters(b), 0) + this.clusters(256 * (files.length + 3)) + 4;
  }
  /** Can so many clusters be taken without going past? */
  async room(clusters: number): Promise<boolean> {
    if (this.small) return true;
    const { v } = this, from = this.end - clusters, last = v.next < 2 || v.next >= v.entries ? 1 : v.next;
    return !!this.width && from >= 2 && last < from && this.free(from, this.end);
  }
  /** How many sectors of the table `nothingPast` looks at. */
  get beyond() {
    return this.small || !this.width ? 0 : Math.ceil(((this.v.entries - this.end) * this.width) / SECTOR) + 1;
  }
  /** Is all that is on the card before that place? Asked of the table, so that no file, folder or piece of one is missed. */
  async nothingPast(tick: () => void): Promise<boolean> {
    return this.small || (!!this.width && this.free(this.end, this.v.entries, tick));
  }
  private async free(from: number, to: number, tick?: () => void) {
    const { width } = this, each = SECTOR / width;
    for (let c = from, k = 1; c < to; k++) {
      const i = c % each, n = Math.min(each - i, to - c);
      if (k % LOOK === 0) await this.s.step();
      await this.table(c);
      if ((await this.s.crc(i * width, n * width)) !== zeros(n * width)) return false;
      tick?.();
      c += n;
    }
    return true;
  }
  /** Does the card's first folder take these new names, one after the other? Only FAT32 makes it longer when it is full; the others have a fixed
   *  number of entries there. A name takes one for each 13 letters and one more, side by side, at the first place where so many are free. */
  async takes(names: readonly string[]): Promise<boolean> {
    const { v } = this;
    if (v.type === 3 || !names.length) return true;
    const need = names.map((n) => Math.ceil(n.length / 13) + 1);
    let run = 0;
    for (let s = v.root; s < v.data; s++) {
      await this.load(s);
      const d = (await this.s.crc(0, SECTOR)) === zeros(SECTOR) ? new Uint8Array(SECTOR) : await this.s.bytes(0, SECTOR);
      for (let i = 0; i < SECTOR; i += 32) {
        run = d[i] === 0 || d[i] === 0xe5 ? run + 1 : 0;
        if (run !== need[0]) continue;
        run = 0;
        need.shift();
        if (!need.length) return true;
      }
    }
    return false;
  }
  /** Is this cluster in the first 4 GB? */
  below(cluster: number) {
    return cluster < this.end;
  }
  /** Do the clusters that hold a file's bytes lie there? No more of them are followed than its length needs. */
  file(first: number, bytes: number): Promise<boolean> {
    return this.low(first, this.clusters(bytes), false);
  }
  /** Does a folder, up to its end? */
  folder(first: number): Promise<boolean> {
    return this.low(first, this.clusters(LONGEST), true);
  }
  /** The root: a chain of its own on FAT32, before the first cluster on the others. */
  root(): Promise<boolean> {
    return this.v.type === 3 ? this.folder(this.v.root) : Promise.resolve(this.v.data <= PAST);
  }
  private async low(first: number, most: number, whole: boolean): Promise<boolean> {
    if (this.small) return true;
    const { width } = this;
    if (!width) return false;
    for (let c = first, n = 1; n <= most; n++) {
      if (c < 2 || c >= this.end) return false;
      if (n === most && !whole) return true;
      if (n % LOOK === 0) await this.s.step();
      await this.table(c);
      const i = (c % (SECTOR / width)) * width, group = await this.s.bytes(i & ~15, 16), at = i & 15;
      const next = width === 4 ? u32le(group, at) & 0x0fffffff : (group[at] ?? 0) | ((group[at + 1] ?? 0) << 8);
      if (next >= (width === 4 ? 0x0ffffff8 : 0xfff8)) return whole; // a file's bytes would need more
      c = next;
    }
    return !whole; // a file without a byte is nowhere; a folder has an end
  }
  private table(cluster: number) {
    return this.load(this.v.fat + Math.floor((cluster * this.width) / SECTOR));
  }
  private async load(sector: number) {
    if (sector === this.loaded) return;
    await this.s.read(sector);
    this.loaded = sector;
  }
}
