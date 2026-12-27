# pyram0d

Work a Squarp Pyramid from the browser: its screen, lights, buttons, encoders and SD card, over one USB lead. It also has the Pyramid send SysEx files from its card and catch
dumps from other gear. It needs our free add-on to
PyraOS 4.03 on the unit, and the page puts that on, updates it, and takes it off again. Everything can be tried first on a demo unit, with no Pyramid.

**Tried on our own Pyramid, an MK1, with this page:** the panel, the card, sending and catching SysEx, instrument names and a whole-card backup, all with 4.03-M6; putting an earlier version (4.03-M4) on with a card reader, and going back from it over USB. **Not yet with this page:** putting the newest version (4.03-M6) on, and going back from it. Not at all: updating over USB with the page, going back with a card reader, one that doesn't start any more, an MK2 or MK3. The firmware file it makes is, byte for byte, the one that runs on our own Pyramid.

**Every firmware update of a Pyramid erases its saved SETTINGS and the tuning of its CV outputs**, also one with Squarp's own file. The steps say what to note first.

Not made, checked or endorsed by Squarp Instruments; Squarp, Pyramid and PyraOS are theirs. None of their firmware, pictures or texts is here: where our
changes meet their file, the repo holds a place, a length and a SHA-256, and the owner brings the file. At your own risk.

- **Putting the firmware on, and going back:** [INSTALL.md](INSTALL.md), the steps of the page's Firmware tab
- **Source code of the firmware:** [firmware/](firmware/), with the script that builds the same file as the page
- **Something wrong?** [Report a bug](https://github.com/jonnosan/pyram0d/issues/new)
- **How to use it:** the page's Help tab, which opens without a unit
- **What each part of the page must do, and what is missing:** [docs/checklist.md](docs/checklist.md)
- **Whose work is in it:** [THIRD-PARTY.md](THIRD-PARTY.md)

## The page

| ID | Tab | What it does |
|---|---|---|
| P1 | Start | three ways in: your Pyramid, the demo unit, a Pyramid with its original firmware |
| P2 | Panel | the front panel, live: by mouse, touch and the computer's keys |
| P3 | Card | projects to the computer and back, the whole card as a zip |
| P4 | SysEx | the card's SYX folder: look inside a file, put files on, save them, take them off; send one out of MIDI A or B; catch a dump from MIDI IN or USB. The last two need our firmware 4.03-M6 (sending: M5) |
| P5 | Instruments | the definition files: names of controls and notes |
| P6 | Firmware | on, update over USB, back, and when it doesn't start |
| P7 | MIDI log | every message both ways, in words |
| P8 | Help | start, controls, limits, nothing happens?, what was tried, privacy, credits |

## What was tried

The labels on the page come from the same list, `src/tried.ts`. The demo unit doesn't count as a unit.

| ID | Part | On a Pyramid, through this page | How it was tried so far |
|---|---|---|---|
| T1 | Connecting over USB, losing the unit and finding it again | yes | On our Pyramid with a lead straight to a Windows computer and to a Mac, in Chrome; on the Mac also with the lead pulled out and put back, and with a second tab taking over, 27 Dec 2026. In Firefox 162 on the Mac the same, and the panel, SysEx and instrument names |
| T2 | Screen, lights, buttons, pads and encoders | yes | On our Pyramid, through a MIDI interface and a studio network: every pad and encoder, most keys |
| T3 | Touchpad | yes | On our Pyramid, through a MIDI interface and a studio network: a slide sent the two controllers assigned to X and Y |
| T4 | Reading files and projects off the card | yes | On our Pyramid with 4.03-M6, through a studio network, 27 Dec 2026: a project, the same byte for byte as our own tool reads it |
| T5 | Putting files and projects on the card, replacing and removing them | yes | On our Pyramid with 4.03-M6, through a studio network, 27 Dec 2026: a project put on, read back the same, and removed. Stopped and cut off in the middle: with firmware before 4.03-M5, and since then on the demo unit |
| T6 | Instrument names | yes | On our Pyramid with 4.03-M6 and a lead straight to a Mac, in Chrome, 27 Dec 2026: an instrument made, put on, read again and removed; switched on again, the Pyramid had loaded it |
| T7 | The SYX folder | yes | On our Pyramid with 4.03-M6, through a studio network, 27 Dec 2026: a file put on and read back the same. Before that, more than 200 real .syx files looked into |
| T8 | Sending a SysEx file from the Pyramid | yes | On our Pyramid with 4.03-M6 and a lead straight to a Mac, in Chrome, 27 Dec 2026: files of 200 to 60,000 bytes out of MIDI A and out of MIDI B, the same byte for byte at the other end of the lead, and one stopped half-way. With the page itself on MIDI IN and MIDI A: out of MIDI B, by the Pyramid's count |
| T9 | Catching a dump | yes | On our Pyramid with 4.03-M6 and a lead straight to a Mac, in Chrome, 27 Dec 2026: dumps of 6,470 and 119,000 bytes at MIDI IN, sent by a MIDI interface, on the card and back the same byte for byte. Over USB while the page was on MIDI IN and MIDI A: the same. No synth has sent one yet |
| T10 | Making the firmware file from Squarp's | yes | In Chrome on a Mac from Squarp's own file, 27 Dec 2026: 4.03-M6 with the right SHA-256, and our MK1 runs it |
| T11 | Putting the firmware on with a card reader | yes | 4.03-M6 on our MK1 that had Squarp's 4.03, every step, 27 Dec 2026: in Chrome on a Mac, with a 16 GB card, formatted. 4.03-M4 two days before, from a Windows computer |
| T12 | Updating over USB | yes | From 4.03-M5 to M6 on our MK1, every step, in Chrome on a Mac, 27 Dec 2026 |
| T13 | Going back to Squarp's firmware over USB | yes | From 4.03-M6 on our MK1, every step, in Chrome on a Mac, 27 Dec 2026. From 4.03-M4 two days before |
| T14 | When it doesn't start any more | yes | On our MK1, 27 Dec 2026: the card was pulled out while it flashed, and it stopped at READY TO JUMP. With the card in again and the encoder held it took the file and ran. The steps with a card reader were gone through too, on a Pyramid that did start |
| T15 | MK2 and MK3 | no | Not at all. Squarp says that their electronics are those of the MK1 |
| T16 | Taking a SysEx file off the card | yes | On our Pyramid with 4.03-M6, through a studio network, 27 Dec 2026: one file, its copy given first |
| T17 | Going back to Squarp's firmware with a card reader | yes | From 4.03-M6 on our MK1, every step, in Chrome on a Mac, with a 16 GB card, formatted, 27 Dec 2026 |
| T18 | Backing up the whole card | yes | On our Pyramid with 4.03-M6 and a lead straight to a Mac, in Chrome, 27 Dec 2026: 25 files, 2.7 MB, in 7 and a half minutes; the nine files that we have copies of were the same |

## Working on it

    npm ci
    npm run dev                 # http://localhost:5173
    npm test                    # unit tests
    npm run build               # dist/, and dist/pyram0d-demo.html: the demo unit alone in one file that opens from a disk
    npm run browser             # goes through the built page in Chrome (needs uv); pictures in shots/

| ID | Where | What |
|---|---|---|
| F1 | `src/contracts.ts` | where the parts meet: read this first |
| F2 | `src/map.ts`, `src/fence.ts`, `src/memory.ts` | the fixed list of addresses, the fence round it, and the only code that makes messages for a unit |
| F3 | `src/protocol.ts`, `src/keys.ts` | the messages and the panel's codes, tested against `tests/vectors/` (from jtx-remote's Python) |
| F4 | `src/panel.json`, `src/panel.ts` | every key, pad, encoder and light, in a wide and a narrow layout |
| F5 | `src/model.ts`, `src/app.tsx`, `src/views/` | which unit there is, the frame, the tabs |
| F6 | `src/unit/` | the unit: connecting, reading, keys, the log's words |
| F13 | `src/librarian.ts`, `src/files/traffic.ts` | the firmware's own two SysEx pages: their status and words; sending and catching with them |
| F7 | `src/demo/` | the demo unit; `pages.ts` is its two SysEx pages |
| F8 | `src/card/`, `src/files/` | the card, definition and SysEx files; `src/card/place.ts`: where on the card a file will lie, or lies |
| F9 | `src/firmware/` | making the firmware file, installing, going back; `tools/make_patch.py` writes the patch data |
| F12 | `firmware/` | the firmware's own source, and its build |
| F10 | `src/tried.ts` | the one table of labels |
| F11 | `jtx-panel-kit` (a package, at one commit) | the port, the session, one tab at a time, the drawing, the log, the parts of the installer, the page's frame and look |

Some tests need the maker's firmware, or an emulator that is in no public place. They read these from the environment, and are skipped without them:

| ID | Tests | What they need |
|---|---|---|
| E1 | `firmware-patch` | `PYRAOS_STOCK`: Squarp's 4.03. With `PYRAOS_M6`, our image, the two are also compared byte for byte |
| E2 | `unit-emulator`, `card-emulator`, `place-emulator` | `PYRAMID_EMU`: that emulator's folder. `PYRAOS_IMAGE`: a 4.03-M6 file; M4 does too. `PYRAOS_M3`, a 4.03-M3 file, adds the half of the last one that shows what M3 does past 4 GB |
| E3 | `traffic-emulator` (sending and catching) | `PYRAMID_SYSEX`: the folder of the emulator that runs the whole firmware. `PYRAMID_PYTHON`: its Python. `PYRAOS_M6` |

Licence: [MIT](LICENSE). The licence covers this project's own code and drawings. It gives no rights in the firmware of the Squarp Pyramid (PyraOS), which belongs to Squarp Instruments and is not in this repository.
