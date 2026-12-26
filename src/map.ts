/** Everything of PyraOS 4.03 (with our add-on, M3 to M6) that this page reads, writes or calls: the fixed list. `fence.ts` lets nothing else through.
 *  All are facts about addresses; none of the maker's bytes are here. "unit" = seen on a real one, "emulator" = in the firmware
 *  run off line, "code" = read from it. */

/** Our add-on's own first bytes and its version text. A ping reads the first four. */
export const ADDON = 0x0809b000;
export const ADDON_SIG = [0xc0, 0xb2, 0x01, 0xb5] as const;
export const VERSION_AT = 0x0809b006;
export const VERSION_LEN = 7; // "4.03-M6"

/** The add-on's own list for a computer, from 4.03-M5 on: `JTX5`, the send page's status, the place for a file's name, SEND, STOP, and a number for
 *  how all of it is laid out; in M6 also the receive page's status and its four entries. The addresses are read from there, never assumed (unit). */
export const HEAD = 0x0809b010, HEAD_LEN = 0x2c;
/** Is a CALL taken and not begun yet? One byte for USB, one for MIDI IN. It waits there while our own page works on the card, and a PEEK is answered
 *  all the same. From 4.03-M5 on. (code, emulator) */
export const WAITING = [0x1000f300, 0x1000f310] as const;
/** What such an address must lie in: our code, and the memory of ours that the firmware itself never uses. */
export const ADDON_CODE = { from: ADDON, to: 0x080e0000 } as const;
export const ADDON_RAM = { from: 0x1000e400, to: 0x10010000 } as const;

/** The picture that was last sent to the display: 1 KB, columns first, byte x*8 + (y >> 3), bit y & 7. (code) */
export const SCREEN = 0x1000cbdc;
/** The picture being drawn, same layout: may be half done. (unit: this is the one read daily) */
export const DRAWING = 0x1000c7dc;
export const SCREEN_W = 128, SCREEN_H = 64, SCREEN_LEN = 1024;

/** Lights: 16 bytes from LAMPS hold the shift register's three at +4 (pads 1-8, 9-16, SOLO CHANNEL ZOOM LENGTH TIME 2ND > <);
 *  the others are output pins, 2 bytes each. (unit, all four modes) */
export const LAMPS = 0x1000d000, LAMPS_LEN = 0x70;
export const LATCH = 0x1000d004;
export const PINS = { a: 0x40020014, b: 0x40020414, d: 0x40020c14, e: 0x40021014 } as const;
/** Each light by its control's name: where it is and which bit. `at` is an offset from LATCH, or a port of PINS. */
export const LAMP_BITS: Readonly<Record<string, { at: 0 | 1 | 2 | keyof typeof PINS; bit: number }>> = {
  ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`pad${i + 1}`, { at: (i >> 3) as 0 | 1, bit: i & 7 }])),
  ...Object.fromEntries(["solo", "channel", "zoom", "length", "time", "second", "next", "prev"].map((n, bit) => [n, { at: 2 as const, bit }])),
  disp: { at: "a", bit: 9 }, assign: { at: "a", bit: 10 }, stop: { at: "a", bit: 15 },
  bpm: { at: "b", bit: 4 }, seq: { at: "b", bit: 5 }, track: { at: "b", bit: 7 },
  play: { at: "d", bit: 0 }, record: { at: "d", bit: 1 },
  step: { at: "e", bit: 0 }, live: { at: "e", bit: 1 }, fx: { at: "e", bit: 15 },
};
/** Sources of the dimmed lights, offsets from LAMPS (emulator, no mismatch in 28 presses; PAUSED was never seen). `position`, `steps`: 2 bytes each,
 *  bit 0 = pad 1, in STEP mode; `position` stays at pad 1 while the unit is stopped, with no light (unit, with `mode`). */
export const SRC = { position: 0x10, steps: 0x12, mode: 0x2b, fx: 0x2d, playing: 0x2e, recording: 0x2f, paused: 0x30, stopped: 0x31 } as const;

/** A pointer (4 bytes, low first) to the unit's state; offsets from what it holds. */
export const STATE_PTR = 0x10000d68;
export const STATE = {
  /** pointer to the sequence; its first byte is the number (emulator) */ sequencePtr: 0x25,
  /** 4 = the project screen is open (unit) */ screen: 0x133,
  /** BPM x 10, 2 bytes (unit) */ bpm: 0x1b9,
  /** 0: SAVE/LOAD shows its first page, SAVE, SAVE AS, NEW, LOAD (code) */ projectPage: 0x2d5,
  /** 0 LIVE, 1 STEP, 2 TRACK, 3 SEQ (unit) */ mode: 0x1cb,
  /** not 0 while the transport runs (unit) */ playing: 0x1d6,
  /** MIDI clock goes out on A, B, USB: a byte each (unit) */ clockOut: 0x1dc,
  /** SYNC STOP: clock goes on while the transport is stopped (unit) */ syncStop: 0x341,
  /** pointer to the track; its number is at +0x7F (emulator) */ trackPtr: 0x21c,
} as const;
export const STATE_LEN = 0x342;
export const TRACK_NUMBER = 0x7f;
export const PROJECT_SCREEN = 4;

/** `0://PYRA_NAME`, ends with a 0 (unit); empty before anything was loaded. */
export const PROJECT = 0x1000c5c4, PROJECT_LEN = 32;
/** The name of the project loaded last (unit). */
export const LOADED = 0x1000e3cc, LOADED_LEN = 32;
/** Keys and pads held: pads at +0 (2 bytes), keys at +8 (4 bytes) (emulator). */
export const HELD = 0x1000c7bc, HELD_LEN = 12;
/** The instruments the unit read at power-on: 16 x (channel, output, has CC names, has note names); names 9 bytes each (unit). */
export const DEFS = 0x1000be5c, DEFS_LEN = 64;
export const DEF_NAMES = 0x100031bc, DEF_NAMES_EACH = 0x8ca, DEF_PLACES = 16;

// ---- what may be called ----
/** The panel's own routine: (type, code), see keys.ts. (unit) */
export const PANEL = 0x0802c7e8;
/** The queue the touchpad's results go through: one word. (emulator only) */
export const TOUCH = 0x08068184;
/** Only reads: the hardware version, one byte. Used to find out whether an old answer is still on its way. (unit) */
export const HW_VERSION = 0x080177ac;
/** The unit's own memory allocator (unit). FREE is only ever given what MALLOC gave us. */
export const MALLOC = 0x08011c64, FREE = 0x080122d0, HEAP_LEFT = 0x08012384;

/** The card's routines, FatFs and the card driver. Only called through the helper, by `Memory.run`. (unit) */
export const FAT = {
  open: 0x0806b31c, read: 0x0806b450, write: 0x0806b5c0, close: 0x0806b7f4,
  opendir: 0x0806b924, readdir: 0x0806b990, unlink: 0x0806bacc, mkdir: 0x0806bb88, rename: 0x0806bce8,
  unmount: 0x0802bd34, off: 0x0802bcd8, init: 0x0805ca00, check: 0x0802bce8, mount: 0x0802bcfc,
  /** FatFs's own way to one sector of the card: (0, buffer, sector, 1). Only reads. (emulator, M3 and M4) */
  sector: 0x08022158,
} as const;
export type FatCall = keyof typeof FAT;
/** The driver moves one sector a call and ignores the count: more is silently wrong. */
export const SECTOR = 512;

/** 4 GB. Squarp's firmware, our M3, and the start-up updater of every Pyramid work a sector's place out in 32 bits: this sector and those
 *  after it are read and written at the start of the card. (emulator; the updater: its own read routine, run off line) */
export const PAST = 0x800000;
/** A pointer to FatFs's record of the mounted card; 0 while none is mounted. Offsets in the record (all: code, and emulator with M3 and M4). */
export const VOLUME_PTR = 0x2002feac;
export const VOLUME = {
  /** 1, 2 or 3: FAT12, FAT16, FAT32 */ type: 0x00,
  /** sectors in a cluster */ per: 0x02,
  /** 2 bytes: a number, another one with each mounting (code, emulator) */ mount: 0x06,
  /** where the search for room starts: the cluster after this one is looked at first; 0, 1 or too large: from the front */ next: 0x0c,
  /** clusters on the card, and 2 */ entries: 0x1c,
  /** first sector of the FAT */ fat: 0x28,
  /** FAT32: the root's first cluster; else its first sector, and it goes up to `data` */ root: 0x2c,
  /** first sector of cluster 2 */ data: 0x30,
} as const;
export const VOLUME_LEN = 0x34;
/** In an open file's and an open folder's record, which lie in our borrowed memory (code, and emulator with M3 and M4): a file's length, the
 *  first cluster (a file's is 0 while it is empty, the root's always), and the one a file was last read or written in. */
export const FILE_SIZE = 0x0c, FILE_FIRST = 0x10, FILE_NOW = 0x14, DIR_FIRST = 0x08;

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
/** Our own code in borrowed memory: at +0 run(block), at +0x40 crc(ptr, len), which is zlib's CRC-32. The block, eight words: routine, four
 *  arguments, top of a stack of its own, result, and which mounting of the card is ours. Two of them, one for each kind of firmware (`Features.freeCard`).
 *
 *  For M3 and M4 (firmware/card-helper.s, 106 bytes; ignores the eighth word): nothing else runs on the unit during a card routine, not even
 *  its MIDI clock. */
export const HELPER = bytes("70b5044647f26d03c0f6060398476d466669b546d4f800c06068a168e26823694cf0010ce047ad46a06147f2ad03c0f606039847a06970bd00bf00bf00bf00bf10b548f22034cef6b8546ff0000351b110f8012b534008225b0828bf6340013afad10139f3e7d84310bd");
/** For M5 and later (firmware/card-helper-m5.s, 244 bytes): holds nothing up. So before each routine it looks whether the unit itself is at the card or
 *  about to be, and then calls nothing and answers with one of REFUSED. The same bytes as our Python tool's. (emulator only) */
export const HELPER_FREE = bytes("70b5044600f031f870b96d46666926f00706d4f800c06068a168e26823694cf0010cb546e047ad46a06170bd00bf00bf00bf00bf00bf00bf00bf00bf00bf00bf10b548f22034cef6b8546ff0000351b110f8012b534008225b0828bf6340013afad10139f3e7d84310bd40f66853c1f200031b6893f83331042b37d04ff6a923c2f2020319785a7811432fd1e16941b1d3f803243ab315782db3d28889b2914221d14cf28c73c1f2000399681b68eff3108c72b66ff064004a6a8ab19a6bd9686ab104315d68a94228bf19680d68c5f30f254ff26a56013ab542f1d100e000208cf3108870476ff0650070476ff0630070470000");
export const REFUSED = {
  /** SAVE/LOAD is up, or asked for */ page: 0xffffff9c,
  /** the unit has a card command of its own waiting: ask again */ busy: 0xffffff9b,
  /** the card was mounted anew since we did it: it isn't ours any more */ mount: 0xffffff9a,
} as const;
/** The eighth word: 0: don't look, for the way to our own mounting; else this and the number FatFs gave that (VOLUME.mount). */
export const OUR_MOUNT = 0x10000;
export const HELPER_RUN = 0, HELPER_CRC = 0x40;
/** Where things are in the borrowed memory. Below `file` is the helper, and nothing else is ever written there; the stack grows down from
 *  `stackTop` to `count`. */
export const HEAP = { file: 0x100, dir: 0x140, info: 0x180, longName: 0x1c0, path: 0x2c0, path2: 0x340, block: 0x3c0, count: 0x3e0, stackTop: 0xc00, data: 0xc00 } as const;
export const CHUNK = 4096;
export const HEAP_SIZE = HEAP.data + CHUNK;
/** Left to the unit when we borrow. */
export const HEAP_SPARE = 8192;

/** Main memory: what the allocator and the pointers above must point into. */
export const RAM = { from: 0x20000000, to: 0x20030000 } as const;
