/** What each message on the cable means, in words, for the MIDI log. Reads of the screen, the lights and the state are regular reading;
 *  the bulk of card work is one counting line, and of its messages only the head is kept: the rest is what is in somebody's files. */
import type { Describe, Meaning } from "../../kit/src/core/log.js";
import { panelWord, type PanelWord } from "../keys.js";
import * as at from "../map.js";
import { decode, u32le } from "../protocol.js";

const KEY: Record<string, string> = { second: "2ND", prev: "<", next: ">", record: "REC", enc: "DATA", time: "SIGNATURE" };
export const keyWords = (k: string) => KEY[k] ?? (/^pad/.test(k) ? `pad ${k.slice(3)}` : /^enc/.test(k) ? `encoder ${k.slice(3)}` : k.toUpperCase());
export const panelWords = (w: PanelWord) => (w.does === "turn" ? `${keyWords(w.encoder)} turned ${w.up ? "right" : "left"} a step` : `${keyWords(w.key)} ${w.does === "press" ? "down" : "up"}`);
const HEAD = 10, BULK = "Card work";
const within = (a: number, from: number, length: number) => a >= from && a < from + length;

/** `lent`: the memory borrowed just now, if any. */
export function describer(lent: () => { address: number; length: number } | null): Describe {
  // one question at a time: an answer belongs to the last one
  let asked: Meaning = { text: "" }, askedAt = 0, volume = 0;
  const question = (address: number): Meaning => {
    const h = lent();
    if (h && within(address, h.address, h.length)) return { text: "read what the card work left in borrowed memory", group: BULK, hidden: HEAD };
    if (within(address, at.SCREEN, at.SCREEN_LEN) || within(address, at.DRAWING, at.SCREEN_LEN)) return { text: "read the screen", poll: true };
    if (within(address, at.LAMPS, at.LAMPS_LEN) || Object.values(at.PINS).some((p) => p === address)) return { text: "read the lights", poll: true };
    if (within(address, at.VOLUME_PTR, 4) || (volume && within(address, volume, at.VOLUME_LEN))) return { text: "how is the card laid out?", group: BULK };
    if (address === at.ADDON) return { text: "is our firmware there?" };
    if (within(address, at.ADDON, 16)) return { text: "which version?" };
    if (within(address, at.DEFS, at.DEFS_LEN) || within(address, at.DEF_NAMES, at.DEF_NAMES_EACH * at.DEF_PLACES)) return { text: "read the instruments it loaded" };
    return { text: "read the state", poll: true };
  };
  const call = (target: number, a0: number, a1: number): Meaning => {
    const h = lent();
    if (h && within(target, h.address, h.length)) return { text: target === h.address ? "do a step on the card" : "is it whole? (checksum)", group: BULK };
    if (target === at.PANEL) {
      const w = panelWord(a0, a1);
      return { text: w ? panelWords(w) : "unknown key" };
    }
    if (target === at.TOUCH) return { text: "touchpad" };
    if (target === at.HW_VERSION) return { text: "which hardware?" };
    if (target === at.HEAP_LEFT) return { text: "how much memory is free?" };
    if (target === at.MALLOC) return { text: `borrow ${a0.toLocaleString("en")} bytes of memory` };
    if (target === at.FREE) return { text: "give the borrowed memory back" };
    return { text: "unknown call" };
  };
  return (dir, raw) => {
    const m = decode(raw);
    if (!m) return { text: raw[0] === 0xf0 ? "unknown SysEx" : "unknown" };
    if (dir === "out") {
      if (m.op === "peek") return (askedAt = m.address), (asked = question(m.address));
      if (m.op === "call") return (asked = call(m.target, m.a0, m.a1));
      if (m.op === "poke") return { text: "put a block into borrowed memory", group: BULK, hidden: HEAD };
      return { text: "unknown" };
    }
    if (m.op === "keyEvent") {
      const w = panelWord(m.type, m.code);
      return { text: w ? `on the unit: ${panelWords(w)}` : "unknown key on the unit" };
    }
    if (m.op !== "peekData" && m.op !== "callResult") return { text: "unknown" };
    if (askedAt === at.VOLUME_PTR && m.op === "peekData") volume = u32le(m.data);
    if (asked.group) return { ...asked, text: "answer", hidden: HEAD };
    const text = /^read|\?$/.test(asked.text) ? `answer to: ${asked.text}` : `done: ${asked.text}`;
    return { text, ...(asked.poll ? { poll: true } : {}) };
  };
}
