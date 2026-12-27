/** The way round Firefox's MIDI ports, on a made-up port that behaves as they do. */
import { expect, it } from "vitest";
import { openOnce } from "../src/firefox.js";

const FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0", CHROME = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36";
const make = () => class {
  connection = "closed";
  asked = 0;
  open(): Promise<unknown> {
    this.asked++;
    if (this.connection === "open") return new Promise(() => undefined);
    this.connection = "open";
    return Promise.resolve(this);
  }
};
const settles = (p: Promise<unknown>) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), 30))]);

it("a port that is open is not opened again in Firefox, and one that was closed is", async () => {
  const Port = make();
  openOnce(Port, FIREFOX);
  const p = new Port();
  expect([await settles(p.open()), await settles(p.open()), p.asked]).toEqual([true, true, 1]);
  p.connection = "closed";
  expect([await settles(p.open()), p.asked]).toEqual([true, 2]);
});
it("no other browser is touched, and none without MIDI", async () => {
  const Port = make(), was = Port.prototype.open;
  openOnce(Port, CHROME);
  expect(Port.prototype.open).toBe(was);
  expect(() => openOnce(undefined, FIREFOX)).not.toThrow();
});
