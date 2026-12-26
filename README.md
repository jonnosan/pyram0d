# pyram0d

Work a Squarp Pyramid from the browser: its screen, lights, buttons, encoders and SD card, over one USB lead. It also has the Pyramid send SysEx files from its card and catch
dumps from other gear. It needs our free add-on to
PyraOS 4.03 on the unit, and the page puts that on, updates it, and takes it off again. Everything can be tried first on a demo unit, with no Pyramid.

**Tried on our own Pyramid, an MK1, with this page:** the panel, the card with firmware before 4.03-M5, putting an earlier version (4.03-M4) on with a card reader, and going back from it over USB. **Not yet with this page:** the card with 4.03-M5 or M6, where a new piece of code keeps the page's work and the Pyramid's own SAVE/LOAD apart; sending and catching SysEx, and putting the newest version (4.03-M6) on; the firmware's part of the last two was tried on that Pyramid with our own tools. Not at all: updating over USB with the page, going back with a card reader, one that doesn't start any more, an MK2 or MK3. The firmware file it makes is, byte for byte, the one that runs on our own Pyramid.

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
| T1 | Connecting over USB, losing the unit and finding it again | yes | On our Pyramid with a lead straight to a Windows computer, in the browser; losing it and finding it again through a MIDI interface and a studio network |
| T2 | Screen, lights, buttons, pads and encoders | yes | On our Pyramid, through a MIDI interface and a studio network: every pad and encoder, most keys |
| T3 | Touchpad | yes | On our Pyramid, through a MIDI interface and a studio network: a slide sent the two controllers assigned to X and Y |
| T4 | Reading files and projects off the card, and the backup | no | On our Pyramid, through a MIDI interface and a studio network, with firmware before 4.03-M5: projects, the same byte for byte as our own tool reads them; the backup of a whole card was not run to its end. Since then the page's work on the card was changed, for 4.03-M5 and M6 most of all. A first form of that, run by our own tool, failed at 7 of 420 starts on our Pyramid; the form that is in the page now was tried on the demo unit and against our firmware in an emulator only |
| T5 | Putting files and projects on the card, replacing and removing them | no | On our Pyramid, through a MIDI interface and a studio network, with firmware before 4.03-M5: also stopped, and cut off in the middle. Since then the page's work on the card was changed, for 4.03-M5 and M6 most of all. A first form of that, run by our own tool, failed at 7 of 420 starts on our Pyramid; the form that is in the page now was tried on the demo unit and against our firmware in an emulator only |
| T6 | Instrument names | no | On our Pyramid, through a MIDI interface and a studio network, with firmware before 4.03-M5: a file read, changed, put back and read again; the changed name was not looked at on its display. Since then the page's work on the card was changed, for 4.03-M5 and M6 most of all. A first form of that, run by our own tool, failed at 7 of 420 starts on our Pyramid; the form that is in the page now was tried on the demo unit and against our firmware in an emulator only |
| T7 | The SYX folder | no | On our Pyramid, through a MIDI interface and a studio network, with firmware before 4.03-M5: a file put on and read; more than 200 real .syx files looked into. Since then the page's work on the card was changed, for 4.03-M5 and M6 most of all. A first form of that, run by our own tool, failed at 7 of 420 starts on our Pyramid; the form that is in the page now was tried on the demo unit and against our firmware in an emulator only |
| T8 | Sending a SysEx file from the Pyramid | no | On the demo unit, with failures. The firmware's part on our Pyramid with our own tools: whole files over USB; what leaves MIDI A and B was not looked at on a lead |
| T9 | Catching a dump | no | On the demo unit, with failures. The firmware's part on our Pyramid with our own tools: dumps up to 119,000 bytes over USB, on its card byte for byte the same; MIDI IN not with another unit yet |
| T10 | Making the firmware file from Squarp's | no | 4.03-M6: off line, byte for byte the file that runs on our Pyramid. 4.03-M4 was made in the browser and put on it |
| T11 | Putting the firmware on with a card reader | no | 4.03-M6: every step on the demo unit. 4.03-M4 on our MK1, from a Windows computer, with a freshly formatted card, by the steps as they were on 25 Dec 2026 |
| T12 | Updating over USB | no | Every step, with failures, on the demo unit; where the file comes to lie on the card, against our firmware running in an emulator |
| T13 | Going back to Squarp's firmware over USB | no | From 4.03-M4 on our MK1: Squarp's file put on by the page, then switched over. From 4.03-M6: every step on the demo unit. Since then the page's work on the card was changed, for 4.03-M5 and M6 most of all. A first form of that, run by our own tool, failed at 7 of 420 starts on our Pyramid; the form that is in the page now was tried on the demo unit and against our firmware in an emulator only |
| T14 | When it doesn't start any more | no | Every step, with failures, on the demo unit |
| T15 | MK2 and MK3 | no | Not at all. Squarp says that their electronics are those of the MK1 |
| T16 | Taking a SysEx file off the card | no | On the demo unit, with failures |
| T17 | Going back to Squarp's firmware with a card reader | no | Every step, with failures, on the demo unit |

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
| F11 | `kit/` | a copy of jtx-panel-kit from one commit; changed only there, then `tools/take-kit.sh` |

Some tests need the maker's firmware, or an emulator that is in no public place. They read these from the environment, and are skipped without them:

| ID | Tests | What they need |
|---|---|---|
| E1 | `firmware-patch` | `PYRAOS_STOCK`: Squarp's 4.03. With `PYRAOS_M6`, our image, the two are also compared byte for byte |
| E2 | `unit-emulator`, `card-emulator`, `place-emulator` | `PYRAMID_EMU`: that emulator's folder. `PYRAOS_IMAGE`: a 4.03-M6 file; M4 does too. `PYRAOS_M3`, a 4.03-M3 file, adds the half of the last one that shows what M3 does past 4 GB |
| E3 | `traffic-emulator` (sending and catching) | `PYRAMID_SYSEX`: the folder of the emulator that runs the whole firmware. `PYRAMID_PYTHON`: its Python. `PYRAOS_M6` |

Licence: [MIT](LICENSE).
