/** Zip files, small: written here, stored (no compression), and read by the kit. No zip64. Everything stays in the browser. */
import { ZipError } from "jtx-panel-kit/files/zip";
import { crc32 } from "../protocol.js";

export { unzip, ZipError } from "jtx-panel-kit/files/zip";
const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, UTF8 = 0x0800;
/** A path in a zip that stays below the folder it is unpacked in. */
const safe = (n: string) => n !== "" && !/^[/\\]|^[A-Za-z]:|[\x00-\x1f\\]/.test(n) && n.split("/").every((p, i, all) => (p !== "" || i === all.length - 1) && p !== "." && p !== "..");
const dos = (d: Date) => {
  const y = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
};

/** Files go in one after another; `parts` is the whole zip for `new Blob(parts)`. */
export class Zip {
  private readonly out: Uint8Array<ArrayBuffer>[] = [];
  private readonly index: Uint8Array<ArrayBuffer>[] = [];
  private readonly names = new Set<string>();
  private at = 0;
  private done = false;
  private readonly when: { time: number; date: number };
  constructor(when: Date = new Date()) {
    this.when = dos(when);
  }

  /** `name` without a leading `/`. The bytes are copied. */
  add(name: string, bytes: Uint8Array) {
    if (this.done) throw new ZipError("the zip is finished");
    if (!safe(name) || name.endsWith("/")) throw new ZipError(`not a name for a zip: ${name.slice(0, 80)}`);
    if (this.names.has(name)) throw new ZipError(`twice in the zip: ${name}`);
    const n = new TextEncoder().encode(name);
    if (n.length > 0xffff || this.index.length >= 0xffff || this.at + bytes.length + n.length + 30 > 0xffffffff) throw new ZipError("too much for one zip file");
    this.names.add(name);
    const head = new Uint8Array(new ArrayBuffer(30 + n.length)), v = new DataView(head.buffer);
    v.setUint32(0, LOCAL, true);
    this.common(v, 4, n, bytes);
    head.set(n, 30);
    const entry = new Uint8Array(new ArrayBuffer(46 + n.length)), c = new DataView(entry.buffer);
    c.setUint32(0, CENTRAL, true);
    c.setUint16(4, 20, true);
    this.common(c, 6, n, bytes);
    c.setUint32(42, this.at, true);
    entry.set(n, 46);
    this.index.push(entry);
    this.out.push(head, new Uint8Array(bytes));
    this.at += head.length + bytes.length;
  }
  /** version, flags, method, time, date, CRC, both sizes, the name's length */
  private common(v: DataView, at: number, name: Uint8Array, d: Uint8Array) {
    v.setUint16(at, 20, true);
    v.setUint16(at + 2, name.some((b) => b > 0x7e) ? UTF8 : 0, true);
    v.setUint16(at + 6, this.when.time, true);
    v.setUint16(at + 8, this.when.date, true);
    v.setUint32(at + 10, crc32(d), true);
    v.setUint32(at + 14, d.length, true);
    v.setUint32(at + 18, d.length, true);
    v.setUint16(at + 22, name.length, true);
  }
  parts(): Uint8Array<ArrayBuffer>[] {
    this.done = true;
    const size = this.index.reduce((n, e) => n + e.length, 0), end = new Uint8Array(new ArrayBuffer(22)), v = new DataView(end.buffer);
    if (this.at + size > 0xffffffff) throw new ZipError("too much for one zip file");
    v.setUint32(0, END, true);
    v.setUint16(8, this.index.length, true);
    v.setUint16(10, this.index.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, this.at, true);
    return [...this.out, ...this.index, end];
  }
  bytes(): Uint8Array<ArrayBuffer> {
    const p = this.parts(), all = new Uint8Array(new ArrayBuffer(p.reduce((n, b) => n + b.length, 0)));
    let at = 0;
    for (const b of p) (all.set(b, at), (at += b.length));
    return all;
  }
}
