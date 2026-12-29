/** @jest-environment node */
import { seekableWebm } from "../webm";

const el = (id: number[], ...body: (number | number[])[]) => { const b = body.flat(); return [...id, 0x80 | b.length, ...b]; };
const block = (time: number, key: boolean) => el([0xa3], 0x81, time >> 8, time & 255, key ? 0x80 : 0, 1, 2, 3);
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const cluster = (time: number, ...blocks: number[][]) => [0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, ...el([0xe7], time >> 8, time & 255), ...blocks.flat()];
const tracks = el([0x16, 0x54, 0xae, 0x6b], 9, 9);
// What Chromium's recorder writes: a segment and clusters of unknown size, and no Duration.
const recording = Uint8Array.from([
  ...el([0x1a, 0x45, 0xdf, 0xa3], 1), 0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
  ...el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], 0x0f, 0x42, 0x40)), ...tracks,
  ...cluster(0, block(0, true), block(100, false)), ...cluster(2000, block(0, true), block(100, false)),
]);

const find = (file: Uint8Array, bytes: number[], from = 0) => Buffer.from(file).indexOf(Buffer.from(bytes), from);

it("adds the length and an index that points at each keyframe's cluster", () => {
  const out = seekableWebm(recording);
  const view = new DataView(out.buffer);
  const duration = find(out, [0x44, 0x89]);
  expect(view.getFloat64(duration + 10)).toBe(2800); // the last frame at 2,100 ms, plus an average frame
  const segment = find(out, [0x18, 0x53, 0x80, 0x67]) + 12;
  const cues: [number, number][] = [];
  for (let at = find(out, [0xb3, 0x01]); at > 0; at = find(out, [0xb3, 0x01], at + 1)) {
    cues.push([Number(view.getBigUint64(at + 9)), Number(view.getBigUint64(find(out, [0xf1, 0x01], at) + 9))]);
  }
  expect(cues.map(([time]) => time)).toEqual([0, 2000]);
  const clusters = [find(out, [0x1f, 0x43, 0xb6, 0x75])];
  clusters.push(find(out, [0x1f, 0x43, 0xb6, 0x75], clusters[0] + 1));
  expect(cues.map(([, at]) => segment + at)).toEqual(clusters);
  // The tracks and the video itself are as they were.
  expect(find(out, tracks)).toBeGreaterThan(0);
  expect([...out.subarray(clusters[0])]).toEqual([...recording.subarray(find(recording, [0x1f, 0x43, 0xb6, 0x75]))]);
  expect([...seekableWebm(out)]).toEqual([...out]);
});

it("refuses what isn't a recording", () => {
  expect(() => seekableWebm(new Uint8Array([1, 2, 3]))).toThrow();
  expect(() => seekableWebm(new Uint8Array())).toThrow();
});
