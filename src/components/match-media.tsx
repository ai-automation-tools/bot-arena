'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ReplayBoard } from '@/components/match-replay';
import { Button } from '@/components/ui/button';
import { GifWriter } from '@/lib/gif';
import { offlineReplay } from '@/lib/offline-replay';
import { seekableWebm } from '@/lib/webm';
import { GAME_NAMES, replayPositions, resultText, type ReplayMatch } from '@/lib/replay';

const W = 720;
const H = 860;
const END_MS = 3000;
const GIF_SCALE = 2 / 3;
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

type Kind = 'video' | 'gif' | 'png' | 'html';

/**
 * Makes files of the replay in this browser, with nothing to install and nothing uploaded: a video (recorded in
 * real time), an animated GIF, a picture of the final board and a web page that plays offline.
 */
export function MatchMedia({ match }: { match: ReplayMatch }) {
  const positions = useMemo(() => replayPositions(match), [match]);
  const [first, second] = Object.keys(match.players);
  const ring = Object.keys(match.players).length > 2;
  const total = match.moves.length;
  const [ply, setPly] = useState<number | null>(null);
  const [kind, setKind] = useState<Kind>('video');
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => { cancelled.current = true; };
  }, []);

  const make = async (what: Kind) => {
    cancelled.current = false;
    setError(null);
    setKind(what);
    const show = (n: number) => { flushSync(() => setPly(n)); return frame.current!; };
    try {
      const css = await pageCss();
      const blob = await { video, gif, png, html }[what](show, css);
      if (!blob || cancelled.current) return;
      const url = URL.createObjectURL(blob);
      const ext = what === 'video' ? (blob.type.includes('mp4') ? 'mp4' : 'webm') : what;
      Object.assign(document.createElement('a'), { href: url, download: `${match.game}-${match.id}.${ext}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(`Couldn't make the file: ${(e as Error).message}`);
    } finally {
      setPly(null);
    }
  };

  type Show = (n: number) => HTMLElement;
  const canvasOf = (width: number, height: number) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
  };

  async function video(show: Show, css: string): Promise<Blob | null> {
    const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t));
    if (!type) throw new Error("this browser can't record video");
    const { canvas, ctx } = canvasOf(W, H);
    let img = await snapshot(show(0), css);
    const draw = () => ctx.drawImage(img, 0, 0);
    draw();
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: type, videoBitsPerSecond: 2_500_000, videoKeyFrameIntervalDuration: 2000 } as MediaRecorderOptions);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((done, fail) => { recorder.onstop = done; recorder.onerror = () => fail(new Error('the recorder failed')); });
    recorder.start();
    const ticker = setInterval(draw, 100); // the stream only gets a frame when the canvas is drawn on
    try {
      const step = stepMs(total);
      let due = performance.now() + step;
      for (let n = 1; n <= total && !cancelled.current; n++) {
        await sleep(due - performance.now());
        img = await snapshot(show(n), css);
        due += step;
      }
      if (!cancelled.current) await sleep(END_MS);
      recorder.stop();
      await stopped;
      const file = new Blob(chunks, { type });
      if (cancelled.current || !type.includes('webm')) return file;
      try {
        return new Blob([seekableWebm(new Uint8Array(await file.arrayBuffer()))], { type });
      } catch {
        return file; // laid out some other way: it still plays from the start
      }
    } finally {
      clearInterval(ticker);
      if (recorder.state !== 'inactive') recorder.stop();
    }
  }

  async function gif(show: Show, css: string): Promise<Blob | null> {
    const [w, h] = [W * GIF_SCALE, H * GIF_SCALE];
    const { ctx } = canvasOf(w, h);
    const out = new GifWriter(w, h);
    for (let n = 0; n <= total; n++) {
      if (cancelled.current) return null;
      ctx.drawImage(await snapshot(show(n), css), 0, 0, w, h);
      out.add(ctx.getImageData(0, 0, w, h).data, n === total ? END_MS : stepMs(total));
      await sleep(0); // lets the progress bar and Cancel work
    }
    return new Blob([out.finish()], { type: 'image/gif' });
  }

  async function png(show: Show, css: string): Promise<Blob | null> {
    const { canvas, ctx } = canvasOf(W * 2, H * 2);
    ctx.drawImage(await snapshot(show(total), css), 0, 0, W * 2, H * 2);
    return new Promise((done) => canvas.toBlob(done, 'image/png'));
  }

  async function html(show: Show, css: string): Promise<Blob | null> {
    const frames: string[] = [];
    for (let n = 0; n <= total; n++) {
      if (cancelled.current) return null;
      frames.push(show(n).outerHTML);
      if (n % 10 === 0) await sleep(0);
    }
    const names = Object.values(match.players).map((p) => p.name).join(' vs ');
    return new Blob([await offlineReplay({ title: `${GAME_NAMES[match.game]}: ${names}`, css, rootClass: document.documentElement.className, frames, stepMs: stepMs(total), width: W, height: H })], { type: 'text/html' });
  }

  const last = ply ? match.moves[ply - 1] : undefined;
  return (
    <div className="flex flex-wrap items-center gap-3 font-mono text-sm">
      {ply === null ? (
        <>
          <Button type="button" variant="outline" onClick={() => make('video')}>Record video (about {Math.ceil((total * stepMs(total) + END_MS) / 1000)} s)</Button>
          <Button type="button" variant="outline" onClick={() => make('gif')}>Animated GIF</Button>
          <Button type="button" variant="outline" onClick={() => make('png')}>Final board (PNG)</Button>
          <Button type="button" variant="outline" onClick={() => make('html')}>Offline replay (HTML)</Button>
        </>
      ) : (
        <>
          <Button type="button" variant="outline" onClick={() => { cancelled.current = true; }}>Cancel</Button>
          <label className="flex items-center gap-2">{kind === 'video' ? 'Recording, keep this tab open' : 'Making the file'} <progress max={total} value={ply} /></label>
        </>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {ply !== null && (
        <div aria-hidden="true" inert className="fixed top-0 -left-[9999px]">
          <div ref={frame} className={`${document.body.className} flex flex-col gap-4 bg-background p-6 font-code text-foreground`} style={{ width: W, height: H, minHeight: 0 }}>
            <div className="flex justify-between text-lg"><span className="text-primary">{GAME_NAMES[match.game]}</span><span className="text-muted-foreground">Bot Arena</span></div>
            <div className="truncate text-lg">{ring ? Object.entries(match.players).map(([s, p]) => <span key={s} className="mr-3 inline-block"><span className="text-muted-foreground">{s.toUpperCase()}</span> {p.name}</span>) : <><span className="text-muted-foreground">{second.toUpperCase()}</span> {match.players[second].name}</>}</div>
            <div className="flex min-h-0 flex-1 items-center justify-center"><div className="w-[600px]">{/* A new board for every frame: the chess board draws a changed position late, so its frames ran a move behind. */}<ReplayBoard key={ply} match={match} positions={positions} ply={ply} still /></div></div>
            {!ring && <div className="truncate text-lg"><span className="text-muted-foreground">{first.toUpperCase()}</span> {match.players[first].name}</div>}
            <div className="truncate text-xl text-accent">{ply >= total ? resultText(match) : last ? `${ply}. ${ring && !/ out$/.test(last.san) ? `${JSON.parse(positions[ply - 1]).toMove} ` : ''}${last.san}` : 'Start'}</div>
          </div>
        </div>
      )}
    </div>
  );
}
