/** The words of getting the firmware on, going back and what to do when nothing happens. Data only: `journey.ts` is the order and what each
 *  step waits for, and the Firmware and Help tabs draw both. Rows B1 to B8, W4 and R1 to R5 are those every page of this kind must have.
 *  Write the name with the drawn crossed zero (wordmark.tsx) where the page can; NAME is for plain text. */
import { TRIALS, labelOf } from "../tried.js";

export const NAME = "pyram0d";
export const SQUARP_PAGE = "https://squarp.net/legacy/pyramid/firmware/";
export const OURS = "4.03-M6";
/** What the unit's own display must say: the answer over MIDI alone doesn't show that this update went in. */
export const SHOWS = {
  ours: { name: "PYRAM0D M6", version: "4.03", where: "in SETTINGS > INFO; at power-on it is there too short to read", note: "Its zero has a line through it." },
  stock: { version: "4.03", where: "in SETTINGS > INFO, without the name PYRAM0D and without M3", note: "" },
} as const;

export type Route = "install" | "update" | "back" | "recover";
/** With the card in a computer, or over USB with our firmware on the unit already. */
export type Via = "reader" | "usb";
/** From the page's one table of labels (tried.ts), by route and by way: that one way back was gone says nothing of the other. */
export const triedOf = (route: Route, via: Via) => TRIALS[route === "back" && via === "reader" ? "backReader" : route].state;
export { labelOf };
/** Only over USB has our own Pyramid gone back, and only from M4. */
export const GONE = "We have taken our own Pyramid, an MK1, from our 4.03-M4 back to Squarp's firmware with this page, over USB as here; not yet from a later version. What you do is at your own risk.";
export const GONE_READER = "We have taken our own Pyramid back to Squarp's firmware with this page over USB only. With a card reader, as here, we have gone through the steps on the demo unit, not yet on a Pyramid. What you do is at your own risk.";
/** Of 4.03-M6: the way is the one that M4 went, the file isn't. */
export const NEW_FILE_WORDS = "4.03-M6 runs on our own Pyramid, an MK1, but we didn't put it on with this page. An earlier one, 4.03-M4, we did, with a card reader as here (some of the steps have been reworked since), and we went back from it over USB. What you do is at your own risk.";
/** What an update takes with it, whoever's file it is. */
export const ERASES = "Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code.";
const CV = "Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes.";
const NOTED: Tick = { id: "noted", text: "I have noted my settings" };
export const LABEL_MEANS =
  "Nobody has yet taken a Pyramid through these steps from this page. The same firmware files run on our own Pyramid. What you do is at your own risk.";

export interface Tick {
  id: string;
  text: string;
}
export type StepId = "fit" | "risk" | "usb" | "before" | "see" | "backup" | "ready" | "file" | "put" | "flash" | "ask" | "play" | "end";
export interface Step {
  id: StepId;
  /** rows of the checklist this answers */ rows: readonly string[];
  title: string;
  text: readonly string[];
  /** to be done one after the other */ list?: readonly string[];
  /** the same by hand, where the page can't do it: said instead of `text` and `list` in a browser that can't */ handText?: string;
  byHand?: readonly string[];
  mac?: string;
  windows?: string;
  /** under a heading of its own, after what the page itself shows in this step */ more?: { title: string; text: readonly string[] };
  /** every one is needed before going on */ ticks?: readonly Tick[];
  /** one of these is needed */ oneOf?: readonly Tick[];
}

// ---------------------------------------------------------------- the steps

// What has to be said of a card that only a card reader sees. Over USB the page measures it and asks nothing (installer.ts).
const LITTLE: Tick = { id: "under4gb", text: "What is on the card, with what I copy back, is less than 4 GB" };
const SMALL: Tick = { id: "small", text: "The card is 4 GB or smaller" };
const FRESH: Tick = { id: "fresh", text: "I have formatted it, and nothing is on it yet" };
/** They are about one card, in one Pyramid: asked again when another is connected. */
export const OF_THE_CARD: readonly string[] = [LITTLE.id, SMALL.id, FRESH.id];
/** True only while somebody says so: never kept over a reload of the page (kept.ts), but asked again. */
export const ONLY_NOW: readonly string[] = [...OF_THE_CARD, "cardback", "stopped", "cardin"];
/** Asked after a reload when the file had been put on the card before it. */
export const STILL: Readonly<Record<Via, string>> = {
  reader: "PyraOs.bin on the card had been checked, and the card is in the Pyramid now",
  usb: "The page had said that the file is on the card, and the card is still in the Pyramid",
};
const LOW_WORDS = "The part of the Pyramid that takes PyraOs.bin at power-on reads right only in the first 4 GB of a card, whatever firmware is on. Is your card 4 GB or smaller? Then there is nothing to do here.";
const FORMAT_WORDS = [
  "Is it larger, or don't you know? Then, once the card is copied, format it (FAT32), and put nothing on it yet. That erases everything on it. Or take another card, of 4 GB or less.",
  "That there is little on it doesn't help: on a card that was fuller once, a small file can land far up.",
];
const FIT: Step = {
  id: "fit",
  rows: ["B1"],
  title: "Is this for you?",
  text: [
    "For a Squarp Pyramid that runs PyraOS 4.03, the last version Squarp made. Not for a Hapax, a Hermod or any other box.",
    "We use it on an MK1. Squarp says that MK2 and MK3 have the same electronics; we haven't tried them.",
    "To see the version, hold 2ND and press FX, then choose INFO. If it is older, first put Squarp's own 4.03 on in the way their page describes, and come back.",
    "You need the Pyramid's SD card and, this first time, a card reader: Squarp's firmware can't take a file over USB. Later updates go over the USB lead.",
    "Allow half an hour or more: copying the card and setting your settings again take longer than the update itself.",
    "Your projects are on the card and stay as they are, and the Pyramid plays as before.",
    `${ERASES} You set them again afterwards: a later step says what to note.`,
    `${CV} If you can't do that, don't update.`,
    "Keep this tab open until the end. If it is loaded again, the page still knows the step and your ticks, but asks for the file again.",
  ],
  ticks: [
    { id: "is403", text: "INFO says 4.03" },
    { id: "reader", text: "I have its SD card and a card reader" },
  ],
};
const FIT_USB: Step = {
  id: "fit",
  rows: ["B1"],
  title: "Is this for you?",
  text: [
    `For a Pyramid that already has our firmware, 4.03-M3, M4 or M5, and is connected to this page. This puts ${OURS} on.`,
    "What is new in it: the Pyramid catches SysEx dumps from other gear at MIDI IN or USB and saves them on its card, and sends such files again from its card. For you if you keep sounds or settings of other units as SysEx.",
    "What it mends: a read error on a failing card can no longer spoil the files beside the one being saved. Next to 4.03-M3 also: SAVE and LOAD say so when the card fails, where the Pyramid used to hang, and projects on a card with more than 4 GB on it are safe.",
    `${ERASES} Take photos of the SETTINGS pages before you begin, and of the tracks' names and channels if they aren't in a project.`,
    `${CV} If you can't do that, don't update.`,
    "The page looks for itself whether there is room for the file in the first 4 GB of the card, and stops before anything is changed if there isn't: what takes the file at power-on couldn't read it there. Then it says what to do. If there are more than about 3 GB on the card, that is mostly this: copy the card to the computer, format it, do the update with little on it, and copy the rest back afterwards.",
    "No card reader is needed: the page puts the file on the card over USB. Reckon on a few minutes. You will need Squarp's PyraOs.bin 4.03 again, since the page can't keep a copy of it.",
  ],
  ticks: [
    { id: "stopped", text: "The Pyramid is stopped, and SAVE/LOAD isn't open on it (LIVE closes it)" },
    { id: "cardin", text: "The card is in, and it stays in until the page says so" },
    NOTED,
  ],
};
const RISK: Step = {
  id: "risk",
  rows: ["B2", "R1", "R2"],
  title: "What can go wrong",
  text: [
    NEW_FILE_WORDS,
    "What is replaced is the Pyramid's own program, and with it the saved settings and the CV tuning go. It happens only when you switch on with the big encoder held down. The part that does this at power-on is not in the file and is never changed by it. So a program that doesn't start can always be replaced in the same way, with ours or with Squarp's.",
    "Don't switch off or pull the lead or the card while it is updating. If it happens all the same: switch on again with the encoder held.",
    "Nothing needs to be opened. This isn't made, checked or supported by Squarp, and they no longer give support for the Pyramid.",
  ],
  ticks: [{ id: "risk", text: "I understand, and do this at my own risk" }],
};
const RISK_USB: Step = { ...RISK, text: [LABEL_MEANS, ...RISK.text.slice(1)] };
const USB_ON: Step = {
  id: "usb",
  rows: ["B3", "B6"],
  title: "Switch USB on, and note your settings",
  text: [
    "With USB off, this page can't reach the Pyramid. It looks at that setting only when it is switched on.",
    "The update erases the settings, and they can't be copied to a computer. So take photos, but only after USB is on: then they show it as it must be afterwards.",
  ],
  list: [
    "Hold 2ND and press FX to open SETTINGS, choose MISC, and set USB to ON.",
    "In SETTINGS > SAVE choose SAVE TRACKS, then SAVE SETTINGS. Without that the setting is lost at power-off. Take care not to choose RESET SETTINGS there: it doesn't ask, and it erases the tuning of the CV outputs.",
    "Now take photos of the SETTINGS pages, and of the tracks' names and channels if they aren't in a project.",
  ],
  ticks: [{ id: "usbon", text: "USB is ON, and I have noted my settings" }],
};
const BACKUP: Step = {
  id: "backup",
  rows: ["B3"],
  title: "Copy your card first",
  text: [
    "Switch the Pyramid off, put its card in the computer and copy everything on it to a new folder, the BACKUP folder too. This is everything you made on it.",
    "The update doesn't touch your projects. The copy is for a card that fails, and because the next step may have you format it.",
  ],
  oneOf: [
    { id: "copied", text: "I copied the whole card, and opened the copy to look" },
    { id: "nothing", text: "There is nothing on the card that I want to keep" },
  ],
};
const BACKUP_USB: Step = {
  id: "backup",
  rows: ["B3"],
  title: BACKUP.title,
  text: [
    "Save the whole card to this computer: the Card tab does it over USB, or use a card reader.",
    "The update doesn't touch your projects. The copy is for a card that fails, and for the case that it has to be formatted.",
  ],
  oneOf: BACKUP.oneOf ?? [],
};
const FORMAT = {
  mac: "Once the card is copied, to format it: open Disk Utility, choose the card itself (View > Show All Devices shows it) and press Erase. Take MS-DOS (FAT) as the format and Master Boot Record as the scheme.",
  windows: "Once the card is copied, to format it: right-click it in the File Explorer, choose Format, and take FAT32 as the file system, not exFAT. For a card of more than 32 GB Windows may not offer FAT32 there. Then take another card, of 4 GB or less.",
};
const READY: Step = {
  id: "ready",
  rows: ["B3", "R4"],
  title: "Make the card ready",
  text: [LOW_WORDS, ...FORMAT_WORDS],
  ...FORMAT,
  oneOf: [SMALL, FRESH],
};
const USED_SPACE = {
  mac: "With the card in the computer, click it in the Finder and press Command I: the line Used says how much is on it.",
  windows: "With the card in the computer, right-click it in the File Explorer and choose Properties: the line Used space says how much is on it.",
};
const LOSES_ITS_WAY = "Squarp's firmware loses its way past the first 4 GB of a card: what lies there it reads and writes in the wrong place, at the start of the card. Ours doesn't.";
const FURTHER_UP = "Squarp's firmware puts each new thing further up than the last. So on a large card it can get there in time with little on it: there a card of 4 GB or less is the safe one.";
const READY_STOCK: Step = {
  ...READY,
  rows: ["W4", "R4"],
  text: [LOW_WORDS, ...FORMAT_WORDS, `${LOSES_ITS_WAY} So there must be less than 4 GB on the card altogether, also after you have copied the rest back.`, FURTHER_UP, "With a card reader the page can't measure the card: it goes by what you say here."],
  mac: `${USED_SPACE.mac} ${FORMAT.mac}`,
  windows: `${USED_SPACE.windows} ${FORMAT.windows}`,
  ticks: [LITTLE],
};
const FILE_WORDS = "Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip.";
const FILE_OURS: Step = {
  id: "file",
  rows: ["B4", "R3"],
  title: "Get PyraOS 4.03 from Squarp",
  text: [
    `${FILE_WORDS} Then choose it here.`,
    "We may not give you Squarp's firmware, so the page makes ours from your copy: it checks that the file is exactly 4.03, adds our changes and checks that the result is exactly ours. All of it happens in this tab. Nothing is uploaded.",
  ],
  mac: "It lands in Downloads. If you have downloaded it before, the new one is called PyraOs (1).bin or similar: here that does no harm.",
  windows: "It lands in Downloads, maybe shown as PyraOs without .bin. If you have downloaded it before, the new one is called PyraOs (1).bin: here that does no harm.",
};
const FILE_STOCK: Step = {
  id: "file",
  rows: ["W4", "R3"],
  title: "Choose Squarp's PyraOs 4.03",
  text: [
    "If you put our firmware on with this page and a card reader, you have it already: PyraOs-stock.bin, on the card or in your copy of the card. Choose that.",
    `If not: ${FILE_WORDS.replace(/^D/, "d")} The page checks that what you choose is exactly Squarp's 4.03.`,
  ],
};
const EJECT = "Eject the card, and put it in the Pyramid while that is switched off.";
const NAMED = "It must be called exactly PyraOs.bin there: PyraOs (1).bin, PyraOs.bin.bin or PyraOs.bin.txt are not found.";
const REST = "If you formatted the card, copy the rest back now, but not the PyraOs.bin that is in your copy.";
const LOOK = "Press Look at the file on the card, and choose PyraOs.bin there: the page checks it.";
const NAMES = {
  mac: "The card must be FAT32, which a Mac calls MS-DOS (FAT). To see the whole name of a file, click it and press Command I.",
  windows: "The card must be FAT32, not exFAT: right-click it and choose Properties. To see whole file names, switch on File name extensions in the View menu.",
};
/** What the step says when the owner brought our finished file: then there is none of Squarp's to put beside it. */
export const ONLY_OURS = {
  text: "Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts PyraOs.bin on it, the finished one, reads it back and says whether it is right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-old.bin.",
  hand: "This browser can't write to the card for you, so you copy PyraOs.bin yourself. In Chrome or Edge on a computer the page does it.",
  save: `Save the file to the card itself, not into a folder. If it lands in Downloads, copy it over. ${NAMED}`,
  back: "You chose our finished file, so the page has none of Squarp's to give you. If there is no PyraOs-stock.bin on the card, put your copy of Squarp's file there under that name: it is your way back.",
} as const;
const PUT_OURS: Step = {
  id: "put",
  rows: ["B5", "R3"],
  title: "Put the finished file on the card",
  text: [
    "Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts two files on it: PyraOs.bin, the finished one, and PyraOs-stock.bin, Squarp's own, which is your way back. It reads both back and says whether they are right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-old.bin.",
  ],
  list: [
    "Choose the card itself and not a folder on it. The browser asks whether this page may change files there: allow it.",
    "If you formatted the card, copy the rest back afterwards, but not the PyraOs.bin that is in your copy.",
    EJECT,
  ],
  handText: "This browser can't write to the card for you, so you copy two files yourself: PyraOs.bin, the finished one, and PyraOs-stock.bin, Squarp's own, which is your way back. In Chrome or Edge on a computer the page does it.",
  byHand: [
    "If there is a PyraOs.bin on the card, rename it to PyraOs-old.bin.",
    `Save both files to the card itself, not into a folder, PyraOs.bin first. If they land in Downloads, copy them over. ${NAMED}`,
    LOOK,
    REST,
    EJECT,
  ],
  ...NAMES,
  ticks: [{ id: "cardback", text: "My files are on the card, PyraOs.bin too, and the card is in the Pyramid" }],
};
const PUT_STOCK: Step = {
  ...PUT_OURS,
  rows: ["W4", "R3"],
  title: "Put Squarp's file on the card",
  text: ["Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts the file you just chose on it as PyraOs.bin, reads it back and says whether it is right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-pyram0d.bin."],
  handText: "This browser can't write to the card for you, so you copy the file yourself. In Chrome or Edge on a computer the page does it.",
  byHand: [
    "If there is a PyraOs.bin on the card, rename it to PyraOs-pyram0d.bin, or delete it.",
    `Save the file to the card itself, not into a folder. If it lands in Downloads, copy it over. ${NAMED}`,
    LOOK,
    REST,
    EJECT,
  ],
};
const PUT_USB: Step = {
  id: "put",
  rows: ["B5", "R3"],
  title: "Put the file on the card over USB",
  text: [
    "The page writes the file under another name, reads it back whole, and only then gives it its real name. The file that was there is kept as PyraOs-old.bin. Before and after, it looks whether the file lies in the first 4 GB of the card, where it can be read at power-on. It takes some minutes.",
    "Leave the panel alone and the card in while it runs. With 4.03-M3, pulling the card makes the Pyramid hang until it is switched off. Close its SAVE/LOAD page first, with LIVE.",
    "You can stop at any time but the last few seconds. The Pyramid keeps running on what it has, and starting again goes on where it was.",
  ],
};
const FLASH_LIST = [
  "Switch the Pyramid off.",
  "Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.",
  "Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.",
  "Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.",
  "Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.",
];
const SAVED = "then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.";
const FLASH_OURS: Step = {
  id: "flash",
  rows: ["B5", "B6"],
  title: "Switch on with the big encoder held down",
  text: [`At the end INFO must say ${SHOWS.ours.name} and PYRAOS ${SHOWS.ours.version}. ${SHOWS.ours.note} The name is on the display at power-on too, but only for a moment.`],
  list: [
    ...FLASH_LIST,
    `Set your SETTINGS again from your photos, but MISC > USB to ON whatever they show, ${SAVED}`,
    "Was USB not ON after the update? Then switch off and on once more: the Pyramid looks at it only at power-on. On our own Pyramid it was ON by itself.",
  ],
};
const FLASH_STOCK: Step = {
  id: "flash",
  rows: ["W4"],
  title: "Switch on with the big encoder held down",
  text: [`At the end INFO must say ${SHOWS.stock.version}, without PYRAM0D and without M3.`],
  list: [...FLASH_LIST, `Set your SETTINGS again from your photos, ${SAVED}`],
};
const ASK_OURS: Step = {
  id: "ask",
  rows: ["B6", "B7"],
  title: "Is it there?",
  text: ["Connect the Pyramid's USB socket to this computer, with a lead that carries data. Then let the page ask it which firmware it has. Use Chrome or Edge; no driver is needed."],
};
const ASK_STOCK: Step = {
  id: "ask",
  rows: ["W4"],
  title: "Is it gone?",
  text: ["If the Pyramid is connected, let the page ask it. Squarp's firmware doesn't answer this page, so no answer is the right one. Without a USB lead you can pass this by: what the display says is enough."],
};
const PLAY: Step = {
  id: "play",
  rows: ["B8"],
  title: "First light",
  text: ["If something that sounds is connected, turn it down first."],
  list: [
    "Open the Panel tab. The Pyramid's own screen and lights are there.",
    "Press LIVE there: the Pyramid changes to LIVE mode.",
    "Press PLAY, watch the lights run, and press STOP.",
    "Open the Card tab and save the whole card to this computer: from now on that goes without a card reader.",
  ],
};
const BEFORE: Step = {
  id: "before",
  rows: ["W4", "R1", "R4"],
  title: "Before you go back",
  text: [
    "Going back gives you Squarp's firmware exactly as it was. Projects saved with ours load as before. What goes is this page, which can no longer see or reach the Pyramid, and with it sending and catching SysEx.",
    `${ERASES} Take photos of the SETTINGS pages first.`,
    `${CV} If you can't do that, stay on the firmware you have.`,
    "Copy the card to the computer first, in a card reader or over USB with the Card tab.",
    GONE_READER,
  ],
  ticks: [
    { id: "copied", text: "I have a copy of everything on the card that I want to keep" },
    NOTED,
    { id: "risk", text: "I understand, and do this at my own risk" },
  ],
};
const SEE: Step = {
  id: "see",
  rows: ["W4", "B7", "R2"],
  title: "What do you see?",
  text: ["It can most likely be put right: the part that takes a new file runs before the firmware, and an update never changes it. Find yours in the table, and try what it says. Copy the card before you format it: that erases your projects on it."],
  more: {
    title: "If that didn't help: put Squarp's own firmware on",
    text: [
      "The next steps do that. You need the Pyramid's card, or any other one, and a card reader.",
      `${ERASES} So they are gone after these steps. ${CV}`,
      LABEL_MEANS,
    ],
  },
  ticks: [
    { id: "copied", text: "I have a copy of everything on the card that I want to keep" },
    { id: "risk", text: "I understand, and do this at my own risk" },
  ],
};
/** Of the table, for one that doesn't start: those that show nothing first, then what is on the display. */
export const STARTS: readonly TroubleId[] = ["dark", "ready-to-jump", "write-error", "no-file", "card-pulled", "still-old"];
const END: Step = {
  id: "end",
  rows: ["W4"],
  title: "Back on Squarp's firmware",
  text: [
    "Load a project and play it. PyraOs.bin can stay on the card: it is used only when the encoder is held at power-on.",
    "To put ours on again, start at the first step.",
  ],
};
const BEFORE_USB: Step = {
  ...BEFORE,
  text: [
    ...BEFORE.text.map((t) => (t === GONE_READER ? GONE : t)),
    `${LOSES_ITS_WAY} So the page measures the card itself before it changes anything: it stops when there are more than 3.5 GB on it, when anything at all lies past the first 4 GB, or when Squarp's file wouldn't lie in them, where it can be read at power-on. Then it says what to do. On a card of 16 GB the look takes a minute or two, on a larger one longer.`,
    FURTHER_UP,
  ],
};
const PLAN: Readonly<Record<Route, Readonly<Record<Via, readonly Step[] | null>>>> = {
  install: { reader: [FIT, RISK, USB_ON, BACKUP, READY, FILE_OURS, PUT_OURS, FLASH_OURS, ASK_OURS, PLAY], usb: null },
  update: { reader: null, usb: [FIT_USB, RISK_USB, BACKUP_USB, FILE_OURS, PUT_USB, FLASH_OURS, ASK_OURS, PLAY] },
  back: { reader: [BEFORE, READY_STOCK, FILE_STOCK, PUT_STOCK, FLASH_STOCK, ASK_STOCK, END], usb: [BEFORE_USB, FILE_STOCK, { ...PUT_USB, rows: ["W4", "R3"] }, FLASH_STOCK, ASK_STOCK, END] },
  recover: { reader: [SEE, READY_STOCK, FILE_STOCK, PUT_STOCK, FLASH_STOCK, ASK_STOCK, END], usb: null },
};
/** null: that way doesn't exist. A unit with Squarp's firmware takes no file over USB, and one that doesn't start takes none either. */
export const stepsOf = (route: Route, via: Via): readonly Step[] | null => PLAN[route][via];
/** Said on every step while a demo unit is there. */
export const DEMO_WORDS = "Demo: the files are made up, and a real Pyramid is never sent one.";

// ---------------------------------------------------------------- nothing happens

export type Source = "our unit" | "an owner" | "Squarp" | "emulator" | "code";
export const SOURCE_WORDS: Readonly<Record<Source, string>> = {
  "our unit": "seen on our own Pyramid",
  "an owner": "an owner's report, not seen by us",
  Squarp: "from Squarp's own instructions",
  emulator: "seen with the firmware running in an emulator",
  code: "read from the firmware, never seen",
};
export type TroubleId = "off-on" | "still-old" | "no-answer" | "bad-file" | "ready-to-jump" | "no-file" | "write-error" | "dark" | "half-way" | "card-pulled" | "save-failed" | "load-failed" | "cv" | "settings";
export interface Trouble {
  id: TroubleId;
  see: string;
  /** most likely first */ try: readonly string[];
  source: Source;
  /** offered as a start in "It doesn't start any more" */ start?: true;
}
export const TROUBLES: readonly Trouble[] = [
  {
    id: "off-on",
    see: `INFO says ${SHOWS.ours.name}, but the page doesn't see the Pyramid`,
    try: ["Switch it off and on once more, without the encoder.", "Set SETTINGS > MISC > USB to ON, choose SAVE SETTINGS, and switch it off and on: it looks at that only at power-on.", "It may be another port. Choose the Pyramid's own, for both directions. Not sure which? Pull its USB lead: the one that goes from the list is it.", "Try another USB lead: some only charge.", "Close other music programs: one of them may have the port."],
    source: "our unit",
  },
  {
    id: "still-old",
    see: "INFO still shows the old firmware: the update didn't start",
    try: ["Switch off, hold the big encoder down first, then switch on, and keep holding.", "Look at the file: exactly PyraOs.bin, in the card itself and not in a folder.", "Look at the card: FAT32 and not exFAT.", "Copy the card, format it (FAT32), and put only PyraOs.bin on it. Or try another card."],
    source: "Squarp",
    start: true,
  },
  {
    id: "no-answer",
    see: "The page says that nothing answers",
    try: ["Look in SETTINGS > INFO (hold 2ND and press FX). Without PYRAM0D or M3 there, it is Squarp's firmware, which doesn't answer.", "USB may have been OFF at power-on: set it to ON, choose SAVE SETTINGS, and switch off and on.", "Use Chrome or Edge, and allow MIDI when it asks.", "Try another lead, straight to the computer."],
    source: "code",
  },
  {
    id: "bad-file",
    see: "The page doesn't take the file you chose",
    try: ["Download 4.03 again from Squarp's page: every version there is called PyraOs.bin.", "Choose the file as it was downloaded, not one that a program has opened and saved."],
    source: "code",
  },
  {
    id: "ready-to-jump",
    see: "It stops at READY TO JUMP, with a line that starts with JUMPING TO",
    try: ["Copy the card to the computer, format it (FAT32), and put only PyraOs.bin on it. Then again with the encoder held.", "Try another card."],
    source: "an owner",
    start: true,
  },
  {
    id: "no-file",
    see: "It says that it finds no card or no PyraOs",
    try: ["Push the card in until it clicks.", "Look at the name: exactly PyraOs.bin, not in a folder.", "Try another card, of 4 GB or less. Or copy this one to the computer, and only then format it as FAT32."],
    source: "code",
    start: true,
  },
  {
    id: "write-error",
    see: "It says ERASE ERROR or FLASH ERROR",
    try: ["Switch off, and on again with the encoder held.", "Use the power supply and not a USB port for it.", "Try Squarp's own file."],
    source: "code",
    start: true,
  },
  {
    id: "dark",
    see: "The display stays dark, or it stays on its first picture",
    try: ["Put Squarp's PyraOs.bin on another card, of 4 GB or less, and switch on with the encoder held. With no other card: copy this one to the computer first, then format it (FAT32) and put only that file on it.", "Try another power supply.", "If the display stays dark with the encoder held too, the update isn't what is in the way: one owner had that, and no cause was found. It may need a repair."],
    source: "an owner",
    start: true,
  },
  {
    id: "half-way",
    see: "Putting the file on over USB stopped half-way",
    try: ["Start it again: it goes on from what is on the card. Until it says that it is done, don't switch on with the encoder held.", "With a card reader: if PyraOs.bin is missing, rename PyraOs-old.bin to it. That is the file you had."],
    source: "emulator",
  },
  {
    id: "card-pulled",
    see: "The Pyramid hangs after the card was pulled out",
    try: ["Switch it off and on. Squarp's firmware and our 4.03-M3 wait for the card for ever; the later ones give up after a while and say so."],
    source: "emulator",
    start: true,
  },
  {
    id: "save-failed",
    see: "SAVE FAILED",
    try: ["Don't press SAVE again. The second one would put the half-made project in the place of the good copy in BACKUP.", "Use SAVE AS with a new name, or put in another card and save there.", "Later, with a card reader: the last good copy is in the BACKUP folder."],
    source: "emulator",
  },
  {
    id: "load-failed",
    see: "LOAD FAILED",
    try: ["What is in the Pyramid now is not the whole project: don't save it.", "Load it again. If it fails again, copy the card to a computer and try another card.", "It can take 20 seconds before it says so. If it never ends, switch it off: nothing on the card is changed."],
    source: "emulator",
  },
  {
    id: "cv",
    see: "The CV outputs are out of tune",
    try: ["The firmware was updated, RESET SETTINGS was chosen, or FX was held at power-on. Each of them erases the tuning, with Squarp's firmware too. Tune them again as the Pyramid's manual describes."],
    source: "code",
  },
  {
    id: "settings",
    see: "The settings are gone after an update",
    try: ["Every update erases them, with Squarp's file too. Set them again, and choose SAVE TRACKS and then SAVE SETTINGS."],
    source: "code",
  },
];

// ---------------------------------------------------------------- what to know about 4.03-M6

export interface Limit {
  text: string;
  source: Source;
}
export const LIMITS: readonly Limit[] = [
  { text: "After SAVE FAILED, don't press SAVE again: use SAVE AS with a new name, or another card. A second SAVE replaces the good copy in BACKUP with the half-made one.", source: "emulator" },
  { text: "After LOAD FAILED, load again and don't save: the project in the Pyramid is not whole.", source: "emulator" },
  { text: "LOAD can take 20 seconds to say that it failed. A bad spot in the middle of a track can keep it going for ever, as with Squarp's firmware: switch it off, the card is not changed.", source: "emulator" },
  { text: "SAVE doesn't notice that the card is full, as with Squarp's firmware.", source: "code" },
  { text: "What takes an update at power-on reads right only in the first 4 GB of a card, with every firmware. Over USB the page sees to it; with a card reader, copy a larger card to the computer, then format it, and put PyraOs.bin on it before anything else.", source: "code" },
  { text: "Every firmware update erases the saved SETTINGS, the saved track names and the tuning of the CV outputs, with Squarp's file too.", source: "code" },
  { text: "A dump that begins just after the end of another one, on the same WAITING page, can be saved as .BAD though it is whole. Press STOP, and pad 2 again.", source: "code" },
  { text: "A project that is loaded at power-on (AUTOLOAD) and comes in damaged is not reported.", source: "code" },
];
