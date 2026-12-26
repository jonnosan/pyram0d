/** The real firmware behind a kit Port: bridge.py in a process of its own. Needs local files that are in no public place: PYRAMID_EMU, jtx-studio's
 *  emulator folder, and PYRAOS_IMAGE, a 4.03-M6 file (M4 does too); for the 4 GB faults of the one before also PYRAOS_M3. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect } from "vitest";
import type { Port } from "../../kit/src/core/port.js";
import { BLOCK_OURS, FAT, OWN, type CardCall } from "../../src/map.js";
import { decode, u32le } from "../../src/protocol.js";

const EMU = process.env.PYRAMID_EMU ?? "", python = join(EMU, ".venv/bin/python");
export const IMAGE = process.env.PYRAOS_IMAGE ?? "", M3 = process.env.PYRAOS_M3 ?? "";
export const there = EMU !== "" && IMAGE !== "" && existsSync(python) && existsSync(IMAGE);

export class Bridge implements Port {
  name = "the firmware, emulated";
  private child!: ChildProcessWithoutNullStreams;
  private ears = new Set<(m: Uint8Array) => void>();
  private waiting: ((line: string) => void)[] = [];
  said = "";
  private ended = "";
  /** what each CALL is, by the block poked before it */ private routine: CardCall | null = null;
  /** told of each card routine; says what gets lost */ lose: (r: CardCall) => "request" | "reply" | undefined = () => undefined;
  readonly targets: number[] = [];
  private dropReply = false;
  /** `card`: a made-up one (bridge.py, PYRAMID_CARD) */
  constructor(private readonly image: string = IMAGE, private readonly made: Record<string, unknown> | null = null) {}
  async start() {
    this.child = spawn(python, [join(import.meta.dirname, "bridge.py")], { env: { ...process.env, PYRAMID_EMU: EMU, PYRAOS_IMAGE: this.image, PYRAMID_CARD: JSON.stringify(this.made) } });
    this.child.stderr.on("data", (d: Buffer) => (this.said += d.toString()));
    const ready = this.line();
    createInterface({ input: this.child.stdout }).on("line", (l) => {
      if (!l.startsWith("f07d")) return this.waiting.shift()?.(l);
      if (this.dropReply && l.startsWith("f07d55")) return void (this.dropReply = false);
      const m = Uint8Array.from(Buffer.from(l, "hex"));
      this.ears.forEach((e) => e(m));
    });
    this.child.on("exit", (c) => ((this.ended = `it ended with ${c}: ${this.said.slice(-400)}`), this.waiting.splice(0).forEach((w) => w(`"it ended with ${c}: ${this.said.slice(-400)}"`))));
    expect(await ready).toBe("ready");
  }
  private line() {
    return new Promise<string>((ok) => this.waiting.push(ok));
  }
  private async ask<T>(what: string): Promise<T> {
    const l = this.line();
    this.child.stdin.write(`${what}\n`);
    const d: unknown = JSON.parse(await l);
    if (typeof d === "string") throw new Error(d);
    return d as T;
  }
  /** Every file, by a reader that isn't the firmware's; null: a folder. */
  card = () => this.ask<Record<string, string | null>>("card");
  /** another made-up card, with these things different */
  another = (o: Record<string, unknown>) => this.ask<true>(`made ${JSON.stringify(o)}`);
  /** from now on the card says that its next free place is here */
  next = (cluster: number) => this.ask<true>(`next ${cluster}`);
  /** sectors read and written past 4 GB */
  past = () => this.ask<[number, number]>("past");
  listen(fn: (m: Uint8Array) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  send(m: Uint8Array) {
    if (this.ended) throw new Error(this.ended); // or every question would wait for its answer
    const d = decode(m);
    if (d?.op === "poke" && d.data.length === BLOCK_OURS) this.routine = (Object.entries({ ...FAT, ...OWN }) as [CardCall, number][]).find(([, a]) => a === u32le(d.data))?.[0] ?? null;
    if (d?.op === "call") {
      this.targets.push(d.target);
      if (d.a1 === 0 && this.routine) { // the block's own CRC has its length there
        const f = this.lose(this.routine);
        this.routine = null;
        if (f === "request") return;
        if (f === "reply") this.dropReply = true;
      }
    }
    this.child.stdin.write(`${Buffer.from(m).toString("hex")}\n`);
  }
  close() {
    this.child.stdin.end();
  }
}
