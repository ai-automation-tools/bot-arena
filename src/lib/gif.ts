/** A small animated GIF writer: 255 colours picked per frame, and pixels that didn't change left transparent. */
export class GifWriter {
  private out: number[] = [];
  private before?: Uint32Array;

  constructor(private width: number, private height: number) {
    this.ascii("GIF89a");
    this.u16(width);
    this.u16(height);
    this.out.push(0x70, 0, 0); // no global palette: every frame brings its own
    this.out.push(0x21, 0xff, 11);
    this.ascii("NETSCAPE2.0");
    this.out.push(3, 1, 0, 0, 0); // loop for ever
  }

  /** Adds a frame of RGBA pixels, as a canvas gives them. */
  add(rgba: Uint8ClampedArray, delayMs: number) {
    const pixels = new Uint32Array(rgba.slice().buffer);
    const { palette, pick } = quantize(rgba);
    const indexes = new Uint8Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
      indexes[i] = this.before && this.before[i] === pixels[i] ? CLEAR_PIXEL : pick[bucket(rgba, i * 4)];
    }
    this.before = pixels;
    this.out.push(0x21, 0xf9, 4, 0x05); // keep the frame below, and there is a transparent colour
    this.u16(Math.round(delayMs / 10));
    this.out.push(CLEAR_PIXEL, 0, 0x2c, 0, 0, 0, 0);
    this.u16(this.width);
    this.u16(this.height);
    this.out.push(0x87); // a 256-colour palette follows
    for (const byte of palette) this.out.push(byte);
    this.out.push(8);
    const data = lzw(indexes);
    for (let i = 0; i < data.length; i += 255) {
      const block = data.slice(i, i + 255);
      this.out.push(block.length, ...block);
    }
    this.out.push(0);
  }

  finish(): Uint8Array<ArrayBuffer> {
    return Uint8Array.from([...this.out, 0x3b]);
  }

  private u16(n: number) {
    this.out.push(n & 255, n >> 8);
  }
  private ascii(s: string) {
    for (const c of s) this.out.push(c.charCodeAt(0));
  }
}

const CLEAR_PIXEL = 255;

/** Colours are grouped by the top 5 bits of each channel. */
const bucket = (p: Uint8ClampedArray, i: number) => ((p[i] >> 3) << 10) | ((p[i + 1] >> 3) << 5) | (p[i + 2] >> 3);

/** The 255 most used colour groups become the palette, and every other group takes the nearest of them. */
function quantize(rgba: Uint8ClampedArray) {
  const count = new Uint32Array(32768);
  const sum = new Float64Array(32768 * 3);
  for (let i = 0; i < rgba.length; i += 4) {
    const b = bucket(rgba, i);
    count[b]++;
    for (let c = 0; c < 3; c++) sum[b * 3 + c] += rgba[i + c];
  }
  const used = [...count.keys()].filter((b) => count[b]).sort((a, b) => count[b] - count[a]);
  const mean = (b: number) => [0, 1, 2].map((c) => Math.round(sum[b * 3 + c] / count[b]));
  const colours = used.slice(0, CLEAR_PIXEL).map(mean);
  const palette = new Uint8Array(768);
  colours.forEach((rgb, i) => palette.set(rgb, i * 3));
  const pick = new Uint8Array(32768);
  used.forEach((b, i) => {
    if (i < colours.length) { pick[b] = i; return; }
    const rgb = mean(b);
    let best = Infinity;
    colours.forEach((to, n) => {
      const d = (to[0] - rgb[0]) ** 2 + (to[1] - rgb[1]) ** 2 + (to[2] - rgb[2]) ** 2;
      if (d < best) { best = d; pick[b] = n; }
    });
  });
  return { palette, pick };
}

/** GIF's LZW: 8-bit symbols, codes from 9 to 12 bits, a fresh table whenever it fills. */
function lzw(symbols: Uint8Array): number[] {
  const CLEAR = 256;
  const END = 257;
  const table = new Uint16Array(4096 * 256); // [prefix code, symbol] to code; 0 means none
  const out: number[] = [];
  let bits = 0;
  let held = 0;
  let size = 9;
  let next = END + 1;
  const emit = (code: number) => {
    bits |= code << held;
    held += size;
    for (; held >= 8; held -= 8, bits >>>= 8) out.push(bits & 255);
  };
  emit(CLEAR);
  let prefix = symbols[0];
  for (let i = 1; i < symbols.length; i++) {
    const key = (prefix << 8) | symbols[i];
    if (table[key]) { prefix = table[key]; continue; }
    emit(prefix);
    if (next === 4096) {
      emit(CLEAR);
      table.fill(0);
      next = END + 1;
      size = 9;
    } else {
      if (next >= 1 << size) size++;
      table[key] = next++;
    }
    prefix = symbols[i];
  }
  emit(prefix);
  emit(END);
  if (held) out.push(bits & 255);
  return out;
}
