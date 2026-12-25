// Reads the whole song table for the backup and the ownership report: read only, through the Supabase
// tool that is already signed in on this computer. No password is asked and none is seen here.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const LIVE_PROJECT = "crhegicaguxogvjjgube", BACKUPS = join(homedir(), "Olympus Night backups");
export const stop = (message) => { console.error(`\nStopped: ${message}\nNothing was changed anywhere.`); process.exit(1); };
export const digest = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

/** Answers and names must never end up in a Git project; this one is public. */
export function privateFolder(folder) {
  for (let at = resolve(folder); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) stop(`${folder} lies inside a Git project. The songs and answers must stay out of it.`);
    if (at === dirname(at)) return resolve(folder);
  }
}
function ask(sql, local) {
  // An empty folder: the tool must not find this project's settings and connect the two for good.
  const folder = mkdtempSync(join(tmpdir(), "olympus-songs-"));
  try {
    const tool = join(PROJECT, "node_modules", "@supabase", "cli-windows-x64", "bin", "supabase.exe");
    const text = execFileSync(existsSync(tool) ? tool : "supabase", ["db", "query", local ? "--db-url=postgresql://postgres:postgres@127.0.0.1:54322/postgres" : `--remote=${LIVE_PROJECT}`, ...(local ? [] : ["--read-only"]), "--output-format", "json", "--agent", "no", "--workdir", folder, sql], { cwd: folder, encoding: "utf8", maxBuffer: 256e6, windowsHide: true, timeout: 90_000, stdio: ["ignore", "pipe", "pipe"] });
    let value = JSON.parse(text.slice(text.search(/[[{]/)));
    for (const key of ["result", "data", "rows"]) if (value && !Array.isArray(value) && key in value) value = value[key];
    return value;
  } catch (error) {
    return stop(`the songs could not be read. ${String(error.stderr || error.message).split("\n").filter(Boolean).slice(-2).join(" ")}\nIf the Supabase project is paused, open its dashboard and restore it first.`);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
/** Every field of every song, read twice: nothing may have changed in between. */
export function readSongs(local) {
  const read = () => ask("select count(*) over () as total, to_jsonb(q) as song from public.quiz_entries q order by q.id", local);
  const first = read(), second = read(), rows = first.map((r) => (typeof r.song === "string" ? JSON.parse(r.song) : r.song)), total = Number(first[0]?.total ?? 0);
  if (!total) stop("the database has no songs.");
  if (rows.length !== total || new Set(rows.map((r) => r.id)).size !== total) stop(`the database counts ${total} songs, but ${rows.length} arrived. Run it again.`);
  if (digest(first) !== digest(second)) stop("somebody changed a song in this moment. Run it again.");
  return rows;
}
