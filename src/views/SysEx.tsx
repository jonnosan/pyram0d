/** The SYX folder of the card. Files are looked into and moved; nothing here sends SysEx out of the Pyramid, which needs later firmware. */
import type { App, SysexReport } from "../contracts.js";
import { shelf, type Kept } from "../files/shelf.js";
import { count, kb, shown } from "../files/text.js";
import { Untested } from "./bits.js";
import { DropCard, PickFiles, Said, useWork } from "./files-common.js";

const time = (s: number) => (s < 1 ? "under 1 s" : s < 120 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
const holds = (r: SysexReport | null) => (r ? `${r.maker.replace(/ \([0-9A-F ]+\)$/, "")} · ${count(r.messages.length, "message")}${r.whole ? "" : ", damaged"}` : "");

function wholeness(r: SysexReport) {
  const bad = r.messages.filter((m) => !m.whole).length;
  if (r.whole) return `${r.messages.length}, all whole (F0 to F7)`;
  return `${r.messages.length}${bad ? `, ${bad} of them damaged` : ""}${r.stray ? `, and ${count(r.stray, "byte")} that belong${r.stray === 1 ? "s" : ""} to none` : ""}`;
}

export function SysexView({ app }: { app: App }) {
  const s = useWork(shelf(app));
  const files = s.files, sel = s.selected, r = sel?.report, shut = s.closed;
  const row = (f: Kept, here: boolean) => (
    <tr key={`${here}${f.name}`} class={f === sel ? "sel" : ""}>
      <td><button class="pick" aria-pressed={f === sel} disabled={!!s.busy} onClick={() => void s.look(f)}>{shown(f.name)}{here && <small>on this computer</small>}</button></td>
      <td>{holds(f.report) || <span class="mute">not opened</span>}</td>
      <td class="size">{kb(f.size)}</td>
      <td>{here
        ? <>
            <button class="btn small" disabled={!!shut || !!s.busy} onClick={() => void s.put([f])}>Put on the card</button>{" "}
            <button class="btn small" disabled={!!s.busy} aria-label={`Drop ${shown(f.name)} from this list`} onClick={() => s.drop(f)}>Drop</button>
          </>
        : <button class="btn small" disabled={!!s.busy} aria-label={`Save ${shown(f.name)} to the computer`} onClick={() => void s.toComputer(f)}>Save to computer</button>}</td>
    </tr>
  );
  return (
    <>
      <Said w={s} />
      <div class="two">
        <DropCard take={(f) => void s.take(f)}>
          <h2>On the Pyramid's card <Untested id="sysex" /></h2>
          <p class="mute">The <code>SYX</code> folder. Click a file to look inside.</p>
          {(files?.length || s.here.length) ? (
            <table class="files stack">
              <thead><tr><th>File</th><th>Holds</th><th>Size</th><th /></tr></thead>
              <tbody>{files?.map((f) => row(f, false))}{s.here.map((f) => row(f, true))}</tbody>
            </table>
          ) : null}
          {files && !files.length && <p>There are no .syx files on the card yet.</p>}
          {shut && <p class="mute" id="syx-shut">{shut} You can look into files from this computer without it.</p>}
          <div class="row">
            <button class={`btn ${files ? "" : "main"}`} id="syx-read" disabled={!!shut || !!s.busy} onClick={() => void s.refresh()}>{files ? "Read again" : "Read the card"}</button>
            <PickFiles id="syx-pick" accept=".syx,.SYX" main={!!files} take={(f) => void s.take(f)}>{shut ? "Open files…" : "Put files on the card…"}</PickFiles>
            <span class="mute">or drop .syx files here</span>
          </div>
        </DropCard>
        <div class="card">
          <h2>{sel ? shown(sel.name) : "Look inside a file"}</h2>
          {!sel && <p class="mute">Whose it is, whether it is whole, and how long it takes to send.</p>}
          {r && (
            <table class="report" id="syx-report"><tbody>
              <tr><td>Maker</td><td>{r.maker}</td></tr>
              <tr><td>Messages</td><td class={r.whole ? "" : "bad"}>{wholeness(r)}</td></tr>
              <tr><td>Time to send</td><td>{time(r.seconds.flat)} at MIDI speed, {time(r.seconds.paused)} with a pause of 0.1 s after each message</td></tr>
              <tr><td>Firmware update?</td><td class={r.firmware ? "bad" : ""}>{r.firmware ? `Looks like one: ${r.firmware}.` : "It doesn't look like one."}</td></tr>
              {r.ours && <tr><td>For this Pyramid</td><td class="bad">It has messages of the kind our own firmware obeys (F0 7D). It will not be offered for sending.</td></tr>}
            </tbody></table>
          )}
          <div class="row">
            <label class="mute">Out of <select class="field" disabled><option>MIDI A</option><option>MIDI B</option><option>USB</option></select></label>
            <button class="btn" id="syx-send" disabled aria-describedby="syx-send-why">Send it from the Pyramid</button> <span class="untested">NEEDS LATER FIRMWARE</span>
          </div>
          <p class="mute" id="syx-send-why">Waits for firmware 4.03-M5, which isn't made yet.</p>
          <hr class="files-hr" />
          <h2>Catch a dump</h2>
          <p class="mute">The Pyramid listens, you start the dump on the other unit, and it is kept on the card as a new file, DUMP001.SYX and so on.</p>
          <div class="row">
            <label class="mute">In from <select class="field" disabled><option>MIDI IN</option><option>USB</option></select></label>
            <button class="btn" id="syx-listen" disabled aria-describedby="syx-listen-why">Listen</button> <span class="untested">NEEDS LATER FIRMWARE</span>
          </div>
          <p class="mute" id="syx-listen-why">Waits for firmware 4.03-M6, which isn't made yet.</p>
        </div>
      </div>
      <p class="mute">Files that look like firmware updates can be kept on the card but will not be sent: some units need exact pauses, and a bad send can leave one dead. This page can't know every maker's updates, so look at what a file is before you send it with anything.</p>
    </>
  );
}
