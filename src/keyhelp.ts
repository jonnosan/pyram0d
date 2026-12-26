/** What each control does, in our own words, for somebody who has no manual beside them: the tooltips of the drawn panel and the list in Help. The
 *  names are the panel's. What each does is from our own map of its menus: Squarp's guide, the 4.03 code and an emulator, and on our own Pyramid
 *  the modes, FX, SETTINGS and SAVE/LOAD. */
import { SHORTCUTS } from "./views/keyboard.js";

export interface Does {
  /** the key's names in panel.json that this is about */ ids: readonly string[];
  /** as on the panel */ name: string;
  does: string;
  /** with 2ND held */ second?: string;
}
export const DOES: readonly Does[] = [
  { ids: ["live"], name: "LIVE", does: "LIVE mode: play and record. Pads 1 to 8 are piano keys, 9 to 16 play chords, scales or repeats.", second: "metronome on or off" },
  { ids: ["step"], name: "STEP", does: "STEP mode: each pad is a step of the track. Hold it and turn DATA to choose notes, chords, Euclidean rhythms, effects or controllers.", second: "DATA visits only the notes or controllers that are used" },
  { ids: ["track"], name: "TRACK", does: "TRACK mode: the pads mute tracks and bring them back. Hold it and press a pad to choose the track you work on.", second: "the track's options" },
  { ids: ["seq"], name: "SEQ", does: "SEQ mode: the pads start sequences, each a set of tracks that play. Hold it and press a pad to go there at once." },
  { ids: ["fx"], name: "FX", does: "The effects of this track, up to five.", second: "SETTINGS" },
  { ids: ["assign"], name: "ASSIGN", does: "Hold it and move an encoder or the touchpad, to choose what that one controls. A short press in STEP mode: the encoders then change notes and steps." },
  { ids: ["disp"], name: "DISP", does: "Another view of the mode you are in. Once more goes back.", second: "in STEP mode, the page follows what plays" },
  { ids: ["bpm"], name: "BPM", does: "Tap the tempo, or hold it and turn DATA.", second: "with DATA too: the new tempo waits until you let go of 2ND" },
  { ids: ["solo"], name: "SOLO", does: "Hold it and press a pad to hear only that track. In STEP mode it is eSTEPS: the length of a Euclidean rhythm.", second: "copy" },
  { ids: ["channel"], name: "CHANNEL", does: "The track's MIDI channel: hold it and turn DATA. In STEP mode it is eFILLS: how many hits a Euclidean rhythm has.", second: "paste" },
  { ids: ["zoom"], name: "ZOOM", does: "How fine the 16 steps are: hold it and turn DATA. In STEP mode it is VELOCITY: how hard new notes are played.", second: "delete, with no question" },
  { ids: ["length"], name: "LENGTH", does: "How long the track is: hold it and turn DATA. In STEP mode it is WIDTH: how long new notes last.", second: "undo; once more: redo" },
  { ids: ["time"], name: "SIGNATURE", does: "The track's time signature: hold it and turn DATA. In STEP mode it is OFFSET: how late in its step a new note starts.", second: "SAVE/LOAD: projects, and the pages for SysEx" },
  { ids: ["prev"], name: "<", does: "By mode: an octave down, the page before, or the tracks or sequences before.", second: "in STEP mode, moves the notes a step to the left" },
  { ids: ["next"], name: ">", does: "By mode: an octave up, the next page, or the next tracks or sequences.", second: "in STEP mode, moves the notes a step to the right" },
  { ids: ["second"], name: "2ND", does: "Hold it, and another button does its second job." },
  { ids: ["record"], name: "Record", does: "LIVE mode: record. STEP mode: one note or several on a step. TRACK mode: whether the sequence keeps your mutes.", second: "in LIVE mode, records over what is there" },
  { ids: ["stop"], name: "Stop", does: "Stop. Once more: back to the start, and all notes off." },
  { ids: ["play"], name: "Play and pause", does: "Play, and pause.", second: "in LIVE mode, notes go on after you let go: HOLD, then RELATCH, then off" },
  { ids: Array.from({ length: 16 }, (_, i) => `pad${i + 1}`), name: "Pads 1 to 16", does: "By mode: a key or a smart pad, a step, a track, or a sequence.", second: "STEP mode: mutes the step. TRACK mode: mutes the track at once" },
  { ids: ["enc"], name: "DATA", does: "Turn it to choose or to change what the screen shows; press it to say yes." },
  { ids: ["enc1", "enc2", "enc3", "enc4", "enc5"], name: "Encoders 1 to 5", does: "Yours to assign, to a controller or to an effect. On an effect's own page they change its values.", second: "on the effects page, a press switches that effect on or off" },
  { ids: ["touch"], name: "Touchpad", does: "Two more to assign: X to the right, Y up." },
];

const CAP: Readonly<Record<string, string>> = { Enter: "Enter", Space: "Space", ShiftLeft: "Shift" };
/** The computer's key for one control; "" for none. */
export function computerKey(id: string): string {
  const code = [...SHORTCUTS].find(([, k]) => k === id)?.[0] ?? "";
  return CAP[code] ?? code.replace(/^(Digit|Key)/, "");
}
/** For the list: a row may stand for several controls. */
export const computerKeys = (d: Does) => (d.ids[0] === "pad1" ? "1 to 8, Q to I" : d.ids[0] === "enc" ? "arrows, Enter" : d.ids.map(computerKey).filter(Boolean).join(", "));
/** The tooltip, after the control's name. */
export function hintOf(id: string): string {
  const d = DOES.find((x) => x.ids.includes(id)), key = computerKey(id);
  return d ? `${d.does}${d.second ? ` With 2ND: ${d.second}.` : ""}${key ? ` Computer key: ${key}` : ""}`.replace(/\.$/, "") : "";
}
