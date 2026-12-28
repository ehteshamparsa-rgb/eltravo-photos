// Temporary: searches Wikimedia Commons for candidate photos for each stop in queries.json,
// keeps freely licensed images at least 1500 px wide, writes their metadata to out/<slug>.json
// and a labelled contact sheet out/<slug>.jpg (one row per stop, four candidates per row).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const UA = "eltravo-guide-photos/1.0 (https://www.eltravo.app; official@eltravo.app)";
const API = "https://commons.wikimedia.org/w/api.php";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = JSON.parse(readFileSync("scripts/seo/photo-cand/queries.json", "utf8"));
mkdirSync("scripts/seo/photo-cand/out", { recursive: true });
const OK = /^(CC BY(-SA)? [0-9.]+|CC0|Public domain|PD.*)$/i;
const esc = (s) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));

for (const [slug, stops] of Object.entries(q)) {
  const meta = {};
  const rows = [];
  for (const [stop, query] of Object.entries(stops)) {
    const gen = query.startsWith("Category:")
      ? `generator=categorymembers&gcmtype=file&gcmlimit=60&gcmtitle=${encodeURIComponent(query)}`
      : `generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent(query + " filetype:bitmap")}`;
    const url = `${API}?action=query&format=json&${gen}` +
      `&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=360&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl|ImageDescription`;
    let pages = [];
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
        const txt = await r.text();
        let j = {};
        try { j = JSON.parse(txt); } catch { console.error("bad json", slug, stop, r.status, txt.slice(0, 120)); }
        if (j.error || !r.ok) { console.error("api error", slug, stop, r.status, JSON.stringify(j.error ?? {}).slice(0, 160)); await sleep(20000); continue; }
        pages = Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        break;
      } catch (e) { console.error("search failed", slug, stop, e.message); await sleep(5000 * (attempt + 1)); }
    }
    const cands = [];
    for (const p of pages) {
      const ii = p.imageinfo?.[0]; if (!ii) continue;
      const em = ii.extmetadata ?? {};
      const lic = em.LicenseShortName?.value ?? "";
      if (!OK.test(lic.trim()) || ii.width < 1300 || ii.width < ii.height) continue;
      cands.push({ title: p.title.replace(/^File:/, ""), width: ii.width, height: ii.height, license: lic, licenseUrl: em.LicenseUrl?.value ?? "",
        artist: (em.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim().slice(0, 120), desc: (em.ImageDescription?.value ?? "").replace(/<[^>]+>/g, "").trim().slice(0, 200),
        page: ii.descriptionurl, thumb: ii.thumburl });
      if (cands.length === 4) break;
    }
    meta[stop] = cands;
    const tiles = [];
    for (let i = 0; i < cands.length; i++) {
      try {
        const r = await fetch(cands[i].thumb, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
        const buf = Buffer.from(await r.arrayBuffer());
        tiles.push({ input: await sharp(buf).resize(360, 240, { fit: "cover" }).jpeg().toBuffer(), left: 260 + i * 370, top: 0 });
      } catch (e) { console.error("thumb failed", cands[i].title); }
      await sleep(300);
    }
    const label = Buffer.from(`<svg width="250" height="240"><text x="5" y="30" font-size="20" font-family="sans-serif" fill="#000">${esc(stop.slice(0, 22))}</text><text x="5" y="58" font-size="20" font-family="sans-serif" fill="#000">${esc(stop.slice(22, 44))}</text>` +
      cands.map((_, i) => `<text x="${5}" y="${100 + i * 30}" font-size="18" font-family="sans-serif" fill="#a00">#${i}</text>`).join("") + `</svg>`);
    const nums = cands.map((_, i) => ({ input: Buffer.from(`<svg width="60" height="40"><rect width="60" height="40" fill="#fff"/><text x="8" y="30" font-size="28" font-family="sans-serif" fill="#c00">${i}</text></svg>`), left: 260 + i * 370, top: 0 }));
    rows.push(await sharp({ create: { width: 260 + 4 * 370, height: 250, channels: 3, background: "#ffffff" } })
      .composite([{ input: label, left: 0, top: 0 }, ...tiles, ...nums]).jpeg().toBuffer());
    console.log(slug, stop, cands.length);
    await sleep(800);
  }
  writeFileSync(`scripts/seo/photo-cand/out/${slug}.json`, JSON.stringify(meta, null, 1));
  const sheet = sharp({ create: { width: 260 + 4 * 370, height: 250 * rows.length, channels: 3, background: "#ffffff" } })
    .composite(rows.map((b, i) => ({ input: b, left: 0, top: i * 250 })));
  await sheet.jpeg({ quality: 70 }).toFile(`scripts/seo/photo-cand/out/${slug}.jpg`);
}
