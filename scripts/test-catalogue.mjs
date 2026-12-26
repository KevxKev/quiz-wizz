// Checks on the LOCAL database whose songs a game plays and what they are worth: private libraries,
// consent, the Divine Mix, repeated songs, the Muse's Rule, and that nothing of it can be seen early.
// Works on the database alone, with songs it makes up and removes again. Needs `npm run db:start`.
//   npm run test:catalogue            (about a minute; not at the same time as the other tests)
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { unpack } from "../lib/game-state.ts";
import { buildLeaderboard } from "../lib/room.ts";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;

const startedAt = Date.now();
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${detail !== "" ? `  (${detail})` : ""}`);
};

const call = async (path, { method = "GET", body, pass, admin = false, prefer } = {}) => {
  const response = await fetch(`${API}${path}`, { method, headers: { apikey: admin ? secretKey : ANON, "Content-Type": "application/json", ...(pass && { Authorization: `Bearer ${pass}` }), ...(prefer && { Prefer: prefer }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await response.text();
  let value = null; try { value = text ? JSON.parse(text) : null; } catch { value = text; }
  return { ok: response.ok, status: response.status, data: value, error: response.ok ? null : value?.message ?? value?.msg ?? String(response.status) };
};
const db = async (path, options = {}) => { const r = await call(`/rest/v1/${path}`, { ...options, admin: true }); if (!r.ok) throw new Error(`${path}: ${r.error}`); return r.data; };
const rpc = (name, body = {}, pass) => call(`/rest/v1/rpc/${name}`, { method: "POST", body, pass });
/** As the owner of the database, the way the Forge writes. */
const sql = (text) => execSync("docker exec -i supabase_db_quiz-wizz psql -U postgres -d postgres -v ON_ERROR_STOP=1 -qtA", { input: text, encoding: "utf8" }).trim();

const accounts = [], rooms = [], TAG = `cat${Date.now().toString(36)}`;
const newAccount = async (name) => {
  const email = `${TAG}-${accounts.length}@olympus-night.invalid`, password = "a long enough password";
  const { data: user, error } = await call("/auth/v1/admin/users", { method: "POST", admin: true, body: { email, password, email_confirm: true, user_metadata: { player_name: name } } });
  if (error) throw new Error(error);
  const { data } = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  const account = { id: user.id, email, password, name, pass: data.access_token };
  accounts.push(account);
  return account;
};
const guestPass = async () => { const { data } = await call("/auth/v1/signup", { method: "POST", body: {} }); accounts.push({ id: data.user.id }); return data.access_token; };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const code = () => Array.from({ length: 5 }, () => pick([..."ABCDEFGHJKLMNPQRSTUVWXYZ23456789"])).join("");
const openRoom = async (pass, rounds = 5) => { const { data, error } = await rpc("open_room", { p_code: code(), p_replaces: null }, pass); if (error) throw new Error(error); rooms.push(data.id); await db(`rooms?id=eq.${data.id}`, { method: "PATCH", body: { total_rounds: rounds } }); return data; };
const enter = async (room, name, account, contribute) => (await rpc("enter_room", { p_code: room.code, p_nickname: name, ...(contribute !== undefined && { p_contribute: contribute }) }, account?.pass)).data;
const proof = (p) => ({ p_room_player_id: p.room_player_id, p_secret: p.secret });
const start = (room, pass, rounds) => rpc("start_game", { p_room_id: room.id, p_total_rounds: rounds }, pass);
const list = (room) => db(`game_songs?room_id=eq.${room.id}&order=round_number`);
/** As if the whole game had been played. */
const played = async (room, game) => { await db(`rooms?id=eq.${room.id}`, { method: "PATCH", body: { status: "finished", current_round_id: null, previous_entry_ids: game.map((s) => s.quiz_entry_id) } }); await db(`rounds?room_id=eq.${room.id}`, { method: "DELETE" }); };
const again = (room) => db(`rooms?id=eq.${room.id}`, { method: "PATCH", body: { status: "finished" } });

let made = 0;
const videoId = () => { made += 1; return `${TAG.slice(-5)}${String(made).padStart(6, "0")}`; };
const song = (more = {}) => { const n = made + 1; return { title: `Tune ${TAG} ${n}`, artist: `Band ${TAG} ${n}`, category: "Test", creator: TAG, youtube_video_id: videoId(), clip_start_seconds: 10, clip_end_seconds: 25, playback_mode: "audio-video", prompt_text: "Which song is this?", answer_options: [`Tune ${TAG} ${n}`, "Another", "A third", "The last"], correct_answer: "A", is_active: true, ...more }; };
const addGrand = (songs) => db("quiz_entries", { method: "POST", body: songs, prefer: "return=representation" });
const addOwn = async (account, songs) => { const r = await call("/rest/v1/quiz_entries", { method: "POST", body: songs, pass: account.pass, prefer: "return=representation" }); if (!r.ok) throw new Error(r.error); return r.data; };

// ── 1. Whose song is whose ──────────────────────────────────────────────────
async function libraries() {
  const [kev, joe] = [await newAccount("Kev"), await newAccount("Joe")], guest = await guestPass();
  const [mine] = await addOwn(kev, [song()]), [his] = await addOwn(joe, [song()]);
  const [grand] = JSON.parse(sql(`insert into public.quiz_entries (title, artist, category, creator, youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode, prompt_text, answer_options, correct_answer, is_active)
    values ('Forged ${TAG}', 'Muse ${TAG}', 'Test', '${TAG}', '${videoId()}', 0, 15, 'audio-video', 'Which song?', '["A1","B1","C1","D1"]', 'A', true) returning json_build_array(json_build_object('id', id, 'owner_id', owner_id, 'song_id', song_id));`));
  check("a new song belongs to whoever adds it", mine.owner_id === kev.id && his.owner_id === joe.id);
  check("what the Forge adds, exactly as it does today, lands in the Grand Library", grand.owner_id === null && Boolean(grand.song_id));

  const seen = async (pass) => call(`/rest/v1/quiz_entries?select=id&limit=1000`, { pass });
  check("an account sees its own songs and nothing else", JSON.stringify((await seen(kev.pass)).data) === JSON.stringify([{ id: mine.id }]));
  check("a guest sees no song, with or without a pass", !(await seen()).ok && (await seen(guest)).data?.length === 0);

  const change = (id, body, pass) => call(`/rest/v1/quiz_entries?id=eq.${id}`, { method: "PATCH", body, pass, prefer: "return=representation" });
  const remove = (id, pass) => call(`/rest/v1/quiz_entries?id=eq.${id}`, { method: "DELETE", pass, prefer: "return=representation" });
  const nothing = (r) => !r.ok || r.data.length === 0;
  check("nobody changes or deletes another person's song", nothing(await change(his.id, { title: "Mine now" }, kev.pass)) && nothing(await remove(his.id, kev.pass)) && nothing(await change(his.id, { title: "x" }, guest)) && nothing(await remove(his.id, guest)));
  check("nobody changes or deletes a song of the Grand Library", nothing(await change(grand.id, { title: "Mine now" }, kev.pass)) && nothing(await remove(grand.id, kev.pass)) && (await db(`quiz_entries?id=eq.${grand.id}`))[0].title === `Forged ${TAG}`);
  check("whose a song is cannot be written from outside", !(await change(mine.id, { owner_id: joe.id }, kev.pass)).ok && !(await change(mine.id, { owner_id: null }, kev.pass)).ok && !(await call("/rest/v1/quiz_entries", { method: "POST", body: song({ owner_id: joe.id }), pass: kev.pass })).ok && !(await call("/rest/v1/quiz_entries", { method: "POST", body: song({ owner_id: null }), pass: kev.pass })).ok);
  check("nor which recording it is", !(await change(mine.id, { song_id: grand.song_id }, kev.pass)).ok && !(await change(mine.id, { recording_mbid: "x" }, kev.pass)).ok && !(await change(mine.id, { answer_key: "x" }, kev.pass)).ok);
  check("a guest cannot add songs", !(await call("/rest/v1/quiz_entries", { method: "POST", body: song() })).ok && !(await call("/rest/v1/quiz_entries", { method: "POST", body: song(), pass: guest })).ok);
  const edited = await change(mine.id, { title: "A new title", prompt_text: "What is it?" }, kev.pass);
  check("the owner may change and delete their own", edited.data?.[0]?.title === "A new title" && (await remove(mine.id, kev.pass)).data?.length === 1);

  const closed = [];
  for (const table of ["profiles", "songs", "authored_questions", "game_songs", "heard_songs", "answers", "players", "rooms", "room_players", "rounds", "round_secrets", "player_secrets", "return_requests", "app_admins"]) {
    for (const pass of [undefined, guest, kev.pass]) { const r = await call(`/rest/v1/${table}?limit=1`, { pass }); if (r.ok && r.data.length) closed.push(table); }
  }
  check("no other table can be read by anybody", closed.length === 0, closed.join(", "));
  const inner = [];
  for (const [name, body] of Object.entries({ _draw_game: { p_room_id: grand.id, p_total: 5, p_from: 1, p_avoid: [] }, _account: {}, _session_of: { p_room_player_id: grand.id }, _points: { p_ms: 1, p_clip_start: 0, p_clip_end: 15, p_ruled: false }, _create_round: { p_room_id: grand.id, p_round_number: 1, p_avoid: [] } })) {
    for (const pass of [undefined, guest, kev.pass]) if (!(name === "_account" && pass) && (await rpc(name, body, pass)).ok) inner.push(name);
  }
  check("the rules only recognise whoever asks", (await rpc("_account", {}, guest)).data === null && (await rpc("_account", {}, kev.pass)).data === kev.id);
  check("the inner workings cannot be called from outside", inner.length === 0, inner.join(", "));

  // The keeper of the version before has no more power than anybody else.
  await db("app_admins", { method: "POST", body: { user_id: joe.id } });
  check("an account on the old list of keepers sees only its own songs", (await seen(joe.pass)).data?.length === 1 && nothing(await change(grand.id, { title: "x" }, joe.pass)) && ((await call("/rest/v1/rounds?limit=1", { pass: joe.pass })).data?.length ?? 0) !== 1);
  await db(`app_admins?user_id=eq.${joe.id}`, { method: "DELETE" });

  const profile = (await rpc("my_profile", {}, kev.pass)).data;
  check("the profile has the name chosen at the start and the number of songs", profile.player_name === "Kev" && profile.songs === 0 && Boolean(profile.created_at));
  check("a guest has no profile", (await rpc("my_profile", {}, guest)).error === "no_account" && !(await rpc("my_profile")).ok);
  await rpc("set_player_name", { p_name: "  Kevin   the Great  " }, kev.pass);
  check("the name can be changed, within its limits", (await rpc("my_profile", {}, kev.pass)).data.player_name === "Kevin the Great" && (await rpc("set_player_name", { p_name: "x" }, kev.pass)).error === "nickname_invalid");
}

// ── 2. Joining and consent ──────────────────────────────────────────────────
async function consent() {
  const tv = await guestPass(), room = await openRoom(tv);
  const [ann, bob, eva] = [await newAccount("Ann"), await newAccount("Bob"), await newAccount("Eva")];
  for (const who of [ann, bob]) await addOwn(who, Array.from({ length: 6 }, () => song()));
  await addOwn(ann, [song({ answer_options: ["only", "three", "answers", ""] }), song({ is_active: false })]);
  check("only songs that can be played are counted as such", (await rpc("my_profile", {}, ann.pass)).data.playable === 6 && (await rpc("my_profile", {}, ann.pass)).data.songs === 8);

  const row = async (p) => (await db(`room_players?id=eq.${p.room_player_id}`))[0];
  const a = await enter(room, "Ann", ann, true), b = await enter(room, "Bob", bob), g = await enter(room, "Guest", null, true), e = await enter(room, "Eva", eva, true);
  check("songs are brought only by whoever says so", (await row(a)).contributes && !(await row(b)).contributes);
  check("declining keeps the account", (await row(b)).account_id === bob.id);
  check("a guest is no account and brings nothing", (await row(g)).account_id === null && !(await row(g)).contributes);
  const state = async (p) => (await rpc("player_state", proof(p))).data;
  check("a phone knows its own library and its own choice", (await state(a)).mine?.songs === 6 && (await state(a)).mine?.contributes === true && (await state(b)).mine?.contributes === false && !("mine" in await state(g)) && (await state(e)).mine?.songs === 0);
  check("it learns nothing about the others'", !/account|contribut|owner/i.test(JSON.stringify(await state(g))) && JSON.stringify((await state(g)).players).match(/account|contribut/) === null);
  check("everyone may change their mind while waiting", !(await rpc("player_set_contribution", { ...proof(b), p_contribute: true })).error && (await row(b)).contributes && !(await rpc("player_set_contribution", { ...proof(b), p_contribute: false })).error && !(await row(b)).contributes);
  check("a guest has nothing to agree to", (await rpc("player_set_contribution", { ...proof(g), p_contribute: true })).error === "no_account");
  check("nobody agrees for somebody else, not even the host", (await rpc("player_set_contribution", { p_room_player_id: b.room_player_id, p_secret: a.secret, p_contribute: true })).error === "not_in_room" && (await rpc("player_set_contribution", { p_room_player_id: b.room_player_id, p_secret: null, p_contribute: true }, tv)).error === "not_in_room" && !(await row(b)).contributes);

  const twin = await enter(room, "Ann again", ann, true);
  check("the same account does not take a second place: it is the same player again", twin.player_id === a.player_id && twin.nickname === "Ann" && (await db(`room_players?room_id=eq.${room.id}&is_host=eq.false`)).length === 4);
  check("and the phone from before has left", (await state(a)).gone === "replaced" && !(await state(twin)).gone);
  const both = await Promise.all([1, 2, 3, 4].map((i) => enter(room, `Fast ${i}`, eva, false)));
  check("four phones of one account at the same moment are still one player", new Set(both.filter((x) => x?.player_id).map((x) => x.player_id)).size === 1 && (await db(`room_players?room_id=eq.${room.id}&account_id=eq.${eva.id}`)).length === 1);
  const eva2 = both.filter((x) => x?.secret); let live = 0; for (const x of eva2) if (!(await state(x)).gone) live += 1;
  check("and only one of them is in the game", live === 1);

  // A guest who signs in while waiting.
  const late = await newAccount("Late"); await addOwn(late, [song()]);
  check("a guest in the lobby may sign in and become that account", (await rpc("player_sign_in", { ...proof(g), p_contribute: true }, late.pass)).data === true && (await row(g)).account_id === late.id && (await row(g)).contributes);
  check("but not as an account that is here already", (await rpc("player_sign_in", { ...proof(g), p_contribute: true }, bob.pass)).data === false && (await row(g)).account_id === late.id);
  await rpc("remove_player", { p_room_id: room.id, p_room_player_id: b.room_player_id }, tv);
  const back = await enter(room, "Bobby", bob, true);
  check("a removed account cannot slip back in under another name", back.error === "nickname_taken" && back.can_return === true && back.nickname === "Bob");

  check("the TV learns how many bring music, not who", (await rpc("host_state", { p_room_id: room.id }, tv)).data.room.libraries === 2 && !/account|contribut/i.test(JSON.stringify((await rpc("host_state", { p_room_id: room.id }, tv)).data)));
  check("only the host chooses the music", !(await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "grand" }, ann.pass)).ok && !(await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "grand" })).ok && !(await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "mine" }, tv)).ok && (await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "friends" }, tv)).ok && (await rpc("host_state", { p_room_id: room.id }, tv)).data.room.catalogue === "friends");

  await start(room, tv, 5);
  check("while a game is played the choice is settled", (await rpc("player_set_contribution", { ...proof(twin), p_contribute: false })).error === "game_running" && (await row(twin)).contributes);
  await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "grand" }, tv);
  check("and so is the host's", (await db(`rooms?id=eq.${room.id}`))[0].catalogue === "friends");
  const again1 = await enter(room, "Ann", ann, false);
  check("coming back during a game changes no choice", again1.player_id === a.player_id && (await row(again1)).contributes);

  // The host's own account on the TV side.
  const own = await openRoom(ann.pass); await start(own, ann.pass, 5);
  check("a host who only holds the TV brings no songs, even with an account", (await list(own)).every((s) => s.source === "grand"));
}

// ── 3. Which songs ──────────────────────────────────────────────────────────
const people = [];
async function selection() {
  await addGrand(Array.from({ length: 160 }, () => song()));
  const sizes = [120, 60, 60, 60, 60, 60, 60, 60];
  for (const [i, size] of sizes.entries()) { const who = await newAccount(`Muse ${i + 1}`); await addOwn(who, Array.from({ length: size }, () => song())); people.push(who); }
  const tv = await guestPass();

  const table = async (catalogue, contributors, rounds, games) => {
    const room = await openRoom(tv, rounds);
    await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: catalogue }, tv);
    for (let i = 0; i < 8; i += 1) await enter(room, `P${i + 1}`, people[i], i < contributors);
    const all = [];
    for (let g = 0; g < games; g += 1) { const { error } = await start(room, tv, rounds); if (error) throw new Error(error); const game = await list(room); all.push(game); await played(room, game); }
    return all;
  };
  const share = (games) => games.flat().filter((s) => s.source === "personal").length / games.flat().length;
  const perPerson = (game) => { const n = new Map(); for (const s of game) if (s.contributor_player_id) n.set(s.contributor_player_id, (n.get(s.contributor_player_id) ?? 0) + 1); return [...n.values()]; };
  const runs = (game) => { let most = 0, run = 0, same = 0; game.forEach((s, i) => { run = s.source === "personal" ? run + 1 : 0; most = Math.max(most, run); if (i && s.contributor_player_id && s.contributor_player_id === game[i - 1].contributor_player_id) same += 1; }); return { most, same }; };

  for (const [contributors, target] of [[0, 0], [1, 0.3], [2, 0.4], [3, 0.45], [4, 0.5], [8, 0.5]]) {
    const games = await table("divine", contributors, 25, 8);
    check(`Divine Mix, ${contributors} contributing: ${Math.round(target * 100)} % personal`, Math.abs(share(games) - target) <= 0.021 && games.every((g) => g.length === 25 && g.every((s, i) => s.round_number === i + 1)), `${(share(games) * 100).toFixed(1)} %`);
    if (contributors > 1) check(`  shared equally, whatever the size of a library`, games.every((g) => { const n = perPerson(g); return n.length === Math.min(contributors, g.filter((s) => s.source === "personal").length) && Math.max(...n) - Math.min(...n) <= 1; }));
    if (contributors) check(`  spread over the evening${contributors > 1 ? ", nobody twice in a row" : ""}`, games.every((g) => runs(g).most <= (contributors === 1 ? 1 : 2)) && (contributors === 1 || games.reduce((n, g) => n + runs(g).same, 0) <= (contributors === 2 ? 3 : 0)), games.map((g) => `${runs(g).most}/${runs(g).same}`).join(" "));
    if (contributors) check(`  in no pattern that could be foreseen`, new Set(games.map((g) => g.map((s) => s.source[0]).join(""))).size === games.length);
    check("  no song twice in a game, none from the game before", games.every((g, i) => new Set(g.map((s) => s.song_id)).size === 25 && (!i || !g.some((s) => games[i - 1].some((o) => o.song_id === s.song_id)))));
  }
  const small = await table("divine", 4, 5, 12);
  check("five rounds, four contributing: half on average, no more than one each", Math.abs(share(small) - 0.5) < 0.12 && small.every((g) => Math.max(0, ...perPerson(g)) <= 1), `${(share(small) * 100).toFixed(0)} %`);
  check("whoever gets the odd song changes from game to game", new Set(small.flatMap((g) => g.map((s) => s.contributor_name))).size >= 4);
  const friends = await table("friends", 8, 50, 2), alone = await table("friends", 0, 25, 1), grand = await table("grand", 8, 25, 2);
  check("Among Friends: 70 % personal", Math.abs(share(friends) - 0.7) <= 0.02 && friends.every((g) => Math.max(...perPerson(g)) - Math.min(...perPerson(g)) <= 1), `${(share(friends) * 100).toFixed(0)} %, longest run ${Math.max(...friends.map((g) => runs(g).most))}`);
  check("  nobody twice in a row there either", friends.every((g) => runs(g).same === 0));
  check("Among Friends without friends plays the Grand Library", share(alone) === 0 && alone[0].length === 25);
  check("Grand Library Only leaves every personal song out", share(grand) === 0);
}

async function shortages() {
  const tv = await guestPass();
  const [poor, rich] = [await newAccount("Poor"), await newAccount("Rich")];
  await addOwn(poor, [song(), song()]); await addOwn(rich, Array.from({ length: 40 }, () => song()));
  const room = await openRoom(tv, 25);
  await enter(room, "Poor", poor, true); await enter(room, "Rich", rich, true); await enter(room, "Empty", await newAccount("Empty"), true);
  await start(room, tv, 25);
  let game = await list(room);
  const of = (name) => game.filter((s) => s.contributor_name === name).length;
  check("what a small library cannot give the others give", of("Poor") === 2 && of("Rich") === 8 && of("Empty") === 0, `${of("Poor")} + ${of("Rich")}`);
  await db(`quiz_entries?owner_id=eq.${rich.id}`, { method: "DELETE" });
  await again(room); await db(`rooms?id=eq.${room.id}`, { method: "PATCH", body: { previous_entry_ids: [] } }); await db(`rounds?room_id=eq.${room.id}`, { method: "DELETE" });
  await start(room, tv, 25); game = await list(room);
  check("and what nobody can give the Grand Library gives", game.length === 25 && game.filter((s) => s.source === "personal").length === 2);

  // The same song in three places: under another spelling, with another upload, and in the Grand Library.
  const [x, y] = [await newAccount("X"), await newAccount("Y")], hit = (title, artist, more) => song({ title: `${title} ${TAG}`, artist, ...more });
  const own = [hit("Sweet Lies", "Wilkinson"), hit("Sweet Lies", "WilkinsonVEVO")], same = song();
  await addGrand([hit("SWEET LIES", "Wilkinson", { title: `Wilkinson - Sweet Lies ${TAG} ft. Karen Harding (Official Video)` })]);
  await addOwn(x, [own[0], same]); await addOwn(y, [own[1], { ...same, title: "Another title", artist: "Somebody" }]);
  const copies = await db(`quiz_entries?select=id,song_id,owner_id&title=ilike.*sweet lies*${TAG}*`);
  check("one song under three spellings is recognised as one", copies.length === 3 && new Set(copies.map((c) => c.song_id)).size === 1);
  const pair = await openRoom(tv, 50);
  await rpc("host_set_catalogue", { p_room_id: pair.id, p_catalogue: "friends" }, tv);
  await enter(pair, "Xo", x, true); await enter(pair, "Yo", y, true);
  let twice = 0, met = 0;
  for (let i = 0; i < 10; i += 1) {
    await start(pair, tv, 50); const g = await list(pair);
    const n = g.filter((s) => s.song_id === copies[0].song_id).length, v = g.filter((s) => s.youtube_video_id === same.youtube_video_id).length;
    if (n > 1 || v > 1 || new Set(g.map((s) => s.youtube_video_id)).size !== 50) twice += 1; if (n && v) met += 1;
    await again(pair);
  }
  check("it is never played twice in one game, whoever has it, nor is the same video", twice === 0 && met > 0, `${met} games with both`);

  const [remix, live, plain] = await addGrand([hit("Glow", "Aurora K", { title: `Glow ${TAG} (Club Remix)` }), hit("Glow", "Aurora K", { title: `Glow ${TAG} (Live in Oslo)` }), hit("Glow", "Aurora K")]);
  const works = await db(`songs?select=work_key&id=in.(${remix.song_id},${live.song_id},${plain.song_id})`);
  check("a remix and a concert are other recordings of the same work", new Set([remix.song_id, live.song_id, plain.song_id]).size === 3 && new Set(works.map((w) => w.work_key)).size === 1);

  // The Forge's knowledge about a recording.
  sql(`update public.quiz_entries set recording_mbid = 'mbid-${TAG}' where id = '${plain.id}'; update public.quiz_entries set recording_mbid = 'mbid-${TAG}' where id = '${remix.id}';`);
  let together = 0;
  for (let i = 0; i < 4; i += 1) { await start(pair, tv, 50); const g = await list(pair); if (g.some((s) => s.quiz_entry_id === plain.id) && g.some((s) => s.quiz_entry_id === remix.id)) together += 1; await again(pair); }
  check("two songs with the same MusicBrainz recording do not meet in one game", together === 0);

  // Artists: ten songs by one, plenty by others.
  await addGrand(Array.from({ length: 10 }, () => song({ artist: `Monopoly ${TAG}` })));
  let most = 0; const lone = await openRoom(tv, 50);
  for (let i = 0; i < 5; i += 1) { await start(lone, tv, 50); most = Math.max(most, (await list(lone)).filter((s) => s.artist === `Monopoly ${TAG}`).length); await again(lone); }
  check("an artist with many songs is heard once while others are left", most <= 1, `${most}`);

  const time = async (n) => { const from = performance.now(); for (let i = 0; i < n; i += 1) { await start(lone, tv, 50); await again(lone); } return (performance.now() - from) / n; };
  const ms = await time(5);
  check("a list of 50 songs is drawn in less than half a second", ms < 500, `${Math.round(ms)} ms, ${(await db("quiz_entries?select=id")).length} songs`);
}

// ── 4. The Muse's Rule, and what screens are told ───────────────────────────
const stored = async (path) => { const rows = []; for (;;) { const page = await db(`${path}&limit=1000&offset=${rows.length}`); rows.push(...page); if (page.length < 1000) return rows; } };
async function rule() {
  const tv = await guestPass(), room = await openRoom(tv, 5);
  const [kev, joe, meg] = [await newAccount("Kev"), await newAccount("Joe"), await newAccount("Meg")];
  // Joe wrote the same question once and deleted it; Meg has another question about the same song.
  const songs = Array.from({ length: 10 }, () => song());
  await addOwn(kev, songs);
  for (const s of await addOwn(joe, songs.map((s) => ({ ...s, prompt_text: "Name it!", answer_options: ["The last", "Another", "A third", s.answer_options[0]], correct_answer: "D" })))) await call(`/rest/v1/quiz_entries?id=eq.${s.id}`, { method: "DELETE", pass: joe.pass });
  await addOwn(meg, songs.map((s) => ({ ...s, prompt_text: "Who sings this?", answer_options: ["Wrong", s.artist, "No", "Never"], correct_answer: "B" })));
  await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "friends" }, tv);
  const p = { kev: await enter(room, "Kev", kev, true), joe: await enter(room, "Joe", joe, true), meg: await enter(room, "Meg", meg, false), guest: await enter(room, "Guest") };
  await start(room, tv, 5);
  const game = await list(room), wasCalled = game.find((s) => s.source === "personal");
  // Everything about Kev's library changes in the middle of the game.
  await db(`quiz_entries?owner_id=eq.${kev.id}`, { method: "PATCH", body: { title: "Changed", correct_answer: "C", prompt_text: "Changed?" } });
  await call(`/rest/v1/quiz_entries?id=eq.${game.findLast((s) => s.source === "personal").quiz_entry_id}`, { method: "DELETE", pass: kev.pass });
  await rpc("remove_player", { p_room_id: room.id, p_room_player_id: p.guest.room_player_id }, tv);
  const now = async () => (await db(`rooms?id=eq.${room.id}`))[0];
  const go = async () => { const r = await now(); await rpc("advance_room", { p_room_id: room.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, tv); };
  const until = async (s) => { for (let i = 0; i < 40 && (await now()).status !== s; i += 1) await go(); };
  const leaks = []; let personal = 0, right = true, told = true, copied = true;
  for (let n = 1; n <= 5; n += 1) {
    await until("clip_playing");
    const r = await now(), g = game[n - 1], [round] = await db(`rounds?id=eq.${r.current_round_id}`);
    copied &&= round.prompt_text === g.prompt_text && JSON.stringify(round.answer_options) === JSON.stringify(g.answer_options);
    const answers = {};
    for (const who of ["kev", "joe", "meg"]) answers[who] = (await rpc("submit_answer", { ...proof(p[who]), p_round_id: round.id, p_answer: g.correct_answer })).data;
    const early = [await rpc("host_state", { p_room_id: room.id }, tv), ...await Promise.all(["kev", "joe", "meg"].map((w) => rpc("player_state", proof(p[w]))))].map((x) => x.data);
    const words = JSON.stringify([early.map((s) => ({ ...s, answers: s.answers.filter((a) => a[0] === n) })), answers]);
    if (/contributed|authored|library|"rule"|points|"source"|author|entry_id|song_id/.test(words)) leaks.push(`${n}: words`);
    if (early.some((s) => s.answers.some((a) => a[0] === n && a.length !== 4))) leaks.push(`${n}: length`);
    if (early.slice(1).some((s) => JSON.stringify(s).includes(g.youtube_video_id) || s.rounds.some((x) => x.round_number === n && (x.correct_answer || x.entry_title)))) leaks.push(`${n}: answer`);
    await until("revealed");
    const seen = (await rpc("player_state", proof(p.meg))).data, tvSees = (await rpc("host_state", { p_room_id: room.id }, tv)).data;
    const rows = Object.fromEntries((await db(`answers?round_id=eq.${round.id}`)).map((a) => [a.player_id, a]));
    const plain = (ms) => Math.round(Math.round((100 + 50 * Math.max(0, 1 - ms / 19000)) * 100) / 100);
    const row = (w) => rows[p[w].player_id];
    if (g.source === "personal") {
      personal += 1;
      right &&= row("kev").points === 75 && row("kev").rule === "contributed" && row("joe").points === 75 && row("joe").rule === "authored" && row("meg").points === plain(row("meg").answered_after_ms) && row("meg").points > 100 && row("meg").rule === null;
    } else right &&= ["kev", "joe", "meg"].every((w) => row(w).points === plain(row(w).answered_after_ms) && row(w).rule === null);
    const joes = (await rpc("player_state", proof(p.joe))).data.answers.find((a) => a[0] === n && a[1] === p.joe.player_id);
    told &&= (joes[5] ?? null) === row("joe").rule;
    for (const s of [seen, tvSees]) {
      const cur = s.rounds.find((x) => x.round_number === n);
      told &&= g.source === "personal" ? cur.library === "Kev" : !("library" in cur);
      told &&= s.answers.filter((a) => a[0] === n).length === 3 && s.answers.filter((a) => a[0] === n).every((a) => a[4] === rows[a[1]].points && (a[5] ?? null) === (s === seen && a[1] === p.meg.player_id ? rows[a[1]].rule : null));
    }
  }
  check("the game goes on as it was drawn, whatever happens to the library", copied && Boolean(wasCalled));
  check("before the reveal no screen learns whose song it is, who wrote it, or any points", leaks.length === 0, leaks.join(", "));
  check("a contributor gets 75, whoever wrote the same question before gets 75, another question about the song costs nothing", right && personal >= 3, `${personal} personal songs`);
  check("with the reveal TV and phones know whose library it came from and every point; why it is half, only the player", told);
  await until("finished");

  // Nobody has a second chance or a way round.
  const over = await rpc("submit_answer", { ...proof(p.kev), p_round_id: (await now()).current_round_id, p_answer: "A" });
  check("an answer cannot be given again or changed", over.error === null && over.data.accepted === false);

  // Deleting an account keeps the game that was played.
  const before = (await rpc("host_state", { p_room_id: room.id }, tv)).data;
  check("an account is only deleted right after its password was entered", (await rpc("delete_my_account", {}, await guestPass())).error === "no_account" && (await rpc("delete_my_account", {}, kev.pass)).ok);
  const after = (await rpc("host_state", { p_room_id: room.id }, tv)).data;
  check("deleting an account takes its songs and leaves the game that was played", (await db(`quiz_entries?owner_id=eq.${kev.id}`)).length === 0 && JSON.stringify([before.players, before.answers]) === JSON.stringify([after.players, after.answers]) && after.room.libraries === 1);
  check("its session is worth nothing any more", (await rpc("my_profile", {}, kev.pass)).error === "no_account" && ((await call("/rest/v1/quiz_entries?limit=1", { pass: kev.pass })).data?.length ?? 0) === 0);
}

/** Songs that were moved to the Grand Library count in full, also for whoever wrote them. */
async function nobodys() {
  const tv = await guestPass(), room = await openRoom(tv, 5), una = await newAccount("Una");
  const grand = await stored("quiz_entries?owner_id=is.null&is_active=is.true&answer_key=neq.&select=song_id,youtube_video_id,answer_key&order=id");
  const seen = new Set(), wrote = grand.map((s) => ({ ...s, account_id: una.id })).filter((s) => { const key = JSON.stringify(s); return !seen.has(key) && seen.add(key); });
  await db("authored_questions", { method: "POST", body: wrote });
  await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "grand" }, tv);
  const p = await enter(room, "Una", una, true);
  await start(room, tv, 5);
  const game = await list(room);
  for (let i = 0; i < 8; i += 1) { const r = (await db(`rooms?id=eq.${room.id}`))[0]; if (r.status === "clip_playing") break; await rpc("advance_room", { p_room_id: room.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, tv); }
  const { current_round_id } = (await db(`rooms?id=eq.${room.id}`))[0];
  await rpc("submit_answer", { ...proof(p), p_round_id: current_round_id, p_answer: game[0].correct_answer });
  const [answer] = await db(`answers?round_id=eq.${current_round_id}`);
  check("a Grand Library song is nobody's: full points also for whoever once wrote it", game.length === 5 && game.every((g) => g.source === "grand" && g.author_ids.length === 0 && g.contributor_name === null) && answer.points > 100 && answer.rule === null, `${answer.points}`);
}

/** What was heard does not come back while there is anything else, whatever room or evening it is. */
async function memory() {
  const tv = await guestPass(), who = await newAccount("Ada"), now = async (room) => (await db(`rooms?id=eq.${room.id}`))[0];
  const heard = (id) => stored(`heard_songs?viewer_id=eq.${id}&order=quiz_entry_id`), self = async (pass) => (await db(`rooms?id=eq.${(await openRoom(pass)).id}`))[0].host_user_id;
  const step = async (room, pass) => { const r = await now(room); await rpc("advance_room", { p_room_id: room.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, pass); };
  const until = async (room, pass, status, n) => { for (let i = 0; i < 40; i += 1) { const r = await now(room); if (r.status === status && r.current_round_number === n) return; await step(room, pass); } throw new Error(`never ${status} ${n}`); };
  const evening = async (pass, account, name) => { const room = await openRoom(pass, 50); await rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: "grand" }, pass); if (account) await enter(room, name, account, false); return room; };

  // A real game, left after two songs; the first video of the second round is refused.
  const room = await evening(tv, who, "Ada"), me = await self(tv);
  await start(room, tv, 5);
  await until(room, tv, "clip_playing", 1);
  check("a song counts as heard only when its clip was played", (await heard(me)).length === 0);
  await until(room, tv, "revealed", 1);
  const late = await newAccount("Late II"); await enter(room, "Later", late, false);
  await until(room, tv, "clip_playing", 2);
  const refused = (await list(room))[1];
  await rpc("host_replace_song", { p_room_id: room.id, p_video: refused.youtube_video_id, p_refused: [refused.youtube_video_id] }, tv);
  await until(room, tv, "revealed", 2);
  const shown = (await list(room)).slice(0, 2).map((s) => s.quiz_entry_id).sort(), ids = async (id) => JSON.stringify((await heard(id)).map((h) => h.quiz_entry_id).sort());
  check("the TV and the player remember the two songs that were shown, not the refused one nor those to come", await ids(me) === JSON.stringify(shown) && await ids(who.id) === JSON.stringify(shown) && !shown.includes(refused.quiz_entry_id));
  check("whoever came later knows only the second", await ids(late.id) === JSON.stringify([(await list(room))[1].quiz_entry_id]));

  // Evening after evening, each in a new room. Playing every clip would take long: the memory is written as the game writes it.
  let clock = Date.now() + 1000;
  const play = async (pass, viewers, account, name) => {
    const at = await evening(pass, account, name); const { error } = await start(at, pass, 50); if (error) throw new Error(error);
    const game = await list(at); clock += 60000;
    for (const id of viewers) await call("/rest/v1/heard_songs", { method: "POST", admin: true, body: game.map((s) => ({ viewer_id: id, quiz_entry_id: s.quiz_entry_id, heard_at: new Date(clock).toISOString() })), prefer: "resolution=merge-duplicates" });
    return game;
  };
  const bank = new Set((await stored("quiz_entries?owner_id=is.null&is_active=is.true&select=song_id,id&order=id")).map((s) => s.song_id ?? s.id)).size;
  const known = new Set((await stored(`quiz_entries?id=in.(${shown.join(",")})&select=song_id,id&order=id`)).map((s) => s.song_id)), games = [], repeats = [];
  for (let i = 0; i < Math.floor((bank - 2) / 50) + 3; i += 1) { const g = await play(tv, [me], who, "Ada"); games.push(g); repeats.push(g.filter((s) => known.has(s.song_id)).length); g.forEach((s) => known.add(s.song_id)); }
  const fresh = Math.floor((bank - 2) / 50);
  check("new rooms and all: nothing comes twice until every song was heard", fresh >= 3 && repeats.slice(0, fresh).every((n) => n === 0), `${bank} songs, repeats ${repeats.join(" ")}`);
  check("in the game after, only as many as are missing", repeats[fresh] <= 50 - (bank - 2 - fresh * 50) + 3, `${repeats[fresh]}`);
  const last = (g, n) => g.filter((s) => games[n].some((o) => o.song_id === s.song_id)).length;
  check("then the oldest come back, not the latest", last(games[fresh + 1], fresh) === 0 && last(games[fresh + 1], fresh - 1) <= 8 && last(games[fresh + 1], 0) > 10, `${games.slice(0, fresh + 1).map((_, n) => last(games[fresh + 1], n)).join(" ")}`);
  // Two more cycles: neither the same order nor the same songs together, and nothing right after itself.
  for (let i = 0; i < 2 * (fresh + 1); i += 1) games.push(await play(tv, [me], who, "Ada"));
  const later = games.slice(fresh + 1), follows = (g) => g.slice(1).map((s, i) => `${g[i].song_id}>${s.song_id}`);
  const alike = later.map((g, i) => Math.max(...games.slice(0, fresh + 1 + i).map((_, n) => last(g, n)))), order = later.map((g, i) => Math.max(...games.slice(0, fresh + 1 + i).map((o) => { const old = new Set(follows(o)); return follows(g).filter((x) => old.has(x)).length; })));
  check("cycle after cycle no game is like one before, in its songs or their order", Math.max(...alike) <= 40 && Math.max(...order) <= 4, `of 50, shared at most ${alike.join(" ")}; same neighbours at most ${order.join(" ")}`);
  check("and no song comes back in the next game", later.every((g, i) => last(g, fresh + i) === 0));
  const [brandNew] = await addGrand([song()]);
  check("a song that was just added comes at once", (await play(tv, [me])).some((s) => s.quiz_entry_id === brandNew.id));
  check("and not again the next time", !(await play(tv, [me])).some((s) => s.quiz_entry_id === brandNew.id));

  // Somebody else's TV.
  const other = await guestPass(), ada = await newAccount("Ada II"), first = await play(tv, [ada.id]);
  const visit = await play(other, [], ada, "Ada II"), alone = await play(other, []);
  const again2 = (g) => g.filter((s) => first.some((o) => o.song_id === s.song_id)).length;
  check("an account takes its memory to another TV, which itself knows nothing yet", again2(visit) === 0 && again2(alone) > 0, `${again2(visit)} and ${again2(alone)}`);
}

// ── 5. Eight players, fifty rounds, every point calculated a second time ────
async function marathon() {
  const tv = await guestPass(), room = await openRoom(tv, 50);
  // A question the second and the third both have; everybody plays.
  const shared = Array.from({ length: 60 }, () => song());
  await addOwn(people[1], shared); await addOwn(people[2], shared);
  const crew = [];
  for (const [i, who] of people.entries()) crew.push(await enter(room, who.name, who, i < 5));
  await start(room, tv, 50);
  const game = await list(room);
  let state = null, order = 0;
  for (let n = 1; n <= 50; n += 1) {
    const g = game[n - 1];
    for (let i = 0; i < 8; i += 1) {
      const r = (await db(`rooms?id=eq.${room.id}&select=status,current_round_id,current_round_number`))[0];
      if (r.status === "clip_playing" && r.current_round_number === n) { state = r; break; }
      await rpc("advance_room", { p_room_id: room.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, tv);
    }
    // The clock of the round is moved, so that answers come at every moment of it.
    const waited = [0, 300, 4000, 9500, 14999, 18990, 19000, 20500][order++ % 8] + Math.floor(Math.random() * 400);
    await db(`rooms?id=eq.${room.id}`, { method: "PATCH", body: { phase_started_at: new Date(Date.now() - waited).toISOString(), phase_ends_at: new Date(Date.now() + 9000).toISOString() } });
    await Promise.all(crew.map((p, i) => ((n + i) % 9 === 0 ? null : rpc("submit_answer", { ...proof(p), p_round_id: state.current_round_id, p_answer: (n * 3 + i) % 4 === 0 ? pick([..."ABCD"]) : g.correct_answer }))));
  }
  for (let i = 0; i < 8; i += 1) { const r = (await db(`rooms?id=eq.${room.id}`))[0]; if (r.status === "finished") break; await rpc("advance_room", { p_room_id: room.id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, tv); }

  // From the stored rows and the songs as they are in the libraries, without any code of the game.
  const rows = await stored(`answers?room_id=eq.${room.id}&order=id`), rounds = new Map((await db(`rounds?room_id=eq.${room.id}`)).map((r) => [r.id, r]));
  const library = await stored(`quiz_entries?creator=eq.${TAG}&order=id`), owners = new Map();
  for (const q of library) if (q.owner_id) owners.set(q.youtube_video_id, [...(owners.get(q.youtube_video_id) ?? []), q.owner_id]);
  const total = new Map(crew.map((p) => [p.player_id, 0])), halves = new Map(crew.map((p) => [p.player_id, 0]));
  let wrong = 0;
  for (const a of rows) {
    const g = game[rounds.get(a.round_id).round_number - 1], me = people[crew.findIndex((p) => p.player_id === a.player_id)];
    const wrote = (owners.get(g.youtube_video_id) ?? []).includes(me.id);
    const due = a.answer_text !== g.correct_answer ? 0 : wrote ? 75 : a.answered_after_ms >= 19000 ? 100 : Math.round(Math.round((100 + 50 * (1 - a.answered_after_ms / 19000)) * 100) / 100);
    if (due !== a.points) wrong += 1;
    total.set(a.player_id, total.get(a.player_id) + due); if (due === 75 && wrote) halves.set(a.player_id, halves.get(a.player_id) + 1);
  }
  check("50 rounds with 8 players: every stored point is right", wrong === 0 && rows.length > 330, `${rows.length} answers, ${[...halves.values()].join("+")} under the Muse's Rule`);
  check("somebody who did not bring the song but owns the same question is held to the rule too", [...halves.values()][2] > 0 && [...halves.values()][1] > 0 && rows.some((r) => r.rule === "authored" && r.points === 75));
  const truth = crew.map((p) => `${p.nickname} ${total.get(p.player_id)}`).sort();
  const seen = unpack((await rpc("host_state", { p_room_id: room.id }, tv)).data).state, tvList = buildLeaderboard(seen.players, seen.rounds, seen.answers);
  check("the TV's final ranking has these points", JSON.stringify(tvList.map((e) => `${e.nickname} ${e.score}`).sort()) === JSON.stringify(truth), tvList.map((e) => e.score).join(" "));
  let agree = true;
  for (const p of crew) { const s = unpack((await rpc("player_state", proof(p))).data).state; agree &&= JSON.stringify(buildLeaderboard(s.players, s.rounds, s.answers).map((e) => [e.nickname, e.score])) === JSON.stringify(tvList.map((e) => [e.nickname, e.score])); }
  check("and so has every phone, in the same order", agree);
}

try {
  await libraries();
  await consent();
  await selection();
  await shortages();
  await rule();
  await nobodys();
  await memory();
  await marathon();
} catch (error) {
  check("the test ran to its end", false, error.stack);
} finally {
  for (let i = 0; i < rooms.length; i += 40) await db(`rooms?id=in.(${rooms.slice(i, i + 40).join(",")})`, { method: "DELETE" });
  await db(`quiz_entries?creator=eq.${TAG}`, { method: "DELETE" });
  for (const { id } of accounts) await call(`/auth/v1/admin/users/${id}`, { method: "DELETE", admin: true });
  sql(`delete from public.songs s where not exists (select 1 from public.quiz_entries q where q.song_id = s.id) and s.identity_key like '%${TAG}%';`);
}
console.log(failures ? `\n${failures} failed` : "\nAll good.");
process.exit(failures ? 1 : 0);
