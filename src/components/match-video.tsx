'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ReplayBoard } from '@/components/match-replay';
import { Button } from '@/components/ui/button';
import { GAME_NAMES, replayPositions, resultText, type ReplayMatch } from '@/lib/replay';

const W = 720;
const H = 860;
const END_MS = 3000;
/** 800 ms a move, faster in long games so the moves take about a minute, but never under 250 ms. */
export const stepMs = (plies: number) => Math.min(800, Math.max(250, 60_000 / Math.max(plies, 1)));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The page's CSS with its fonts inlined: an SVG image can't load anything from outside itself. */
async function pageCss(): Promise<string> {
  let css = '';
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSFontFaceRule)) { css += rule.cssText; continue; }
      const url = rule.cssText.match(/url\("?([^")]+)"?\)/)?.[1];
      if (!url) { css += rule.cssText; continue; }
      const font = await (await fetch(new URL(url, sheet.href ?? location.href))).blob();
      const data = await new Promise<string>((done, fail) => {
        const r = new FileReader();
        r.onload = () => done(r.result as string);
        r.onerror = () => fail(r.error);
        r.readAsDataURL(font);
      });
      css += rule.cssText.replace(url, data);
    }
  }
  return css;
}

/** Draws an element of the page as an image, through an SVG that holds a copy of it. */
async function snapshot(el: HTMLElement, css: string): Promise<HTMLImageElement> {
  const body = new XMLSerializer().serializeToString(el);
  const style = new XMLSerializer().serializeToString(Object.assign(document.createElement('style'), { textContent: css }));
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" class="${document.documentElement.className}" width="${W}" height="${H}"><foreignObject width="${W}" height="${H}">${style}${body}</foreignObject></svg>`,
  )}`;
  await img.decode();
  return img;
}

/**
 * Records the replay to a video file in this browser, with nothing to install and nothing uploaded.
 * It records in real time. ponytail: MediaRecorder's WebM has no duration in its header, so some players
 * can't seek in it; writing the file with WebCodecs and a muxer would fix that.
 */
export function MatchVideo({ match }: { match: ReplayMatch }) {
  const positions = useMemo(() => replayPositions(match), [match]);
  const [first, second] = Object.keys(match.players);
  const ring = Object.keys(match.players).length > 2;
  const total = match.moves.length;
  const [ply, setPly] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => { cancelled.current = true; };
  }, []);

  const record = async () => {
    cancelled.current = false;
    setError(null);
    let ticker: ReturnType<typeof setInterval> | undefined;
    let recorder: MediaRecorder | undefined;
    try {
      const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t));
      if (!type) throw new Error("this browser can't record video");
      const css = await pageCss();
      const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
      const ctx = canvas.getContext('2d')!;
      const shoot = async (n: number) => {
        flushSync(() => setPly(n));
        return snapshot(frame.current!, css);
      };
      let img = await shoot(0);
      const draw = () => ctx.drawImage(img, 0, 0);
      draw();
      const stream = canvas.captureStream(10);
      const chunks: Blob[] = [];
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_500_000 });
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((done, fail) => { recorder!.onstop = done; recorder!.onerror = () => fail(new Error('the recorder failed')); });
      recorder.start();
      ticker = setInterval(draw, 100); // the stream only gets a frame when the canvas is drawn on
      const step = stepMs(total);
      let due = performance.now() + step;
      for (let n = 1; n <= total && !cancelled.current; n++) {
        await sleep(due - performance.now());
        img = await shoot(n);
        due += step;
      }
      if (!cancelled.current) await sleep(END_MS);
      recorder.stop();
      await stopped;
      if (cancelled.current) return;
      const url = URL.createObjectURL(new Blob(chunks, { type }));
      Object.assign(document.createElement('a'), { href: url, download: `${match.game}-${match.id}.${type.includes('mp4') ? 'mp4' : 'webm'}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(`Couldn't record the video: ${(e as Error).message}`);
    } finally {
      clearInterval(ticker);
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      setPly(null);
    }
  };

  const last = ply ? match.moves[ply - 1] : undefined;
  return (
    <div className="flex flex-wrap items-center gap-3 font-mono text-sm">
      {ply === null ? (
        <Button type="button" variant="outline" onClick={record}>Record video (about {Math.ceil((total * stepMs(total) + END_MS) / 1000)} s)</Button>
      ) : (
        <>
          <Button type="button" variant="outline" onClick={() => { cancelled.current = true; }}>Cancel</Button>
          <label className="flex items-center gap-2">Recording, keep this tab open <progress max={total} value={ply} /></label>
        </>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {ply !== null && (
        <div aria-hidden="true" inert className="fixed top-0 -left-[9999px]">
          <div ref={frame} className={`${document.body.className} flex flex-col gap-4 bg-background p-6 font-code text-foreground`} style={{ width: W, height: H, minHeight: 0 }}>
            <div className="flex justify-between text-lg"><span className="text-primary">{GAME_NAMES[match.game]}</span><span className="text-muted-foreground">Bot Arena</span></div>
            <div className="truncate text-lg">{ring ? Object.entries(match.players).map(([s, p]) => <span key={s} className="mr-3 inline-block"><span className="text-muted-foreground">{s.toUpperCase()}</span> {p.name}</span>) : <><span className="text-muted-foreground">{second.toUpperCase()}</span> {match.players[second].name}</>}</div>
            <div className="flex min-h-0 flex-1 items-center justify-center"><div className="w-[600px]"><ReplayBoard match={match} positions={positions} ply={ply} still /></div></div>
            {!ring && <div className="truncate text-lg"><span className="text-muted-foreground">{first.toUpperCase()}</span> {match.players[first].name}</div>}
            <div className="truncate text-xl text-accent">{ply >= total ? resultText(match) : last ? `${ply}. ${ring && !/ out$/.test(last.san) ? `${JSON.parse(positions[ply - 1]).toMove} ` : ''}${last.san}` : 'Start'}</div>
          </div>
        </div>
      )}
    </div>
  );
}
