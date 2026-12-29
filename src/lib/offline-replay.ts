/** The replay as one HTML file: the page's own CSS and every frame, with a small player and nothing to fetch. */
export async function offlineReplay({ title, css, rootClass, frames, stepMs, width, height }: { title: string; css: string; rootClass: string; frames: string[]; stepMs: number; width: number; height: number }): Promise<string> {
  // Frames are nearly the same, so they pack to a small part of their size.
  const packed = new Uint8Array(await new Response(new Blob([JSON.stringify({ css, rootClass, frames })]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let binary = "";
  for (let i = 0; i < packed.length; i += 0x8000) binary += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  const text = title.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<title>${text}</title>
<style>
body { margin: 0; background: #0a0a0f; color: #eee; font: 16px ui-monospace, monospace; }
main { width: min(${width}px, 100vw, 100dvh * ${width} / ${height + 90}); min-width: 280px; margin: auto; }
#view { position: relative; overflow: hidden; aspect-ratio: ${width} / ${height}; }
#frame { position: absolute; inset: 0 auto auto 0; border: 0; transform-origin: 0 0; }
nav { display: flex; align-items: center; gap: 8px; padding: 12px; }
nav button { min-width: 44px; min-height: 40px; color: inherit; background: #1a1a24; border: 1px solid #667; border-radius: 6px; font: inherit; cursor: pointer; }
nav input { flex: 1; min-width: 0; height: 40px; }
</style>
</head>
<body>
<main>
<div id="view" role="img" aria-label="The board"><iframe id="frame" title="The board" tabindex="-1" width="${width}" height="${height}"></iframe></div>
<nav aria-label="Replay">
<button id="prev" type="button" aria-label="Previous move">&#9664;</button>
<button id="play" type="button">Pause</button>
<button id="next" type="button" aria-label="Next move">&#9654;</button>
<input id="at" type="range" min="0" max="${frames.length - 1}" value="0" aria-label="Move">
<output id="count" for="at"></output>
</nav>
</main>
<noscript>This replay needs JavaScript.</noscript>
<script>
(async () => {
  const $ = (id) => document.getElementById(id);
  const bytes = Uint8Array.from(atob("${btoa(binary)}"), (c) => c.charCodeAt(0));
  const { css, rootClass, frames } = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  // The board sits in its own frame of a fixed width, so its layout is the same on any screen.
  const inside = $("frame").contentDocument;
  inside.open();
  inside.write("<!doctype html><title>Board</title>");
  inside.close();
  inside.documentElement.className = rootClass;
  inside.head.appendChild(inside.createElement("style")).textContent = css;
  inside.body.style.cssText = "margin:0;overflow:hidden";
  const last = frames.length - 1;
  let n = 0, playing = true;
  const show = (to) => {
    n = Math.max(0, Math.min(last, to));
    inside.body.innerHTML = frames[n];
    $("at").value = n;
    $("count").textContent = n + "/" + last;
    if (n === last) playing = false;
    $("play").textContent = playing ? "Pause" : n === last ? "Replay" : "Play";
  };
  const seek = (to) => { playing = false; show(to); };
  const toggle = () => { playing = !playing; show(playing && n === last ? 0 : n); };
  $("prev").onclick = () => seek(n - 1);
  $("next").onclick = () => seek(n + 1);
  $("play").onclick = toggle;
  $("at").oninput = () => seek(+$("at").value);
  addEventListener("keydown", (e) => {
    if (e.target.id === "at") return;
    if (e.key === "ArrowLeft") seek(n - 1);
    else if (e.key === "ArrowRight") seek(n + 1);
    else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); toggle(); }
  });
  new ResizeObserver(([e]) => { $("frame").style.transform = "scale(" + e.contentRect.width / ${width} + ")"; }).observe($("view"));
  show(0);
  setInterval(() => { if (playing) show(n + 1); }, ${Math.round(stepMs)});
})();
</script>
</body>
</html>
`;
}
