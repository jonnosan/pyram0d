/** The Pyramid's own two SysEx pages as a computer sees them: SAVE/LOAD, pad 1 sends a .syx file from the card (4.03-M5 on), pad 2 catches a dump
 *  and saves it there (M6). Where they are in the unit's memory, what their status says, and the words for it. No messages here: `Memory` makes those.
 *  All of it as 4.03-M5 and M6 were tried on our unit with our own tools (firmware/ has the source). */
import { ADDON_CODE, ADDON_RAM, HEAD_LEN } from "./map.js";
import { u16le, u32le } from "./protocol.js";

export type Entry = "send" | "sendStop" | "listen" | "listenStop" | "save" | "drop";
/** The addresses of one unit, as its firmware gives them. */
export interface Librarian {
  /** 64 bytes */ sending: number;
  /** 64 bytes: the file's name, put there before SEND */ name: number;
  /** 32 bytes; null: this firmware doesn't receive */ receiving: number | null;
  entries: Readonly<Partial<Record<Entry, number>>>;
}
export const SENDING_LEN = 64, NAME_LEN = 64, RECEIVING_LEN = 32;
/** The part of the send page's status that changes: one question, so that it is of one moment. */
export const NOW_AT = 0x10, NOW_LEN = 16;
/** the name of the file, 32 bytes */
export const NAME_AT = 0x20;
/** which page or job is up, `PAGE` */
export const STATE_AT = 0x1c;

/** What stands at HEAD, or null when it isn't what this page knows: then nothing of it is used. */
export function librarian(head: Uint8Array): Librarian | null {
  if (head.length < HEAD_LEN || String.fromCharCode(...head.subarray(0, 4)) !== "JTX5") return null;
  const layout = head[0x14];
  if (layout !== 1 && layout !== 2) return null;
  const word = (at: number) => u32le(head, at);
  const [sending, name, send, sendStop] = [word(4), word(8), word(12), word(16)];
  const [receiving, listen, listenStop, save, drop] = [word(24), word(28), word(32), word(36), word(40)];
  const more = layout === 2;
  const places: [number, number][] = [[sending, SENDING_LEN], [name, NAME_LEN], ...(more ? [[receiving, RECEIVING_LEN] as [number, number]] : [])];
  const calls = [send, sendStop, ...(more ? [listen, listenStop, save, drop] : [])];
  const inOurs = ([a, n]: [number, number]) => a % 4 === 0 && a >= ADDON_RAM.from && a + n <= ADDON_RAM.to;
  const apart = places.every(([a, n], i) => places.every(([b, m], j) => i === j || a + n <= b || b + m <= a));
  if (!places.every(inOurs) || !apart) return null;
  if (!calls.every((a) => a % 2 === 1 && a > ADDON_CODE.from && a < ADDON_CODE.to) || new Set(calls).size !== calls.length) return null;
  return { sending, name, receiving: more ? receiving : null, entries: more ? { send, sendStop, listen, listenStop, save, drop } : { send, sendStop } };
}

/** What is up on the unit; the same numbers in both pages' status. */
export const PAGE = { none: 0, folder: 1, list: 2, loading: 3, sending: 4, pause: 5, stopping: 6, result: 7, opening: 8, listening: 9, got: 10, saving: 11, saved: 12, sorry: 13 } as const;
export const isSending = (s: number) => s >= PAGE.loading && s <= PAGE.stopping;
export const isListening = (s: number) => s === PAGE.opening || s === PAGE.listening;
/** From listening until the dump is saved or thrown away. */
export const isReceiving = (s: number) => s >= PAGE.opening && s <= PAGE.saving;

/** The most one file may have, both ways. */
export const MOST = 120_000;
/** Letters in a name the unit takes from a computer. */
export const NAME_MOST = 62;
export const canName = (name: string) => name.length > 0 && name.length <= NAME_MOST && /^[\x20-\x7e]+$/.test(name) && !/[/\\:]/.test(name);
export type Output = 1 | 2;
export type Input = 1 | 2;
export const OUTPUTS: Readonly<Record<number, string>> = { 1: "MIDI A", 2: "MIDI B", 3: "USB" };
export const INPUTS: Readonly<Record<number, string>> = { 1: "MIDI IN", 2: "USB" };

export interface Sending {
  done: number;
  total: number;
  messages: number;
  all: number;
  /** `PAGE` */ state: number;
  /** the last job's, kept until the next */ error: number;
  output: number;
  /** one more with each job that was taken */ job: number;
}
export const sending = (d: Uint8Array): Sending => ({ done: u32le(d), total: u32le(d, 4), messages: u16le(d, 8), all: u16le(d, 10), state: d[12] ?? 0, error: d[13] ?? 0, output: d[14] ?? 0, job: d[15] ?? 0 });

export interface Receiving {
  bytes: number;
  /** the most that fits */ room: number;
  messages: number;
  state: number;
  /** bits: why it is damaged */ damage: number;
  /** of the last try to save it */ error: number;
  input: number;
  /** one more with each listening; 0: none since it was switched on */ count: number;
  /** messages of this page that came over the same USB lead and were left out of the dump */ asides: number;
  /** DUMP001.SYX; without its ending until it is saved */ name: string;
  /** the card's own answer, with error 4 */ card: number;
  /** a DUMPnnn.TMP is left on the card */ left: boolean;
}
export function receiving(d: Uint8Array): Receiving {
  const name = Array.from(d.subarray(16, 30)), end = name.indexOf(0);
  return {
    bytes: u32le(d), room: u32le(d, 4), messages: u16le(d, 8), state: d[10] ?? 0, damage: d[11] ?? 0, error: d[12] ?? 0, input: d[13] ?? 0, count: d[14] ?? 0, asides: d[15] ?? 0,
    name: String.fromCharCode(...name.slice(0, end < 0 ? name.length : end).map((c) => (c >= 32 && c < 127 ? c : 63))), card: d[30] ?? 0, left: (d[31] ?? 0) !== 0,
  };
}

// ---------------------------------------------------------------- words
const n = (x: number) => x.toLocaleString("en");
const some = (x: number, one: string) => `${n(x)} ${one}${x === 1 ? "" : "s"}`;
export const amount = (messages: number, bytes: number) => `${some(messages, "message")}, ${some(bytes, "byte")}`;

/** Why SEND or LISTEN said no. */
export function refusal(code: number): string {
  switch (code) {
    case 0x81: return "The Pyramid is busy with SysEx already. Wait a moment, look at its display, and try again.";
    case 0x82: return "The Pyramid is playing, or about to: stop it first.";
    case 0x83: return "The Pyramid couldn't open its SysEx page. Let go of every button on it, press STOP, 2ND, TIME and LIVE there once each, and try again.";
    case 0x84: return "The Pyramid doesn't take this file name. Give the file a short, plain name.";
    default: return `The Pyramid refused, and this page doesn't know why (${code}).`;
  }
}

const WHY_NOT: Readonly<Record<number, string>> = {
  1: "there is no SYX folder on the card", 2: "there are no .syx files on the card", 3: "the card reports an error. Is it in? Try again, and copy the card soon if it goes on",
  4: "the file isn't on the card any more. Read the card again", 5: `the file is larger than ${n(MOST)} bytes, the most the Pyramid can send`,
  6: "the Pyramid hasn't enough free memory for it just now. A smaller project leaves more", 7: "the file is empty", 8: "it isn't whole: something in it isn't a SysEx message",
  9: "USB isn't connected", 10: "the computer stopped reading from USB", 13: "somebody started the player, or a Start came in", 14: "the card was busy. Try again", 15: "the output got stuck",
};
/** How a job of the send page ended. */
export function sentWords(s: Sending, file: string): { text: string; bad: boolean } {
  const out = OUTPUTS[s.output] ?? "the output";
  if (s.error === 0) return { text: `${file} was sent out of ${out}: ${amount(s.messages, s.done)}.`, bad: false };
  const part = `${n(s.messages)} of ${some(s.all, "message")} went out whole`;
  if (s.error === 11 || s.error === 12)
    return s.done === 0 ? { text: `Stopped. Nothing of ${file} was sent.`, bad: false }
      : { text: `Stopped: ${part}.${s.error === 12 ? " The next one was cut short, so the other unit may show an error." : ""} The other unit doesn't have all of ${file}.`, bad: true };
  const why = WHY_NOT[s.error] ?? `the Pyramid gives a reason this page doesn't know (${s.error})`;
  return s.done === 0 ? { text: `${file} was not sent: ${why}. Nothing went out.`, bad: true } : { text: `${file} was cut short: ${why}. ${part}: the other unit doesn't have all of it.`, bad: true };
}

const DAMAGE: readonly (readonly [bit: number, text: string])[] = [
  [1, "a byte was lost on the way"], [2, "a byte came in damaged: look at the lead"], [4, "a message was cut off in the middle"], [8, "the last message has no end: it was stopped too early, or the lead came out"],
  [16, "the Pyramid's memory was full, and the rest is lost"], [32, "it had begun before the Pyramid listened"], [64, "USB went off"],
];
/** What is wrong with a dump, in words; "" when it came in whole. */
export const damageWords = (bits: number) => DAMAGE.filter(([b]) => bits & b).map(([, t]) => t).join("; ");

/** What to do about a damaged dump. One that was too large comes in no better the second time. */
export const badAdvice = (bits: number, saved = false) =>
  bits & 16 ? `The dump is larger than what fits, so the same again would be cut off again. The Pyramid takes ${n(MOST)} bytes at most, and less with a large project loaded. Load a smaller project, or let the other unit send it in parts.`
    : saved ? "If you can, listen again and repeat the dump." : "Mostly it is better to throw it away and repeat the dump.";

const NOT_SAVED: Readonly<Record<number, string>> = {
  1: "the Pyramid hasn't enough free memory", 2: "the card was busy", 3: "there is no card in the Pyramid", 4: "the card reports an error", 5: "the card is full",
  6: "DUMP001 to DUMP999 are all taken", 7: "what came back from the card wasn't the same", 8: "the player runs: stop it",
};
const MAKE_ROOM = (what: string) => `Leave the Pyramid on. Take the card out and ${what} in a computer, or put another card in. Then press Save again.`;
/** What helps, where it isn't plain. The page can't do it: while the dump waits, the card isn't the page's. */
const THEN: Readonly<Record<number, string>> = {
  3: "Leave the Pyramid on, put a card in, and press Save again.", 5: MAKE_ROOM("make room on it"), 6: MAKE_ROOM("take DUMP files off it"),
};
export const whyNotSaved = (error: number) => NOT_SAVED[error] ?? (error ? `the Pyramid gives a reason this page doesn't know (${error})` : "the Pyramid didn't say why");
export function notSavedWords(r: Receiving): string {
  return `Not saved: ${whyNotSaved(r.error)}. The dump is still in the Pyramid's memory. ${THEN[r.error] ?? "Leave the Pyramid on, put that right, and press Save again."}${r.left ? ` ${r.name}.TMP is left on the card, not whole: delete it with a computer some time.` : ""}`;
}
/** Seconds a job still takes: at the speed the Pyramid sends at, with its pause of 0.1 s after each message. */
export const secondsLeft = (s: Sending) => (s.total ? (s.total - s.done) / 2950 + 0.1 * Math.max(0, s.all - s.messages) : 0);
