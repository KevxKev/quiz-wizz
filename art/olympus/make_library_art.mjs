// Compresses the photographs of build_library.py into public/olympus/library/.
// Run from the repo root: node art/olympus/make_library_art.mjs <folder with the PNG files>
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const OUT = "public/olympus/library";
mkdirSync(OUT, { recursive: true });
for (const [name, width, quality] of [["library", 2048, 84], ["desk", 2048, 84], ["library-tall", 828, 82], ["desk-tall", 828, 82]]) {
  const { size } = await sharp(`${process.argv[2]}/${name}.png`).resize({ width }).webp({ quality, effort: 6 }).toFile(`${OUT}/${name}.webp`);
  console.log(name, `${Math.round(size / 1024)} KB`);
}
