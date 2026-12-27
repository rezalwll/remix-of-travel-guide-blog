// Build each size from the original once, outside the request path.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const output = "public/photos";
const manifest = "src/media/photos.generated.json";
const widths = [240, 400, 640, 800, 1200, 1600];
const formats = {
  avif: { quality: 42, effort: 2 },
  webp: { quality: 68, effort: 4 },
};
const recipe = JSON.stringify([widths, formats, sharp.versions, "preview-v2"]);
const previous = existsSync(manifest) ? JSON.parse(await readFile(manifest, "utf8")) : {};
const photos = {};
await mkdir(output, { recursive: true });

async function build(src) {
  const input = await readFile(`public${src}`);
  const id = createHash("sha256").update(recipe).update(input).digest("hex").slice(0, 16);
  const file = (width, format) => `${output}/${id}-${width}.${format}`;
  const cached = previous[src];
  if (cached?.id === id && cached.widths.every(w => Object.keys(formats).every(f => existsSync(file(w, f))))) {
    photos[src] = cached;
    return;
  }

  const source = sharp(input);
  const { width, hasAlpha } = await source.metadata();
  const max = Math.min(width, widths.at(-1));
  const sizes = [...widths.filter(w => w < max * 0.9), max];
  for (const w of sizes) {
    for (const [format, options] of Object.entries(formats)) {
      await source.clone().resize(w).toFormat(format, options).toFile(file(w, format));
    }
  }
  const preview = hasAlpha ? "" : (await source.clone().resize(32)
    .webp({ quality: 32 }).toBuffer()).toString("base64");
  photos[src] = { id, widths: sizes, preview };
}

const sources = (await readdir("public", { recursive: true }))
  .map(name => "/" + name.replaceAll("\\", "/"))
  .filter(src => src.endsWith(".webp") && !src.startsWith("/photos/") && src !== "/kiashi-logo.webp")
  .sort();
// Bound native encoder memory on the small production VPS.
sharp.concurrency(1);
for (let i = 0; i < sources.length; i += 2) {
  await Promise.all(sources.slice(i, i + 2).map(build));
}
const json = JSON.stringify(Object.fromEntries(sources.map(src => [src, photos[src]])));
if (json !== JSON.stringify(previous)) await writeFile(manifest, json);
console.log(`Prepared responsive AVIF and WebP files for ${sources.length} images.`);
