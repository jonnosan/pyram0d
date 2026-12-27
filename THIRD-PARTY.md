# Whose work is in this

## In the built page

| ID | What | Licence | Where |
|---|---|---|---|
| B1 | [Preact](https://preactjs.com/) 11.2.0, Copyright (c) 2015-present Jason Miller | MIT, below | `node_modules/preact` |
| B2 | [jtx-panel-kit](https://github.com/jonnosan/jtx-panel-kit), Copyright (c) 2026 Jonno Downes | MIT, below | the MIDI port, the session, the panel drawing, the log, the installer's parts |

## Used to make it, not in it

| ID | What | Licence |
|---|---|---|
| D1 | [Vite](https://vite.dev/) and [Vitest](https://vitest.dev/) | MIT |
| D2 | [TypeScript](https://www.typescriptlang.org/) | Apache-2.0 |
| D3 | [@types/node](https://github.com/DefinitelyTyped/DefinitelyTyped) | MIT |
| D4 | [Playwright for Python](https://playwright.dev/python/), in the browser test | Apache-2.0 |

## Squarp's

Squarp, Pyramid and PyraOS are Squarp Instruments' names, used only to say what this page works with. Nothing of their firmware is in the repo or the page:
`src/firmware/patch-4.03-M4.json` holds our own bytes, and for theirs a place, a length and a SHA-256. The owner's copy of their file is changed in the
owner's browser. The panel is our own drawing, the demo unit's screens and font are ours.

## Facts and examples

| ID | From | What |
|---|---|---|
| E1 | [jtx-remote](https://github.com/jonnosan/jtx-remote) | the messages and codes; the tests hold this page to it |
| E2 | [squarp.community, a user's update](https://squarp.community/t/10230) | what cures READY TO JUMP |
| E3 | The MIDI Association's public list of makers' numbers | the short table in `src/files/makers.ts` |
| E4 | [PaxDAT](https://github.com/desolationjones/PaxDAT) | the example of a panel for the Hapax whose user brings the firmware; no code of it is here |

## Preact's licence

    The MIT License (MIT)

    Copyright (c) 2015-present Jason Miller

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
