/** There and back on the demo unit with the page's own parts: a Pyramid with its original firmware, ours put on with a card reader, back over
 *  USB, and two things that go wrong on the way (row R5). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Session } from "../kit/src/core/session.js";
import { cardService } from "../src/card/index.js";
import { LIVE_FILE, type Demo, type Unit } from "../src/contracts.js";
import { makeDemo } from "../src/demo/index.js";
import { demoStock, makeDemoInstaller, newJourney, type Journey } from "../src/firmware/index.js";
import { PING, UnitMemory } from "../src/memory.js";
import { finish } from "./card-unit.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const ticks = (j: Journey) => {
  for (const t of j.step.ticks ?? []) j.tick(t.id, true);
  if (j.step.oneOf) j.tick(j.step.oneOf[0]!.id, true);
};
const restart = (d: Demo, encoderHeld = false) => {
  d.switchOff();
  d.switchOn({ encoderHeld });
};
const connect = (d: Demo) => {
  const session = new Session(d, PING), memory = new UnitMemory(session);
  return makeDemoInstaller(cardService({ session, memory } as unknown as Unit));
};
/** As a visitor: with the card in a computer. The name is what they give the file. */
async function install(d: Demo, name = "PyraOs.bin") {
  const j = newJourney("install", "reader", true);
  while (j.at !== "put") {
    ticks(j);
    if (j.at === "file") await j.pick(demoStock());
    expect(j.next(), j.at).toBe(true);
  }
  d.switchOff();
  d.card.delete(LIVE_FILE);
  d.card.set(`/${name}`, j.toSave()!.bytes);
  j.didSave();
  ticks(j);
  if (name === "PyraOs.bin") j.look(name, d.card.get(LIVE_FILE)!);
  else j.sawMyself(true); // an owner who doesn't look closely
  expect(j.next()).toBe(true);
  d.switchOn({ encoderHeld: true });
  restart(d);
  return j;
}

describe("on the demo unit", () => {
  it("there and back", async () => {
    const d = makeDemo({ firmware: "original", instant: true });
    d.start();
    d.usb = true;
    const j = await install(d);
    expect(d.firmware).toBe("4.03-M6");
    j.say("ours");
    j.answered("4.03-M6");
    expect(j.verdict().done).toBe(true);

    const b = newJourney("back", "usb", true);
    b.useInstaller(connect(d));
    ticks(b);
    b.next();
    await b.pick(demoStock());
    expect(b.next()).toBe(true);
    await finish(b.putOnCard());
    expect(b.put).toEqual({ is: "done" });
    expect(d.firmware).toBe("4.03-M6"); // putting it on the card changes nothing yet
    expect(d.card.has("/PyraOs-old.bin")).toBe(true);
    restart(d, true);
    restart(d);
    expect(d.firmware).toBe("original");
    expect(d.mistakes).toEqual([]);
  });
  it("a file under the wrong name isn't found, and the old firmware goes on", async () => {
    const d = makeDemo({ firmware: "original", instant: true });
    d.start();
    const j = await install(d, "PyraOs(1).bin");
    expect(d.firmware).toBe("original");
    j.say("stock");
    expect(j.verdict()).toMatchObject({ done: false, troubles: expect.arrayContaining(["still-old"]) });
  });
  it("switched off while the file goes on: the old one is still there, and the next try ends it", async () => {
    const d = makeDemo({ firmware: "4.03-M4", instant: true });
    d.start();
    const was = d.card.get(LIVE_FILE)!;
    const b = newJourney("back", "usb", true);
    b.useInstaller(connect(d));
    ticks(b);
    b.next();
    await b.pick(demoStock());
    b.next();
    const undo = b.subscribe(() => {
      if (b.put.is === "running" && (b.put.progress?.done ?? 0) > 8000 && d.on) d.switchOff();
    });
    await finish(b.putOnCard());
    undo();
    expect(b.put.is).toBe("failed");
    expect(Buffer.from(d.card.get(LIVE_FILE)!).equals(Buffer.from(was))).toBe(true);
    d.switchOn();
    b.useInstaller(connect(d));
    await finish(b.putOnCard());
    expect(b.put).toEqual({ is: "done" });
    restart(d, true);
    expect(d.firmware).toBe("original");
  });
});
