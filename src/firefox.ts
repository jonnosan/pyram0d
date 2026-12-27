/** Firefox never settles `open()` of a MIDI port that is open already (seen in 162; Chrome answers at once). The kit asks again when a port says that it has
 *  changed, and that is just what a port says when it opens: the page then waited for ever. An open port needs no opening. */
interface PortLike {
  readonly connection?: string;
  open(): Promise<unknown>;
}
export function openOnce(port: { prototype: PortLike } | undefined = (globalThis as { MIDIPort?: { prototype: PortLike } }).MIDIPort, agent = globalThis.navigator?.userAgent ?? "") {
  if (!port || !/\bFirefox\//.test(agent)) return;
  const open = port.prototype.open;
  port.prototype.open = function (this: PortLike) {
    return this.connection === "open" ? Promise.resolve(this) : open.call(this);
  };
}
