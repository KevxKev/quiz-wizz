// Checks rooms on the LOCAL database: eight players, joining at the same moment, removing, coming
// back, voting, privacy, late answers from the network, and the screens that belong to them.
// Needs `npm run db:start` and `npm run dev` running first.
//   npm run test:rooms                 everything except the marathon (about a minute)
//   npm run test:rooms -- --marathon   8 players × 50 rounds, every score calculated twice (a minute)
//   npm run test:rooms -- --marathon --lifelike   the same as people play it: answers and votes one
//                                      after the other, for a true picture of the network use (5 minutes)
// Another address: npm run test:rooms -- http://localhost:4101. Not at the same time as the other tests.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { followGame, holding, unpack } from "../lib/game-state.ts";
import { buildLeaderboard } from "../lib/room.ts";
import { STAND_IN_API } from "./youtube-stand-in.mjs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const BASE_URL = process.argv.find((a) => a.startsWith("http")) ?? env.NEXT_PUBLIC_SITE_URL;
if (new URL(API).hostname !== "127.0.0.1") throw new Error("This test only runs against the local database.");
const status = JSON.parse(execSync("npx supabase status --output json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
const SCREENSHOTS = "test-results/rooms";
mkdirSync(SCREENSHOTS, { recursive: true });

const startedAt = Date.now();
let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok " : "FAIL "} ${String(Math.round((Date.now() - startedAt) / 1000)).padStart(3)}s  ${label}${detail !== "" ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (fn, timeoutMs = 10000) => {
  for (const end = Date.now() + timeoutMs; ;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) return null;
    await sleep(100);
  }
};
const db = async (path, options = {}) => {
  const response = await fetch(`${API}/rest/v1/${path}`, { ...options, headers: { apikey: secretKey, "Content-Type": "application/json" } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 || response.status === 201 ? null : response.json();
};
/** One call as the outside world makes it; `pass`: a TV's guest pass. */
const rpc = async (name, body = {}, pass) => {
  const response = await fetch(`${API}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json", ...(pass && { Authorization: `Bearer ${pass}` }) }, body: JSON.stringify(body) });
  const text = await response.text(), value = text ? JSON.parse(text) : null;
  return response.ok ? { data: value } : { error: value?.message ?? String(response.status) };
};
const guests = [], rooms = [];
const newPass = async () => {
  const { user, access_token } = await (await fetch(`${API}/auth/v1/signup`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: "{}" })).json();
  guests.push(user.id);
  return access_token;
};
const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", newCode = () => Array.from({ length: 5 }, () => letters[Math.floor(Math.random() * 32)]).join("");
const openRoom = async (pass, replaces = null) => { const { data, error } = await rpc("open_room", { p_code: newCode(), p_replaces: replaces }, pass); if (error) throw new Error(error); rooms.push(data.id); return data; };
const enter = async (code, name) => (await rpc("enter_room", { p_code: code, p_nickname: name })).data;
const proof = (p) => ({ p_room_player_id: p.room_player_id, p_secret: p.secret });
const picture = async (p) => (await rpc("player_state", proof(p))).data;
const tvPicture = async (id, pass) => (await rpc("host_state", { p_room_id: id }, pass)).data;
const roomNow = async (id) => (await db(`rooms?id=eq.${id}`))[0];
const advance = async (id, pass) => { const r = await roomNow(id); return rpc("advance_room", { p_room_id: id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: null }, pass); };
/** Takes the game on until it is in this phase. */
const goTo = async (id, pass, wanted) => { for (let i = 0; i < 400; i += 1) { if ((await roomNow(id)).status === wanted) return; await advance(id, pass); } throw new Error(`never ${wanted}`); };
const comeBack = async (code, name, id, pass, allow = true) => {
  const { data: asked } = await rpc("request_return", { p_code: code, p_nickname: name });
  if (asked.error) return asked;
  const before = (await rpc("return_status", { p_request_id: asked.request_id, p_token: asked.token })).data;
  const answered = await rpc("answer_return", { p_room_id: id, p_request_id: asked.request_id, p_allow: allow }, pass);
  return { ...asked, before, answered, after: (await rpc("return_status", { p_request_id: asked.request_id, p_token: asked.token })).data };
};

/** Every score calculated here from the stored rows, without any of the game's own code. */
const allRows = async (path) => { const rows = []; for (;;) { const page = await db(`${path}&limit=1000&offset=${rows.length}`); rows.push(...page); if (page.length < 1000) return rows; } };
const trueRanking = async (id) => {
  const rounds = new Map((await db(`rounds?room_id=eq.${id}`)).map((r) => [r.id, r]));
  const people = new Map((await db(`room_players?room_id=eq.${id}&is_host=eq.false&removed_at=is.null`)).map((p) => [p.player_id, { name: p.nickname, score: 0, right: 0, ms: 0 }]));
  const rows = await allRows(`answers?room_id=eq.${id}&order=id`);
  for (const a of rows) {
    const r = rounds.get(a.round_id), p = people.get(a.player_id);
    if (!p || !["revealed", "closed"].includes(r.state) || a.answer_text !== r.correct_answer) continue;
    const bonusMs = (Math.max(5, r.clip_end_seconds - r.clip_start_seconds) + 4) * 1000;
    // The rule: 100, plus up to 50 for speed; first to hundredths, then to whole points.
    p.score += Math.round(Math.round((100 + 50 * Math.max(0, 1 - a.answered_after_ms / bonusMs)) * 100) / 100);
    p.right += 1;
    p.ms += a.answered_after_ms;
  }
  const average = (p) => (p.right ? Math.round(p.ms / p.right) : Infinity);
  return { answers: rows.length, list: [...people.values()].sort((a, b) => b.score - a.score || average(a) - average(b) || a.name.localeCompare(b.name, "en")).map((p) => `${p.name} ${p.score}`) };
};
const rankingIn = (state) => buildLeaderboard(state.players, state.rounds, state.answers).map((p) => `${p.nickname} ${p.score}`);
const asRanked = (raw) => rankingIn(unpack(raw).state);
/** A screen that goes on reading: it only asks for what it does not have, like the real ones. */
const follower = (name, args, pass) => {
  let held = null;
  return async () => {
    const { data, error } = await rpc(name, { ...args, ...holding(held) }, pass);
    if (error) throw new Error(error);
    const { state } = unpack(data, held);
    held = { state, people: data.people };
    return { raw: data, state };
  };
};
const tvFollower = (id, pass) => follower("host_state", { p_room_id: id }, pass), phoneFollower = (p) => follower("player_state", proof(p));
/** The same picture, whatever the order of its answers. What the screen keeps from the time when a
    round was the current one (its question, its song) may be more than a fresh reading brings. */
const alike = (a, b) => { const plain = (s) => ({ ...s, answers: [...s.answers].sort((x, y) => (x.id < y.id ? -1 : 1)), rounds: s.rounds.map(({ id, round_number, state, correct_answer, clip_start_seconds, clip_end_seconds }) => ({ id, round_number, state, correct_answer, clip_start_seconds, clip_end_seconds })) }); return same(plain(a), plain(b)); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 1. The database alone ───────────────────────────────────────────────────
async function roomRules() {
  const pass = await newPass(), other = await newPass();
  const { id, code } = await openRoom(pass);

  const crowd = await Promise.all(Array.from({ length: 40 }, (_, i) => enter(code, `Guest ${i + 1}`)));
  const inside = crowd.filter((p) => !p.error);
  check("40 phones join at the same moment: exactly 8 get in, the others hear that it is full", inside.length === 8 && crowd.filter((p) => p.error === "room_full").length === 32 && (await db(`room_players?room_id=eq.${id}&is_host=eq.false`)).length === 8, `${inside.length} in`);
  check("everyone got an identity of their own", new Set(inside.map((p) => p.secret)).size === 8 && new Set(inside.map((p) => p.player_id)).size === 8);
  const direct = await fetch(`${API}/rest/v1/room_players`, { method: "POST", headers: { apikey: secretKey, "Content-Type": "application/json" }, body: JSON.stringify({ room_id: id, player_id: inside[0].player_id, nickname: "Number 9" }) });
  check("the limit also holds for a row written straight into the table", !direct.ok);
  const [ann, ben, cid, dan, eve] = inside;

  check("a player already in a full room is read and may act as before", !(await picture(ann)).gone && !(await rpc("player_set_ready", { ...proof(ann), p_ready: true })).error);
  const full = await comeBack(code, ben.nickname, id, pass);
  check("a lost phone gets back into a full room, as the same player", full.after.status === "approved" && full.after.session.player_id === ben.player_id);
  check("the request changes nothing before the host agrees", full.before.status === "pending" && !full.before.session);
  check("the old session has ended", (await picture(ben)).gone === "replaced" && (await rpc("player_set_ready", { ...proof(ben), p_ready: true })).error === "not_in_room");
  const newBen = full.after.session;

  await rpc("remove_player", { p_room_id: id, p_room_player_id: cid.room_player_id }, pass);
  check("removing a player tells their phone and frees one place", (await picture(cid)).gone === "removed" && !(await enter(code, "Newcomer")).error && (await enter(code, "One more")).error === "room_full");
  const noRoom = await comeBack(code, cid.nickname, id, pass);
  check("a removed player cannot return while the room is full; the request stays open", noRoom.answered.error === "room_full" && noRoom.after.status === "pending");

  // Two old players are let back in while ten new phones try for the same two places.
  const race = await openRoom(pass), first = await Promise.all(Array.from({ length: 8 }, (_, i) => enter(race.code, `Early ${i + 1}`)));
  const [gone1, gone2] = first, back = [];
  for (const p of [gone1, gone2]) { await rpc("remove_player", { p_room_id: race.id, p_room_player_id: p.room_player_id }, pass); back.push((await rpc("request_return", { p_code: race.code, p_nickname: p.nickname })).data); }
  const [returned, late] = await Promise.all([
    Promise.all(back.map((q) => rpc("answer_return", { p_room_id: race.id, p_request_id: q.request_id, p_allow: true }, pass))),
    Promise.all(Array.from({ length: 10 }, (_, i) => enter(race.code, `Late ${i + 1}`))),
  ]);
  const present = await db(`room_players?room_id=eq.${race.id}&is_host=eq.false&removed_at=is.null`), came = returned.filter((a) => !a.error).length + late.filter((p) => !p.error).length;
  check("two returning and ten new players at the same moment: never more than eight", present.length === 8 && came === 2, `${present.length} in, ${came} let in`);
  const again = await Promise.all(first.slice(2).map((p) => comeBack(race.code, p.nickname, race.id, pass)));
  check("six lost phones come back at the same moment, each as itself, with nobody added", again.every((a, i) => a.after.session?.player_id === first[i + 2].player_id) && (await db(`room_players?room_id=eq.${race.id}&is_host=eq.false&removed_at=is.null`)).length === 8);

  console.log("\nWho may do what");
  const asked = (await rpc("request_return", { p_code: code, p_nickname: ann.nickname })).data;
  check("the player hears that somebody asks to play as them", (await picture(ann)).claimed === true);
  const forbidden = {
    "remove a player": await rpc("remove_player", { p_room_id: id, p_room_player_id: ann.room_player_id }, other),
    "approve a return": await rpc("answer_return", { p_room_id: id, p_request_id: asked.request_id, p_allow: true }, other),
    "approve their own return": await rpc("answer_return", { p_room_id: id, p_request_id: asked.request_id, p_allow: true }),
    "change the rounds": await rpc("host_set_rounds", { p_room_id: id, p_total_rounds: 50 }, other),
    "send everyone to the lobby": await rpc("host_to_lobby", { p_room_id: id }, other),
    "close the room by replacing it": await rpc("open_room", { p_code: newCode(), p_replaces: id }, other),
    "close the room": await rpc("close_room", { p_room_id: id }, other),
    "ask for the next song": await rpc("host_next_song", { p_room_id: id }, other),
    "replace a song": await rpc("host_replace_song", { p_room_id: id, p_video: "x" }, other),
    "answer with a guessed secret": await rpc("player_set_ready", { p_room_player_id: ann.room_player_id, p_secret: crypto.randomUUID(), p_ready: true }),
    "use one player's secret for another": await rpc("player_set_ready", { p_room_player_id: ann.room_player_id, p_secret: dan.secret, p_ready: true }),
    "call inner functions": await rpc("_find_room", { p_code: code }),
  };
  for (const [what, { error }] of Object.entries(forbidden)) check(`a stranger cannot ${what}`, Boolean(error), error?.slice(0, 40));
  check("a stranger's TV sees nothing of the room", same(await tvPicture(id, other), { gone: "room_closed" }) && !(await rpc("host_state", { p_room_id: id })).data?.room);
  check("asking without the token reveals nothing", (await rpc("return_status", { p_request_id: asked.request_id, p_token: crypto.randomUUID() })).data.status === "expired");
  await rpc("answer_return", { p_room_id: id, p_request_id: asked.request_id, p_allow: false }, pass);
  check("after REFUSE the player simply plays on", (await rpc("return_status", { p_request_id: asked.request_id, p_token: asked.token })).data.status === "refused" && !(await picture(ann)).gone && !(await picture(ann)).claimed);
  const tables = ["rooms", "room_players", "players", "rounds", "answers", "round_secrets", "player_secrets", "return_requests", "wrong_codes", "quiz_entries", "game_songs", "songs", "authored_questions", "profiles"];
  const seen = await Promise.all([undefined, other].flatMap((who) => tables.map(async (table) => { const r = await fetch(`${API}/rest/v1/${table}?select=*&limit=5`, { headers: { apikey: ANON, ...(who && { Authorization: `Bearer ${who}` }) } }); return r.ok && (await r.json()).length > 0 ? `${who ? "guest" : "nobody"}: ${table}` : null; })));
  check("no table can be read from outside: no codes, no answers, no secrets", seen.every((t) => t === null), seen.filter(Boolean).join());

  console.log("\nThe next song and closing the room");
  {
    const own = (await rpc("open_room", { p_code: newCode() }, pass)).data, guest = (await rpc("enter_room", { p_code: own.code, p_nickname: "Guest" })).data;
    const nextSong = async () => (await rpc("host_next_song", { p_room_id: own.id }, pass)).data;
    await rpc("start_game", { p_room_id: own.id, p_total_rounds: 5 }, pass);
    const early = await nextSong();
    await goTo(own.id, pass, "revealed");
    const [one, two] = [await nextSong(), await nextSong()];
    check("the TV learns the next song only during the reveal, and always the same one", early === null && Boolean(one?.youtube_video_id) && same(one, two));
    check("phones see no trace of it", !JSON.stringify(await picture(guest)).includes(one.youtube_video_id));
    await goTo(own.id, pass, "playing");
    const now = (await tvPicture(own.id, pass)), song = now.rounds.find((r) => r.id === now.room.current_round_id);
    check("the next round plays exactly that song", song.round_number === 2 && song.youtube_video_id === one.youtube_video_id && song.clip_start_seconds === one.clip_start_seconds);
    // A video that YouTube refuses.
    const list = () => db(`game_songs?room_id=eq.${own.id}&select=round_number,quiz_entry_id,youtube_video_id,translations&order=round_number`), replace = async (video) => (await rpc("host_replace_song", { p_room_id: own.id, p_video: video }, pass)).data;
    const fit = (before, after, n) => after.length === 5 && new Set(after.map((g) => g.quiz_entry_id)).size === 5 && after.every((g, i) => (g.round_number === i + 1) && (g.quiz_entry_id === before[i].quiz_entry_id) === (i !== n - 1));
    await goTo(own.id, pass, "clip_playing");
    let was = await list(), room = await roomNow(own.id);
    await rpc("submit_answer", { p_room_player_id: guest.room_player_id, p_secret: guest.secret, p_round_id: room.current_round_id, p_answer: "A" });
    check("a song is only replaced when it is the one that failed", (await replace("another")) === null && same(was, await list()));
    check("a refused video on the screen: the round begins again with another song, the others stay", Boolean((await replace(was[1].youtube_video_id))?.round_id) && fit(was, await list(), 2));
    const fresh = await roomNow(own.id), rows = await db(`rounds?room_id=eq.${own.id}&select=id,round_number&order=round_number`);
    check("same number, new question, nobody has answered it", fresh.status === "playing" && fresh.current_round_number === 2 && fresh.current_round_id !== room.current_round_id && rows.length === 2 && (await db(`answers?round_id=eq.${fresh.current_round_id}`)).length === 0);
    check("the second report of the same video changes nothing", (await replace(was[1].youtube_video_id)) === null && (await roomNow(own.id)).current_round_id === fresh.current_round_id);
    await goTo(own.id, pass, "revealed");
    was = await list();
    const other3 = await replace(was[2].youtube_video_id);
    check("a refused video on standby: the next round has another song and this one goes on", other3?.after_round === fresh.current_round_id && fit(was, await list(), 3) && other3.youtube_video_id === (await list())[2].youtube_video_id && (await roomNow(own.id)).status === "revealed");
    // What this TV was refused tonight is not drawn again: only one song is left to choose.
    const free = (await db("quiz_entries?owner_id=is.null&is_active=eq.true&select=youtube_video_id")).map((q) => q.youtube_video_id), now3 = await list(), rest = free.filter((v) => !now3.some((g) => g.youtube_video_id === v));
    const left = (await rpc("host_replace_song", { p_room_id: own.id, p_video: now3[2].youtube_video_id, p_refused: rest.slice(1) }, pass)).data;
    check("a video refused earlier tonight is not drawn again", left?.youtube_video_id === rest[0], `${rest.length} to choose from`);
    check("closing twice is harmless", !(await rpc("close_room", { p_room_id: own.id }, pass)).error && !(await rpc("close_room", { p_room_id: own.id }, pass)).error);
    check("a closed room tells its phones", (await picture(guest)).gone === "room_closed" && (await rpc("enter_room", { p_code: own.code, p_nickname: "Late" })).data?.error === "room_not_found");
  }

  console.log("\nRemoving and returning, in every part of the game");
  for (const p of inside.slice(5)) await rpc("remove_player", { p_room_id: id, p_room_player_id: p.room_player_id }, pass);
  const newcomer = (await tvPicture(id, pass)).players.find((p) => p.nickname === "Newcomer");
  await rpc("remove_player", { p_room_id: id, p_room_player_id: newcomer.id }, pass);
  // Now Ann, Ben, Dan and Eve.
  let players = { ann, ben: newBen, dan, eve };
  await rpc("start_game", { p_room_id: id, p_total_rounds: 5 }, pass);
  const hidden = await picture(ann);
  check("phones do not know the question before it is asked", hidden.room.status === "playing" && !JSON.stringify(hidden.rounds).includes("answer_options"));
  await goTo(id, pass, "clip_playing");
  const truth = async () => { const r = await roomNow(id); return { roundId: r.current_round_id, right: (await db(`round_secrets?round_id=eq.${r.current_round_id}`))[0].correct_answer }; };
  const answer = (p, roundId, letter) => rpc("submit_answer", { ...proof(p), p_round_id: roundId, p_answer: letter });
  let { roundId, right } = await truth();
  await Promise.all([answer(players.ann, roundId, right), answer(players.ben, roundId, right)]);
  const early = JSON.stringify(await picture(players.dan));
  check("during the question no phone learns the answer or who chose what", !early.includes("youtube_video_id") && (await picture(players.dan)).answers.length === 0 && (await picture(players.dan)).rounds[0].correct_answer === null);
  const back1 = await comeBack(code, players.ben.nickname, id, pass);
  players.ben = back1.after.session;
  check("returning during a question keeps the locked answer", (await picture(players.ben)).answers.some(([, who, letter]) => who === players.ben.player_id && letter === right) && (await answer(players.ben, roundId, right === "A" ? "B" : "A")).data.answer_text === right);
  await rpc("remove_player", { p_room_id: id, p_room_player_id: eve.room_player_id }, pass);
  await answer(players.dan, roundId, right);
  const waiting = await tvPicture(id, pass);
  check("a removed player is not waited for: every remaining player has answered", waiting.players.length === 3 && waiting.players.every((p) => waiting.answers.some(([, who]) => who === p.player_id)));
  check("a removed player cannot answer any more", (await answer(eve, roundId, right)).error === "not_in_room");
  await goTo(id, pass, "revealed");
  await rpc("player_vote_worthy", { ...proof(players.ann), p_worthy: true });
  const back2 = await comeBack(code, players.ann.nickname, id, pass);
  players.ann = back2.after.session;
  check("returning during the reveal keeps the vote", (await picture(players.ann)).players.find((p) => p.player_id === players.ann.player_id).worthy_vote === true);
  check("one of three votes is not enough for the full song, one of two is", await (async () => {
    await rpc("remove_player", { p_room_id: id, p_room_player_id: players.dan.room_player_id }, pass);
    await advance(id, pass);
    return (await roomNow(id)).status === "worthy_playing";
  })());
  const back3 = await comeBack(code, players.dan.nickname, id, pass);
  players.dan = back3.after.session;
  const mine = (raw, p) => asRanked(raw).find((line) => line.startsWith(`${p.nickname} `));
  check("a removed player who returns has their points again", players.dan && Number(mine(await picture(players.dan), players.dan).split(" ").pop()) >= 100, mine(await picture(players.dan), players.dan));
  await goTo(id, pass, "clip_playing");
  ({ roundId, right } = await truth());
  await answer(players.dan, roundId, right);
  await goTo(id, pass, "finished");
  const final = await trueRanking(id);
  check("after all of this TV and phones agree with an independent calculation", same(asRanked(await tvPicture(id, pass)), final.list) && same(asRanked(await picture(players.ann)), final.list), final.list.join(", "));

  await rpc("player_set_ready", { ...proof(players.ann), p_ready: true });
  await rpc("player_set_ready", { ...proof(players.ben), p_ready: true });
  await rpc("remove_player", { p_room_id: id, p_room_player_id: players.dan.room_player_id }, pass);
  const hall = await tvPicture(id, pass);
  check("removed from the results: the ranking stays, but the rematch no longer waits for them", same(asRanked(hall), final.list) && hall.players.filter((p) => !p.removed).every((p) => p.is_ready) && hall.players.filter((p) => p.removed).length === 1);
  const back4 = await comeBack(code, players.ann.nickname, id, pass);
  players.ann = back4.after.session;
  check("returning in the results keeps the vote for another game and the score", (await picture(players.ann)).players.find((p) => p.player_id === players.ann.player_id).is_ready && same(asRanked(await picture(players.ann)), final.list));

  // Nobody is removed for being away.
  await db(`room_players?id=eq.${players.ben.room_player_id}`, { method: "PATCH", body: JSON.stringify({ joined_at: new Date(Date.now() - 5 * 3600e3).toISOString() }) });
  await rpc("start_game", { p_room_id: id, p_total_rounds: 5 }, pass);
  await goTo(id, pass, "finished");
  check("a silent phone stays in the game until the host removes it", (await tvPicture(id, pass)).players.some((p) => p.nickname === players.ben.nickname));

  const next = await openRoom(pass, id);
  check("opening a new room closes the old one for its players", (await picture(players.ann)).gone === "room_closed" && (await enter(code, "Too late")).error === "room_not_found" && !(await enter(next.code, "Early bird")).error);

  // How long a game is: the four choices of the TV, and nothing else.
  const chosen = await openRoom(pass), lengths = [];
  for (const n of [5, 12, 25, 50]) lengths.push(!(await rpc("host_set_rounds", { p_room_id: chosen.id, p_total_rounds: n }, pass)).error && (await roomNow(chosen.id)).total_rounds === n);
  check("the TV may choose 5, 12, 25 or 50 songs, and no other number", lengths.every(Boolean) && (await rpc("host_set_rounds", { p_room_id: chosen.id, p_total_rounds: 13 }, pass)).error === "rounds_invalid");
  await enter(chosen.code, "Dozen");
  await rpc("start_game", { p_room_id: chosen.id, p_total_rounds: 12 }, pass);
  let last = 0;
  for (; last < 20 && (await roomNow(chosen.id)).status !== "finished"; last += 1) { const { current_round_number: n } = await roomNow(chosen.id); await goTo(chosen.id, pass, "revealed"); await advance(chosen.id, pass); for (let i = 0; i < 6; i += 1) { const now = await roomNow(chosen.id); if (now.status === "finished" || now.current_round_number !== n) break; await advance(chosen.id, pass); } }
  check("a game of 12 songs ends after the twelfth", last === 12 && (await roomNow(chosen.id)).current_round_number === 12, `${last} songs`);

  // The Worthy celebration that comes by itself after seven rounds without one.
  const quiet = await openRoom(pass);
  await enter(quiet.code, "Silent");
  await rpc("start_game", { p_room_id: quiet.id, p_total_rounds: 25 }, pass);
  let without = 0;
  for (; without < 20 && (await roomNow(quiet.id)).status !== "worthy_playing";) { await goTo(quiet.id, pass, "revealed"); await advance(quiet.id, pass); without += 1; }
  check("after seven rounds without a Worthy song the eighth is celebrated", without === 8, `round ${without}`);
}

async function guessing() {
  console.log("\nGuessing codes");
  await db("wrong_codes?at=gte.2000-01-01", { method: "DELETE" });
  const pass = await newPass(), { code } = await openRoom(pass);
  for (let i = 0; i < 12; i += 1) await enter(newCode(), "Party guest");
  check("a party that types a dozen wrong codes still gets in", !(await enter(code, "Clumsy")).error);
  const tries = [];
  for (let i = 0; i < 70; i += 1) tries.push(await rpc("enter_room", { p_code: newCode(), p_nickname: "Guesser" }));
  check("a machine that tries many is stopped", tries.at(-1).error === "too_many_codes" && (await rpc("enter_room", { p_code: code, p_nickname: "Guesser" })).error === "too_many_codes", `after ${tries.findIndex((t) => t.error) + 12}`);
  await db("wrong_codes?at=gte.2000-01-01", { method: "DELETE" });
}

async function lighterReadings() {
  const pass = await newPass(), { id, code } = await openRoom(pass), elsewhere = await openRoom(await newPass());
  const ida = await enter(code, "Ida"), jon = await enter(code, "Jon");
  await enter(elsewhere.code, "Somebody");
  const tv = tvFollower(id, pass), phone = phoneFollower(ida);
  await tv(); await phone();
  await rpc("start_game", { p_room_id: id, p_total_rounds: 5 }, pass);
  let wrong = 0, readings = 0, leaks = 0, finished = null, repeated = 0;
  const compare = async () => {
    const [a, b, fullTv, fullPhone] = await Promise.all([tv(), phone(), tvPicture(id, pass), picture(ida)]);
    readings += 1;
    if (!alike(a.state, unpack(fullTv).state) || !alike(b.state, unpack(fullPhone).state)) wrong += 1;
    // Whatever a phone says it has, it hears no more than one that says nothing.
    const now = fullPhone.room, open = fullPhone.rounds.find((d) => d.id === now.current_round_id);
    if (["playing", "clip_playing"].includes(now.status)) for (const p_round of [now.current_round_id, elsewhere.id, crypto.randomUUID(), finished]) {
      const { data } = await rpc("player_state", { ...proof(ida), p_round }), mine = data.rounds.find((d) => d.id === open.id);
      if (mine.correct_answer !== null || JSON.stringify(data).includes("youtube_video_id") || !same(mine, open) || data.answers.some(([n, who]) => n === mine.round_number && who !== ida.player_id)) leaks += 1;
    }
    if (a.raw.from && a.raw.rounds.some((d) => d.round_number <= a.raw.from && d.id !== a.raw.room.current_round_id)) repeated += 1;
    finished = a.state.rounds.findLast((d) => d.state === "closed")?.id ?? null;
  };
  for (let i = 0; i < 60; i += 1) {
    const r = await roomNow(id);
    if (r.status === "finished") break;
    if (r.status === "clip_playing") { await compare(); for (const [n, p] of [ida, jon].entries()) await rpc("submit_answer", { ...proof(p), p_round_id: r.current_round_id, p_answer: "ABCD"[(i + n) % 4] }); }
    if (r.current_round_number === 3 && r.status === "revealed") { await rpc("remove_player", { p_room_id: id, p_room_player_id: jon.room_player_id }, pass); await compare(); Object.assign(jon, (await comeBack(code, "Jon", id, pass)).after.session); }
    await compare();
    await advance(id, pass);
  }
  await compare();
  check("reading only what is new gives the same picture as reading everything, on TV and phone, in every phase", wrong === 0 && readings > 15, `${readings} moments`);
  check("finished rounds are not sent again", repeated === 0);
  check("no phone learns more by claiming to have other rounds", leaks === 0);
  const before = finished;
  await rpc("start_game", { p_room_id: id, p_total_rounds: 5 }, pass);
  const again = await tv(), again2 = await phone();
  check("a rematch is read from its beginning", again.raw.from === 0 && again2.raw.from === 0 && alike(again.state, unpack(await tvPicture(id, pass)).state) && !again.state.rounds.some((d) => d.id === before));
  const old = (await rpc("host_state", { p_room_id: id, p_known: null }, pass)).data;
  check("the version before this one can still read", old.from === 0 && Array.isArray(old.players) && old.players.length === 2);
}

// ── 2. Late and lost answers from the network ───────────────────────────────
async function lateAnswers() {
  const snapshot = (n) => ({ revision: n, state: { revision: n } });
  const run = async (script, { announce = [], numbers = [], ms = 1200, everyMs = 100000 } = {}) => {
    const shown = [], online = [];
    let calls = 0;
    const game = followGame({ everyMs, onState: (s) => shown.push(s.revision), onGone: (why) => shown.push(why), onOnline: (ok) => { if (online.at(-1) !== ok) online.push(ok); },
      read: async () => { const [delay, what] = script[Math.min(calls++, script.length - 1)]; await sleep(delay); if (what instanceof Error) throw what; return what; } });
    void game.refresh();
    for (const at of announce) setTimeout(() => void game.refresh(), at);
    for (const [at, revision] of numbers) setTimeout(() => game.announce(revision), at);
    await sleep(ms);
    game.stop();
    return { shown, online, calls };
  };
  const [late, lost, stormy, gone, known, newer] = await Promise.all([
    // The first answer (5) needs 2.4 s; a second reading, begun meanwhile, already brought 9.
    run([[2400, snapshot(5)], [50, snapshot(9)]], { announce: [1600], ms: 3200 }),
    run([[10, new Error("Failed to fetch")], [10, new Error("Failed to fetch")], [10, snapshot(3)]], { ms: 2600 }),
    run([[60, snapshot(1)], [60, snapshot(4)], [60, snapshot(3)], [60, snapshot(4)], [60, snapshot(8)]], { announce: [5, 10, 15, 20, 90, 100, 200, 300, 400], ms: 900 }),
    run([[10, snapshot(1)], [10, { gone: "removed" }], [10, snapshot(7)]], { announce: [100, 200, 300], ms: 600 }),
    // Announcements 1 to 4 are about pictures it has; so is 5, which arrives while 5 is being read.
    run([[10, snapshot(4)], [100, snapshot(5)]], { numbers: [[50, 1], [60, 4], [100, 5], [120, 5], [130, 3]], ms: 600 }),
    // Number 6 is announced while an older picture is on its way: it is fetched afterwards.
    run([[100, snapshot(5)], [20, snapshot(6)]], { numbers: [[30, 6], [40, 6]], ms: 600 }),
  ]);
  check("an older picture that arrives late is thrown away", same(late.shown, [9]), late.shown.join());
  check("a lost connection is told, retried, and told again when it is back", same(lost.online, [false, true]) && same(lost.shown, [3]));
  check("many announcements at once never lead backwards and do not pile up", stormy.shown.every((n, i, all) => i === 0 || n > all[i - 1]) && stormy.shown.at(-1) === 8 && stormy.calls <= 9, `${stormy.shown.join()} in ${stormy.calls} readings`);
  check("what is on the screen already is not read again when it is announced", known.calls === 2 && same(known.shown, [4, 5]), `${known.calls} readings`);
  check("an announced picture is always fetched", newer.calls === 2 && same(newer.shown, [5, 6]), `${newer.calls} readings`);
  check("after a farewell nothing more is shown", same(gone.shown, [1, "removed"]), gone.shown.join());
}

// ── 3. The screens ──────────────────────────────────────────────────────────
let browser;
const contacted = new Set();
const openScreen = async (viewport, { phone = false, scene = "?scene=off" } = {}) => {
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  await context.route(/supabase\.(co|com|in)\//, (route) => route.abort());
  await context.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN_API }));
  context.on("request", (request) => contacted.add(new URL(request.url()).host));
  const page = await context.newPage();
  // A wake lock that writes down what happens to it; Chrome gives none to a hidden window.
  await page.addInitScript(() => {
    window.__awake = { held: 0, asked: 0 };
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => {
      window.__awake.asked += 1; window.__awake.held += 1;
      const lock = { released: false, release: async () => { if (!lock.released) { lock.released = true; window.__awake.held -= 1; } } };
      window.__awake.last = lock;
      return lock;
    } } });
  });
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.scene = scene;
  return page;
};
const sees = (page, text, timeout = 10000) => page.getByText(text).first().waitFor({ timeout }).then(() => true, () => false);
const press = (page, name) => page.getByRole("button", { name }).first().click({ timeout: 10000 });
const createRoom = async (tv) => {
  await tv.goto(`${BASE_URL}/host${tv.scene}`);
  await press(tv, "CREATE ROOM");
  const code = await codeOn(tv), [{ id, host_user_id }] = await db(`rooms?code=eq.${code}&select=id,host_user_id`);
  rooms.push(id);
  guests.push(host_user_id);
  return { code, id };
};
const codeOn = (tv, not) => until(async () => { const code = (await tv.locator("body").innerText()).match(/ROOM CODE\s+([A-Z2-9]{5})\b/)?.[1]; return code !== not && code; }, 15000);
const join = async (phone, code, name) => {
  await phone.goto(`${BASE_URL}/join?room=${code}`);
  await phone.getByPlaceholder("Enter nickname").fill(name);
  await press(phone, /enter olympus/i);
};

async function screens() {
  const tv = await openScreen({ width: 1600, height: 900 }), small = { width: 390, height: 844 };
  const { code, id } = await createRoom(tv);
  const ada = await openScreen(small, { phone: true }), max = await openScreen(small, { phone: true });
  await Promise.all([join(ada, code, "Ada"), join(max, code, "Max")]);
  await Promise.all([ada, max].map((p) => p.waitForURL("**/answer")));
  check("two phones are in the lobby", await sees(tv, "Ada") && await sees(tv, "Max") && await sees(ada, /I.M READY/) && await sees(max, /I.M READY/));
  check("the TV and the phones stay awake", await until(async () => (await Promise.all([tv, ada, max].map((p) => p.evaluate(() => window.__awake.held)))).every((n) => n === 1), 4000));
  await ada.evaluate(() => { const lock = window.__awake.last; lock.released = true; window.__awake.held -= 1; document.dispatchEvent(new Event("visibilitychange")); });
  check("the screen is kept awake again after the tab comes back", await until(() => ada.evaluate(() => window.__awake.held === 1), 3000));
  const qr = () => tv.locator("svg[role=img], [aria-label*='QR']").first().innerHTML();
  const firstQr = await qr();

  console.log("\nA player loses their phone");
  await rpc("player_set_ready", proofOf(await sessionOn(ada), true));
  const spare = await openScreen(small, { phone: true });
  await join(spare, code, "ada");
  check("the name is not given away: the phone asks who it is", await sees(spare, /already on Olympus/));
  await press(spare, "THAT'S ME");
  const number = await until(async () => (await spare.locator("main").innerText()).match(/\b\d{2}\b/)?.[0]);
  check("the phone and the TV show the same number", number && await sees(tv, /asks to return/) && await until(async () => (await tv.getByRole("alertdialog").innerText()).includes(number)), number);
  await tv.screenshot({ path: `${SCREENSHOTS}/return-tv.png` });
  await spare.screenshot({ path: `${SCREENSHOTS}/return-phone.png` });
  check("the real player is warned", await sees(ada, /asks the host to play as you/));
  await spare.reload();
  check("reloading while waiting keeps the same number", await sees(spare, number));
  await press(tv, "LET IN");
  await spare.waitForURL("**/answer", { timeout: 15000 });
  check("the new phone goes on as Ada, still ready", await sees(spare, "READY ✓"));
  check("the old phone says where the game went", await sees(ada, "You play on another phone"));
  check("the old phone may sleep now", await until(() => ada.evaluate(() => window.__awake.held === 0), 3000));

  console.log("\nThe host removes a player");
  await press(tv, "PLAYERS");
  await tv.getByRole("button", { name: "Remove Max" }).click();
  await tv.screenshot({ path: `${SCREENSHOTS}/remove.png` });
  await press(tv, "KEEP");
  check("KEEP changes nothing", (await db(`room_players?room_id=eq.${id}&removed_at=not.is.null`)).length === 0);
  await tv.getByRole("button", { name: "Remove Max" }).click();
  await tv.getByRole("button", { name: "REMOVE", exact: true }).last().click();
  check("the phone hears it and has a way back", await sees(max, "The host removed you") && await max.getByRole("link", { name: "JOIN AGAIN" }).isVisible());
  await max.screenshot({ path: `${SCREENSHOTS}/removed-phone.png` });
  await max.getByRole("link", { name: "JOIN AGAIN" }).click();
  await max.getByPlaceholder("Enter nickname").fill("Max");
  await press(max, /enter olympus/i);
  await press(max, "THAT'S ME");
  await sees(tv, /asks to return/);
  await press(tv, "REFUSE");
  check("REFUSE leads back to the invitation, with an explanation", await sees(max, /did not let you in/));

  console.log("\nA slow and broken network");
  await tv.keyboard.press("Escape");
  await press(tv, "START GAME");
  await tv.getByRole("button", { name: "START ANYWAY" }).click({ timeout: 1500 }).catch(() => {}); // asked when somebody is not ready
  // Every third reading of the TV hangs for up to four seconds, while the game goes on quickly.
  let reading = 0;
  await tv.context().route(/rpc\/host_state/, async (route) => { reading += 1; if (reading % 3 === 0) { const answer = await route.fetch().catch(() => null); await sleep(2000 + Math.random() * 2000); if (answer) await route.fulfill({ response: answer }).catch(() => {}); } else await route.continue().catch(() => {}); });
  await tv.evaluate(() => {
    window.__seen = [];
    let last = "";
    const look = () => { const stage = document.querySelector("[data-phase]"), n = document.body.innerText.match(/ROUND\s+(\d+)|FINAL ROUND/), now = stage ? `${n ? n[1] ?? 5 : "?"}:${stage.dataset.phase}` : ""; if (now && now !== last) { last = now; window.__seen.push(now); } requestAnimationFrame(look); };
    look();
  });
  for (const end = Date.now() + 16000; Date.now() < end && (await roomNow(id)).status !== "finished";) {
    const r = await roomNow(id);
    await db(`rooms?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ phase_ends_at: new Date(Date.now() + 700).toISOString() }) });
    await until(async () => { const now = await roomNow(id); return now.status !== r.status || now.current_round_id !== r.current_round_id; }, 5000);
  }
  await tv.context().unroute(/rpc\/host_state/);
  const order = ["opening", "intro", "question", "reveal", "worthy"], steps = (await tv.evaluate(() => window.__seen)).map((s) => s.split(":")).filter(([n]) => n !== "?").map(([n, p]) => Number(n) * 10 + order.indexOf(p));
  check("with late answers the TV never goes back to an earlier scene", steps.length > 4 && steps.every((n, i) => i === 0 || n >= steps[i - 1]), `${steps.length} scenes`);

  await tv.context().setOffline(true);
  await spare.context().setOffline(true);
  check("TV and phone say that the connection is lost", await sees(tv, /Connection lost/, 12000) && await sees(spare, /Connection lost/, 12000));
  await tv.screenshot({ path: `${SCREENSHOTS}/offline-tv.png` });
  await tv.context().setOffline(false);
  await spare.context().setOffline(false);
  check("and that it is back", (await Promise.all([tv, spare].map((p) => sees(p, "Connected again", 12000)))).every(Boolean));
  const words = (await tv.locator("body").innerText()) + (await spare.locator("body").innerText());
  check("no screen speaks of technical things", !/supabase|env|undefined|null|iframe|NEXT_/i.test(words));

  console.log("\nA new room");
  await rpcAsTv(tv, "host_to_lobby", { p_room_id: id });
  await press(tv, "NEW ROOM");
  check("NEW ROOM asks first, because someone is in the room", await sees(tv, "Open a new room?"));
  await tv.screenshot({ path: `${SCREENSHOTS}/new-room.png` });
  await press(tv, "KEEP THIS ROOM");
  check("KEEP THIS ROOM keeps it", (await codeOn(tv)) === code && (await roomNow(id)).closed_at === null);
  await press(tv, "NEW ROOM");
  await press(tv, "OPEN NEW ROOM");
  const second = await codeOn(tv, code);
  rooms.push((await db(`rooms?code=eq.${second}&select=id`))[0].id);
  check("the new room is there and its players hear that the old one closed", Boolean(second) && await sees(spare, "This room has closed"), second);
  check("the QR code changed with the room", (await qr()) !== firstQr);
  check("no screen had an error", [tv, ada, max, spare].every((p) => p.problems.length === 0), [tv, ada, max, spare].flatMap((p) => p.problems)[0]);
}
const sessionOn = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiz-wizz-player-session")));
const proofOf = (s, ready) => ({ p_room_player_id: s.roomPlayerId, p_secret: s.secret, ...(ready !== undefined && { p_ready: ready }) });
const rpcAsTv = async (tv, name, body) => rpc(name, body, await tv.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.endsWith("-auth-token"))[1]).access_token));

/** A full room on the TV and on phones: nothing important may be out of reach. */
async function fullHouse() {
  const tv = await openScreen({ width: 1280, height: 720 });
  const { code, id } = await createRoom(tv);
  const crowd = await Promise.all(Array.from({ length: 7 }, (_, i) => enter(code, `Maximilian XX ${i + 10}`)));
  const phone = await openScreen({ width: 360, height: 640 }, { phone: true }), late = await openScreen({ width: 360, height: 640 }, { phone: true });
  await join(phone, code, "Last one");
  await phone.waitForURL("**/answer");
  check("the TV counts 8 / 8", await until(async () => /\b8\s*\/\s*8\b/.test(await tv.locator("body").innerText())), crowd.filter((p) => p.error).length);
  await tv.screenshot({ path: `${SCREENSHOTS}/lobby-8.png` });
  await join(late, code, "Too many");
  check("player 9 reads that Olympus is full", await sees(late, /Olympus is full/));
  await late.screenshot({ path: `${SCREENSHOTS}/full-phone.png` });
  await phone.reload();
  check("a reload in a full room needs nobody's help", await sees(phone, /I.M READY/));
  await phone.goto(`${BASE_URL}/join?room=${code}`);
  await press(phone, /enter olympus/i);
  await phone.waitForURL("**/answer");
  check("scanning the code again leads back in as the same player", await sees(phone, "Last one") && (await db(`room_players?room_id=eq.${id}&is_host=eq.false`)).length === 8);
  await press(tv, "PLAYERS");
  const buttons = tv.getByRole("button", { name: /^Remove / });
  check("all 8 can be removed from the list", (await buttons.count()) === 8 && await buttons.last().scrollIntoViewIfNeeded().then(() => true));
  await tv.screenshot({ path: `${SCREENSHOTS}/players-8.png` });
  await press(tv, "CLOSE");
  await press(tv, "START GAME");
  await tv.getByRole("button", { name: "START ANYWAY" }).click({ timeout: 1500 }).catch(() => {}); // asked when somebody is not ready
  check("the game starts with 8", await until(async () => (await roomNow(id)).status !== "lobby", 6000));
}

// ── 4. The marathon ─────────────────────────────────────────────────────────
const LIFELIKE = process.argv.includes("--lifelike");
async function marathon() {
  const tv = await openScreen({ width: 1600, height: 900 }), small = { width: 390, height: 844 };
  const { code, id } = await createRoom(tv);
  const people = await Promise.all(Array.from({ length: 6 }, (_, i) => enter(code, `Bot ${i + 1}`)));
  const phones = [await openScreen(small, { phone: true }), await openScreen(small, { phone: true })];
  for (const [i, phone] of phones.entries()) { await join(phone, code, `Human ${i + 1}`); await phone.waitForURL("**/answer"); people.push(null); }
  // What the TV and one phone download from the database (uncompressed) and by live connection.
  const traffic = [tv, phones[0]].map((page) => {
    const sum = { requests: 0, bytes: 0, live: 0 };
    page.on("requestfinished", async (request) => { if (request.url().startsWith(`${API}/rest`)) { sum.requests += 1; try { sum.bytes += (await request.response()).ok() ? (await (await request.response()).body()).length : 0; } catch { /* the page has closed */ } } });
    page.on("websocket", (socket) => { if (socket.url().includes("/realtime/")) socket.on("framereceived", ({ payload }) => { sum.live += payload.length; }); });
    return sum;
  });
  const token = await tv.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.endsWith("-auth-token"))[1]).access_token);
  await rpc("start_game", { p_room_id: id, p_total_rounds: 50 }, token);
  const readers = [tvFollower(id, token), ...people.filter(Boolean).map(phoneFollower)], humans = await Promise.all(phones.map(async (phone) => { const s = await sessionOn(phone); return phoneFollower({ room_player_id: s.roomPlayerId, secret: s.secret }); }));
  let worthies = 0, wrongRounds = 0, slowest = 0;
  for (let number = 1; number <= 50; number += 1) {
    const r = await until(async () => { const now = await roomNow(id); if (now.current_round_number === number && now.status === "clip_playing") return now; if (now.status === "playing" || now.status === "worthy_playing" || now.status === "revealed") await advance(id, token); return null; }, 20000);
    if (!r) throw new Error(`round ${number} did not start`);
    const right = (await db(`round_secrets?round_id=eq.${r.current_round_id}`))[0].correct_answer, wrong = right === "A" ? "B" : "A";
    // The better the bot's number, the more often it is right; all at the same moment.
    const sent = Promise.all(people.filter(Boolean).map(async (p, i) => { await sleep(LIFELIKE ? ((i * 7 + number * 5) % 22) * 130 : (i * 7 + number * 13) % 160); return rpc("submit_answer", { ...proof(p), p_round_id: r.current_round_id, p_answer: (i * 31 + number * 17) % 24 >= i * 2.8 ? right : wrong }); }));
    await Promise.all(phones.map((phone, i) => phone.getByRole("button", { name: new RegExp(`^${(number + i) % 5 ? right : wrong}\\s`) }).click({ timeout: 8000 })));
    if ((await sent).some((a) => a.error)) check(`round ${number}: every answer accepted`, false, JSON.stringify((await sent).find((a) => a.error)));
    const since = Date.now();
    if (!await until(async () => (await roomNow(id)).status !== "clip_playing", 5000)) check(`round ${number} closes as soon as everyone has answered`, false);
    slowest = Math.max(slowest, Date.now() - since);
    const truth = await trueRanking(id);
    const pictures = await Promise.all([...readers, ...humans].map(async (read) => rankingIn((await read()).state)));
    if (truth.answers !== number * 8 || !pictures.every((list) => same(list, truth.list))) { wrongRounds += 1; check(`round ${number}: TV and all 8 phones have the true scores`, false, `${truth.answers} answers; ${pictures.map((l) => l.findIndex((x, i) => x !== truth.list[i])).join()}; ${JSON.stringify(pictures[0].filter((x, i) => x !== truth.list[i]).slice(0, 3))} instead of ${JSON.stringify(truth.list.filter((x, i) => x !== pictures[0][i]).slice(0, 3))}`); }
    if (number === 50) await until(async () => (await tv.locator("[aria-label=Standings]").innerText().catch(() => "")).length > 0, 4000);
    if (number % 10 === 0) console.log(`       round ${number}: ${truth.answers} answers, leader ${truth.list[0]}`);
    // The TV itself decides that the round is over; the marathon only shortens the reveal.
    await until(async () => (await roomNow(id)).status === "revealed", 3000);
    // Three of them vote for hearing the whole song: not enough for it.
    if (LIFELIKE) for (const p of people.slice(0, 3)) { await rpc("player_vote_worthy", { ...proof(p), p_worthy: true }); await sleep(180); }
    await advanceNaming(id, token);
    if ((await roomNow(id)).status === "worthy_playing") { worthies += 1; await advanceNaming(id, token); }
  }
  for (const [i, name] of ["TV", "one phone"].entries()) console.log(`       network, ${name}: ${traffic[i].requests} readings, ${(traffic[i].bytes / 1e6).toFixed(2)} MB; live messages ${(traffic[i].live / 1e6).toFixed(2)} MB`);
  const truth = await trueRanking(id);
  check("50 rounds with 8 players: 400 answers stored", truth.answers === 400, truth.answers);
  check("after every single round, TV and all 8 phones had the true scores and ranking", wrongRounds === 0);
  check("rounds close at once when the last answer is in", slowest < 1500, `slowest ${slowest} ms`);
  check("the Worthy celebration came by itself after every seven rounds without", worthies === 6, worthies);
  const room = await until(async () => { const r = await roomNow(id); return r.status === "finished" && r; }, 5000);
  check("the stored champion is the true champion", room?.winner_name === truth.list[0].replace(/ \d+$/, ""), room?.winner_name);
  const shownOn = async (page) => (await page.locator("body").innerText()).replace(/,/g, "").replace(/\s+/g, " ");
  await tv.locator("[aria-label='Final ranking'][data-shown]").waitFor({ timeout: 45000 }).catch(() => {});
  // First to third stand on the podium; the others stand in the list beside it.
  const listed = new Map();
  await until(async () => { for (const row of await tv.locator("[aria-label='Final ranking'] li, [aria-label=Podium] > *").allInnerTexts()) { const text = row.replace(/,/g, "").replace(/\s+/g, " ").trim(), at = text.match(/^(\d+) /)?.[1]; if (at) listed.set(Number(at), text); } return listed.size >= 5; }, 30000);
  const podium = (await tv.locator("[aria-label=Podium]").innerText()).replace(/,/g, "").replace(/\s+/g, " ");
  check("the TV's final ranking lists all 8, in the true order with the true scores", truth.list.every((line, i) => (i < 3 ? podium.includes(line) : listed.get(i + 1) === `${i + 1} ${line}`)), `${listed.size} rows and the podium`);
  for (const [i, phone] of phones.entries()) {
    const place = truth.list.findIndex((line) => line.startsWith(`Human ${i + 1} `)), score = truth.list[place].split(" ").pop();
    const good = await until(async () => { const text = await shownOn(phone); return text.includes(`${score} pts`) && (place === 0 ? /You are the champion/.test(text) : text.includes(`${place + 1} of 8`)); }, 8000);
    check(`Human ${i + 1}'s phone shows their true place and score`, good, `${place + 1}, ${score}`);
  }
  await tv.screenshot({ path: `${SCREENSHOTS}/hall-8.png` });
  await phones[0].screenshot({ path: `${SCREENSHOTS}/hall-8-phone.png` });
  check("no screen had an error", [tv, ...phones].every((p) => p.problems.length === 0), [tv, ...phones].flatMap((p) => p.problems)[0]);
}
/** Goes on like the TV does: with the champion's name as this ranking has it. */
const advanceNaming = async (id, token) => { const r = await roomNow(id); return rpc("advance_room", { p_room_id: id, p_from_status: r.status, p_round_id: r.current_round_id, p_winner_name: asRanked(await tvPicture(id, token))[0].replace(/ \d+$/, "") }, token); };

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
  if (process.argv.includes("--marathon")) await marathon();
  else {
    // Side by side: each has rooms of its own. Guessing codes would lock the others out, so it comes last.
    const parts = await Promise.allSettled([roomRules(), lighterReadings(), lateAnswers(), screens(), fullHouse()]);
    for (const part of parts) if (part.status === "rejected") check(part.reason.message.split("\n").slice(0, 3).join(" "), false);
    await guessing();
    const hosts = [...contacted];
    check("no other website is contacted, also not for the QR code", hosts.every((host) => /^(localhost|127\.0\.0\.1|www\.youtube\.com|i\.ytimg\.com)/.test(host)), hosts.join(", "));
  }
} catch (error) {
  check(error.message.split("\n")[0], false);
} finally {
  await browser?.close();
  for (const id of new Set(rooms)) {
    const members = await db(`room_players?room_id=eq.${id}&select=player_id`);
    await db(`rooms?id=eq.${id}`, { method: "DELETE" });
    if (members.length) await db(`players?id=in.(${members.map((m) => m.player_id).join(",")})`, { method: "DELETE" });
  }
  for (const id of new Set(guests)) await fetch(`${API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` } });
}
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
