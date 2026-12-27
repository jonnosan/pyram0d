/** What each message on the cable means, in words, for the MIDI log. Reads of the screen, the lights and the state are regular reading;
 *  the bulk of card work is one counting line, and of its messages only the head is kept: the rest is what is in somebody's files. */
import type { Describe, Log, Meaning } from "../../kit/src/core/log.js";
import { INPUTS, NAME_LEN, NOW_AT, NOW_LEN, OUTPUTS, PAGE, receiving, RECEIVING_LEN, refusal, sending, SENDING_LEN, sentWords, whyNotSaved, type Entry, type Librarian } from "../librarian.js";
import { panelWord, type PanelWord } from "../keys.js";
import * as at from "../map.js";
import { decode, PEEK_MAX, u32le } from "../protocol.js";

const KEY: Record<string, string> = { second: "2ND", prev: "<", next: ">", record: "REC", enc: "DATA", time: "SIGNATURE" };
export const keyWords = (k: string) => KEY[k] ?? (/^pad/.test(k) ? `pad ${k.slice(3)}` : /^enc/.test(k) ? `encoder ${k.slice(3)}` : k.toUpperCase());
export const panelWords = (w: PanelWord) => (w.does === "turn" ? `${keyWords(w.encoder)} turned ${w.up ? "right" : "left"} a step` : `${keyWords(w.key)} ${w.does === "press" ? "down" : "up"}`);
const HEAD = 10, BULK = "Card work";
const within = (a: number, from: number, length: number) => a >= from && a < from + length;

const ENTRY: Readonly<Record<Entry, (a0: number) => string>> = {
  send: (a) => `send that file out of ${OUTPUTS[a] ?? a}`,
  sendStop: () => "stop sending",
  listen: (a) => `listen for a dump at ${INPUTS[a] ?? a}`,
  listenStop: () => "stop listening",
  save: () => "save the dump on the card",
  drop: () => "throw the dump away",
};

/** What the page itself said to its visitor (a refusal, an error), as a line between the messages: with it a copied log shows what they saw. The
 *  kit's log knows only messages: this is one of no bytes, and its class in the list is "page". No file's contents and no port's name go in. */
let saying = "";
export function pageLine(log: Log, text: string) {
  if (!text) return;
  saying = `page: ${text}`;
  log.add("page" as "in", new Uint8Array(0));
}

/** `lent`: the memory borrowed just now, if any. `pages`: where the unit's own SysEx pages are, if it has them. */
export function describer(lent: () => { address: number; length: number } | null, pages: () => Librarian | null = () => null): Describe {
  // one question at a time: an answer belongs to the last one
  let asked: Meaning = { text: "" }, askedAt = 0, volume = 0, entry: Entry | null = null;
  let told = "", start: Uint8Array = new Uint8Array(0);
  /** An answer to SEND or SAVE only says that the unit will try. How it ended stands in the status, which is read all the time: the first time it
   *  says so is worth a line. */
  const outcome = (d: Uint8Array): string | null => {
    const l = pages();
    let key = "", text = "";
    if (l && askedAt === l.sending + NOW_AT && d.length === NOW_LEN) {
      const s = sending(d);
      if (s.state === PAGE.result) [key, text] = [`sent ${s.job} ${s.error}`, sentWords(s, "the file").text];
    } else if (l && askedAt === l.receiving) start = d; // it comes in two answers
    else if (l && l.receiving !== null && askedAt === l.receiving + PEEK_MAX && start.length + d.length === RECEIVING_LEN) {
      const r = receiving(Uint8Array.from([...start, ...d]));
      if (r.state === PAGE.saving) told = ""; // what stood there was of the try before
      if (r.state === PAGE.got && r.error) [key, text] = [`dump ${r.count} ${r.error}`, `the dump was not saved: ${whyNotSaved(r.error)}`];
      if (r.state === PAGE.saved) [key, text] = [`dump ${r.count} saved`, `the dump was saved as ${r.name}`];
    }
    if (!key || key === told) return null;
    told = key;
    return text;
  };
  const question = (address: number): Meaning => {
    const h = lent();
    if (h && within(address, h.address, h.length)) return { text: "read what the card work left in borrowed memory", group: BULK, hidden: HEAD };
    if (within(address, at.SCREEN, at.SCREEN_LEN) || within(address, at.DRAWING, at.SCREEN_LEN)) return { text: "read the screen", poll: true };
    if (within(address, at.LAMPS, at.LAMPS_LEN) || Object.values(at.PINS).some((p) => p === address)) return { text: "read the lights", poll: true };
    if (within(address, at.VOLUME_PTR, 4) || (volume && within(address, volume, at.VOLUME_LEN))) return { text: "how is the card laid out?", group: BULK };
    const l = pages();
    if (l && within(address, l.sending, SENDING_LEN)) return { text: "read how far sending SysEx is", poll: true };
    if (l && within(address, l.name, NAME_LEN)) return { text: "read the name of the file to send" };
    if (l && l.receiving !== null && within(address, l.receiving, RECEIVING_LEN)) return { text: "read how far the dump is", poll: true };
    if (within(address, at.DIN_PORT, 8)) return { text: "does it hear us over USB or at MIDI IN?" };
    if (within(address, at.HEAD, at.HEAD_LEN)) return { text: "where are its SysEx pages?" };
    if (address === at.ADDON) return { text: "is our firmware there?" };
    if (within(address, at.ADDON, 16)) return { text: "which version?" };
    if (within(address, at.DEFS, at.DEFS_LEN) || within(address, at.DEF_NAMES, at.DEF_NAMES_EACH * at.DEF_PLACES)) return { text: "read the instruments it loaded" };
    return { text: "read the state", poll: true };
  };
  const call = (target: number, a0: number, a1: number): Meaning => {
    const known = (Object.entries(pages()?.entries ?? {}) as [Entry, number][]).find(([, a]) => a === target);
    entry = known?.[0] ?? null;
    if (known) return { text: ENTRY[known[0]](a0) };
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
    if (!raw.length) return { text: saying };
    const m = decode(raw);
    if (!m) return { text: raw[0] === 0xf0 ? "unknown SysEx, none of ours" : "unknown" };
    if (dir === "out") {
      if (m.op === "peek") return (askedAt = m.address), (asked = question(m.address));
      if (m.op === "call") return (asked = call(m.target, m.a0, m.a1));
      if (m.op === "poke" && m.address === pages()?.name) return { text: `the file to send: ${String.fromCharCode(...m.data).replace(/\0.*$/s, "").replace(/[^\x20-\x7e]/g, "?")}` };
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
    if (entry && m.op === "callResult") {
      const took = entry === "send" || entry === "listen" ? m.value === 0 : m.value === 1;
      return { text: took ? `it will: ${asked.text}` : entry === "send" || entry === "listen" ? `it said no: ${refusal(m.value)}` : `nothing to do: ${asked.text}` };
    }
    const end = m.op === "peekData" ? outcome(m.data) : null;
    if (end) return { text: end };
    const text = /^read|\?$/.test(asked.text) ? `answer to: ${asked.text}` : `done: ${asked.text}`;
    return { text, ...(asked.poll ? { poll: true } : {}) };
  };
}
