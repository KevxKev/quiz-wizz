// Works out whose the songs in the LIVE game are, from the Forge's own records, the names written on the
// songs and the oldest copy of the library. It only reads the game and the Forge, and writes a new private folder:
//   report.md          the totals, what is certain, what is not, and duplicates
//   songs.csv          every song with its verdict and the reason, for Excel
//   assign.sql         gives the certain songs to one account; to be run by hand after the release
//   undo.sql           puts exactly these songs back into the Grand Library
//
//   npm run songs:ownership -- --mine "Name,Other name" [--mine-ids file.txt] [--email me@example.com]
//     --mine      names in "Added by" that are certainly yours; "(none)" for songs without a name
//     --mine-ids  a text file with the ids of single songs that are yours
//     --email     the account that will own them; without it, assign.sql says where to write it
//     --local     the local database; --forge <file> another forge.db; --to <folder>
// Nothing is guessed: a song that neither the Forge nor --mine explains is listed as UNCERTAIN and stays in the
// Grand Library. A song without an owner that is switched off is SET ASIDE: it is kept for somebody who has no
// account yet and plays in no game; assign.sql switches it on again for its owner. Run it again right before the release: the Forge keeps adding songs.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { BACKUPS, privateFolder, readSongs, stop } from "./song-database.mjs";

const option = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const LOCAL = process.argv.includes("--local"), EMAIL = option("--email")?.trim();
const FORGE = option("--forge") ?? join(process.env.LOCALAPPDATA ?? "", "MusesForge", "forge.db"), COPIES = join(FORGE, "..", "library-copies");
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const nameOf = (song) => song.creator?.trim() || "(none)", fold = (text) => (text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const mine = new Set((option("--mine") ?? "").split(",").map(fold).filter(Boolean)), mineIds = new Set(option("--mine-ids") ? readFileSync(option("--mine-ids"), "utf8").toLowerCase().match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? [] : []);
if (EMAIL && !/^[^\s'"\\$]+@[^\s'"\\$]+$/.test(EMAIL)) stop("this is not an email address.");
if (!existsSync(FORGE)) stop(`the Forge's records were not found (${FORGE}). Without them nobody can tell which songs are the Forge's.`);
const root = privateFolder(option("--to") ?? BACKUPS);

// ── Evidence ────────────────────────────────────────────────────────────────
const forge = new DatabaseSync(FORGE, { readOnly: true });
const published = new Map(forge.prepare("select live_id, status, at from publications").all().map((p) => [p.live_id, p]));
forge.close();
const copies = existsSync(COPIES) ? readdirSync(COPIES).filter((f) => /^\d{4}-.*\.json$/.test(f)).sort() : [];
const oldest = copies.length ? new Set(JSON.parse(readFileSync(join(COPIES, copies[0]), "utf8")).songs.map((s) => s.id)) : new Set();
const songs = readSongs(LOCAL);
if (songs.some((s) => !UUID.test(s.id))) stop("a song has an unexpected id.");

const verdict = (s) => {
  if (s.owner_id) return ["owned", "already belongs to an account"];
  const forged = published.get(s.id), byMuses = fold(s.creator) === "the muses";
  if (forged) return mineIds.has(s.id) ? ["uncertain", "listed as yours, but the Forge published it"] : ["forge", `published by the Forge on ${forged.at.slice(0, 10)}`];
  if (byMuses) return ["uncertain", "signed by The Muses, but not in the Forge's records"];
  const old = oldest.has(s.id) ? "; it was there before the Forge's first song" : "";
  if (mineIds.has(s.id)) return ["mine", `you confirmed this song${old}`];
  if (mine.has(fold(nameOf(s)))) return ["mine", `added by "${nameOf(s)}"${old}`];
  if (!s.is_active) return ["aside", `added by "${nameOf(s)}"; kept for them, in no game`];
  return ["uncertain", `added by "${nameOf(s)}"${old}`];
};
const judged = songs.map((song) => { const [kind, why] = verdict(song); return { song, kind, why }; });
const of = (kind) => judged.filter((j) => j.kind === kind), count = (list, key) => [...list.reduce((map, item) => map.set(key(item), (map.get(key(item)) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);

// ── The same song twice ─────────────────────────────────────────────────────
const right = (s) => { const i = ["A", "B", "C", "D"].indexOf(String(s.correct_answer).trim().toUpperCase()); return fold(i >= 0 ? s.answer_options?.[i] : s.correct_answer); };
const plainTitle = (s) => fold((s.title ?? "").replace(/[([][^()[\]]*[)\]]/g, " "));
const twins = new Map();
for (const key of [(s) => `video ${s.youtube_video_id}`, (s) => (plainTitle(s) && fold(s.artist) ? `song ${fold(s.artist).split(/ (?:feat|ft|featuring) /)[0]}|${plainTitle(s)}` : null)]) {
  const groups = Map.groupBy(judged.filter((j) => key(j.song)), (j) => key(j.song));
  for (const list of groups.values()) if (list.length > 1) twins.set(list.map((j) => j.song.id).sort().join(), list);
}
const line = ({ song: s, kind }) => `${s.artist || "?"} – ${s.title || "?"} (${kind}, added by ${nameOf(s)})`;

// ── Writing ─────────────────────────────────────────────────────────────────
const now = new Date(), folder = join(root, `${LOCAL ? "TEST " : ""}ownership ${now.toISOString().slice(0, 19).replace("T", " ").replace(/:/g, "-")}`);
mkdirSync(folder, { recursive: true });
const write = (name, text) => writeFileSync(join(folder, name), text, { encoding: "utf8", flag: "wx" });
const certain = of("mine"), uncertain = of("uncertain");
const report = `# Whose the songs are

${LOCAL ? "LOCAL TEST DATABASE" : "Live game"}, read on ${now.toISOString()}. Nothing was changed.

| | Songs | Proposed place |
|---|---|---|
| Confirmed: published by the Forge | ${of("forge").length} | Grand Library |
| Confirmed: yours | ${certain.length} | your library, with assign.sql |
| **Uncertain: needs your word** | **${uncertain.length}** | Grand Library until you decide |
| Set aside for somebody without an account | ${of("aside").length} | in no game until they have one |
| Already in somebody's library | ${of("owned").length} | stays |
| **All songs** | **${songs.length}** | every one is kept |

## By the name in "Added by"
${["mine", "uncertain", "aside", "forge"].map((kind) => `\n${{ mine: "Yours", uncertain: "Uncertain", aside: "Set aside", forge: "Forge" }[kind]}: ${count(of(kind), (j) => nameOf(j.song)).map(([n, c]) => `${n} ${c}`).join(", ") || "none"}`).join("\n")}

## Uncertain songs

${uncertain.map((j) => `- ${j.song.artist || "?"} – ${j.song.title || j.song.prompt_text} · ${j.why} · ${j.song.created_at.slice(0, 10)}`).join("\n") || "None."}

## The same song or video more than once

A game never asks the same song twice, so these do no harm. "Same question" means the same right answer as well.

${[...twins.values()].map((list) => `- ${list.map(line).join("  **and**  ")}${new Set(list.map((j) => right(j.song))).size === 1 ? " · same question" : " · different questions"}`).join("\n") || "None."}

## Songs without an artist or a title

${judged.filter((j) => !j.song.artist?.trim() || !j.song.title?.trim()).map((j) => `- ${j.song.artist || "?"} – ${j.song.title || "?"} · "${j.song.prompt_text}" (${j.kind})`).join("\n") || "None."}

## In the Forge's records as published, but not in the game

${[...published].filter(([id, p]) => p.status === "in_game" && !songs.some((s) => s.id === id)).length}
`;
write("report.md", report);
const cell = (value) => { const text = String(value ?? ""); return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
write("songs.csv", `\uFEFF${[["verdict", "why", "artist", "title", "question", "added by", "added on", "video", "id"], ...judged.toSorted((a, b) => b.kind.localeCompare(a.kind)).map(({ song: s, kind, why }) => [kind, why, s.artist, s.title, s.prompt_text, nameOf(s), s.created_at.slice(0, 10), `https://youtu.be/${s.youtube_video_id}`, s.id])].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`);

const ids = certain.map((j) => j.song.id), asleep = certain.filter((j) => !j.song.is_active).map((j) => j.song.id);
if (ids.length) {
  const array = (some) => `array[\n${some.map((id) => `    '${id}'`).join(",\n")}\n  ]::uuid[]`, list = array(ids), email = EMAIL ?? "WRITE YOUR EMAIL HERE";
  const owner = `  select id into v_owner from auth.users where lower(email) = lower('${email}') and email_confirmed_at is not null and not is_anonymous;
  if v_owner is null then raise exception 'There is no confirmed account with this email. Nothing was changed.'; end if;`;
  write("assign.sql", `-- Gives ${ids.length} songs to one account. Report of ${now.toISOString()}.
-- Names every song; songs that came later are not touched. Running it twice does no harm.
begin;
do $$
declare
  v_ids uuid[] := ${list};
  v_owner uuid; v_before bigint; v_there integer; v_now integer;
begin
${owner}
  if exists (select 1 from public.quiz_entries where id = any (v_ids) and owner_id is not null and owner_id <> v_owner) then
    raise exception 'One of these songs belongs to somebody else. Nothing was changed.';
  end if;
  lock table public.quiz_entries in share row exclusive mode;
  select count(*) into v_before from public.quiz_entries;
${asleep.length ? `  -- These were set aside; in their owner's library they are played again.
  update public.quiz_entries set is_active = true where owner_id is null and id = any (${array(asleep)});
` : ""}  update public.quiz_entries set owner_id = v_owner where id = any (v_ids) and owner_id is null;
  select count(*) into v_there from public.quiz_entries where id = any (v_ids);
  select count(*) into v_now from public.quiz_entries where id = any (v_ids) and owner_id = v_owner;
  if v_now <> v_there or (select count(*) from public.quiz_entries) <> v_before then raise exception 'The numbers do not agree. Nothing was changed.'; end if;
  if v_there < ${ids.length} then raise warning '% of these songs were deleted since the report.', ${ids.length} - v_there; end if;
end $$;
commit;
select case when owner_id is null then 'Grand Library' else 'in an account''s library' end as place, count(*) as songs from public.quiz_entries group by 1 order by 1;
`);
  write("undo.sql", `-- Puts the songs of assign.sql back into the Grand Library.
begin;
do $$
declare
  v_ids uuid[] := ${list};
  v_owner uuid;
begin
${owner}
${asleep.length ? `  -- Set aside before, set aside again.
  update public.quiz_entries set is_active = false where owner_id = v_owner and id = any (${array(asleep)});
` : ""}  update public.quiz_entries set owner_id = null where id = any (v_ids) and owner_id = v_owner;
end $$;
commit;
select case when owner_id is null then 'Grand Library' else 'in an account''s library' end as place, count(*) as songs from public.quiz_entries group by 1 order by 1;
`);
}
console.log(`
OWNERSHIP REPORT (${LOCAL ? "local" : "live"}; nothing was changed)
  All songs:            ${songs.length}
  Forge, confirmed:     ${of("forge").length}
  Yours, confirmed:     ${certain.length}
  Uncertain:            ${uncertain.length}   ${count(uncertain, (j) => nameOf(j.song)).map(([n, c]) => `${n} ${c}`).join(", ")}
  Set aside:            ${of("aside").length}   ${count(of("aside"), (j) => nameOf(j.song)).map(([n, c]) => `${n} ${c}`).join(", ")}
  In accounts already:  ${of("owned").length}
  Same song twice:      ${twins.size}
  Folder:               ${folder}

It contains names and questions: keep it private.`);
