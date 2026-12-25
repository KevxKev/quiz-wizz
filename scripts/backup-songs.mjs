// Copies the whole song collection of the LIVE game to this computer. It only reads, through the
// Supabase tool that is signed in here.
//   npm run backup:songs              the live collection
//   npm run backup:songs -- --local   the same with the local database, to try it out
// Writes a new dated folder outside this project ("Olympus Night backups" in the user folder):
//   songs.json          every field of every song; the real backup
//   songs.csv           the same to read, for Excel
//   restore-songs.sql   puts missing songs back; see docs/SONG-BACKUP.md first
// Since every account has its own library, this holds everybody's songs: keep it private.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BACKUPS, digest, LIVE_PROJECT, privateFolder, readSongs, stop } from "./song-database.mjs";

const LOCAL = process.argv.includes("--local"), at = process.argv.indexOf("--to");
const root = privateFolder(at > 0 ? process.argv[at + 1] : BACKUPS), host = LOCAL ? "127.0.0.1" : `${LIVE_PROJECT}.supabase.co`;
console.log(`\nSong backup from ${LOCAL ? "the LOCAL test database" : "the LIVE game"} (${host}). It only reads.\n`);
const rows = readSongs(LOCAL), total = rows.length;

// ── Writing ─────────────────────────────────────────────────────────────────
const now = new Date(), two = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}h${two(now.getMinutes())}m${two(now.getSeconds())}`;
const folder = join(root, `${LOCAL ? "TEST " : ""}${stamp}`);
mkdirSync(folder, { recursive: true });
const columns = Object.keys(rows[0]);
const write = (name, text) => writeFileSync(join(folder, name), text, { encoding: "utf8", flag: "wx" });
write("songs.json", JSON.stringify({ kind: "olympus-night-songs", version: 1, source: host, takenAt: now.toISOString(), table: "public.quiz_entries", count: total, columns, sha256: digest(rows), songs: rows }, null, 1));

// For Excel: the answers in columns of their own. A text that begins like a formula gets a ' in front.
const cell = (value) => { const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value); return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
const plain = columns.filter((c) => c !== "answer_options");
const letters = ["A", "B", "C", "D"], options = (row) => letters.map((_, i) => (Array.isArray(row.answer_options) ? row.answer_options[i] ?? "" : ""));
const sheet = [[...plain, ...letters.map((l) => `answer_${l}`), "correct_answer_text", "youtube_link"], ...rows.map((row) => {
  const answers = options(row), letter = letters.indexOf(String(row.correct_answer).trim().toUpperCase());
  return [...plain.map((c) => row[c]), ...answers, letter >= 0 ? answers[letter] : row.correct_answer, `https://youtu.be/${row.youtube_video_id}?t=${row.clip_start_seconds ?? 0}`];
})];
write("songs.csv", `\uFEFF${sheet.map((line) => line.map(cell).join(",")).join("\r\n")}\r\n`);

// Which recording a song is, the database works out again by itself.
const restored = columns.filter((c) => !["song_id", "answer_key"].includes(c)), owned = columns.includes("owner_id");
const tag = `$songs_${randomBytes(6).toString("hex")}$`, list = restored.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ");
write("restore-songs.sql", `-- Olympus Night: ${total} songs, saved on ${now.toISOString()} from ${host}.
-- Puts back every song that is MISSING. Songs that exist, also changed ones, stay as they are.
-- To bring changed songs back to this state as well, replace the line "on conflict (id) do nothing"
-- with the commented line under it. Running it twice does no harm.
begin;
insert into public.quiz_entries (${list})
select ${list} from jsonb_populate_recordset(null::public.quiz_entries, ${tag}
${JSON.stringify(rows)}
${tag}::jsonb)${owned ? `
-- Somebody who deleted their account took their songs with them; those do not come back.
where owner_id is null or owner_id in (select id from auth.users)` : ""}
on conflict (id) do nothing
-- on conflict (id) do update set ${restored.filter((c) => c !== "id").map((c) => `"${c}" = excluded."${c}"`).join(", ")}
;
commit;
select count(*) as songs_now from public.quiz_entries;
`);

// ── Is it really all there? ─────────────────────────────────────────────────
const saved = JSON.parse(readFileSync(join(folder, "songs.json"), "utf8"));
if (saved.songs.length !== total || digest(saved.songs) !== saved.sha256 || saved.sha256 !== digest(rows)) stop(`the file in ${folder} is not complete. Do not rely on it.`);
const without = (c) => rows.filter((r) => r[c] === null || r[c] === "").length;
console.log(`
BACKUP COMPLETE
  Songs in the database:  ${total}
  Songs in the backup:    ${saved.songs.length}  (read back from the file and compared)
  Active songs:           ${rows.filter((r) => r.is_active).length}
  Without title/artist:   ${without("title")} / ${without("artist")}
  Fields of every song:   ${columns.join(", ")}
  Folder:                 ${folder}

It contains the answers: keep it private. Copy the folder to a second place, for example a USB stick.`);
