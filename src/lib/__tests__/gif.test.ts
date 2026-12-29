import { GifWriter } from "../gif";

/** Reads a GIF back: enough of the format for what GifWriter writes. */
function decode(gif: Uint8Array) {
  const w = gif[6] | (gif[7] << 8);
  const h = gif[8] | (gif[9] << 8);
  const frames: { delay: number; rgb: string[] }[] = [];
  let screen: string[] = Array(w * h).fill("none");
  let at = 13;
  let delay = 0;
  while (gif[at] !== 0x3b) {
    if (gif[at] === 0x21) {
      if (gif[at + 1] === 0xf9) delay = gif[at + 4] | (gif[at + 5] << 8);
      for (at += 2; gif[at]; at += gif[at] + 1);
      at++;
      continue;
    }
    expect(gif[at]).toBe(0x2c);
    const palette = gif.subarray(at + 10, at + 778);
    const data: number[] = [];
    for (at += 779; gif[at]; at += gif[at] + 1) data.push(...gif.subarray(at + 1, at + 1 + gif[at]));
    at++;
    let bit = 0;
    let size = 9;
    let table: number[][] = [];
    let prev: number[] | null = null;
    const pixels: number[] = [];
    for (;;) {
      let code = 0;
      for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
      if (code === 257) break;
      if (code === 256) { table = [...Array(258).keys()].map((i) => [i]); size = 9; prev = null; continue; }
      const entry: number[] = table[code] ?? [...prev!, prev![0]];
      for (const p of entry) pixels.push(p);
      if (prev && table.length < 4096) table.push([...prev, entry[0]]);
      if (table.length === 1 << size && size < 12) size++;
      prev = entry;
    }
    expect(pixels).toHaveLength(w * h);
    screen = pixels.map((p, i) => (p === 255 ? screen[i] : [...palette.subarray(p * 3, p * 3 + 3)].join()));
    frames.push({ delay, rgb: screen });
  }
  return { w, h, frames };
}

it("writes frames that read back as drawn, past the point where the code table fills", () => {
  const [w, h] = [160, 120];
  const shades = [[0, 0, 0], [8, 200, 64], [255, 255, 255], [120, 40, 16]];
  let seed = 1;
  const noise = () => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < px.length; i += 4) {
      seed = (seed * 48271) % 2147483647;
      px.set([...shades[seed % 4], 255], i);
    }
    return px;
  };
  const a = noise();
  const b = a.slice();
  b.set([255, 255, 255, 255], 0);
  const c = noise();
  const out = new GifWriter(w, h);
  [a, b, c].forEach((f, i) => out.add(f, 250 * (i + 1)));
  const gif = decode(out.finish());
  expect([gif.w, gif.h]).toEqual([w, h]);
  expect(gif.frames.map((f) => f.delay)).toEqual([25, 50, 75]);
  const rgb = (px: Uint8ClampedArray) => Array.from({ length: w * h }, (_, i) => [...px.subarray(i * 4, i * 4 + 3)].join());
  gif.frames.forEach((f, i) => expect(f.rgb).toEqual(rgb([a, b, c][i])));
});

it("keeps to 255 colours by taking the nearest", () => {
  const px = new Uint8ClampedArray(4096 * 4);
  for (let i = 0; i < 4096; i++) px.set([(i & 15) * 17, ((i >> 4) & 15) * 17, (i >> 8) * 17, 255], i * 4);
  const out = new GifWriter(64, 64);
  out.add(px, 100);
  expect(new Set(decode(out.finish()).frames[0].rgb).size).toBeLessThanOrEqual(255);
});
