import { describe, expect, it } from "vitest";
import { Keys } from "jtx-panel-kit/core/keys";
import { ENCODERS, KEYS, keyCode, panelWord, turnCode } from "../src/keys.js";
import { featuresOf } from "../src/contracts.js";
import { LAMP_BITS } from "../src/map.js";
import { actOn } from "jtx-panel-kit/view/act";
import type { Action } from "jtx-panel-kit/view/types";
import { NARROW, RULES, WIDE } from "../src/panel.js";
import { rig } from "./fake.js";
import { PANEL } from "../src/map.js";

describe("panel.json", () => {
  it("has every key, pad and encoder once, with its code, in both layouts", () => {
    for (const p of [WIDE, NARROW]) {
      const codes = new Map<string, number>();
      for (const c of p.controls) if (c.kind === "key") codes.set(c.id, c.code); else if (c.kind === "encoder") codes.set(c.id, c.click ?? -1);
      expect(codes).toEqual(new Map([...codes.keys()].map((n) => [n, keyCode(n)])));
      expect(codes.size).toBe(KEYS.size);
      expect(p.controls.length).toBe(KEYS.size + 2); // the screen and the touchpad
      expect(new Set(p.controls.map((c) => c.id)).size).toBe(p.controls.length);
    }
  });
  it("turns each encoder by its own codes", () => {
    for (const e of ENCODERS) expect(RULES.wheels?.[e]).toMatchObject({ inc: turnCode(e, true), dec: turnCode(e, false) });
  });
  it("has all 35 lights, each named as map.ts has it", () => {
    const lamps = WIDE.controls.flatMap((c) => (c.kind === "key" && c.lamp ? [c.lamp] : []));
    expect(new Set(lamps)).toEqual(new Set(Object.keys(LAMP_BITS)));
    expect(lamps.length).toBe(35);
    const places = Object.values(LAMP_BITS).map((b) => `${b.at}.${b.bit}`);
    expect(new Set(places).size).toBe(35);
  });
  it("lies inside the drawing, and nothing covers anything else", () => {
    for (const p of [WIDE, NARROW]) {
      const [, , w, h] = p.view;
      const boxes = p.controls.map((c): [string, number, number, number, number] =>
        c.kind === "encoder" ? [c.id, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r]
        : c.kind === "key" ? [c.id, c.x - c.w / 2, c.y - c.h / 2, c.x + c.w / 2, c.y + c.h / 2]
        : c.kind === "touch" || c.kind === "pixels" ? [c.id, c.x, c.y, c.x + c.w, c.y + c.h] : [c.id, NaN, NaN, NaN, NaN]);
      for (const [id, x0, y0, x1, y1] of boxes) expect([id, x0 >= 0, y0 >= 0, x1 <= w, y1 <= h]).toEqual([id, true, true, true, true]);
      for (const a of boxes) for (const b of boxes) if (a !== b) expect(a[1] < b[3] && b[1] < a[3] && a[2] < b[4] && b[2] < a[4], `${a[0]} and ${b[0]}`).toBe(false);
      for (const t of p.texts) expect(t.x >= 0 && t.x <= w && t.y > 0 && t.y <= h, t.text).toBe(true);
    }
  });
  it("can be hit with a finger on a phone: keys at least 44 high there", () => {
    for (const c of NARROW.controls) if (c.kind === "key") expect(Math.min(c.h, c.w), c.id).toBeGreaterThanOrEqual(44);
  });
  it("only sends words the panel knows, and holds only keys, not pads", () => {
    for (const c of RULES.latchable) expect(panelWord(c >> 8, c & 255)?.does).toBe("press");
    expect([...RULES.latchable].some((c) => c >> 8 === 0x90)).toBe(false);
  });
});

it("hands on the drawing reach the unit as words: a click is down and up with nothing between, 2ND held spans a pad", async () => {
  const { unit, session, memory } = rig();
  const word = (x: Parameters<typeof memory.call>[0], code: number, up = false) => memory.call(x, PANEL, (code >> 8) - (up ? 0x10 : 0), code & 255);
  const keys = new Keys(session, { down: (x, c) => word(x, c), up: (x, c) => word(x, c, true), step: (x, c) => word(x, c) }, RULES);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), own: Action[] = [];
  const act = actOn(WIDE, () => keys, (_, a) => a.do === "slide" && !!own.push(a));
  act("live", { do: "down" });
  act("live", { do: "up" });
  act("enc3", { do: "turn", steps: -2 });
  act("enc5", { do: "press" });
  await wait(200);
  act("second", { do: "down", latch: true });
  act("second", { do: "up" });
  act("pad3", { do: "down" });
  act("pad3", { do: "up" });
  await wait(120);
  act("second", { do: "down" });
  act("second", { do: "up" });
  await wait(50);
  act("touch", { do: "slide", x: 1, y: 1 });
  expect(own.length).toBe(1);
  expect(unit.calls.map(([, t, c]) => [t, c])).toEqual([[0xf0, 0], [0xe0, 0], [0x13, 0], [0x13, 0], [0xd6, 0], [0xc6, 0], [0xb0, 0], [0x90, 2], [0x80, 2], [0xa0, 0]]);
});

it("features go by version, and an unknown one gets none", () => {
  expect(featuresOf("4.03-M4")?.safeCard).toBe(true);
  expect(featuresOf("4.03-M5")).toMatchObject({ panel: true, card: true, safeCard: true });
  expect(featuresOf("4.03-M3")?.safeCard).toBe(false);
  for (const v of ["4.03-M9", "", "toString", "__proto__"]) expect(featuresOf(v)).toBeNull();
});
