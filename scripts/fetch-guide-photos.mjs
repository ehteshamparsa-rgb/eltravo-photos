// Used by .github/workflows/guide-photos.yml. Each JSON file in
// scripts/seo/photo-requests/ maps a destination slug to photos:
//   { "porto": [{ "file": "ribeira", "commons": "Ribeira from Dom Luis I bridge (1).jpg" }] }
// Every photo is fetched from Wikimedia Commons, cropped to 3:2 from the centre
// and saved as <file>-640.webp, <file>-960.webp and <file>-1200.webp.
import { readdirSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const REQ = "scripts/seo/photo-requests";
const IMG = "scripts/seo/img";
const UA = "eltravo-guide-photos/1.0 (https://www.eltravo.app; official@eltravo.app)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

for (const f of readdirSync(REQ).filter((n) => n.endsWith(".json"))) {
  const req = JSON.parse(readFileSync(join(REQ, f), "utf8"));
  for (const [slug, photos] of Object.entries(req)) {
    mkdirSync(join(IMG, slug), { recursive: true });
    for (const p of photos) {
      if (existsSync(join(IMG, slug, `${p.file}-1200.webp`))) continue;
      const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p.commons)}?width=2000`;
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) { console.error(`FAIL ${slug}/${p.file}: HTTP ${res.status} for ${p.commons}`); failed++; continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      for (const w of [640, 960, 1200]) {
        await sharp(buf).rotate().resize(w, Math.round((w * 2) / 3), { fit: "cover", position: p.position ?? "centre" })
          .webp({ quality: 78 }).toFile(join(IMG, slug, `${p.file}-${w}.webp`));
      }
      console.log(`ok ${slug}/${p.file}`);
      await sleep(1500);
    }
  }
}
if (failed) { console.error(`${failed} photo(s) failed`); process.exit(1); }
