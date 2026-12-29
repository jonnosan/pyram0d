"""Goes through the built page in headless Chrome, on the demo unit, at 1280 and 390 px and in a low window, and through the single demo file.
Fails on anything wrong in the console, on sideways scroll, and on whatever would have crashed a real unit.

No MIDI device can be reached: every page gets a made-up `requestMIDIAccess` before its own code runs.

    npm run build && uv run --no-project --with playwright python tests/browser.py
    PYRAOS_STOCK=/path/to/PyraOs.bin ...     also makes the real firmware file in the browser (skipped without)
    PYRAOS_M6=/path/to/our/PyraOs.bin ...    also brings our finished file instead of Squarp's (skipped without)
    ONLY=site-390 ...                        one of the runs
"""
import functools
import hashlib
import http.server
import io
import json
import os
import threading
import time
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
ONLY = os.environ.get("ONLY")
STOCK, FINISHED = os.environ.get("PYRAOS_STOCK"), os.environ.get("PYRAOS_M6")
bad = 0

# Two ports. `window.fakeMidi`: "silent" answers nothing; anything else is the version a unit with our add-on says it has.
FAKE_MIDI = """
window.fakeMidi = window.fakeMidi ?? 'silent'; window.midiSent = [];
delete window.showSaveFilePicker; Window.prototype.showSaveFilePicker && delete Window.prototype.showSaveFilePicker;
(() => {
  const ears = new Set(), states = new Set();
  const input = { id: 'i1', name: 'Made-up port', state: 'connected', open: async () => {}, addEventListener: (_, f) => ears.add(f), removeEventListener: (_, f) => ears.delete(f) };
  const output = { id: 'o1', name: 'Made-up port', state: 'connected', open: async () => { if (window.fakeMidi === 'taken') throw new Error('taken') }, send: (d) => {
    const m = [...d]; window.midiSent.push(m);
    if (['silent', 'taken'].includes(window.fakeMidi) || m[2] !== 0x50) return;
    const num = (a, n) => m.slice(a, a + n).reduce((v, b) => v * 128 + b, 0), at = num(3, 5) - 0x0809b000, n = num(8, 2);
    const mem = [0xc0, 0xb2, 1, 0xb5, 0, 0, ...[...window.fakeMidi].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0];
    const out = [0xf0, 0x7d, 0x51]; for (let i = 0; i < n; i++) out.push((mem[at + i] ?? 0) >> 4, (mem[at + i] ?? 0) & 15);
    setTimeout(() => ears.forEach((f) => f({ data: Uint8Array.from([...out, 0xf7]) })), 2);
  } };
  window.portGone = (gone) => { input.state = output.state = gone ? 'disconnected' : 'connected'; states.forEach((f) => f({})) };
  const access = { inputs: new Map([['i1', input]]), outputs: new Map([['o1', output]]), addEventListener: (_, f) => states.add(f), removeEventListener: (_, f) => states.delete(f) };
  window.otherPort = (there) => { for (const [m, id] of [[access.inputs, 'i2'], [access.outputs, 'o2']]) there ? m.set(id, { ...(id === 'i2' ? input : output), id, name: 'The other lead' }) : m.delete(id); states.forEach((f) => f({})) };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { if (window.fakeMidi === 'refused') throw new DOMException('no', 'NotAllowedError'); return access } });
})();
"""


def check(what, ok):
    global bad
    bad += not ok
    print("  ok  " if ok else "  FAIL", what, flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "dist")))
threading.Thread(target=srv.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{srv.server_port}/index.html"


class Visit:
    """One visitor: a fresh browser profile, and what every step of the walk needs."""

    def __init__(self, browser, url, width, height, name):
        print(name, flush=True)
        self.name, self.width, self.height, self.n = name, width, height, 0
        self.ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, accept_downloads=True)
        self.ctx.add_init_script(FAKE_MIDI)
        if url.startswith("http"):
            self.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=url.rsplit("/", 1)[0])
        self.errors, self.p = [], self.ctx.new_page()
        self.p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.p.on("console", lambda m: m.type in ("error", "warning") and self.errors.append(m.text))
        self.p.on("request", lambda r: None if r.url.startswith(("http://127.0.0.1", "file:", "blob:", "data:")) else self.errors.append(f"asked for {r.url}"))
        self.p.set_default_timeout(15000)
        self.p.goto(url)

    def shot(self, what, full=True):
        self.n += 1
        self.p.screenshot(path=str(SHOTS / f"{self.name}-{self.n:02d}-{what}.png"), full_page=full)
        wide = self.p.evaluate("document.documentElement.scrollWidth - innerWidth")
        if wide > 0:
            check(f"{what}: no sideways scroll ({wide} px too wide)", False)

    def tab(self, t):
        self.p.click(f"#tab-{t}")

    def text(self, sel):
        return self.p.locator(sel).inner_text()

    def wait(self, sel, has=None, ms=15000):
        l = self.p.locator(sel, has_text=has) if has else self.p.locator(sel)
        l.first.wait_for(timeout=ms)
        return l

    def until(self, js, ms=8000):
        # not wait_for_function: it needs eval, which the page's content policy rightly refuses
        end = time.monotonic() + ms / 1000
        while not self.p.evaluate(js):
            if time.monotonic() > end:
                return False
            self.p.wait_for_timeout(50)
        return True

    def tick_all(self):
        for t in self.p.locator(".step-body > .tick input").all():
            if t.get_attribute("type") == "checkbox" or not self.p.locator(".step-body > .tick input[type=radio]:checked").count():
                t.check()

    def next(self):
        self.p.click("#step-next")

    def clean(self):
        m = self.p.locator("#demo-mistakes")
        check("nothing that would have crashed a real unit" + (f": {m.inner_text()}" if m.count() else ""), m.count() == 0)

    def end(self):
        wide = self.p.evaluate("document.documentElement.scrollWidth - innerWidth")
        check(f"no sideways scroll at the end ({wide})", wide <= 0)
        check(f"nothing in the console {self.errors[:3]}", not self.errors)
        self.ctx.close()


def panel(v):
    p = v.p
    now = lambda has, ms=6000: v.until(f"document.querySelector('#now')?.textContent.includes({json.dumps(has)})", ms)
    key = lambda c: p.locator(f'.panel [data-code="{c}"]')
    check(f"connected, state in words: {v.text('#now')}", now("mode"))
    check("the lights are there", v.until("document.querySelectorAll('.panel .glow').length > 1"))
    picture = lambda: p.evaluate("document.querySelector('.panel .pixels')?.innerHTML ?? ''")
    check("the screen shows something", v.until("(document.querySelector('.panel .pixels')?.innerHTML.length ?? 0) > 200"))
    before = picture()
    key(0xF1 << 8).click()
    check("STEP by mouse: the mode follows", now("STEP mode"))
    p.wait_for_timeout(600)
    check("and the screen with it", picture() != before)
    lit = lambda c: "lit" in (key(c).get_attribute("aria-label") or "")
    p.wait_for_timeout(300)
    check("its light too", lit(0xF1 << 8))
    if v.width > 500:
        p.mouse.move(2, 2)
        p.locator("body").click(position={"x": 3, "y": 3})
        p.keyboard.press("Space")
        check("Space is PLAY", now("Playing"))
        p.wait_for_timeout(1200)
        v.shot("playing", False)
        key(0xB3 << 8).click()
        check("STOP by mouse", now("Stopped"))
        p.keyboard.press("Space")
        check("Space is PLAY also right after a click on another key", now("Playing"))
        key(0xB3 << 8).click()
        now("Stopped")
        # by the keyboard alone: the drawn key that has the focus is pressed, not PLAY
        p.keyboard.press("Tab")
        key(0xF3 << 8).focus()
        p.keyboard.press("Space")
        check("SEQ by the keyboard alone", now("SEQ mode") and "Stopped" in v.text("#now"))
        p.mouse.click(3, 3)
        # 2ND held by Shift, FX by mouse: the settings
        p.keyboard.down("Shift")
        p.wait_for_timeout(350)
        check("Shift holds 2ND", "down" in (key(0xB0 << 8).get_attribute("class") or ""))
        p.keyboard.up("Shift")
    else:
        key(0xB4 << 8).tap()
        check("PLAY by touch", now("Playing"))
        key(0xB3 << 8).tap()
        check("STOP by touch", now("Stopped"))
    key(0xF0 << 8).click()
    now("LIVE mode")
    p.click("#stay")
    key(0xB0 << 8).click()
    p.wait_for_timeout(400)
    check("2ND stays held", key(0xB0 << 8).get_attribute("aria-pressed") == "true")
    was = picture()
    key(0xF4 << 8).click()
    p.wait_for_timeout(900)
    check("2ND and FX: another picture", picture() != was)
    v.shot("settings")
    v.tab("card")
    check(f"2ND held is said on another tab too: {v.text('#held')}", "2ND" in v.text("#held"))
    v.tab("panel")
    check("still held", key(0xB0 << 8).get_attribute("aria-pressed") == "true")
    p.click("#held")
    check("let go from the header", v.until("!document.querySelector('#held')"))
    p.click("#stay")
    key(0xB0 << 8).click()
    p.wait_for_timeout(400)
    p.click("#release")
    p.wait_for_timeout(300)
    check("let go of everything", key(0xB0 << 8).get_attribute("aria-pressed") == "false")
    p.click("#stay")
    key(0xF0 << 8).click()
    p.wait_for_timeout(500)
    key(0xF0 << 8).click()
    # the encoders: a drag turns, a click presses, the arrow keys turn DATA
    big = p.locator(".panel .encoder").first
    big.scroll_into_view_if_needed()
    b = big.bounding_box()
    was = picture()
    x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    p.mouse.move(x, y)
    p.mouse.down()
    for i in range(8):
        p.mouse.move(x, y - 6 * i)
        p.wait_for_timeout(15)
    p.mouse.up()
    p.wait_for_timeout(900)
    turned = picture()
    big.click()
    p.wait_for_timeout(900)
    check("an encoder turned and clicked: the screen changed", picture() != was or turned != was)
    # a hand that waits first, or drags down and right, turns it or does nothing: it never clicks
    p.evaluate("(e) => { window.presses = 0; new MutationObserver(() => { if (e.classList.contains('down')) window.presses++ }).observe(e, { attributes: true }) }", big.element_handle())
    for path in (((0, -30),), ((10, 10), (20, 20))):
        p.mouse.move(x, y)
        p.mouse.down()
        p.wait_for_timeout(700)
        for dx, dy in path:
            p.mouse.move(x + dx, y + dy)
        p.mouse.up()
        p.wait_for_timeout(500)
    check("an encoder that is dragged is never pressed", p.evaluate("window.presses") == 0)
    big.click()
    p.wait_for_timeout(500)
    check("one that is clicked is", p.evaluate("window.presses") > 0)
    t = p.locator(".panel .touch")
    t.scroll_into_view_if_needed()
    b = t.bounding_box()
    p.mouse.move(b["x"] + 20, b["y"] + 20)
    p.mouse.down()
    p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=6)
    p.mouse.up()
    p.wait_for_timeout(400)
    check("the touchpad, tried on a unit, has no label any more", "UNTESTED" not in p.locator("text=The touchpad sends").inner_text())
    with p.expect_download() as d:
        p.click("#picture")
    check(f"the screen as a picture: {d.value.suggested_filename}", Path(d.value.path()).read_bytes()[:4] == b"\x89PNG")
    # somebody at the unit itself
    p.locator("#demo-box summary").click()
    p.click("#demo-hand-play")
    check("PLAY pressed on the unit, seen here within a second", now("Playing", 1000))
    key(0xB3 << 8).click()
    now("Stopped")
    p.check("#fault-lead")
    v.wait("#silent")
    check("lead out: it says so", "doesn't answer" in v.text("#silent"))
    v.tab("help")
    p.wait_for_timeout(300)
    p.click("#tab-card")
    check("and at once on a tab opened later", p.locator("#silent").count() == 1)
    v.tab("panel")
    p.evaluate("document.querySelector('#demo-box').open = true")
    v.shot("silent")
    p.uncheck("#fault-lead")
    check("lead in: it goes on by itself", v.until("!document.querySelector('#silent')") and now("mode"))
    p.click("#demo-off")
    check("switched off: it says so", v.until("document.querySelector('#silent')?.textContent.includes('switched off')"))
    p.click("#demo-on")
    check("switched on: it goes on by itself", now("mode", 12000))
    p.check("#fault-lose")
    for c in (0xF1, 0xF2, 0xF3, 0xF0):
        key(c << 8).click()
        p.wait_for_timeout(250)
    check("one answer in 25 lost: still there", now("LIVE mode", 8000))
    p.uncheck("#fault-lose")
    p.wait_for_timeout(700)
    v.clean()
    v.shot("panel")
    if v.width > 1000:
        p.evaluate("scrollTo(0, 0)")
        b = p.locator(".unit").bounding_box()
        check(f"the whole panel fits the window ({b['y'] + b['height']:.0f} of {v.height})", b["y"] + b["height"] <= v.height)
    letters = p.evaluate("""[...document.querySelectorAll('.panel text')].filter((t) => t.textContent.trim()).map((t) => {
      const s = t.ownerSVGElement, m = s.getScreenCTM(); return [Math.round(10 * parseFloat(getComputedStyle(t).fontSize) * m.a) / 10, t.textContent] }).sort((a, b) => a[0] - b[0])[0]""")
    check(f"smallest print on the panel: {letters}", letters[0] >= 10.4)
    out = p.evaluate("""(() => { const s = document.querySelector('.panel').getBoundingClientRect();
      return [...document.querySelectorAll('.panel text')].filter((t) => { const r = t.getBoundingClientRect(); return r.width && (r.left < s.left - 1 || r.right > s.right + 1) }).map((t) => t.textContent) })()""")
    check(f"no print beyond the drawing {out}", not out)
    small = min(min(e.bounding_box()[k] for k in ("width", "height")) for e in p.locator(".panel .key").all())
    check(f"smallest key {small:.0f} px", small >= 28)


def card(v):
    p = v.p
    v.tab("card")
    p.click("#card-read")
    v.wait("#projects")
    check(f"projects read: {v.text('#projects tbody').split()[0]}", "NIGHTBUS" in v.text("#projects"))
    with p.expect_download() as d:
        p.get_by_role("button", name="Save NIGHTBUS to the computer").click()
    z = Path(d.value.path()).read_bytes()
    names = zipfile.ZipFile(io.BytesIO(z)).namelist()
    check(f"a project as {d.value.suggested_filename}: {len(names)} files", d.value.suggested_filename == "demo-NIGHTBUS.zip" and "PYRA_NIGHTBUS/core.pyr" in names)
    with p.expect_download(timeout=40000) as d:
        p.click("#card-backup")
    whole = zipfile.ZipFile(io.BytesIO(Path(d.value.path()).read_bytes()))
    check(f"the whole card as {d.value.suggested_filename}: {len(whole.namelist())} files, all whole", whole.testzip() is None and "PyraOs.bin" in whole.namelist())
    pick = p.locator("#card-pick + input")
    pick.set_input_files({"name": "a.zip", "mimeType": "application/zip", "buffer": z})
    p.click("#wait-put-0")
    v.wait(".files-said.bad", "There is a project NIGHTBUS")
    check("a name that is taken is refused, nothing changed", True)
    p.fill("#wait-name-0", "SECOND")
    p.click("#wait-put-0")
    v.wait(".files-said", "SECOND is on the card")
    check("under another name it goes on", "SECOND" in v.text("#projects"))
    v.shot("card")
    check(f"how long it takes: {v.text('#card-time')[:70]}", "about" in v.text("#card-time"))
    # a tab in the background: the browser can't be made to hide one here, so the page is told that it is hidden
    hide = lambda how: p.evaluate(f"Object.defineProperty(document, 'visibilityState', {{ configurable: true, get: () => '{how}' }}); document.dispatchEvent(new Event('visibilitychange'))")
    with p.expect_download(timeout=60000) as d:
        p.click("#card-backup")
        v.wait(".files-said progress")
        hide("hidden")
        check(f"hidden while it works: {p.title()}", "Still working" in p.title() and p.locator("#hidden-job").count() == 1)
    check("the job went on to its end", zipfile.ZipFile(d.value.path()).testzip() is None and v.until("document.title.includes('ended')"))
    hide("visible")
    check("and the title is its own again", v.until("document.title.startsWith('pyram0d')"))
    pick.set_input_files({"name": "b.zip", "mimeType": "application/zip", "buffer": z[:200]})
    v.wait(".files-said.bad", "zip")
    check(f"a broken zip: {v.text('.files-said.bad')[:70]}", True)
    pick.set_input_files({"name": "a.zip", "mimeType": "application/zip", "buffer": z})
    p.fill("#wait-name-0", "SECOND")
    p.click("#wait-put-0")
    v.wait("#wait-clash-0", "There is a project SECOND")
    p.get_by_role("button", name="Remove SECOND").click()
    v.wait("#card-asking")
    p.click("#card-copy")
    v.wait("#card-keep")
    check("no removing before a copy was given", p.locator("#card-remove-yes").count() == 0)
    with p.expect_download() as d:
        p.click("#card-keep")
    v.wait("#card-remove-yes", "It is there")
    check("then it asks whether the copy is there, with the project still on the card", "SECOND" in v.text("#projects"))
    v.shot("card-remove")
    p.click("#card-remove-yes")
    v.wait(".files-said", "SECOND was removed")
    check("removed after a copy was given", "SECOND" not in v.text("#projects") and zipfile.ZipFile(d.value.path()).testzip() is None)
    check("and the waiting one isn't said to be there already any more", p.locator("#wait-name-0").count() == 1 and p.locator("#wait-clash-0").count() == 0)
    p.get_by_role("button", name="Drop", exact=True).click()
    # refusals and a pulled card
    v.tab("panel")
    if not p.locator("#demo-box").get_attribute("open"):
        p.evaluate("document.querySelector('#demo-box').open = true")
    p.click("#demo-hand-play")
    v.until("document.querySelector('#now')?.textContent.includes('Playing')")
    v.tab("card")
    v.wait("#card-shut", "playing")
    check(f"while it plays the card's buttons are dimmed, and it says why: {v.text('#card-shut')}", p.locator("#card-read").is_disabled() and p.locator("#card-backup").is_disabled())
    p.click("#card-shut-stop")
    check("stopped from there, they can be used", v.until("!document.querySelector('#card-read').disabled && !document.querySelector('#card-shut')"))
    v.tab("panel")
    v.until("document.querySelector('#now')?.textContent.includes('Stopped')")
    p.evaluate("document.querySelector('#demo-box').open = true")
    p.check("#fault-card")
    v.tab("card")
    p.click("#card-read")
    v.wait(".files-said.bad", ms=30000)
    check(f"card out: {v.text('.files-said.bad')[:80]}", "card" in v.text(".files-said.bad").lower())
    v.shot("card-out")
    v.tab("panel")
    p.evaluate("document.querySelector('#demo-box').open = true")
    p.uncheck("#fault-card")
    v.clean()


def sysex(v):
    p = v.p
    v.tab("sysex")
    p.click("#syx-read")
    p.locator(".pick", has_text="TUNING.SYX").click()
    v.wait("#syx-report")
    check(f"SysEx: {v.text('#syx-report').splitlines()[0]}", "all whole" in v.text("#syx-report"))
    p.locator("#syx-pick + input").set_input_files({"name": "mine.syx", "mimeType": "application/octet-stream", "buffer": bytes([0xF0, 0x7E, 0x7F, 6, 1, 0xF7])})
    v.wait(".files-said", "put on the card")
    check("a .syx file put on the card", p.locator(".pick", has_text="MINE.SYX").count() == 1 or p.locator(".pick", has_text="mine").count() == 1)
    p.locator(".pick", has_text="TUNINGS.SYX").click()
    v.wait("#syx-report", "20, all whole")
    check("a whole file can be sent, and it says which outputs and why not USB", p.locator("#syx-send").is_enabled() and p.locator("#syx-out option").count() == 2 and "Save to computer gives you the same" in v.text("#view"))
    check("sending and catching were tried on a unit through the page (src/tried.ts): no label there", "UNTESTED ON A UNIT" not in v.text("#view"))
    v.shot("sysex")
    if v.width < 500:
        tall = p.evaluate("[...document.querySelectorAll('.files.stack .btn, .files.stack .pick')].filter((b) => b.getBoundingClientRect().height > 50 && !b.querySelector('small')).map((b) => b.textContent)")
        check(f"no word broken in the list of files {tall}", not tall)
    p.get_by_role("button", name="Remove MINE.SYX").click()
    v.wait("#syx-asking")
    check("the owner is asked first, and nothing is removed before a copy was given", p.locator("#syx-remove-yes").count() == 0)
    p.click("#syx-copy") if p.locator("#syx-copy").count() else None
    with p.expect_download() as d:
        p.click("#syx-keep")
    v.wait("#syx-remove-yes", "It is there")
    v.shot("sysex-remove")
    check("the copy is the file, and that is still on the card", Path(d.value.path()).read_bytes() == bytes([0xF0, 0x7E, 0x7F, 6, 1, 0xF7]) and p.locator(".pick", has_text="MINE.SYX").count() == 1)
    p.click("#syx-remove-yes")
    v.wait(".files-said", "MINE.SYX was removed")
    check("a .syx file taken off the card", p.locator(".pick", has_text="MINE.SYX").count() == 0 and p.locator("#syx-asking").count() == 0)


def syx_fault(v, box, on):
    v.tab("panel")
    v.p.evaluate("document.querySelector('#demo-box').open = true")
    v.p.set_checked(box, on)
    v.tab("sysex")


def doing(v, what, ms=15000):
    v.wait(f"#syx-live[data-doing={what}]", ms=ms)


def said(v, word, ms=20000):
    v.wait("#syx-said", word, ms=ms)
    return v.text("#syx-said")[:150]


def traffic(v):
    """A file out, stopped once; a dump in, with a full card first; a damaged one; one thrown away; one over USB."""
    p = v.p
    v.tab("sysex")
    p.locator(".pick", has_text="TUNINGS.SYX").click()
    p.select_option("#syx-out", "2")
    p.click("#syx-send")
    doing(v, "sending")
    check("Stop is in sight, on a phone too", v.until("(() => { const b = document.querySelector('#syx-stop')?.getBoundingClientRect(); return b && b.top >= 0 && b.bottom <= innerHeight })()"))
    check("it says how far it is", v.until("/message [2-9] of 20.*bytes/.test(document.querySelector('#syx-live').textContent) && /left/.test(document.querySelector('#syx-live').textContent)"))
    v.shot("sysex-sending")
    check("Disconnect and the card wait meanwhile", p.locator("#disconnect").is_disabled() and p.locator("#syx-read").is_disabled())
    p.click("#syx-stop")
    check(f"stopped: {said(v, 'Stopped')}", "went out whole" in v.text("#syx-said"))
    p.click("#syx-said-ok")
    p.click("#syx-send")
    check(f"sent: {said(v, 'was sent out of MIDI B', 30000)}", "20 messages, 8,160 bytes" in v.text("#syx-said"))

    p.click("#syx-listen")
    doing(v, "listening")
    v.wait("#syx-live", "Now start the dump")
    v.shot("sysex-listening")
    p.click("#demo-dump")
    check("the dump is counted", v.until("/Receiving from MIDI IN: [3-9] messages/.test(document.querySelector('#syx-live').textContent)"))
    v.shot("sysex-receiving")
    v.until("/24 messages/.test(document.querySelector('#syx-live').textContent)", 15000)
    p.click("#syx-stop")
    doing(v, "got")
    v.shot("sysex-received")
    syx_fault(v, "#fault-full", True)
    p.click("#syx-save")
    check(f"a full card: {said(v, 'full')}", p.locator("#syx-save").is_enabled())
    v.shot("sysex-not-saved")
    syx_fault(v, "#fault-full", False)
    p.click("#syx-save")
    check(f"saved: {said(v, 'Saved on the card as DUMP001.SYX')}", True)
    v.p.locator(".pick", has_text="DUMP001.SYX").wait_for(timeout=20000)
    check(f"the new file is chosen, with what the Pyramid said of it: {v.text('#syx-caught p')}", "24 messages" in v.text("#syx-caught") and "DUMP001.SYX" in v.text("tr.sel"))
    v.shot("sysex-saved")
    p.locator(".pick", has_text="DUMP001.SYX").click()
    v.wait("#syx-report", "24, all whole")
    check("and what was caught can be sent", p.locator("#syx-send").is_enabled())

    p.click("#syx-again")
    doing(v, "listening")
    p.click("#demo-dump-bad")
    v.wait("#syx-damage", ms=15000)
    v.until("/23 messages/.test(document.querySelector('#syx-live').textContent)", 15000)
    p.click("#syx-stop")
    doing(v, "got")
    check(f"damaged: {v.text('#syx-damage')}", ".BAD" in v.text("#syx-bad-words"))
    v.shot("sysex-damaged")
    p.click("#syx-save")
    said(v, "Saved as DUMP002.BAD")
    v.p.locator(".pick", has_text="DUMP002.BAD").click(timeout=20000)
    v.wait("#syx-send-why", "came in damaged")
    check("a .BAD file is never sent", p.locator("#syx-send").is_disabled())
    v.shot("sysex-bad-saved")

    p.select_option("#syx-in", "2")
    p.click("#syx-listen")
    doing(v, "listening")
    v.wait("#syx-live", "Listening to USB")
    # the card is not the page's now: a file that is opened stays on this computer
    p.locator("#syx-pick + input").set_input_files({"name": "later.syx", "mimeType": "application/octet-stream", "buffer": bytes([0xF0, 0x7E, 0x7F, 6, 1, 0xF7])})
    p.locator(".pick", has_text="LATER.SYX").click()
    v.wait("#syx-send-why", "still on this computer")
    check(f"a file that isn't on the card yet: {v.text('#syx-send-why')}", p.locator("#syx-send").is_disabled())
    v.shot("sysex-file-on-this-computer")
    p.locator("[aria-label='Drop LATER.SYX from this list']").click()
    p.click("#demo-dump")
    v.wait("#syx-live", "Receiving from USB")
    v.tab("panel")
    v.wait("#panel-sysex", "buttons here wait")
    check("over USB the panel is read on, and its buttons wait", True)
    v.shot("panel-while-listening")
    v.tab("sysex")
    v.until("/24 messages/.test(document.querySelector('#syx-live').textContent)", 15000)
    p.click("#syx-stop")
    doing(v, "got")
    p.click("#syx-throw")
    p.click("#syx-throw-no")
    p.click("#syx-throw")
    p.click("#syx-throw-yes")
    check(f"thrown away: {said(v, 'thrown away')}", p.locator(".pick", has_text="DUMP003").count() == 0)

    # somebody at the unit itself: the page says so on every tab
    p.click("#syx-said-ok")
    v.tab("panel")
    p.evaluate("document.querySelector('#demo-box').open = true")
    p.click("#demo-hand-listen")
    v.wait("#sysex-going-on", "Listening to USB")  # the input chosen last stays, as on a real one
    check("begun on the unit: said on the other tabs too, with a way to stop it", p.locator("#syx-stop").count() == 1)
    v.shot("sysex-begun-on-the-unit")
    p.click("#syx-stop")
    v.until("!document.querySelector('#sysex-going-on')")
    v.wait("#now", "mode")
    v.clean()


def older(v):
    """What the SysEx and Firmware tabs say to a unit with 4.03-M4."""
    p = v.p
    v.tab("firmware")
    if p.locator("#way-leave").count():
        p.click("#way-leave")
    p.click("#practise-update")
    v.wait("#newer", "4.03-M6")
    check("4.03-M4 is told that there is a newer one, and that it is up to its owner", "up to you" in v.text("#newer") and p.locator("#way-update-usb").count() == 1)
    v.tab("sysex")
    v.wait("#syx-send-later", "4.03-M4")
    check("and the SysEx tab says what it needs", p.locator("#syx-send, #syx-listen").count() == 0 and "4.03-M6" in v.text("#syx-catch-later"))
    v.shot("sysex-m4")
    p.click("#syx-catch-update")
    v.wait("#way-update-usb")


def instruments(v):
    p = v.p
    v.tab("instruments")
    p.click("#def-read")
    p.locator(".pick", has_text="DEMOSYNT").click()
    p.fill("#def-name", "BASS")
    p.locator('[aria-label="Controller 74"]').fill("BRIGHT")
    with p.expect_download() as d:
        p.click("#def-put")
    check(f"instrument: the old file to the computer first ({d.value.suggested_filename})", b"DEMOSYNT" in Path(d.value.path()).read_bytes())
    v.wait(".files-said", "stays on the card as demosynth.old")
    p.click("#def-read")
    p.locator(".pick", has_text="BASS").click()
    check("read again from the card: the new names", p.locator('[aria-label="Controller 74"]').input_value().strip() == "BRIGHT")
    p.click("#def-new")
    p.fill("#def-name", "<b>x</b>")
    check("odd names are only text", p.locator("table b").count() == 0)
    v.shot("instruments")


def log(v):
    p = v.p
    v.tab("panel")
    p.locator(f'.panel [data-code="{0xF0 << 8}"]').click()
    p.wait_for_timeout(300)
    v.tab("midi-log")
    v.wait(".log li")
    t = v.text(".log")
    check(f"log: {p.locator('.log li').count()} lines, all in words, keys by name, card work counted", "LIVE down" in t and "unknown" not in t and "Card work:" in t)
    n = int(v.text("#poll-count b").replace(",", ""))
    check(f"regular reading counted ({n}), not listed", n > 100 and "read the screen" not in t)
    p.check("#polls")
    p.wait_for_timeout(700)
    check("and listed when asked", p.locator(".log li", has_text="read the lights").count() > 2)
    v.shot("log", False)
    if p.url.startswith("http"):
        p.click("#log-copy")
        v.wait("text=Copied")
        clip = p.evaluate("navigator.clipboard.readText()")
        check(f"copied: {clip.splitlines()[0]}", clip.startswith("pyram0d 0.") and "4.03-M" in clip and "Mozilla" in clip)
        check("with what the page itself said", "page: There is no card in the Pyramid" in clip and "holds no" not in clip)
    p.uncheck("#polls")
    p.click("#log-clear")
    check("cleared", p.locator(".log li", has_text="Card work").count() == 0)


def help_page(v):
    v.tab("help")
    for h in ("Start", "Controls", "The Pyramid with our firmware", "What each button does", "Nothing happens?", "Limits", "What was tried", "More", "Privacy", "Credits"):
        if not v.p.locator(f"h2:text-is('{h}')").is_visible():
            check(f"help has {h}", False)
    if v.p.url.startswith("http"):
        r = v.p.request.get(v.p.url.rsplit("/", 1)[0] + "/THIRD-PARTY.txt")
        check("the licences are beside the page", r.ok and "Permission is hereby" in r.text() and v.p.locator('a[href="./THIRD-PARTY.txt"]').count() == 1)
        check("the firmware's source is one click away on every tab", v.p.locator('footer a[href$="/pyram0d/tree/main/firmware"]').is_visible())
        bug = v.p.locator('footer a[href^="https://github.com/jonnosan/pyram0d/issues/new?body="]')
        check("and so is a bug report, with the version in it", bug.is_visible() and "Page%3A%20pyram0d%20" in bug.get_attribute("href"))
    else:
        check("the licences are in the file", "Permission is hereby" in (ROOT / "dist/pyram0d-demo.html").read_text()[:9000])
    limits = [t for t in v.p.locator("#help-limits li").all_inner_texts() if "SAVE/LOAD" in t]
    check("one limit about SAVE/LOAD, with what M3 and M4 can't do", len(limits) == 1 and "could spoil files" in limits[0] and "LIVE closes it" in limits[0])
    clock = v.text("#help-clock")
    check("clock while it is stopped: refused with every version, and which setting to change", all(w in clock for w in ("every version", "A, B or USB", "SYNC STOP to MUTE CLOCK")))
    tried = [r.split("\t") for r in v.p.locator("#help-tried tbody tr").all_inner_texts()]
    check("what was tried on our unit: all but the models we don't have", [r[0].strip() for r in tried if r[1].strip() != "yes"] == ["MK2 and MK3"])
    check("help: all sections, and not made by Squarp", "Not made, checked or endorsed by Squarp" in v.text("#help-credits"))
    v.shot("help")


def to_put(v, stock=False):
    """From the first step to the one that puts the file on the card, with a damaged file first."""
    p = v.p
    while not p.locator("#at-file.here").count():
        check(f"{v.text('.here > b')}: Next waits for the ticks", p.locator("#step-next").is_disabled()) if p.locator(".step-body > .tick").count() else None
        if p.locator("#at-ready.here").count():
            check("the card is asked about only after its copy, with how to format it in sight", p.locator("#at-backup.done, #at-before.done, #at-see.done").count() == 1 and p.locator(".step-body > details[open]").count() == 2)
            v.shot("fw-ready")
        v.tick_all()
        v.next()
    p.click("#demo-file-bad")
    v.wait("#file-state.bad")
    check(f"a damaged file: {v.text('#file-state')[:70]}", p.locator("#step-next").is_disabled())
    p.click("#demo-file")
    v.wait("#file-state code")
    v.next()


def install(v):
    """A demo unit with its original firmware: ours on with a card reader, two things going wrong on the way."""
    p = v.p
    v.tab("firmware")
    p.click("#practise-install")
    check("original firmware: nothing answers, and it says why", v.until("document.querySelector('header')?.textContent.includes('no answer')"))
    v.shot("fw-ways")
    p.locator("#way-install-reader").focus()
    p.keyboard.press("Enter")
    v.wait("#way")
    check("by keyboard the new step's title has the focus", v.until("document.activeElement.closest('#at-fit') !== null", 1500))
    v.tick_all()
    p.locator("#step-next").focus()
    p.keyboard.press("Enter")
    check("and at the next step too", v.until("document.activeElement.closest('#at-risk') !== null", 1500))
    p.click("#step-back")
    for t in p.locator(".step-body > .tick input").all():
        t.uncheck()
    check("the steps have no label since this file went on our own unit by them, and say what an update erases", "UNTESTED" not in v.text("#way") and "erases the saved SETTINGS" in v.text("#way"))
    v.shot("fw-1")
    to_put(v)
    # the card, as the browser would let it be chosen: a folder on it, a copy of it, and then the card itself
    check("the demo's step has the button that its words name", "press Choose the card" in v.text(".step-body") and p.locator("#card-choose").is_enabled())
    p.click("#card-choose")
    v.wait("#demo-folders")
    v.shot("fw-demo-choose")
    p.click("#demo-folder-folder")
    check(f"a folder on the card: {v.text('#card-state')[:60]}", "is a folder on the card" in v.text("#card-state") and p.locator("#step-next").is_disabled())
    p.click("#card-choose")
    p.click("#demo-folder-copy")
    v.wait("#card-sure")
    check(f"a copy on the computer: {v.text('#card-state')[:70]}", "Pyramid copy the card itself" in v.text("#card-state"))
    p.click("#card-choose")
    p.click("#demo-folder-card")
    v.wait("#card-sure")
    p.click("#card-sure")
    v.wait("#card-state .good")
    check(f"the card: {v.text('#card-state')[:90]}", "PyraOs.bin and PyraOs-stock.bin are on NO NAME" in v.text("#card-state"))
    v.shot("fw-demo-card")
    p.check("#tick-cardback")
    check("and Next goes on", p.locator("#step-next").is_enabled())
    p.click("#step-back")
    # a formatted card: the rest goes back after the two files
    p.locator("#at-ready button").click()
    p.click("#demo-format")
    p.check("#tick-fresh")
    v.next()
    v.next()
    p.click("#card-choose")
    check("a formatted card has no folder to take for it", p.locator("#demo-folder-folder").count() == 0)
    p.click("#demo-folder-card")
    v.wait("#card-state", "It is empty")
    p.click("#card-sure")
    v.wait("#card-state .good", "copy your own files back now")
    p.click("#demo-copy-back")
    v.until("!document.querySelector('#demo-copy-back')")
    # the same by hand
    p.locator("#at-ready button").click()
    p.click("#demo-format")
    v.next()
    p.locator("#demo-file").click()
    v.wait("#file-state code")
    v.next()
    p.locator("#by-hand summary").click()
    v.shot("fw-demo-by-hand")
    p.click("#demo-put-wrong")
    v.wait("#looked.bad")
    v.tick_all()
    check(f"wrong name: {v.text('#looked')[:80]}", p.locator("#step-next").is_disabled())
    p.click("#demo-put")
    v.wait("#looked.good")
    v.shot("fw-put")
    p.click("#demo-copy-back")
    check("by hand too the rest can be copied back", v.until("!document.querySelector('#demo-copy-back')"))
    v.tick_all()
    v.next()
    p.click("#demo-on")  # without the encoder: nothing happens
    p.check("#shows-stock")
    v.wait("#flash-trouble")
    check("switched on without the encoder: still the old one, with what to try", "didn't start" in v.text("#flash-trouble") and p.locator("#step-next").is_disabled())
    v.shot("fw-old")
    p.check("#shows-dark")
    check(f"dark: {v.text('#flash-trouble p')[:60]}", "doesn't start" in v.text("#flash-trouble") and p.locator("#to-recover").count() == 1)
    p.click("#demo-off")
    p.click("#demo-on-held")
    check(f"encoder held: {v.text('#demo-display').split()}", "PYRAM0D M6" in v.text("#demo-display"))
    p.check("#shows-ours")
    v.next()
    p.click("#ask")
    v.wait("#verdict .bad", ms=12000)
    check("one list of what to try, not two", p.locator("#verdict .troubles tbody tr").count() == 1)
    check(f"asked too soon: {v.text('#verdict p')}", "can't reach it" in v.text("#verdict"))
    v.shot("fw-ask")
    p.click("#demo-off")
    p.click("#demo-on")
    p.click("#ask")
    v.wait("#verdict .good", ms=12000)
    check(f"after off and on once more: {v.text('#verdict')}", "4.03-M6" in v.text("#verdict"))
    v.next()
    v.shot("fw-first-light")
    check("at the end of the practice: on to one's own Pyramid, where there can be one", p.locator("#step-own").count() == (1 if v.p.url.startswith("http") else 0))
    p.click("#to-panel")
    check("first light: the panel is live", v.until("document.querySelector('#now')?.textContent.includes('mode')"))
    v.clean()


def demo_fault(v, box, on):
    v.tab("panel")
    v.p.evaluate("document.querySelector('#demo-box').open = true")
    v.p.set_checked(box, on)
    v.tab("firmware")


def there_over_usb(v):
    """From M4 to M6 over USB: stopped once, its card pulled once, then finished."""
    p = v.p
    v.tab("firmware")
    if p.locator("#way-leave").count():
        p.click("#way-leave")
    p.click("#practise-update")
    v.wait("#way-update-usb").click()
    check("over USB the update asks nothing about 4 GB, and says that the page looks", p.locator("#tick-under4gb, #tick-small, #tick-fresh, #at-ready").count() == 0 and "looks for itself" in v.text("#way"))
    to_put(v)
    # a large card that was full once: a new file would lie past the first 4 GB
    demo_fault(v, "#fault-was-full", True)
    p.click("#put-start")
    v.wait("#put-state .bad", "first 4 GB")
    check(f"a file that would lie too far up: {v.text('#put-state')[:90]}", "Nothing was changed" in v.text("#put-state") and "format the card" in v.text("#put-state") and p.locator("#step-next").is_disabled())
    v.shot("fw-usb-far")
    demo_fault(v, "#fault-was-full", False)
    p.click("#put-start")
    v.wait("#put-state progress")
    check("while it runs: Disconnect is shut", p.locator("#disconnect").is_disabled())
    p.click("#put-stop")
    v.wait("#put-start:text-is('Go on')", ms=30000)
    check(f"stopped: {v.text('#put-state')[:110]}", "PyraOs.bin" in v.text("#put-state") or "topped" in v.text("#put-state"))
    v.shot("fw-usb-stopped")
    p.click("#put-start")
    v.wait("#put-state .good", ms=60000)
    v.next()
    p.click("#demo-off")
    p.click("#demo-on-held")
    p.check("#shows-ours")
    v.next()
    p.click("#demo-off")
    p.click("#demo-on")
    p.click("#ask")
    v.wait("#verdict .good", ms=12000)
    check(f"updated: {v.text('#verdict')}", "4.03-M6" in v.text("#verdict"))
    v.next()
    p.click("#step-end")


def back(v):
    """Back to Squarp's over USB, the lead pulled on the way; then recovery with a card reader."""
    p = v.p
    v.wait("#way-back-reader").click()
    check("back with a card reader: no label, and it says that our own unit went it", "UNTESTED" not in v.text("#way h2") and "with this page and a card reader" in v.text("#way"))
    p.click("#way-leave")
    v.wait("#way-back-usb").click()
    check("back over USB too, and from which version", "UNTESTED" not in v.text("#way h2") and "4.03-M6 back to" in v.text("#way"))
    check("before going back over USB: the page measures the card, and asks nothing about it", "measures the card itself" in v.text("#way") and p.locator("#tick-under4gb, #tick-small, #tick-fresh, #at-ready").count() == 0)
    check(f"three boxes open: {v.text('#step-missing')}", v.text("#step-missing") == "First tick the boxes above")
    v.shot("fw-back")
    to_put(v)
    p.click("#put-start")
    v.wait("#put-state progress")
    v.tab("panel")
    check("the panel waits while the card is worked on", p.locator("#panel-busy").count() == 1)
    p.evaluate("document.querySelector('#demo-box').open = true")
    p.check("#fault-lead")
    v.wait("#silent")
    v.tab("firmware")
    v.wait("#put-start:text-is('Go on')", ms=100000)
    check(f"lead pulled: {v.text('#put-state')[:160]}", "stopped answering" in v.text("#put-state"))
    v.shot("fw-back-broken")
    check("no going on without the unit", v.until("document.querySelector('#put-start').disabled"))
    v.tab("panel")
    p.evaluate("document.querySelector('#demo-box').open = true")
    p.uncheck("#fault-lead")
    v.tab("firmware")
    v.until("!document.querySelector('#put-start').disabled", 20000)
    p.click("#put-start")
    v.wait("#put-state .good", ms=100000)
    check("the file is on the card after all", True)
    v.next()
    p.click("#demo-off")
    p.click("#demo-on-held")
    p.check("#shows-stock")
    v.next()
    p.click("#ask")
    v.wait("#verdict .good", ms=12000)
    check(f"back: {v.text('#verdict')}", "Squarp's 4.03 is back" in v.text("#verdict"))
    v.next()
    p.click("#step-end")
    p.click("#way-recover-reader")
    check("recovery starts from what is seen", "READY TO JUMP" in v.text("#way .troubles"))
    first = v.p.locator("#way .troubles tbody tr").first
    check(f"the table is in sight at once, one that is dark first ({first.bounding_box()['y'] - p.locator('#way').bounding_box()['y']:.0f} px down)", "stays dark" in first.inner_text() and first.bounding_box()["y"] - p.locator("#way").bounding_box()["y"] < 420)
    v.shot("fw-recover")
    v.tick_all()
    v.next()
    check("more than two boxes aren't said again beside Next", len(v.text("#step-missing")) < 120)
    v.tick_all()
    p.uncheck("#tick-under4gb")
    check("with a card reader the owner says how much is on the card, and can take it back", p.locator("#tick-small").is_checked() and p.locator("#step-next").is_disabled())
    to_put(v)
    p.locator("#by-hand summary").click()
    p.click("#demo-put")
    v.tick_all()
    v.next()
    p.click("#demo-on")
    p.check("#shows-ready-to-jump")
    v.wait("#flash-trouble")
    check("stuck at READY TO JUMP: format the card", "format it (FAT32)" in v.text("#flash-trouble"))
    p.click("#demo-off")
    p.click("#demo-on-held")
    p.check("#shows-stock")
    v.next()
    check("without a lead the display is enough", p.locator("#step-next").is_enabled())
    v.next()
    p.click("#step-end")


def own_unit(browser):
    """The way in with a Pyramid of one's own, on made-up ports."""
    v = Visit(browser, SITE, 1280, 860, "own")
    p = v.p
    p.evaluate("window.fakeMidi = 'refused'")
    p.click("#mine")
    v.wait(".notice", "didn't give this page MIDI")
    p.evaluate("window.fakeMidi = 'silent'")
    p.click("#mine")
    v.wait("#port-output")
    check("nothing is chosen for the owner, and nothing was sent", p.locator("#port-output").input_value() == "" and not p.evaluate("midiSent.length"))
    v.shot("ports")
    p.select_option("#port-output", "o1")
    p.select_option("#port-input", "i1")
    v.wait("#silent")
    check("one choice of ports, not two", p.locator("#ports").count() == 1)
    sent = p.evaluate("[...new Set(midiSent.map((m) => m.join(' ')))]")
    check(f"nothing answers: the causes, and only a ping went out ({len(sent)} kind)", "USB was OFF" in v.text("#silent") and len(sent) == 1)
    v.shot("nothing-answers")
    p.evaluate("window.fakeMidi = '4.99-X9'")
    v.wait("#unknown-version")
    check("a version it doesn't know: says so", "4.99-X9" in v.text("#unknown-version"))
    v.tab("panel")
    check(f"and on the panel: {v.text('#now')}", "doesn't know this firmware" in v.text("#now"))
    v.tab("firmware")
    check("and the Firmware tab names a way on", "first go back to Squarp's" in v.text("#view"))
    v.tab("start")
    p.wait_for_timeout(1500)
    calls = p.evaluate("midiSent.filter((m) => m[2] !== 0x50).length")
    check("and calls and writes nothing", calls == 0)
    v.shot("unknown-version")
    p.evaluate("portGone(true)")
    v.wait("#unplugged")
    n = p.evaluate("midiSent.length")
    p.wait_for_timeout(1500)
    check("unplugged: sends nothing", p.evaluate("midiSent.length") == n)
    p.evaluate("portGone(false)")
    v.wait("#unknown-version")
    check("the same port back: found again", True)
    two = v.ctx.new_page()
    two.goto(SITE)
    two.evaluate("window.fakeMidi = '4.99-X9'")
    two.click("#mine")
    two.locator("#unit-elsewhere").wait_for()
    check("a second tab finds the ports of before, sends nothing, and may take over", two.evaluate("midiSent.length") == 0 and "another tab" in two.locator("header").inner_text() and two.locator("#disconnect").count() == 1)
    two.screenshot(path=str(SHOTS / "own-second-tab.png"), full_page=True)
    two.click("#take-over")
    two.locator("#unknown-version").wait_for()
    v.wait("#message", "Another tab of this page has taken the unit over")
    n = p.evaluate("midiSent.length")
    p.wait_for_timeout(1300)
    check("taken over: the first tab says so and sends nothing more", p.evaluate("midiSent.length") == n and "Not connected" in v.text("header"))
    v.shot("taken-over")
    p.click("#mine")
    v.wait("#take-over")
    two.close()
    v.wait("#unknown-version")
    check("the other tab closed: this one goes on by itself", p.locator("#unit-elsewhere").count() == 0)
    p.click("#disconnect")
    p.reload()
    p.evaluate("window.fakeMidi = 'taken'")
    p.click("#mine")
    v.wait("#ports")
    check("a port that another program has", v.until("document.querySelector('#ports')?.textContent.includes('Another program')"))
    # a card job that was cut off when the tab closed
    p.evaluate("localStorage.setItem('pyram0d.job', 'Putting the firmware file on the card')")
    p.reload()
    p.evaluate("window.fakeMidi = '4.99-X9'")
    p.click("#mine")
    v.wait("#unfinished")
    check("the ports are remembered by their names", json.loads(p.evaluate("localStorage.getItem('pyram0d.ports')")) == {"input": "Made-up port", "output": "Made-up port"})
    check("a card job that was cut off is told", "Putting the firmware file on the card" in v.text("#unfinished"))
    v.shot("unfinished")
    p.click("#unfinished-ok")
    check("and gone once seen to", v.until("!document.querySelector('#unfinished') && !localStorage.getItem('pyram0d.job')"))
    p.click("#disconnect")
    # the owner's way through the firmware steps, with Squarp's own file if this machine has it
    v.tab("start")
    p.click("#original")
    check("Show me how goes to the first step", p.locator("#at-fit.here").count() == 1 and p.locator("#practise-here").count() == 1)
    check("and says what goes, before anything is done", "voltmeter" in v.text("#way") and "half an hour" in v.text("#way"))
    v.shot("fw-own-1")
    while not p.locator("#at-file.here").count():
        v.tick_all()
        v.next()
    pick = p.locator("#fw-pick + input")
    pick.set_input_files({"name": "PyraOs.bin", "mimeType": "application/octet-stream", "buffer": b"PK\x03\x04" + bytes(99)})
    v.wait("#file-state.bad")
    check(f"a zip instead of the file: {v.text('#file-state')[:60]}", "zip" in v.text("#file-state"))
    pick.set_input_files({"name": "PyraOs.bin", "mimeType": "application/octet-stream", "buffer": bytes(4_100_000)})
    v.wait("#file-state.bad", "4,100 KB")
    check(f"one that is too large: {v.text('#file-state')}", "empty" not in v.text("#file-state"))
    if FINISHED:
        pick.set_input_files(FINISHED)
        v.wait("#file-state code")
        check(f"our finished file: {v.text('#file-state')[:50]}", "our finished" in v.text("#file-state"))
        v.next()
        step = v.text("#at-put")
        check("then the step speaks of one file, and says that Squarp's isn't there", "two files" not in step and "both files" not in step.lower() and "none of Squarp's" in step)
        v.shot("fw-one-file")
        p.click("#step-back")
    if STOCK:
        pick.set_input_files(STOCK)
        v.wait("#file-state code")
        patch = json.loads((ROOT / "src/firmware/patch-4.03-M6.json").read_text())
        v.next()
        # the card as a folder: Chrome's own private file system stands in for it
        p.evaluate('''async () => { const root = await navigator.storage.getDirectory(), card = await root.getDirectoryHandle('CARD', { create: true });
          const w = await (await card.getFileHandle('holiday.jpg', { create: true })).createWritable(); await w.write('x'); await w.close();
          window.showDirectoryPicker = async (o) => { window.asked = o; return card } }''')
        p.click("#card-choose")
        v.wait("#card-state", "Is CARD the card itself")
        check("a folder that may be only a copy: it asks first, and Next waits", p.locator("#step-next").is_disabled())
        p.click("#card-sure")
        v.wait("#card-state .good", ms=20000)
        on = p.evaluate('''async () => { const card = await (await navigator.storage.getDirectory()).getDirectoryHandle('CARD'), out = {};
          for await (const [n, h] of card.entries()) { const b = await (await h.getFile()).arrayBuffer(); out[n] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('') } return out }''')
        check(f"both files on the card, the right SHA-256 each: {sorted(on)}", on.get("PyraOs.bin") == patch["result"]["sha256"] and on.get("PyraOs-stock.bin") == patch["stock"]["sha256"] and len(on) == 3)
        check(f"it asked for the right to write: {p.evaluate('asked.mode')}", p.evaluate("asked.mode") == "readwrite")
        v.shot("fw-card")
        check("on a card with files on it nothing is to be copied back", "formatted" not in v.text("#card-state"))
        p.check("#tick-cardback")
        check("and Next goes on", p.locator("#step-next").is_enabled())
        p.uncheck("#tick-cardback")
        good = v.text("#card-state")
        p.evaluate("() => { window.cardPicker = window.showDirectoryPicker; window.showDirectoryPicker = async () => { throw new DOMException('no', 'AbortError') } }")
        p.click("#card-choose")
        p.wait_for_timeout(300)
        check("choosing it again and then not: what is on the card stays said", v.text("#card-state") == good and p.locator("#by-hand").count() == 0)
        # a slow card: the page is left while it writes
        p.evaluate('''() => { window.showDirectoryPicker = async () => { const card = await window.cardPicker({});
          return { name: 'CARD', keys: async function* () { yield 'System Volume Information'; await new Promise((ok) => (window.goOn = ok)); yield* card.keys() }, getFileHandle: (n, o) => card.getFileHandle(n, o) } } }''')
        p.click("#card-choose")
        v.wait("#card-state", "Writing the files")
        v.until("!!window.goOn")
        with p.expect_event("dialog") as d:
            p.evaluate("setTimeout(() => location.reload(), 0)")
        check(f"loaded again while it writes: the browser asks ({d.value.type})", d.value.type == "beforeunload")
        d.value.dismiss()
        for _ in range(25):
            p.evaluate("setTimeout(() => history.back(), 0)")
            p.wait_for_timeout(60)
        check(f"and Back, 25 times, doesn't leave ({p.url.rsplit('/', 1)[-1]})", p.url.startswith(SITE) and p.evaluate("typeof window.goOn") == "function")
        v.tab("firmware")
        p.evaluate("window.goOn()")
        v.wait("#card-state .good", ms=20000)
        # by hand, as in a browser that can't
        p.evaluate("window.showDirectoryPicker = undefined")
        p.locator("#at-file button").click()
        pick.set_input_files(STOCK)
        v.wait("#file-state code")
        v.next()
        check("without that in the browser: the steps by hand are open", p.locator("#by-hand").get_attribute("open") is not None and p.locator("#card-choose").count() == 0)
        check("and one list alone, with no word of a button that isn't there", p.locator(".step-body ol.todo").count() == 1 and "press Choose the card" not in v.text(".step-body") and v.text(".step-body").count("Eject the card") == 1)
        v.shot("fw-by-hand")
        with p.expect_download() as d:
            p.click("#fw-save")
        made = Path(d.value.path()).read_bytes()
        check(f"it says where the file went: {v.text('#fw-saved')[:60]}", "among your downloads" in v.text("#fw-saved"))
        p.check("#tick-cardback")
        check("Next waits until the page has looked", p.locator("#step-next").is_disabled())
        check(f"the real file made in the browser: {d.value.suggested_filename}, {len(made)} bytes, the right SHA-256", hashlib.sha256(made).hexdigest() == patch["result"]["sha256"])
        with p.expect_download() as d:
            p.click("#fw-save-stock")
        check(f"and Squarp's own beside it: {d.value.suggested_filename}", d.value.suggested_filename == "PyraOs-stock.bin" and Path(d.value.path()).read_bytes() == Path(STOCK).read_bytes())
        look = p.locator("#fw-look + input")
        look.set_input_files(STOCK)
        v.wait("#looked.bad", "Squarp's own file")
        look.set_input_files({"name": "PyraOs.bin", "mimeType": "", "buffer": bytes(4_100_000)})
        v.wait("#looked.bad", "4,100 KB")
        look.set_input_files({"name": "PyraOs.bin.txt", "mimeType": "", "buffer": made})
        v.wait("#looked.bad")
        look.set_input_files({"name": "PyraOs.bin", "mimeType": "", "buffer": made})
        v.wait("#looked.good")
        check("the page looks at the file on the card, its name too", p.locator("#step-next").is_enabled())
        v.shot("fw-real")
        silent_at_the_end(v)
        reloaded(v)
    else:
        print("  --   the real firmware file: skipped, PYRAOS_STOCK isn't set")
    p.click("text=All ways")
    v.end()


def silent_at_the_end(v):
    """Step 9 with a Pyramid that says nothing on the port that was chosen: the lists stay, and the right one can still be chosen."""
    p = v.p
    p.check("#tick-cardback")
    v.next()
    p.check("#shows-ours")
    v.next()
    p.evaluate("window.fakeMidi = 'silent'; otherPort(true)")
    if p.locator("#ask-connect").count():
        p.click("#ask-connect")
    v.wait("#port-output")
    p.select_option("#port-output", "o1")
    p.select_option("#port-input", "i1")
    v.until("!document.querySelector('#ask').disabled")
    p.click("#ask")
    v.wait("#verdict .bad", ms=15000)
    check("nothing answered: the ports are still there to choose from, and another port is among the causes", p.locator("#port-output").count() == 1 and "another port" in v.text("#verdict") and p.locator("#verdict .troubles tbody tr").count() == 1)
    v.shot("fw-ask-silent")
    p.evaluate("otherPort(false)")
    check("a lead that is pulled goes from the list, though it isn't the chosen one", v.until("document.querySelectorAll('#port-output option').length === 2", 3000))
    p.evaluate("otherPort(true)")
    v.until("document.querySelectorAll('#port-output option').length === 3", 3000)
    p.evaluate("window.fakeMidi = '4.03-M6'")
    p.select_option("#port-output", "o2")
    p.select_option("#port-input", "i2")
    v.until("document.querySelector('header').textContent.includes('4.03-M6')")
    check("once it answers, the lists go", v.until("!document.querySelector('#ports')"))


def reloaded(v):
    """The page is loaded again at step 9: the ticks are still there, the file isn't, and what must be true now is asked."""
    p = v.p
    p.reload()
    p.evaluate("window.fakeMidi = 'silent'")
    check("loaded again on the tab where it was, with the offer to go on", p.locator("#tab-firmware[aria-selected=true]").count() == 1 and p.locator("#go-on").count() == 1)
    v.tab("start")
    kept = p.evaluate("[JSON.stringify({ ...sessionStorage }), Object.keys(localStorage).join()]")
    check(f"kept: {kept[0][:200]}, and beside it {kept[1]}", len(kept[0]) < 400 and "cardback" not in kept[0] and "small" not in kept[0] and "steps" not in kept[1])
    check(f"Start says so: {v.text('#kept')}", "step 9" in v.text("#kept"))
    v.shot("start-kept")
    p.click("#original")
    v.wait("#go-on", "You were at step 9")
    check("it is asked whether the card is as it was, and that isn't ticked for the owner", not p.locator("#go-on-still").is_checked())
    v.shot("fw-go-on")
    pick = p.locator("#go-on-pick + input")
    pick.set_input_files(STOCK)
    v.wait("#at-ready.here")
    check("without that word: back to the card, with nothing ticked there", p.locator(".step-body input:checked").count() == 0)
    p.reload()
    v.tab("start")
    # that was step 5 of the same way
    p.click("#original")
    v.wait("#go-on", "You were at step 5")
    p.click("#go-on-yes")
    v.tick_all()
    v.next()
    p.locator("#fw-pick + input").set_input_files(STOCK)
    v.wait("#file-state code")
    v.next()
    p.locator("#by-hand").evaluate("(d) => (d.open = true)")
    with p.expect_download():
        p.click("#fw-save")
    p.check("#fw-unseen")
    p.check("#tick-cardback")
    v.next()
    p.reload()
    v.tab("start")
    p.click("#original")
    v.wait("#go-on", "You were at step 8")
    p.click("#way-recover-reader")
    v.tick_all()
    p.click("#way-leave")
    check("a look at another way doesn't lose it", "You were at step 8" in v.text("#go-on"))
    p.check("#go-on-still")
    p.locator("#go-on-pick + input").set_input_files({"name": "PyraOs.bin", "mimeType": "", "buffer": bytes(99)})
    v.wait("#file-state.bad")
    p.reload()
    v.wait("#go-on", "You were at step 8")
    check("nor does a wrong file and one more reload", p.locator("#go-on-still").count() == 1)
    p.check("#go-on-still")
    p.locator("#go-on-pick + input").set_input_files(STOCK)
    v.wait("#at-flash.here")
    check("with it, and the file: on at the step of before, and what the display shows is asked", p.locator("#at-flash input:checked").count() == 0 and p.locator("#step-next").is_disabled())
    p.click("#way-leave")
    check("All ways ends it, and nothing is kept", p.locator("#go-on").count() == 0 and p.evaluate("sessionStorage.length") == 0)
    p.click("#way-install-reader")


def demo_first(browser, width=1280, height=800):
    """Somebody tries the demo, and then wants it on a Pyramid of their own."""
    v = Visit(browser, SITE, width, height, f"demo-first-{width}")
    p = v.p
    v.shot("start")
    p.click("#demo")
    v.wait("#now", "mode")
    v.tab("start")
    p.click("#original")
    v.wait("#at-fit.here")
    check(f"from the demo: the first step for the own Pyramid. {v.text('#way-said')}", p.locator("#practise-here").count() == 1 and "own Pyramid" in v.text("#way-said") and "Not connected" in v.text("header"))
    v.shot("own-after-demo")
    p.click("#practise-here")
    v.wait("#at-fit.here")
    v.tick_all()
    v.next()
    v.tab("start")
    p.click("#original")
    check(f"half-way on the demo: it asks. {v.text('#half-way p')}", p.locator("#half-way").count() == 1 and "Demo unit" in v.text("header"))
    v.shot("half-way")
    p.click("#half-demo")
    check("and the demo's steps are where they were", p.locator("#at-risk.here").count() == 1)
    v.tab("start")
    p.click("#original")
    p.click("#half-own")
    v.wait("#at-fit.here")
    check("or it goes over", p.locator("#practise-here").count() == 1)
    p.click("#way-leave")
    v.shot("fw-ways")
    v.tab("start")
    p.click("#demo")
    v.wait("#now", "mode")
    v.tab("firmware")
    p.click("#way-own")
    check("from the demo's ways too", p.locator("#at-fit.here").count() == 1 and p.locator("#practise-here").count() == 1)
    v.end()


def in_use(browser, width, height):
    """What a player does with it: links and Back, the keyboard, a phone, a lead that is out, and names not kept yet."""
    v = Visit(browser, f"{SITE}#help-nothing", width, height, f"use-{width}")
    p = v.p
    key = lambda c: p.locator(f'.panel [data-code="{c}"]')
    top = lambda sel: p.evaluate(f"Math.round(document.querySelector({json.dumps(sel)}).getBoundingClientRect().top)")
    focus = lambda: p.evaluate("document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName")
    seen = lambda sel: p.evaluate(f"(() => {{ const r = document.querySelector({json.dumps(sel)})?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight + 1 }})()")
    check(f"a link to a part of Help opens it there ({top('#help-nothing')} px)", 0 <= top("#help-nothing") < 40)
    p.click(".parts >> text=Limits")
    check("the list of parts leads on", 0 <= top("#help-limits") < 40 and p.url.endswith("#help-limits"))
    check("each button is listed, with its computer key", p.locator(".buttons tbody tr").count() == 23 and "Space" in v.text("#help-buttons"))
    v.tab("panel")
    check("with nothing connected it says so above the keys", seen("#only-drawn"))
    v.tab("start")
    p.click("#demo")
    v.wait("#now", "mode")
    for want in ("start", "panel", "help"):
        p.go_back()
        check(f"Back: {want}", v.until(f"document.querySelector('[role=tab][aria-selected=true]').id === 'tab-{want}'") and "Demo unit" in v.text("header"))
    for _ in range(5):
        p.go_back()
        p.wait_for_timeout(120)
    check(f"Back again and again: still this page, and still connected ({p.url.rsplit('/', 1)[-1]})", p.url.startswith(SITE) and "PyraOS 4.03-M6" in v.text("header"))
    v.tab("panel")
    # the encoder that was clicked is the one that the arrows turn
    p.locator(".panel .encoder").nth(1).click()
    p.wait_for_timeout(400)
    p.keyboard.press("ArrowUp")
    p.mouse.click(3, 3)
    p.wait_for_timeout(200)
    p.keyboard.press("ArrowUp")
    p.wait_for_timeout(400)
    v.tab("midi-log")
    v.wait(".log li", "DATA turned right")
    check("the arrows turn the encoder that was clicked, and DATA after a click elsewhere", p.locator(".log li", has_text="encoder 1 turned right a step").count() == 2 and p.locator(".log li", has_text="DATA turned right a step").count() == 2)
    v.tab("panel")
    if width < 500:
        p.wait_for_timeout(300)  # a tab that opens goes to its top first
        p.evaluate("scrollBy(0, document.querySelector('.panel .touch').getBoundingClientRect().top - innerHeight + 60)")
        p.wait_for_timeout(200)
        check("on a phone the screen and all 16 pads are in sight together", all(p.evaluate("(c) => { const r = document.querySelector(`.panel [data-code=\"${c}\"] .cap`).getBoundingClientRect(); return r.top >= document.querySelector('.unit-top').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight }", 0x9000 | i) for i in range(16)) and seen(".panel .pixels"))
        v.shot("pads", False)
        p.evaluate("scrollTo(0, 0)")
    # the focus mark on a lit key
    key(0xB2 << 8).focus()
    p.keyboard.press("Tab")
    p.keyboard.press("Shift+Tab")
    check("a focus mark of its own, whatever the light", p.evaluate("getComputedStyle(document.activeElement.querySelector('.cap')).outlineColor") == "rgb(255, 255, 255)")
    p.mouse.click(3, 3)
    # keys stay where they are when the page has something to say
    v.tab("sysex")
    p.click("#syx-read")
    p.locator(".pick", has_text="TUNINGS.SYX").click()
    v.wait("#syx-report")
    v.tab("panel")
    was = top(".panel [data-code='61440']")
    v.tab("sysex")
    p.click("#syx-send")
    doing(v, "sending")
    v.tab("panel")
    v.wait("#panel-sysex", "message")
    check(f"while a file goes out the panel says so: {v.text('#panel-sysex')}", "TUNINGS.SYX" in v.text("#panel-sysex") and top(".panel [data-code='61440']") == was)
    v.shot("panel-sending", False)
    key(0xB3 << 8).click()
    check("STOP ends it, as it says", v.until("!document.querySelector('#panel-sysex') || !/Sending/.test(document.querySelector('#panel-sysex').textContent)"))
    v.wait("#now", "mode")
    p.evaluate("document.querySelector('#demo-box').open = true")
    was = top(".panel [data-code='61440']")
    p.evaluate("document.querySelector('#demo-hand-listen').click()")
    v.wait("#sysex-going-on")
    check("begun on the Pyramid: shown below the drawing, and the keys don't move", top(".panel [data-code='61440']") == was and "Begun on the Pyramid" in v.text("#syx-found"))
    v.shot("panel-listening")
    p.click("#syx-stop")
    v.until("!document.querySelector('#sysex-going-on')")
    # the card by the keyboard alone
    v.wait("#now", "mode")
    v.tab("card")
    check("SAVE/LOAD is left again, and the card can be used", v.until("!document.querySelector('#card-read').disabled"))
    p.wait_for_timeout(200)  # faster than any hand, the panel's keys would still be listened to
    p.locator("#card-read").focus()
    p.keyboard.press("Enter")
    v.wait("#projects")
    check(f"after a job the focus is where it was: {focus()}", v.until("document.activeElement.id === 'card-read'", 1000))
    p.get_by_role("button", name="Remove COPPER").focus()
    p.keyboard.press("Enter")
    check("the question has the focus and is in sight", v.until("document.activeElement.id === 'card-copy'", 1000) and seen("#card-asking"))
    p.keyboard.press("Escape")
    check(f"Escape is no, and back to the row: {focus()}", v.until("document.activeElement.ariaLabel === 'Remove COPPER'", 1000) and p.locator("#card-asking").count() == 0)
    p.keyboard.press("Enter")
    v.until("document.activeElement.id === 'card-copy'", 1000)
    p.keyboard.press("Enter")
    v.wait("#card-keep")
    check("read: on to its copy", v.until("document.activeElement.id === 'card-keep'", 1000))
    with p.expect_download():
        p.keyboard.press("Enter")
    v.wait("#card-remove-yes")
    check("a second Enter would not remove it", v.until("document.activeElement.id === 'card-keep'", 1000))
    p.locator("#card-remove-yes").focus()
    p.keyboard.press("Enter")
    v.wait(".files-said", "COPPER was removed")
    check("removed: the focus goes to the words about it", v.until("document.activeElement.id === 'said-ok'", 1000) and seen("#said-ok"))
    p.keyboard.press("Enter")
    check("OK takes them away", p.locator("#said-ok").count() == 0)
    # stopped in the middle, and then with its lead out
    p.click("#card-backup")
    v.wait(".files-said progress")
    said_aloud = p.evaluate("[...document.querySelectorAll('#view [role=status]')].map((e) => e.textContent).join()")
    check(f"read aloud is only what began: {said_aloud}", "Backing up" in said_aloud and "%" not in said_aloud)
    p.click("#job-stop")
    v.wait(".files-said", "no backup was made")
    check("stopped: it says what became of it", "Nothing on the card was changed" in v.text(".files-said"))
    p.click("#card-backup")
    v.wait(".files-said progress")
    p.evaluate("document.querySelector('#tab-panel').click()")
    p.evaluate("document.querySelector('#fault-lead').click()")
    v.tab("card")
    p.click("#job-stop")
    check(f"lead out, Stop pressed: {v.text('#job-stop')}", v.text("#job-stop") == "Stopping…" and p.locator("#job-stop").is_disabled())
    check("and it says that it waits", v.until("/Waiting for the Pyramid to answer/.test(document.querySelector('.files-said').textContent)", 3000))
    v.shot("stopping")
    v.wait(".files-said.bad", "so no backup was made", ms=90000)
    syx_fault(v, "#fault-lead", False)
    v.tab("panel")
    v.wait("#now", "mode")
    # names that are nowhere else
    v.tab("instruments")
    p.click("#def-read")
    p.locator(".pick", has_text="DEMOSYNT").click()
    p.locator('[aria-label="Controller 74"]').fill("BRIGHT")
    asked = []
    p.on("dialog", lambda d: (asked.append(d.type), d.dismiss()))
    try:
        p.reload(timeout=2500)
    except Exception:
        pass  # it stays, since the question was answered with no
    check(f"names not kept yet: the browser asks before a reload {asked}", asked == ["beforeunload"] and p.locator('[aria-label="Controller 74"]').input_value() == "BRIGHT")
    if width < 500:
        p.locator("#def-put").scroll_into_view_if_needed()
        with p.expect_download():
            p.click("#def-put")
        v.wait(".files-said", "is on the card")
        p.wait_for_timeout(200)
        check("on a phone: how it went is in sight, though the button is far below", seen(".files-said"))
        v.shot("names-put", False)
        p.set_viewport_size({"width": 320, "height": 568})
        v.tab("card")
        p.click("#card-read")
        v.wait("#projects")
        tall = p.evaluate("[...document.querySelectorAll('.files.stack .btn')].filter((b) => b.getBoundingClientRect().height > 50).map((b) => b.textContent)")
        check(f"at 320 px no button breaks inside a word {tall}", not tall)
        v.shot("card-320")
    v.clean()
    v.end()


def no_midi(browser):
    v = Visit(browser, "about:blank", 390, 844, "no-midi")
    v.ctx.add_init_script("delete Navigator.prototype.requestMIDIAccess; delete navigator.requestMIDIAccess")
    v.p.goto(SITE)
    check(f"no MIDI in the browser: {v.text('#no-midi')[:60]}", v.p.locator("#mine").count() == 0)
    first = v.p.locator(".three .card h2").first.inner_text()
    check(f"the demo comes first ({first})", "without a Pyramid" in first)
    v.shot("start")
    v.end()


def walk(browser, url, width, height, name, whole=True):
    v = Visit(browser, url, width, height, name)
    p = v.p
    check("three ways in", all(p.locator(s).count() for s in ("#demo", "#original")) and "three" in (p.locator(".three").get_attribute("class") or ""))
    v.shot("start")
    help_page(v)
    v.tab("panel")
    v.shot("nothing-connected")
    v.tab("start")
    p.click("#demo")
    v.wait("#now", "mode")
    check("the header says that it is the demo", "Demo unit" in v.text("header"))
    panel(v)
    if whole:
        card(v)
        sysex(v)
        traffic(v)
        instruments(v)
        log(v)
        install(v)
        older(v)
        there_over_usb(v)
        back(v)
    p.click("#disconnect")
    v.tab("start")
    check("disconnected", "Not connected" in v.text("header"))
    v.end()


def by_hand(b):
    """The demo unit shows how a SysEx file is sent on a real Pyramid, with a trackpad and nothing else: 2ND + SIGNATURE, pad 1, DATA, its click."""
    for way in ("dragging after a pause", "two fingers"):
        v = Visit(b, SITE, 1280, 900, f"by-hand, {way}")
        p = v.p
        key = lambda c: p.locator(f'.panel [data-code="{c}"]')
        picture = lambda: p.evaluate("document.querySelector('.panel .pixels')?.innerHTML ?? ''")
        p.click("#demo")
        v.tab("panel")
        v.until("(document.querySelector('.panel .pixels')?.innerHTML.length ?? 0) > 200")
        p.click("#stay")
        for c in (0xB000, 0x7400, 0xB000, 0x9000):  # 2ND stays held, SIGNATURE, 2ND let go, pad 1
            key(c).click()
            p.wait_for_timeout(600)
        p.evaluate("scrollTo(0, 0)")  # "2ND stays held" is below the panel, and going there may have scrolled the dial away
        p.wait_for_timeout(200)
        v.shot("sysex-list", False)
        was = picture()
        box = p.locator(".panel .encoder").first.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        p.mouse.move(x, y)
        if way == "two fingers":
            for _ in range(8):
                p.mouse.wheel(0, -5)
                p.wait_for_timeout(16)
        else:
            p.mouse.down()
            p.wait_for_timeout(700)
            for i in range(1, 4):
                p.mouse.move(x, y - 3 * i)
            p.mouse.up()
        p.wait_for_timeout(700)
        v.shot("sysex-next", False)
        check(f"DATA turned by {way}: the list moved, and nothing was sent", picture() != was and "shows its SysEx page" in v.text("#panel-sysex"))
        p.mouse.click(x, y)
        check("DATA clicked: it is sent", v.until("/Sending/i.test(document.querySelector('#panel-sysex')?.textContent ?? '')", 3000))
        v.shot("sysex-goes", False)
        v.clean()
        v.end()


RUNS = {
    "by-hand": by_hand,
    "site-1280": lambda b: walk(b, SITE, 1280, 860, "site-1280"),
    "site-390": lambda b: walk(b, SITE, 390, 844, "site-390"),
    "site-768": lambda b: walk(b, SITE, 1366, 768, "site-768", whole=False),
    "single-1280": lambda b: walk(b, (ROOT / "dist/pyram0d-demo.html").as_uri(), 1280, 860, "single-1280"),
    "own": own_unit,
    "demo-first": demo_first,
    "demo-first-390": lambda b: demo_first(b, 390, 844),
    "no-midi": no_midi,
    "use-1280": lambda b: in_use(b, 1280, 800),
    "use-390": lambda b: in_use(b, 390, 844),
}
with sync_playwright() as pw:
    chrome = pw.chromium.launch(channel="chrome", headless=True)
    for name, run in RUNS.items():
        if ONLY and ONLY != name:
            continue
        try:
            run(chrome)
        except Exception as e:  # the walk stopped: that is a failure of its own, and the other runs still go
            check(f"{name} went to its end: {type(e).__name__}: {str(e)[:700]}", False)
            for i, c in enumerate(chrome.contexts):
                for q in c.pages:
                    q.screenshot(path=str(SHOTS / f"{name}-stopped-{i}.png"), full_page=True)
                c.close()
    chrome.close()
print("all ok" if not bad else f"{bad} FAILED")
raise SystemExit(bool(bad))
