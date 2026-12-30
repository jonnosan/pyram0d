/** The help page (rows H1 to H9). It needs no connection. */
import type { App } from "../contracts.js";
import { computerKeys, DOES } from "../keyhelp.js";
import { LIMITS, OURS, SHOWS } from "../firmware/index.js";
import { labelOf, TRIALS, type Trial } from "../tried.js";
import { Wordmark } from "../wordmark.js";
import { BugReport, FirmwareSource, Go, Manual, Notes, Out, PageSource, SquarpPage, Troubles, Untested } from "./bits.js";

const GH = "https://github.com/";
const PARTS = [
  ["start", "Start"], ["controls", "Controls"], ["firmware", "Our firmware"], ["sysex", "SysEx"], ["buttons", "What each button does"], ["nothing", "Nothing happens?"],
  ["limits", "Limits"], ["tried", "What was tried"], ["more", "More"], ["privacy", "Privacy"], ["credits", "Credits"],
] as const;
export function HelpView({ app }: { app: App }) {
  return (
    <div class="help">
      <p class="parts">On this page: {PARTS.map(([id, title], i) => <span key={id}>{i > 0 && " · "}<a href={`#help-${id}`}>{title}</a></span>)}</p>
      <div class="two">
        <section class="card" id="help-start">
          <h2>Start</h2>
          <p><b>Without a Pyramid:</b> choose the demo unit on the start page. It works in every browser.</p>
          <p><b>With one:</b></p>
          <ol>
            <li>Our firmware must be on it. SETTINGS, INFO (hold 2ND and press FX) says PYRAM0D, or 4.03-M3; the newest is {SHOWS.ours.name}. If not, see <button class="link" onClick={() => app.go("Firmware")}>Firmware</button>.</li>
            <li>On the Pyramid hold 2ND, press FX, choose MISC and set USB to ON; then SAVE, SAVE SETTINGS. It looks at this only when it is switched on.</li>
            <li>Connect its USB socket to the computer, with a lead that carries data. No driver is needed.</li>
            <li>Open this page in Chrome or Edge, on a computer or on Android, or in Firefox on a computer. Choose Connect, and allow MIDI: Firefox asks to add a permission for this page. Then choose the Pyramid for both directions. The page can't write to a card in the computer in Firefox: there you copy the firmware files yourself.</li>
          </ol>
          <p><b>First things to do:</b> press LIVE and look at the screen; press PLAY and watch the lights; on the Card tab save the whole card to your computer.</p>
        </section>
        <section class="card" id="help-controls">
          <h2>Controls</h2>
          <ul>
            <li><b>Buttons and pads:</b> click or touch. Keep it down and it is held; on a touch screen you can hold one and press another.</li>
            <li><b>2ND with a mouse:</b> switch on "2ND stays held" and click 2ND: it stays down until you click it again. Or hold Shift on the keyboard.</li>
            <li><b>Encoders:</b> drag up or right, or down or left. Click one to press it. After a click the mouse wheel and the arrow keys turn that one, and Enter presses it, until you click something else.</li>
            <li><b>Touchpad:</b> slide on the dotted field, X to the right and Y up.</li>
            <li><b>Computer keys, on the Panel tab:</b> arrows turn DATA and Enter clicks it (or the encoder you clicked last), Space is PLAY, 1 to 8 and Q to I are the pads, Shift is 2ND.</li>
            <li><b>Without a mouse:</b> the Tab key goes from control to control; Enter or Space presses, the arrows turn.</li>
            <li><b>Dimmed</b> means: it can't be used just now, and the reason is beside it. A light on the drawing that is dim is dim on the Pyramid.</li>
          </ul>
        </section>
        <section class="card" id="help-firmware">
          <h2>The Pyramid with our firmware</h2>
          <p>It plays, records and saves as with Squarp's 4.03. New are:</p>
          <ul>
            <li>this page can see its screen and lights, press its buttons and reach its card;</li>
            <li>SAVE FAILED and LOAD FAILED appear when the card fails; Squarp's 4.03 hangs, or says nothing;</li>
            <li>projects on a card with more than 4 GB on it are safe (an update file must still lie in its first 4 GB);</li>
            <li>a card that is pulled out no longer hangs it for ever;</li>
            <li>it sends SysEx files from its card: SAVE/LOAD (2ND and SIGNATURE), then pad 1;</li>
            <li>it catches SysEx dumps from other gear and saves them on its card: SAVE/LOAD, then pad 2.</li>
          </ul>
          <p>The newest is {OURS}. SETTINGS, INFO says which one is on, and the top of this page too. This page is version {__VERSION__}.</p>
          <div class="row"><Go app={app} to="Firmware">Put it on, update it, or go back</Go> <FirmwareSource>Its source code</FirmwareSource></div>
        </section>
        <section class="card" id="help-sysex">
          <h2>SysEx: send and catch</h2>
          <p>SysEx is how other gear sends its sounds and settings over MIDI. The Pyramid can keep such files on its card, send one to a unit, and catch what a unit sends.</p>
          <ul>
            <li><b>Send:</b> on the SysEx tab read the card, click a file, choose MIDI A or B, press Send. <Untested id="send" /></li>
            <li><b>Catch:</b> choose MIDI IN, press Listen, start the dump on the other unit, press Stop when it has finished, then Save. <Untested id="catch" /></li>
            <li><b>Take a file off the card:</b> Remove… beside it. You keep a copy first, and it goes only if the card still holds the same. <Untested id="remove" /></li>
            <li>Sending and catching need the Pyramid stopped. While they run, Start and Stop from other gear are ignored; the clock goes on.</li>
            <li><b>.BAD:</b> something was wrong with the dump, and the page says what. Such a file is kept for you to look at and is never sent. Repeat the dump.</li>
            <li><b>MIDI IN or USB?</b> MIDI IN is for a unit on a MIDI lead. USB is for a program on this computer that sends to the Pyramid.</li>
            <li><b>One tab at a time</b> uses the Pyramid. In a second one choose Take over; a tab with a long job keeps it until that has ended.</li>
            <li><b>No USB lead to the Pyramid?</b> This page also works through a MIDI interface, on the Pyramid's MIDI IN and MIDI A, but slowly: about 4 minutes for a file of 120 KB. Those two sockets are then taken, so it can send out of MIDI B only, and to catch a dump from another unit you need the USB lead. Don't start one at MIDI IN on the Pyramid itself meanwhile: this page's questions would get into it.</li>
            <li>The Pyramid does all of it by itself: if you close this page, it goes on. A dump that isn't saved is lost when the Pyramid is switched off. When you connect again over USB, the page says what is still going on.</li>
            <li>The Pyramid's own buttons work too: STOP ends it, a click of DATA saves a dump. A second STOP throws it away.</li>
          </ul>
        </section>
      </div>
      <section class="card" id="help-buttons">
        <h2>What each button does</h2>
        <p>Short, and in our own words; <Manual>Squarp's manual</Manual> has all of it. The five buttons with two printed names go by the lower name (SOLO to SIGNATURE) in TRACK mode, and in any other mode while TRACK is held too. By the upper name they go in STEP mode. In LIVE mode they are the black keys.</p>
        <table class="buttons"><thead><tr><th>Button</th><th>What it does</th><th>With 2ND held</th><th>Computer key</th></tr></thead>
          <tbody>{DOES.map((d) => <tr key={d.name}><td>{d.name}</td><td>{d.does}</td><td>{d.second && <><span class="unit-word">With 2ND: </span>{d.second}</>}</td><td>{computerKeys(d) && <><span class="unit-word">Computer key: </span>{computerKeys(d)}</>}</td></tr>)}</tbody></table>
      </section>
      <section class="card" id="help-nothing">
        <h2>Nothing happens?</h2>
        <p>Most often: Squarp's own firmware is on the Pyramid, and that doesn't answer this page; USB was OFF when it was switched on; or another program has the port.</p>
        <Troubles id="help-troubles" />
        <p>Still stuck, or something is wrong? <BugReport app={app}>Report a bug</BugReport> on GitHub (it needs a free account there). The form opens with this page's version, the firmware and your browser filled in; please add the MIDI log.</p>
      </section>
      <section class="card" id="help-limits">
        <h2>Limits</h2>
        <ul>
          <li>The page plays no sound, and neither does a Pyramid.</li>
          <li>Card work waits until the Pyramid is stopped, and while it runs the panel waits.</li>
          <li id="help-clock">The page refuses card work while the Pyramid sends MIDI clock though it is stopped (SETTINGS, MIDI OUT: SYNC STOP on SEND CLOCK, with sync on for A, B or USB), with every version of our firmware. For each step at the card, up to about 0.2 s, the Pyramid does nothing else, as in its own SAVE. So the clock would skip, and gear that follows it would fall out of time. Set SYNC STOP to MUTE CLOCK for as long as you use the card here; reading the SysEx tab's list is card work too. MIDI that comes into the Pyramid meanwhile may get lost. Clock that only passes through it (MIDI OUT A or B on THRU) is held up as well, and there the page can't tell and doesn't refuse.</li>
          <li id="help-saveload">Keep SAVE/LOAD closed on the Pyramid while the page works on its card; LIVE closes it. With 4.03-M5 and later, opening it ends the page's work, since the card is the Pyramid's own then, and the page says what may be left unfinished; tried on our Pyramid with our own tool, which does the card work in the same way. M3 and M4 can't keep the two apart: opened at the wrong moment there, SAVE/LOAD could spoil files on the card.</li>
          <li>One SysEx file has at most 120,000 bytes, both ways, and less with a large project loaded: it must fit in the Pyramid's memory.</li>
          <li>The page doesn't send files that look like firmware updates, damaged ones, or any with our own messages in them. It can't know every maker's updates.</li>
          <li>The Pyramid can't know when a dump is over: you press Stop. A message that got lost whole on the way, nobody notices: look at the number of messages.</li>
          <li>It can't read the Pyramid's settings or the tuning of its CV outputs, so it can't save them.</li>
          <li>It can't know whether your browser really kept a file it was given. Look before you delete anything.</li>
          <li>It sees where on the card a file comes to lie only when it goes over USB. With a card reader it goes by what you say.</li>
          <li>The demo unit has no encoder assignment, no custom chords and no drawing screen.</li>
          <li>It can't tell a button held on the Pyramid itself from one that isn't.</li>
          {LIMITS.map((l) => <li key={l.text}>{l.text}</li>)}
        </ul>
      </section>
      <section class="card" id="help-tried">
        <h2>What was tried</h2>
        <p>Our firmware runs on our own Pyramid, an MK1. This page is new: {Object.values<Trial>(TRIALS).some((t) => t.state === "unit") ? "what is not marked was done through it on a real one." : "nothing of it has been tried on a real one through the page yet."} What you do with it is at your own risk.</p>
        <table class="tried"><thead><tr><th>Part</th><th>On a Pyramid</th><th>How it was tried so far</th></tr></thead>
          <tbody>{Object.values(TRIALS).map((t) => <tr key={t.part}><td>{t.part}</td><td>{labelOf(t.state) ? "no" : "yes"}</td><td>{t.how}</td></tr>)}</tbody></table>
      </section>
      <div class="two">
        <section class="card" id="help-more">
          <h2>More</h2>
          <ul>
            <li><Manual>Squarp's Pyramid page</Manual>, with the manual, and <SquarpPage /></li>
            <li><FirmwareSource>The source code of the firmware</FirmwareSource>, and how to build it</li>
            <li><PageSource>The source code of this page</PageSource>, with its install guide</li>
            <li><Notes>Our technical notes on the Pyramid, on the Jamtronix wiki</Notes></li>
          </ul>
        </section>
        <section class="card" id="help-privacy">
          <h2>Privacy</h2>
          <p>The page sends nothing anywhere (Report a bug opens GitHub, where you see what you send). It has no tracking and no cookies, and once it is loaded it fetches nothing more. Files you choose are read in this tab and stay on your computer.</p>
          <p>In this browser it keeps the names of the two MIDI ports you chose; while a card job runs, what that job is, so that it can tell you if it was cut off; and, when you take the Pyramid over from another tab, a short note to that tab with the time. Until you close the tab it also keeps how far you are in the steps on the Firmware tab, with what you ticked, for when the page is loaded again; never the file. It never uses the microphone.</p>
        </section>
      </div>
      <section class="card" id="help-credits">
        <h2>Credits</h2>
        <p><Wordmark /> is made by Jonno Downes. Licence: MIT.</p>
        <p><b>Not made, checked or endorsed by Squarp Instruments.</b> Squarp, Pyramid and PyraOS are theirs, and are named here only to say what this page works with. None of their firmware, pictures or texts is in it. They no longer support the Pyramid: please don't ask them about this page.</p>
        <ul>
          <li><Out to="https://preactjs.com/">Preact</Out>, by Jason Miller and contributors (MIT), draws the page</li>
          <li><Out to={`${GH}jonnosan/jtx-panel-kit`}>jtx-panel-kit</Out>, by Jonno Downes (MIT): the MIDI connection, the panel drawing, the log, the parts of the installer, and the page's frame and look</li>
          <li><Out to={`${GH}jonnosan/jtx-remote`}>jtx-remote</Out>, by Jonno Downes: the messages this page speaks, first written there</li>
          <li>Made with <Out to="https://vite.dev/">Vite</Out>, <Out to="https://www.typescriptlang.org/">TypeScript</Out> and <Out to="https://vitest.dev/">Vitest</Out></li>
          <li>The owner on <Out to="https://squarp.community/t/10230">squarp.community</Out> who found the cure for READY TO JUMP</li>
          <li><Out to={`${GH}desolationjones/PaxDAT`}>PaxDAT</Out>, which does something near this for the Hapax and lets its users bring Squarp's file. An example; no code of it is here</li>
        </ul>
        <p>{app.demoOnly ? "The licences of what is in this file stand at its beginning." : <><Out to="./THIRD-PARTY.txt">The licences of what is in this page</Out></>}</p>
      </section>
    </div>
  );
}
