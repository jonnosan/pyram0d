/** Projects on the card, to the computer and back, and the backup of all of it. */
import { useEffect, useRef } from "preact/hooks";
import type { App } from "../contracts.js";
import { desk, type Desk, type Leaving, type Waiting } from "../files/desk.js";
import { kb, shown, takes } from "../files/text.js";
import { NOT_THERE } from "../files/save.js";
import { Untested } from "./bits.js";
import { DropCard, PickFiles, Question, Said, Shut, useWork } from "./files-common.js";

function Wait({ d, w, i, off }: { d: Desk; w: Waiting; i: number; off: boolean }) {
  const clash = d.clash(w), name = useRef<HTMLInputElement>(null);
  // a name that is taken: the next thing to do is to type another
  useEffect(() => {
    if (!clash) return;
    name.current?.focus();
    name.current?.select();
  }, [!!clash]);
  return (
    <>
    <tr>
      <td><input class="field mono" size={12} maxLength={16} aria-label="Name on the card" ref={name} aria-describedby={clash ? `wait-clash-${i}` : undefined} id={`wait-name-${i}`} value={w.name} disabled={!!d.busy} onInput={(e) => d.rename(w, e.currentTarget.value)} /></td>
      <td>{w.files.size}<span class="unit-word"> files</span></td>
      <td class="size">{kb([...w.files.values()].reduce((n, b) => n + b.length, 0))}</td>
      <td><button class="btn small" id={`wait-put-${i}`} disabled={off} onClick={() => void d.put(w)}>Put on the card</button>{" "}<button class="btn small" disabled={!!d.busy} onClick={() => d.drop(w)}>Drop</button></td>
    </tr>
    {clash && <tr class="clash"><td colSpan={4}><p class="files-said bad" role="alert" id={`wait-clash-${i}`}>{clash}</p></td></tr>}
    </>
  );
}

/** Taking a project off, one step after the other: read it, keep the copy, say that it is there, remove it. */
function Leave({ d, a }: { d: Desk; a: Leaving }) {
  const off = !!d.closed || !!d.busy;
  const no = <button class="btn small" disabled={!!d.busy} data-here={a.files && !a.files.size ? "" : undefined} onClick={() => d.ask(null)}>Keep it on the card</button>;
  return (
    <Question id="card-asking" label="Remove a project" stage={`${!!a.files} ${a.given}`} no={d.busy ? null : () => d.ask(null)}>
      {!a.files ? (
        <>
          Remove {shown(a.p.name)} from the card? First the page reads it, {takes(a.p.bytes)}, and you keep a copy. If it is loaded on the Pyramid, it stays there until you load another.
          <div class="row"><button class="btn small" id="card-copy" data-here="" disabled={off} onClick={() => void d.copy()}>Read it for the copy</button>{no}</div>
        </>
      ) : a.given === "no" ? (
        <>
          {shown(a.p.name)} is read. {a.rest && "It is only the rest of a project, without its core.pyr: don't put it in the place of a whole copy. "}Keep its copy now, as {a.as}. Nothing has been removed yet.
          <div class="row"><button class="btn small main" id="card-keep" data-here="" onClick={() => void d.keepCopy()}>Save the copy…</button>{no}</div>
        </>
      ) : (
        <>
          {!a.files.size ? "There is nothing in this folder." : a.given === "saved" ? <>The copy was saved as {a.as}, or the name you gave it, where you chose.</>
            : <>{a.given === "instead" && `${NOT_THERE(a.as)} `}Is {a.as} in your downloads? The page can't see that, and the browser may have refused it. Look before you go on: after this it is the only copy.</>}
          <div class="row"><button class="btn small" id="card-remove-yes" disabled={off} onClick={() => void d.remove()}>{a.given !== "saved" ? "It is there: remove it from the card" : "Remove it from the card"}</button>
            {a.files.size > 0 && <button class="btn small" id="card-keep" data-here="" onClick={() => void d.keepCopy()}>Save the copy again…</button>}{no}</div>
        </>
      )}
    </Question>
  );
}

export function CardView({ app }: { app: App }) {
  const d = useWork(desk(app));
  const shut = d.closed, off = !!shut || !!d.busy;
  const sum = d.projects?.reduce((n, p) => n + p.bytes, 0) ?? 0;
  return (
    <>
      <Said w={d} />
      <DropCard take={(x) => void d.take(x)}>
        <h2>Files on the SD card <Untested id="write" /></h2>
        <p class="mute">Stop the Pyramid first, and leave the card in while this works. Nothing on the card is ever written over.</p>
        {d.projects && (
          <table class="files stack" id="projects">
            <thead><tr><th>Project</th><th>Files</th><th>Size</th><th /></tr></thead>
            <tbody>{d.projects.map((p) => (
              <tr key={p.name}><td>{shown(p.name)}</td><td>{p.files}<span class="unit-word"> files</span></td><td class="size">{kb(p.bytes)}</td>
                <td><button class="btn small" disabled={off} aria-label={`Save ${shown(p.name)} to the computer`} onClick={() => void d.toComputer(p)}>Save to computer</button>{" "}
                  <button class="btn small" disabled={off} aria-label={`Remove ${shown(p.name)}`} data-asked={d.asking?.p === p ? "" : undefined} onClick={() => d.ask(p)}>Remove…</button></td></tr>
            ))}</tbody>
          </table>
        )}
        {d.projects && !d.projects.length && <p>There are no projects on the card.</p>}
        {d.projects && d.projects.length > 0 && <p class="mute" id="card-time">Together {kb(sum)}: {takes(sum)} to read over USB. The backup takes every other file too; a PyraOs.bin on the card alone is 571 KB, {takes(571_000)}.</p>}
        {d.asking && <Leave d={d} a={d.asking} />}
        {d.waiting.length > 0 && (
          <>
            <h3>From this computer, not on the card</h3>
            <table class="files stack" id="waiting">
              <thead><tr><th>Name on the card</th><th>Files</th><th>Size</th><th /></tr></thead>
              <tbody>{d.waiting.map((w, i) => <Wait key={i} d={d} w={w} i={i} off={off} />)}</tbody>
            </table>
          </>
        )}
        <Shut w={d} app={app} id="card-shut" />
        <div class="row">
          <button class={`btn ${d.projects ? "" : "main"}`} id="card-read" disabled={off} onClick={() => void d.refresh()}>{d.projects ? "Read again" : "Read the card"}</button>
          <button class={`btn ${d.projects ? "main" : ""}`} id="card-backup" disabled={off} onClick={() => void d.backUp()}>Back up the whole card</button>
          <Untested id="backup" />
          <PickFiles id="card-pick" accept=".zip,.pyr,.mid" take={(x) => void d.take(x)}>Put a project on the card…</PickFiles>
          <span class="mute">or drop a zip here</span>
        </div>
        <p class="mute">Names of controllers and notes (definition files) are on the <button class="link" id="card-defs" onClick={() => app.go("Instruments")}>Instruments tab</button>.</p>
      </DropCard>
      <p class="mute">A project goes back from a zip that this page made, or from all of its files chosen together. If the card has a project of that name, give the new one another. To put a whole backup back you need an empty card and a card reader: copy what is on that card to the computer, format it (FAT32), which erases it, and unpack the zip onto it.</p>
    </>
  );
}
