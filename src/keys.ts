/** The Pyramid's panel in codes: every key, pad and encoder, as the unit's own panel routine takes them (a type and a code).
 *  Here a control's press is one number, `type << 8 | code`, so that the kit's `Keys` can hold it; its release is type - 0x10. */

/** Names as jtx-remote uses them; `pad1` to `pad16`; `enc` is the big one (DATA), `enc1` to `enc5` the row below the screen. */
const PRESS: Record<string, number> = {
  live: 0xf0, step: 0xf1, track: 0xf2, seq: 0xf3, fx: 0xf4, assign: 0xf5, disp: 0xf6, bpm: 0xf7,
  solo: 0x70, channel: 0x71, zoom: 0x72, length: 0x73, time: 0x74,
  second: 0xb0, next: 0xb1, prev: 0xb2, stop: 0xb3, play: 0xb4, record: 0xb5,
  enc: 0xd0, enc1: 0xd1, enc2: 0xd2, enc3: 0xd3, enc4: 0xd4, enc5: 0xd6, // 0xD5 is skipped
};
export const KEYS: ReadonlyMap<string, number> = new Map([
  ...Object.entries(PRESS).map(([n, t]): [string, number] => [n, t << 8]),
  ...Array.from({ length: 16 }, (_, i): [string, number] => [`pad${i + 1}`, 0x9000 | i]),
]);
const NAMES = new Map([...KEYS].map(([n, k]) => [k, n]));
export const ENCODERS = ["enc", "enc1", "enc2", "enc3", "enc4", "enc5"] as const;
export type Encoder = (typeof ENCODERS)[number];

/** A name's press. Throws for a name that isn't one. */
export function keyCode(name: string): number {
  const k = KEYS.get(name);
  if (k === undefined) throw new RangeError(`no key called ${name}`);
  return k;
}
export const keyName = (press: number) => NAMES.get(press);
/** The word of one step of an encoder: up (clockwise, +) or down. */
export const turnCode = (e: Encoder, up: boolean) => ((up ? 0x20 : 0x10) + ENCODERS.indexOf(e)) << 8;
export const pressWord = (key: number) => ({ type: key >> 8, code: key & 0xff });
export const releaseWord = (key: number) => ({ type: (key >> 8) - 0x10, code: key & 0xff });

export type PanelWord = { does: "press" | "release"; key: string } | { does: "turn"; encoder: Encoder; up: boolean };
/** What a (type, code) means, or null if the panel has nothing like it. Only these may be sent. */
export function panelWord(type: number, code: number): PanelWord | null {
  const press = keyName((type << 8) | code);
  if (press) return { does: "press", key: press };
  const release = keyName(((type + 0x10) << 8) | code);
  if (release) return { does: "release", key: release };
  const encoder = ENCODERS[type & 15];
  if (code === 0 && encoder && (type >> 4 === 1 || type >> 4 === 2)) return { does: "turn", encoder, up: type >> 4 === 2 };
  return null;
}
