/** The unit driver against the real firmware's panel, in jtx-studio's emulator (tests/emulator/panel_bridge.py). Needs local files that are in no
 *  public place: without PYRAMID_EMU (that emulator's folder) and PYRAOS_IMAGE (a 4.03-M6 file; M4 does too) it is skipped. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Port } from "../kit/src/core/port.js";
import type { Unit } from "../src/contracts.js";
import * as at from "../src/map.js";
import { makeUnit } from "../src/unit/index.js";

const EMU = process.env.PYRAMID_EMU ?? "", IMAGE = process.env.PYRAOS_IMAGE ?? "", python = join(EMU, ".venv/bin/python");
const there = EMU !== "" && IMAGE !== "" && existsSync(python) && existsSync(IMAGE);

describe.skipIf(!there)("the driver on the firmware itself, emulated", () => {
  let child: ChildProcessWithoutNullStreams, unit: Unit;
  let said = "";
  beforeAll(async () => {
    child = spawn(python, [join(import.meta.dirname, "emulator/panel_bridge.py")], { env: { ...process.env, PYRAMID_EMU: EMU, PYRAOS_IMAGE: IMAGE } });
    child.stderr.on("data", (d: Buffer) => (said += d.toString()));
    const ears = new Set<(m: Uint8Array) => void>();
    const ready = new Promise<void>((ok, no) => {
      createInterface({ input: child.stdout }).on("line", (l) => (l === "ready" ? ok() : ears.forEach((e) => e(Uint8Array.from(Buffer.from(l, "hex"))))));
      child.on("exit", (c) => no(new Error(`it ended with ${c}: ${said.slice(-600)}`)));
    });
    const port: Port = { name: "emulator", send: (m) => void child.stdin.write(`${Buffer.from(m).toString("hex")}\n`), listen: (f) => (ears.add(f), () => void ears.delete(f)), close: () => void child.stdin.end() };
    await ready;
    unit = makeUnit(port, { kind: "real", still: true, hidden: () => false, timeoutMs: 20_000, times: { call: 60_000 } });
  }, 300_000);
  afterAll(async () => void (await unit?.close()));
  const lights = async (n = 40) => {
    for (let i = 0; i < n; i++) await unit.readLamps();
    return unit.lamps;
  };

  it("connects; the screen that is read is the one that was drawn", async () => {
    expect((await unit.connect()).version).toMatch(/^4\.03-M[46]$/);
    await unit.readScreen();
    const [sent, drawn] = await unit.session.run(async (x) => [await unit.memory.peek(x, at.SCREEN, 1024), await unit.memory.peek(x, at.DRAWING, 1024)]) as [Uint8Array, Uint8Array];
    expect(sent.filter(Boolean).length).toBeGreaterThan(100);
    expect(Buffer.from(sent)).toEqual(Buffer.from(drawn));
  }, 120_000);
  it("the modes: state, screen and lights go together", async () => {
    const pictures = new Set<string>();
    for (const [key, mode] of [["step", "STEP"], ["track", "TRACK"], ["seq", "SEQ"], ["live", "LIVE"]] as const) {
      await unit.press(key);
      const l = await lights();
      expect((await unit.readState()).mode).toBe(mode);
      for (const other of ["live", "step", "track", "seq"]) expect(l[other] ?? 0, `${other} in ${mode}`)[other === key ? "toBeGreaterThan" : "toBeLessThan"](0.5);
      await unit.readScreen();
      pictures.add(Buffer.from(unit.screen.data).toString("latin1"));
    }
    expect(pictures.size).toBe(4);
  }, 300_000);
  it("tempo by a held key and the encoder, track and sequence by chords, the project screen, a latched light", async () => {
    const was = await unit.readState();
    expect(was).toMatchObject({ playing: false, projectScreen: false, track: 1, sequence: 1 });
    await unit.turn("enc", 3, { held: "bpm" });
    const now = await unit.readState();
    expect(now.bpm).toBeCloseTo((was.bpm ?? 0) + 3, 5);
    await unit.chord("track", "pad5");
    expect((await unit.readState()).track).toBe(5);
    await unit.chord("seq", "pad2");
    expect((await unit.readState()).sequence).toBe(2);
    await unit.press("step");
    await unit.press("pad3");
    const l = await lights(60);
    expect(l.pad3).toBeGreaterThan(0.02);
    expect(l.pad2).toBe(0);
    await unit.press("live");
    await unit.chord("second", "time");
    expect((await unit.readState()).projectScreen).toBe(true);
    await unit.press("bpm");
    expect((await unit.readState()).projectScreen).toBe(false);
  }, 300_000);
  it("play and stop, and the touchpad's words are taken", async () => {
    await unit.press("play");
    expect((await unit.readState()).playing).toBe(true);
    expect((await lights()).play).toBeGreaterThan(0.5);
    await unit.press("stop");
    expect((await unit.readState()).playing).toBe(false);
    const l = await lights();
    expect(l.play).toBe(0);
    expect(l.stop).toBeGreaterThan(0.5);
    await unit.touch(64, 20);
  }, 300_000);
});
