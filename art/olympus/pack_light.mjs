// Packs the baked light textures (art/olympus/light/*.webp, the originals) into the format graphics
// cards read directly: public/olympus/light/*.ktx2 (KTX2, Basis ETC1S, with mipmaps). Run it after
// a build_*.py that bakes light:
//   node art/olympus/pack_light.mjs [name…]
// Needs `toktx` from Khronos KTX-Software 4.4 (github.com/KhronosGroup/KTX-Software/releases), on the
// PATH or in the variable TOKTX. About two minutes for all of them.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const FROM = "art/olympus/light", TO = "public/olympus/light", wanted = process.argv.slice(2);
const work = mkdtempSync(join(tmpdir(), "light-"));
for (const file of readdirSync(FROM)) {
  const name = file.replace(/\.webp$/, "");
  if (name === file || (wanted.length && !wanted.includes(name))) continue;
  const png = join(work, `${name}.png`), out = join(TO, `${name}.ktx2`);
  await sharp(join(FROM, file)).removeAlpha().png({ compressionLevel: 2 }).toFile(png);
  execFileSync(process.env.TOKTX ?? "toktx", ["--t2", "--encode", "etc1s", "--clevel", "2", "--qlevel", "255", "--genmipmap", "--assign_oetf", "srgb", out, png], { stdio: "inherit" });
  console.log(name, Math.round(statSync(out).size / 1024), "KB");
}
rmSync(work, { recursive: true });
