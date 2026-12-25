/** Pieces of the SysEx and Instruments tabs. */
import type { ComponentChildren } from "preact";
import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import type { Work } from "../files/work.js";
import "./files.css";

/** Draws again when the state behind the tab changes. */
export function useWork<T extends { subscribe(fn: () => void): () => void }>(w: T): T {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    again(undefined);
    return w.subscribe(() => again(undefined));
  }, [w]);
  return w;
}

/** What is going on, or how the last thing went. */
export function Said({ w }: { w: Work }) {
  const b = w.busy;
  return (
    <div role="status">
      {b && (
        <div class="files-said">
          {b.doing}{b.total ? ` (${Math.min(100, Math.floor((100 * b.done) / b.total))}%${w.left ? `, ${w.left}` : ""})` : ""}
          {b.total ? <progress max={b.total} value={b.done} /> : null}
          <div class="row"><button class="btn small" onClick={() => w.cancel()}>Stop</button></div>
        </div>
      )}
      {!b && w.said && <p class={`files-said ${w.said.bad ? "bad" : ""}`}>{w.said.text}</p>}
      {!b && w.note && <p class="files-said bad">{w.note}</p>}
      {!b && w.careful && <p class="files-said">{w.careful}</p>}
    </div>
  );
}

/** A button that asks for files. */
export function PickFiles(p: { id: string; accept: string; main?: boolean; take: (files: File[]) => void; children: ComponentChildren }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button class={`btn ${p.main ? "main" : ""}`} id={p.id} onClick={() => input.current?.click()}>{p.children}</button>
      <input ref={input} type="file" multiple hidden accept={p.accept} onChange={(e) => {
        const files = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = ""; // the same file can be chosen again
        if (files.length) p.take(files);
      }} />
    </>
  );
}

/** A card that takes dropped files. */
export function DropCard({ take, children }: { take: (files: File[]) => void; children: ComponentChildren }) {
  const [over, set] = useState(false);
  return (
    <div class={`card ${over ? "drop" : ""}`}
      onDragOver={(e) => { e.preventDefault(); set(true); }}
      onDragLeave={() => set(false)}
      onDrop={(e) => {
        e.preventDefault();
        set(false);
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length) take(files);
      }}>
      {children}
    </div>
  );
}
