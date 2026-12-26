/** The tab in the page's address, and Back, on a history that is only a list. */
import { describe, expect, it } from "vitest";
import { followAddress, idOf, placeOf, TABS, type Win } from "../src/address.js";
import type { App } from "../src/contracts.js";
import { Model } from "../src/model.js";

class Browser implements Win {
  list: { state: unknown; hash: string }[];
  i = 0;
  left = false;
  private ears = new Set<() => void>();
  constructor(hash = "") {
    this.list = [{ state: null, hash }];
  }
  private get now() {
    return this.list[this.i]!;
  }
  location = Object.defineProperty({ hash: "" }, "hash", { get: () => this.now.hash });
  history = Object.defineProperty({
    state: null as unknown,
    pushState: (state: unknown, _t: string, hash: string) => void ((this.list = [...this.list.slice(0, this.i + 1), { state, hash }]), this.i++),
    replaceState: (state: unknown) => void (this.now.state = state),
  }, "state", { get: () => this.now.state });
  addEventListener(_: "popstate", fn: () => void) {
    this.ears.add(fn);
  }
  removeEventListener(_: "popstate", fn: () => void) {
    this.ears.delete(fn);
  }
  go(by: number) {
    if (this.i + by < 0) return void (this.left = true);
    this.i += by;
    for (const e of [...this.ears]) e();
  }
  /** a link inside the page */
  link(hash: string) {
    this.list = [...this.list.slice(0, this.i + 1), { state: null, hash }];
    this.go(1);
  }
}
const begin = (hash = "") => {
  const b = new Browser(hash), m = new Model({ support: { ok: true }, locks: null, store: null });
  return { b, m, off: followAddress(m, b) };
};

describe("the address", () => {
  it("names each tab, and a part of Help; an old link without one is the start page", () => {
    for (const t of TABS) expect(placeOf(`#${idOf(t)}`)).toEqual({ tab: t, part: "" });
    expect(placeOf("#help-nothing")).toEqual({ tab: "Help", part: "help-nothing" });
    for (const h of ["", "#", "#nowhere", "#help-<b>", "#__proto__"]) expect(placeOf(h)).toEqual({ tab: "Start", part: "" });
  });
  it("opens where a link says, and leaves an old address as it was", () => {
    expect(begin("#firmware").m.tab).toBe("Firmware");
    const h = begin("#help-nothing");
    expect([h.m.tab, h.m.part, h.b.list.length]).toEqual(["Help", "help-nothing", 1]);
    const old = begin();
    expect([old.m.tab, old.b.location.hash, old.b.list.length]).toEqual(["Start", "", 1]);
  });
  it("one entry for each change of tab; Back and Forward go through them, and beyond the first it leaves", () => {
    const { b, m } = begin();
    m.go("Card");
    m.go("Card");
    m.go("Help");
    expect(b.list.map((e) => e.hash)).toEqual(["", "#card", "#help"]);
    b.link("#help-limits");
    expect([m.tab, m.part]).toEqual(["Help", "help-limits"]);
    b.go(-1);
    expect([m.tab, m.part]).toEqual(["Help", ""]);
    b.go(-1);
    expect(m.tab).toBe("Card");
    b.go(1);
    expect(m.tab).toBe("Help");
    b.go(-2);
    b.go(-1);
    expect([m.tab, b.left]).toEqual(["Start", true]);
  });
  it("with a unit connected Back never gets out of the page, however often, and a job isn't touched", async () => {
    const { b, m } = begin();
    m.startDemo({ instant: true });
    await m.unit?.connect();
    expect([m.tab, b.location.hash]).toEqual(["Panel", "#panel"]);
    const unit = m.unit, end = unit!.session.busy.begin("A long job", { job: true });
    for (let i = 0; i < 6; i++) b.go(-1);
    expect([b.left, m.unit === unit, unit?.session.busy.holds("job"), m.tab]).toEqual([false, true, "A long job", "Start"]);
    end();
    await m.disconnect();
    b.go(-1);
    b.go(-1);
    expect(b.left).toBe(true);
  });
  it("connected on the very first entry, with no other tab opened: there is one more by then", () => {
    const b = new Browser(), ears = new Set<() => void>();
    const app = { tab: "Start", part: "", unit: null as unknown, go() {}, subscribe: (fn: () => void) => (ears.add(fn), () => ears.delete(fn)) };
    followAddress(app as unknown as App, b);
    app.unit = {};
    for (const e of ears) e();
    b.go(-1);
    b.go(-1);
    expect([b.left, b.list.length]).toEqual([false, 2]);
  });
  it("while files are written to a card in the computer, with no unit, Back doesn't leave either; afterwards it does", () => {
    for (const hash of ["", "#firmware"]) {
      const b = new Browser(hash), m = new Model({ support: { ok: true }, locks: null, store: null }), ears = new Set<() => void>();
      const work = { running: false, subscribe: (fn: () => void) => (ears.add(fn), () => void ears.delete(fn)) }, set = (on: boolean) => ((work.running = on), ears.forEach((e) => e()));
      const off = followAddress(m, b, work);
      if (!hash) m.go("Firmware");
      set(true);
      for (let i = 0; i < 4; i++) b.go(-1);
      expect(b.left, hash).toBe(false);
      set(false);
      b.go(-1);
      b.go(-1);
      expect(b.left, hash).toBe(true);
      off();
      expect(ears.size).toBe(0);
    }
  });
});
