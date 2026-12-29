/** @jest-environment node */
import { gunzipSync } from "node:zlib";
import { offlineReplay } from "../offline-replay";

it("packs every frame into one page that loads nothing, whatever the players are called", async () => {
  const frames = ["<p>start</p>", "<p>&lt;/script&gt;</p>"];
  const page = await offlineReplay({ title: "Chess: </title><script>x</script> vs B&B", css: "p{color:red}", rootClass: "dark", frames, stepMs: 800, width: 720, height: 860 });
  expect(page).toContain("<title>Chess: &#60;/title&#62;&#60;script&#62;x&#60;/script&#62; vs B&#38;B</title>");
  expect(page).toContain("default-src 'none'");
  expect(page).not.toMatch(/https?:|src=/);
  const packed = page.match(/atob\("([^"]+)"\)/)![1];
  expect(JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString())).toEqual({ css: "p{color:red}", rootClass: "dark", frames });
});
