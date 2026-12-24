// Copies the whole song collection of the LIVE game to this computer. It only reads: the one thing it
// sends besides requests to read is the sign-in, which Supabase notes in its own sign-in log.
//   npm run backup:songs              the live collection; asks for the host's username and password
//   npm run backup:songs -- --local   the same with the local database, to try it out
// Writes a new dated folder outside this project ("Olympus Night backups" in the user folder):
//   songs.json          every field of every song; the real backup
//   songs.csv           the same to read, for Excel
//   restore-songs.sql   puts missing songs back; see docs/SONG-BACKUP.md first
// The password is used once, for the sign-in, and is neither shown nor stored.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const LOCAL = process.argv.includes("--local"), PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(PROJECT, LOCAL ? ".env.local" : ".env.live-backup.local");
const stop = (message) => { console.error(`\nStopped: ${message}\nNothing was changed anywhere.`); process.exit(1); };
if (!existsSync(envFile)) stop(`${envFile} is missing. It holds the address of the database.`);
const env = Object.fromEntries(readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, host = new URL(API).hostname;
if (LOCAL !== ["127.0.0.1", "localhost"].includes(host)) stop(`the database address (${host}) does not belong to this kind of backup.`);
if (!LOCAL && !(API.startsWith("https://") && host.endsWith(".supabase.co"))) stop(`${host} is not a Supabase address.`);

const at = process.argv.indexOf("--to"), root = resolve(at > 0 ? process.argv[at + 1] : join(homedir(), "Olympus Night backups"));
for (let folder = root; ; folder = dirname(folder)) {
  if (existsSync(join(folder, ".git"))) stop(`${root} lies inside a Git project. The songs and answers must stay out of it.`);
  if (folder === dirname(folder)) break;
}

/** Asks in the terminal; `hidden` shows a star for every character. */
function ask(question, hidden = false) {
  if (!process.stdin.isTTY) stop("run this in a terminal window, so that it can ask for your login.");
  return new Promise((done) => {
    const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) lines._writeToOutput = (text) => process.stdout.write(text.includes(question) ? question + "*".repeat(lines.line.length) : /[\r\n]/.test(text) ? "\n" : "*");
    lines.question(question, (answer) => { lines.close(); done(answer); });
  });
}

const call = async (path, options = {}) => {
  const response = await fetch(`${API}${path}`, { ...options, headers: { apikey: KEY, ...options.headers } }).catch(() => stop("no connection to the database. If the Supabase project is paused, open its dashboard and restore it first."));
  return { response, body: await response.json().catch(() => null) };
};
console.log(`\nSong backup from ${LOCAL ? "the LOCAL test database" : "the LIVE game"} (${host}). It only reads.\n`);
const username = LOCAL ? env.DEV_HOST_USERNAME : (await ask("Host username: ")).trim();
const password = LOCAL ? env.DEV_HOST_PASSWORD : await ask("Password (stays on this computer): ", true);
const email = username.includes("@") ? username : `${username.toLowerCase()}@olympus-night.invalid`;
const { response: signIn, body: session } = await call("/auth/v1/token?grant_type=password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
if (!session?.access_token) stop(signIn.status === 429 ? "too many attempts. Wait a few minutes." : "this username and password were not accepted.");
const pass = { Authorization: `Bearer ${session.access_token}` };

// ── Reading ─────────────────────────────────────────────────────────────────
const PAGE = 500;
async function readAll() {
  const rows = [];
  let total = null;
  for (;;) {
    const { response, body } = await call(`/rest/v1/quiz_entries?select=*&order=id&limit=${PAGE}&offset=${rows.length}`, { headers: { ...pass, Prefer: "count=exact" } });
    if (!response.ok) stop(`the songs could not be read (${response.status}).`);
    total = Number(response.headers.get("content-range")?.split("/")[1]);
    rows.push(...body);
    if (!body.length || rows.length >= total) return { rows, total };
  }
}
const digest = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
const { rows, total } = await readAll(), second = await readAll(); // twice: nothing may have changed in between
await call("/auth/v1/logout?scope=local", { method: "POST", headers: pass });

if (!total) stop("this account sees no songs. Use the host's account, the one that manages the songs.");
if (rows.length !== total || new Set(rows.map((r) => r.id)).size !== total) stop(`the database counts ${total} songs, but ${rows.length} arrived. Run it again.`);
if (digest(rows) !== digest(second.rows)) stop("somebody changed a song during the backup. Run it again.");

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

const tag = `$songs_${randomBytes(6).toString("hex")}$`, list = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ");
write("restore-songs.sql", `-- Olympus Night: ${total} songs, saved on ${now.toISOString()} from ${host}.
-- Puts back every song that is MISSING. Songs that exist, also changed ones, stay as they are.
-- To bring changed songs back to this state as well, replace the line "on conflict (id) do nothing"
-- with the commented line under it. Running it twice does no harm.
begin;
insert into public.quiz_entries (${list})
select ${list} from jsonb_populate_recordset(null::public.quiz_entries, ${tag}
${JSON.stringify(rows)}
${tag}::jsonb)
on conflict (id) do nothing
-- on conflict (id) do update set ${columns.filter((c) => c !== "id").map((c) => `"${c}" = excluded."${c}"`).join(", ")}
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
