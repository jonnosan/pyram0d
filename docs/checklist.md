# The checklist

What a complete page for a device with our own firmware must have, and how far this one is. "Demo" means: gone through on the demo unit, by `tests/browser.py`
in headless Chrome at 1280 and 390 px. **On our Pyramid** (25 Dec 2026) W6, W7, W10 and most of A1 to A4 were gone through as well, through a MIDI interface and a studio network; and by its owner, from the public address, on Windows with a direct lead: back to Squarp's 4.03 (the file put on over USB), and from there to 4.03-M4 with a card reader (W3, W4, B1 to B8). **Since 26 Dec the page puts 4.03-M6 on:** that, and sending and catching SysEx, were gone through on the demo unit only; the firmware's part of them was tried on our Pyramid with our own tools. Not done on a unit: updating over USB, going back with a card reader, recovery. A gap is named in its row.

| State | Means |
|---|---|
| demo | built, and gone through on the demo unit |
| built | built; the last column says what was not gone through |
| part | something of the row is missing |
| open | not there |

## The page (W)

| ID | Part | State | How it is, and what is missing |
|---|---|---|---|
| W1 | Start screen | demo | one line and three ways in. Without MIDI in the browser the demo comes first |
| W2 | Demo unit | demo | keys, screen, lights, card, faults; starts with 4.03-M6, M5, M4, M3 or the original firmware; always labelled; its firmware files and projects are refused on a real unit. **Gap:** it is our own model and not the real firmware: assigning an encoder, custom chords and the drawing screen are missing, and some step modes are only shown; its box on the Panel tab and Help say so |
| W3 | Getting the firmware on | demo | rows B1 to B8 |
| W4 | Going back, and recovery | demo | with a card reader and over USB (there the page measures the card first); recovery begins with the table of what the owner sees. **Gaps:** our Pyramid went back once, over USB and from 4.03-M4; not yet from a later version, and not with a card reader. Recovery was gone through on the demo unit only |
| W5 | Every feature of the firmware | demo | panel, card, instrument names, SYX folder, sending and catching SysEx. **Gap:** sending to USB isn't offered, with the reason beside it; the Pyramid's own page does it. **Gap:** which Pyramid memory is free isn't asked before Listen: when there is too little, the Pyramid says so and the page repeats it |
| W6 | The front panel, live | part | screen, 35 lights, all keys and encoders; a press on the unit is seen within a second. **Gaps:** the panel is on its own tab and not on top of every view, as in the agreed mock-up (under 820 px the screen and DATA stay in sight while the keys go by); REC's own light colour isn't known; the touchpad's effect was never seen on a unit |
| W7 | Your data as files | part | projects and the whole card as zips, a project back, definition and .syx files both ways. **Gaps:** the unit's settings and CV tuning can't be read; a whole backup goes back only with a card reader. A file in the SYX folder is removed as a project is: its copy first. **Gap:** not one whose name has letters that the page can't send; it says so |
| W8 | Help, with credits | demo | rows H1 to H9 |
| W9 | MIDI log | demo | rows L1 to L5 |
| W10 | Connection | demo | in the header at all times; the causes when nothing answers; goes on by itself after a lost lead or a restart. Tried on made-up MIDI ports: silent, taken, unplugged, refused, a second tab. **Gap:** USB OFF is named, but no button can put it right, since the page reaches the unit only through USB |
| W11 | "Untested" labels | demo | one table, `src/tried.ts`; the page, the README and INSTALL.md are held to it by a test |
| W12 | Offers only what the unit has | demo | by version, for M3 to M6; sending and catching only when the unit's own list of them is there too, laid out as this page knows it. An unknown version gets a notice on every tab and the way on (back to Squarp's with a card reader, then ours); the page goes on asking whether it is there, and calls and writes nothing |

## Getting the firmware on (B)

| ID | Step | State | How it is, and what is missing |
|---|---|---|---|
| B1 | Is this for me? | demo | models, version, what is needed, how long. MK2 and MK3 are untested and said to be |
| B2 | Risks, plainly | demo | with a tick before going on |
| B3 | Back up first | demo | the card in a computer, copied in a step of its own before the one that may have it formatted; with our firmware on, also over USB. The settings can't be saved, and every update erases them and the CV tuning, Squarp's own too (read from the start-up updater): the page says so before the first tick, asks for photos once USB is on, and has them set again after |
| B4 | Get the image legally | demo | link to Squarp's page, SHA-256 before and after, all in the tab. With Squarp's real file the browser made the right file, by SHA-256. With a card reader, Next waits until the page has looked at the file on the card or the owner says that it can't. In a browser that can't write to a card the page gives both files to put on by hand, ours and Squarp's |
| B5 | Install | demo | with a card reader; updates over USB with progress, time left and Stop. Over USB nobody is asked about 4 GB: before anything is changed the page works out from the card's own records where the new file will lie, and it says that it is done only when every cluster of the file lies in the first 4 GB, which is as far as the start-up updater reads right. Gone through on the demo and on the emulated 4.03-M3 and M4 with a made-up 16 GB card. **Gap:** what the display shows while it updates, and for how long, isn't known: the words say to wait for the start screen. **Gap:** on a FAT16 card whose first folder is nearly full, the old file's name (PyraOs-old.bin) needs three free entries side by side; taking files with short names off one by one may not make them |
| B6 | Check it took | demo | what the display shows and what the unit answers, both |
| B7 | Nothing happens | demo | a table, each row with where we know it from. Gone through: wrong name, damaged file, no encoder held, no second restart, stopped, lead pulled |
| B8 | First use | demo | on to the panel, then the backup |

## Before our own unit has been there and back (R)

| ID | Condition | State | |
|---|---|---|---|
| R1 | Labelled UNTESTED ON A UNIT, at the owner's own risk | demo | on every way, and in INSTALL.md |
| R2 | The way back can't be damaged | built | the start-up updater isn't in the file, and the fence refuses every address but the fixed list and borrowed memory. From reading the firmware, not from a trial |
| R3 | What is sent is checked | demo | SHA-256 of both files; over USB each block by CRC and the whole file read back |
| R4 | What the original can't undo is put right first | part | a card with more than 4 GB on it, or an update file that lies past the first 4 GB. Over USB the page measures: it looks where the file will lie and lies, and going back it also adds up the files (it stops above 3.5 GB) and asks the card's table whether anything at all lies past 4 GB. On a FAT16 card it looks first whether the root takes the new names. With a card reader it can't: there the owner says, after the copy, that the card is one of 4 GB or less or that it was just formatted; and going back also that less than 4 GB is on it. The ticks can be taken back, and are asked again when another unit is connected. **Gaps:** with a card reader it trusts the owner. Later on Squarp's firmware can still get past 4 GB on a larger card, since it puts each new thing further up: the page says so and can't prevent it. That a freshly formatted card takes the first file low is what we expect of a computer, not tried |
| R5 | The demo runs every step first, failures included | demo | install, update, back and recovery. The card step runs the same code as for a real card, with a folder or a copy chosen by mistake, and a formatted card. **Gap:** the demo can't be made to not start: recovery is gone through on one that does |

## The help page (H)

| ID | Section | State | What is missing |
|---|---|---|---|
| H1 | Start | demo | Firefox was used on our unit on 27 Dec 2026, with its permission given by a setting and not by its own window |
| H2 | Controls | demo | and what each button does, as a list and as tooltips. From Squarp's guide, the 4.03 code and an emulator: not every one was tried on a unit |
| H3 | The Pyramid with our firmware | demo | |
| H4 | Firmware | demo | in one section with H3 |
| H5 | Limits | demo | |
| H6 | Nothing happens? | demo | |
| H7 | More | built | **Gap:** the link to this page's source leads nowhere until the repository is public. No link was opened in a test |
| H8 | Credits | demo | |
| H9 | Privacy | demo | what is kept in the browser is named, the firmware steps in the tab too: way, step and ticks, not the file. The test fails if the page asks for anything outside itself |

## The MIDI log (L)

| ID | Must | State | What is missing |
|---|---|---|---|
| L1 | Both directions, time, hex, meaning in words | demo | |
| L2 | Regular reading and card work as counting lines, a switch shows all | part | **Gap:** card work stays one line with the switch on too |
| L3 | Size limit, Clear, Copy as text | demo | |
| L4 | Taken at the port | built | in the one place where every message passes; by reading the code |
| L5 | File blocks by size, not contents; no serial numbers | built | port names aren't copied either |

## Behaviour

| ID | What | State | What is missing |
|---|---|---|---|
| A1 | Nothing destroyed without asking | demo | a project or a definition file is removed only after its copy was saved or the owner says that it is there; a removal that was cut off goes on with the copy that was kept, and what is left of a project never gets that copy's name; a replaced definition file stays on the card as `NAME.old`, and that is said also when the change was stopped. 4.03-M3 writes only where the card's records show that it stays in the first 4 GB |
| A2 | Only a ping before our firmware has answered | demo | seen on made-up ports |
| A3 | Long jobs survive accidents | part | screen kept awake, a warning before closing (also while files are written to a card in the computer), a notice at the next connection. a hidden tab says so in its title and on the page, and the job goes on. A unit switched off and on in a job is found out before anything more is called or written: after every missed answer and every pause of more than 2 s the borrowed memory is first proved to be ours still. Tried with the restart at every message of six jobs. A stall in a card job is waited for, up to about 3 s, and doesn't end it (made-up unit, 0.7 to 2.5 s). **Gaps:** hidden was only told to the page, not tried with a tab really in the background; the test doesn't close the tab in a job |
| A10 | The page's card work and the Pyramid's own keep out of each other's way | built | On every version the Pyramid does nothing else during a card routine, not even its MIDI clock, as in its own SAVE. So the page refuses card work while clock goes out though the Pyramid is stopped (SYNC STOP on SEND CLOCK, with clock on for A, B or USB), and says which setting to change. From 4.03-M5 on, before each card routine the helper looks whether the Pyramid has the card for SAVE/LOAD, is asked to mount it, or is in the middle of that; then it calls nothing, the job ends, and what it had begun is named. The start is one call, and the end is one. A start that fails is tried 4 times in all. M3 and M4 have no such guard and one try: there SAVE/LOAD has to stay closed, and only the page's words say so. **On our Pyramid with our own tool, 27 Dec 2026**, with the form before this one, which let the clock go on: the guard held with SAVE/LOAD opened at 61 moments, but 7 of 420 starts failed, against 0 of 400 with the helper of M3 and M4. So the card work is done in the firmware's critical section again. The form that is in now: tried with SAVE/LOAD opened at every call of five jobs and at every message of one, mounted a step at a time (made-up unit, demo unit), and at 17 moments of a start and an end against the whole emulated 4.03-M6. **This form on our Pyramid, 27 Dec 2026**, with our own tool: 0 of 400 starts failed, SAVE/LOAD opened at 61 moments of a job and at three of a write without a clash, 1.8 MB read right; and with this page a project and a .syx file put on, read back and removed. **Gaps:** how long the start holds the clock up isn't measured with it on a lead (a start takes 0.02 to 0.15 s; 0.02 to 0.17 s with the one before); that MIDI coming in during a routine may get lost is only read from the code |
| A9 | Sending and catching survive accidents | demo | the unit goes on by itself, and the page follows its status, never an assumption. Gone through: the page loaded again with a dump unsaved, somebody at the unit's own buttons, answers lost (nothing is asked twice), silent and back, a click that didn't get through, switched off, a full card, no card. Before each STOP or LIVE that the page presses to close the unit's page, it asks what runs there: somebody may have begun a dump that very moment, and STOP would throw it away. While the unit listens at USB nothing but questions and the pages' own entries go out, or they would end up in the dump. **Gaps:** a dump that was lost because the Pyramid was switched off while the page was closed isn't mentioned; hidden tabs only by reading the code |
| A4 | Held keys are let go | built | what stays held is named in the header on every tab, with a button to let go. A release that couldn't go out is sent when the unit answers again, however often it falls silent (demo unit). On closing the tab, also the keys whose release is still on its way: the code is there, not tried in a browser. **Gap:** closed in the moment after a longer silence, before the page has read the version again, it sends nothing. **Gap:** 2ND latched while the link is already silent shows as held though nothing was sent, until it is pressed again (the drawn panel takes no pointer then). **Gap:** 2ND latched at the moment the tab goes, in a browser that keeps the page to come back to: it may go down after its release |
| A5 | One tab at a time, no change of port by itself | demo | |
| A6 | No raw poke or call | built | `src/fence.ts` and its tests |
| A7 | 390 px, a low window, the keyboard, a clean console | demo | the focus goes with the firmware steps; the smallest print on the panel is 10.5 px. Of the drawn controls only one key was worked by keyboard alone. After a card job the focus goes back to where it was, and a question before removing has it. No real screen reader was tried |
| A11 | Tabs have addresses, and Back | demo | `#card`, `#help-nothing` and so on. While a unit is connected, or files are being written to a card in the computer, Back never leaves the page. **Gap:** tried by script; a browser may skip an entry that was made without a click, so Back by hand, on Android above all, has still to be seen |
| A12 | Names not kept yet | demo | the browser asks before a reload while an instrument name is neither on the card nor on the computer |
| A8 | Works on a phone | open | touch is only Chrome's imitation of it |

## Before a real unit

1. **Open since 26 Dec: a review of the page's card work as it is now** (the two helpers in `src/map.ts`, the one for M5 and later in `firmware/card-helper-m5.s` being mostly new, and in the critical section since 27 Dec; `run`, `write`, `crc` and `piece` in `src/memory.ts`, `mount`, `fat`, `once` and `end` in `src/card/files.ts`, `remove` in `src/files/shelf.ts`). Before it, the review of all code that writes to a unit: `src/memory.ts`, `src/fence.ts`, `src/unit/`, `src/card/`, `src/firmware/installer.ts`, `src/files/desk.ts`, `editor.ts`, `shelf.ts`, `traffic.ts`. Since the last one: sending and catching SysEx (`src/librarian.ts`, `src/files/traffic.ts`, the entries in `src/fence.ts` and `src/memory.ts`, the first look at a unit in `src/unit/index.ts`), and the new firmware file. Before that: the rule for borrowed memory (`src/memory.ts`), `src/card/place.ts` with one more routine of the firmware (it reads a sector of the card) and one more pointer.
2. Somebody who didn't build it goes from W1 to B8 on the demo, with only the page's words.
3. Then on our own Pyramid: connect and read, with 4.03-M6 first of all the card (the list, a project read, a small file put on, read and removed), then some hundred starts of the card, none of which may fail; then SYNC STOP on SEND CLOCK with clock on MIDI A, which has to be refused; keys, card (first of all `low` on a file that is there, which only reads: FatFs's records were seen in the emulator and not yet on a unit), and there and back from the public address. Labels go one by one. For sending and catching: a file out of MIDI A to a unit that shows it, a dump from a unit at MIDI IN twice and the two files the same, one over USB with the panel tab open, the page loaded again with a dump unsaved.
