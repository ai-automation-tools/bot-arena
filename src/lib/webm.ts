/**
 * Makes a WebM from MediaRecorder seekable. The recorder writes the file as a stream, so it has no length in its
 * header and no index; this adds both (Duration and Cues) without touching the video itself.
 * Matroska's layout: https://www.matroska.org/technical/elements.html
 */
const ID = { segment: 0x18538067, info: 0x1549a966, duration: 0x4489, scale: 0x2ad7b1, cluster: 0x1f43b675, time: 0xe7, simpleBlock: 0xa3, blockGroup: 0xa0, block: 0xa1, cues: 0x1c53bb6b, seekHead: 0x114d9b74 };

interface Element { id: number; start: number; body: number; end: number }

export function seekableWebm(file: Uint8Array): Uint8Array<ArrayBuffer> {
  let segment = 0;
  let segmentSizeAt = 0;
  let info: Element | undefined;
  const head: Element[] = [];
  const clusters: number[] = [];
  const keyframes: { time: number; cluster: number }[] = [];
  let clusterTime = 0;
  const times: number[] = [];

  for (let at = 0; at < file.length; ) {
    const el = readElement(file, at);
    at = el.end;
    if (el.id === ID.segment) {
      segment = at = el.body;
      segmentSizeAt = el.start + 4;
    } else if (el.id === ID.cluster) {
      clusters.push(el.start);
      at = el.body; // its size may be unknown too, so read on through its children
    } else if (el.id === ID.time) {
      clusterTime = uint(file, el.body, el.end);
    } else if (el.id === ID.simpleBlock || el.id === ID.blockGroup) {
      const group = el.id === ID.blockGroup ? children(file, el) : undefined;
      const block = group ? group.find((c) => c.id === ID.block) : el;
      if (!block) continue;
      const b = block.body + vint(file, block.body).length; // past the track number
      const time = clusterTime + (((file[b] << 8) | file[b + 1]) << 16 >> 16);
      // A block in a group is a keyframe when it refers to no other (0xfb).
      if (group ? !group.some((c) => c.id === 0xfb) : file[b + 2] & 0x80) keyframes.push({ time, cluster: clusters.at(-1)! });
      times.push(time);
    } else if (segment && !clusters.length) {
      if (el.id === ID.info) info = el;
      else if (el.id !== ID.cues && el.id !== ID.seekHead) head.push(el);
    }
  }
  if (!info || !clusters.length || !times.length) throw new Error("not a WebM this can index");

  const last = Math.max(...times);
  const duration = new Uint8Array(8);
  new DataView(duration.buffer).setFloat64(0, last + last / Math.max(times.length - 1, 1)); // the last frame shows for an average one
  const kept = children(file, info).filter((c) => c.id !== ID.duration).map((c) => file.subarray(c.start, c.end));
  const before = [element(ID.info, ...kept, element(ID.duration, duration)), ...head.map((el) => file.subarray(el.start, el.end))];
  // Positions are fixed width, so the index is as long with the real ones as with zeros.
  const cues = (shift: number) => element(ID.cues, ...keyframes.map((k) =>
    element(0xbb, element(0xb3, big(k.time)), element(0xb7, element(0xf7, big(1)), element(0xf1, big(k.cluster + shift))))));
  const size = [...before, cues(0)].reduce((n, part) => n + part.length, 0);
  const start = file.slice(0, segment);
  start[segmentSizeAt] = 0xff >> (segment - segmentSizeAt - 1); // the segment grew: mark its size as unknown
  start.fill(0xff, segmentSizeAt + 1);
  return concat([start, ...before, cues(size - clusters[0]), file.subarray(clusters[0])]);
}

/** Reads a variable-length number; its first byte's leading zeros say how many bytes it takes. */
function vint(file: Uint8Array, at: number) {
  const length = Math.clz32(file[at]) - 23;
  if (length > 8 || at + length > file.length) throw new Error("not a WebM this can index");
  let value = file[at] & (0xff >> length);
  let unknown = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + file[at + i];
    unknown &&= file[at + i] === 0xff;
  }
  return { length, value, unknown };
}

function readElement(file: Uint8Array, start: number): Element {
  const idLength = Math.clz32(file[start]) - 23;
  const size = vint(file, start + idLength);
  const body = start + idLength + size.length;
  return { id: uint(file, start, start + idLength), start, body, end: size.unknown ? file.length : Math.min(file.length, body + size.value) };
}

function children(file: Uint8Array, parent: Element): Element[] {
  const out: Element[] = [];
  for (let at = parent.body; at < parent.end; at = out.at(-1)!.end) out.push(readElement(file, at));
  return out;
}

const uint = (file: Uint8Array, from: number, to: number) => file.subarray(from, to).reduce((n, byte) => n * 256 + byte, 0);

/** A number as 8 bytes. */
function big(n: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(n));
  return out;
}

function element(id: number, ...body: Uint8Array[]): Uint8Array {
  const content = concat(body);
  const size = big(content.length);
  size[0] = 1; // marks a size of 8 bytes
  const name = big(id);
  return concat([name.subarray(name.findIndex((b) => b > 0)), size, content]);
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
