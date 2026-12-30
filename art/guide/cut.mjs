// Puts the film together: node cut.mjs. Shots, layers, voice and music.
// Writes public/guide/oracle-2-en.mp4 (GUIDE_LANG=fr: -fr), the small one for phones, the poster and the subtitles.
import { execFileSync, spawnSync } from "node:child_process"; import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { AT, END, FILMED, HERE, LANG, SHOTS, VOICE, WORK, shot, subtitles } from "./timeline.mjs"; import { FPS, H, W } from "./rig.mjs"; import { LAYERS } from "./layers.mjs";
const FF = `${WORK}/tools/ffmpeg.exe`, PUBLIC = `${HERE}/../../public`, OUT = `${PUBLIC}/guide`, NAME = `oracle-2-${LANG}`, MASTER = `${FILMED}/master.mp4`; const SOUND = process.argv.includes("--sound"); mkdirSync(OUT, { recursive: true }); // --sound: new sound for the finished pictures
const run = (a) => { try { execFileSync(FF, ["-y", "-loglevel", "error", ...a.map(String)], { stdio: "inherit" }); } catch { process.exit(1); } };
const length = (file) => { let s = ""; try { execFileSync(FF, ["-hide_banner", "-i", file], { stdio: "pipe" }); } catch (e) { s = String(e.stderr); } const [, h, m, x] = s.match(/Duration: (\d+):(\d+):([\d.]+)/); return h * 3600 + m * 60 + Number(x); };
const fr = (x) => Math.round(x * FPS) / FPS, input = [], f = []; let count = 0; const add = (...a) => { input.push(...a); return count++; };

if (!SOUND) {
// ── Pictures: every shot lies at its place on one long strip; soft ones fade in over the one before ──
f.push(`color=0x05040f:s=${W}x${H}:r=${FPS}:d=${END},format=yuv420p[b0]`);
SHOTS.forEach(({ name, at, soft = 0, secs }, i) => {
  const file = name.startsWith("t:") ? `${WORK}/trailer/${name.slice(2)}.mp4` : `${FILMED}/shots/${name}.mp4`; if (!existsSync(file)) throw Error(`not filmed yet: ${name}`);
  const s = fr(at), slow = Math.max(1, (secs + 0.05) / (length(file) - 0.05)), n = add("-i", file);
  if (slow > 1.02) console.log(`${name}: ${slow.toFixed(2)} times slower`);
  const glow = name === "setup" ? `,eq=contrast=1.1:brightness=-0.05:saturation=1.08,format=gbrp,split[u][v];[v]curves=all='0/0 0.62/0 1/0.75',gblur=sigma=${W / 90}[v2];[u][v2]blend=all_mode=screen` : "";
  f.push(`[${n}:v]setpts=${slow.toFixed(4)}*(PTS-STARTPTS),fps=${FPS},scale=${W}:${H}:flags=lanczos,trim=0:${secs.toFixed(3)}${glow},format=yuva420p${soft ? `,fade=t=in:st=0:d=${soft}:alpha=1` : ""},setpts=PTS+${s}/TB[s${i}]`);
  f.push(`[b${i}][s${i}]overlay=eof_action=pass:enable='between(t,${s - 0.001},${at + secs + 0.02})'[b${i + 1}]`);
});
f.push(`[b${SHOTS.length}]fade=t=in:st=0:d=1.2,vignette=angle=PI/15[l0]`); let k = 0;
for (const [name, L] of Object.entries(LAYERS)) {
  const n = add("-i", `${FILMED}/layers/${name}.mov`), s = fr(L.from);
  f.push(`[${n}:v]fps=${FPS},scale=${W}:${H},format=yuva444p,setpts=PTS-STARTPTS+${s}/TB[t${k}]`, `[l${k}][t${k}]overlay=eof_action=pass:enable='between(t,${s - 0.001},${L.to + 0.001})'[l${k + 1}]`); k++;
}
f.push(`[l${k}]fade=t=out:st=${END - 1}:d=0.9,format=yuv420p[v]`);
writeFileSync(`${FILMED}/cut.txt`, f.join(";\n"));
run([...input, "-filter_complex_script", `${FILMED}/cut.txt`, "-map", "[v]", "-t", END, "-c:v", "libx264", "-preset", "veryfast", "-crf", 12, "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", MASTER]);
const web = (file, size, crf, rate) => ["-i", MASTER, "-an", "-vf", `scale=-2:${size}:flags=lanczos`, "-c:v", "libx264", "-preset", "slow", "-crf", crf, "-maxrate", rate, "-bufsize", `${parseFloat(rate) * 2}M`, "-g", FPS * 2, "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file];
run(web(`${OUT}/${NAME}.mp4`, H, H > 800 ? 26 : 27, H > 800 ? "5M" : "3M")); run(web(`${OUT}/${NAME}-small.mp4`, 480, 28, "1.2M"));
run(["-ss", 4.7, "-i", MASTER, "-frames:v", 1, "-c:v", "libwebp", "-quality", 82, `${OUT}/${NAME}.webp`]);
input.length = 0; f.length = 0; count = 0;
}

// ── Voice ──
const voices = Object.entries(AT).map(([id, { from }]) => { const n = add("-i", `${WORK}/voice-out/${VOICE}/${id}.wav`); f.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(from * 1000)}:all=1[n${id}]`); return `[n${id}]`; });
f.push(`${voices.join("")}amix=inputs=${voices.length}:normalize=0:duration=longest,highpass=f=70,equalizer=f=160:t=q:w=1:g=2,equalizer=f=3200:t=q:w=1.2:g=1.5,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=160,aecho=1:0.9:38|61:0.07|0.05,volume=1.75,apad=whole_dur=${END},atrim=0:${END}[voice]`);

// ── Music: the menu's own song, played twice with its bars in step, so that its last note ends the film ──
const BAR = 2.0612, SONG = 84.79, again = 39 * BAR, skip = again + SONG - END, song = `${PUBLIC}/dionysos-after-dark.mp3`, m1 = add("-i", song), m2 = add("-i", song), mute = shot("watch").at;
f.push(`[${m1}:a]aresample=48000,atrim=0:${SONG},afade=t=out:st=${again}:d=${SONG - again}[ma]`, `[${m2}:a]aresample=48000,afade=t=in:st=0:d=${SONG - again - 0.4},adelay=${Math.round(again * 1000)}:all=1[mb]`);
// The song goes down slowly before the voice comes, stays there while it speaks, and comes back slowly between
// the chapters. No compressor: nothing may jump (the user's wish). Silent, with soft edges, while "you only see the video".
const LOUD = 0.34, LOW = 0.17, DOWN = 1.4, UP = 1.6, talk = Object.values(AT).reduce((all, { from: a, to: b }) => { const last = all.at(-1); if (last && a - last[1] < 1.6) last[1] = b; else all.push([a, b]); return all; }, []);
const smooth = (x) => `(st(0,clip(${x},0,1))*ld(0)*(3-2*ld(0)))`, hill = (a, b, down, up) => `${smooth(`(t-${(a - down).toFixed(2)})/${down}`)}*(1-${smooth(`(t-${b.toFixed(2)})/${up}`)})`;
const speaking = talk.map(([a, b]) => hill(a, b + 0.1, DOWN, UP)).join("+"), still = hill(mute + 0.35, mute + shot("watch").secs - 0.7, 0.6, 0.8);
f.push(`[ma][mb]amix=inputs=2:normalize=0:duration=longest,atrim=${skip}:${skip + END},asetpts=PTS-STARTPTS,asetnsamples=256,volume='(${LOUD}-${(LOUD - LOW).toFixed(3)}*min(1,${speaking}))*(1-${still})':eval=frame,afade=t=in:d=2.5[music]`);
// Nothing else is heard: only the voice and the song (the user's wish, 30 December 2026).
f.push(`[voice][music]amix=inputs=2:normalize=0:duration=longest,atrim=0:${END},afade=t=out:st=${END - 0.9}:d=0.9[a]`);

writeFileSync(`${FILMED}/cut.txt`, f.join(";\n"));
run([...input, "-filter_complex_script", `${FILMED}/cut.txt`, "-map", "[a]", "-t", END, "-ar", 48000, "-c:a", "pcm_f32le", `${FILMED}/sound.wav`]);
// One gain for the whole film, so that its own dynamics stay.
const loudness = Number(String(spawnSync(FF, ["-hide_banner", "-i", `${FILMED}/sound.wav`, "-af", "ebur128=framelog=quiet", "-f", "null", "-"]).stderr).match(/I:\s+(-?[\d.]+) LUFS/)[1]);
for (const [file, rate] of [[MASTER, "256k"], [`${OUT}/${NAME}.mp4`, "160k"], [`${OUT}/${NAME}-small.mp4`, "112k"]]) { run(["-i", file, "-i", `${FILMED}/sound.wav`, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `volume=${-16 - loudness}dB,alimiter=limit=0.8:level=0:attack=5:release=80`, "-c:a", "aac", "-b:a", rate, "-movflags", "+faststart", `${FILMED}/new.mp4`]); copyFileSync(`${FILMED}/new.mp4`, file); }
for (const l of ["en", "fr"]) writeFileSync(`${OUT}/${NAME}.${l}.vtt`, subtitles(l));
for (const x of [".mp4", "-small.mp4", ".webp", ".en.vtt", ".fr.vtt"]) console.log(NAME + x, (statSync(`${OUT}/${NAME}${x}`).size / 1e6).toFixed(2), "MB");
