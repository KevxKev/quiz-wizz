-- The Gathering of the Muses, part 1 of 2: accounts, personal libraries and who a song is.
--
--   owner_id null      the Grand Library: made by the Forge, open to every game, closed to everybody
--   owner_id = account  that person's own Library of the Muses; nobody else sees it
--
-- The Forge writes as the database's owner and names no owner_id, so what it adds lands in the Grand
-- Library without any change to the Forge. No song is changed here: until the original songs are given
-- to their account (scripts/song-ownership.mjs), all of them stay in the Grand Library and playable.
--
-- Screens of the version before keep playing. Only its library page (the bronze panel) shows no songs.
-- Way back: docs/GATHERING-RELEASE.md.

-- ── Accounts ────────────────────────────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  -- Need not be unique: who somebody is, is the id.
  player_name text not null check (char_length(player_name) between 2 and 16),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security; -- and no policy: only the functions below
revoke all on public.profiles from public, anon, authenticated;
grant all on public.profiles to service_role;

-- The registered account that asks, or null for guests: a TV's guest pass is no account, and neither
-- is an address that was never confirmed. Everything that belongs to a person goes through this.
create function public._account()
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select u.id from auth.users u
  where u.id = auth.uid() and not u.is_anonymous and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until < now());
$$;

create function public._tidy_name(p_name text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
$$;

-- ── Who a song is ───────────────────────────────────────────────────────────
-- One row per recording, however many questions there are about it and whatever the video is called.
-- The rules are the Forge's (server/identity.ts). In doubt two songs stay two songs.

create table public.songs (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique,  -- artist | title | version
  work_key text not null,             -- artist | title: a remix or a concert of the same song
  artist_key text not null,
  artist text not null,
  title text not null,
  created_at timestamptz not null default now()
);
alter table public.songs enable row level security;
revoke all on public.songs from public, anon, authenticated;
grant all on public.songs to service_role;

-- Without capitals, accents and punctuation.
create function public._fold(p_text text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select btrim(regexp_replace(replace(regexp_replace(replace(
    lower(regexp_replace(normalize(coalesce(p_text, ''), NFKD), '[\u0300-\u036f]', '', 'g')),
    '&', ' and '), '[''’`´]', '', 'g'), '$', 's'), '[^[:alnum:]]+', ' ', 'g'));
$$;

-- Words in brackets or after a dash: '' if they say nothing about which recording it is, the version
-- if they do ("remix:…"), null if they belong to the title.
create function public._title_note(p_part text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_text text := public._fold(p_part);
  v_kind text;
begin
  if v_text ~ '\yradio edit\y' then return ''; end if;
  v_kind := case
    when v_text ~ '\y(remix|rmx|rework|bootleg|mashup|vip mix|edit)\y' then 'remix'
    when v_text ~ '\y(live|unplugged|concert)\y' then 'live'
    when v_text ~ '\yacoustic\y' then 'acoustic'
    when v_text ~ '\y(cover|tribute)\y' then 'cover'
    when v_text ~ '\y(karaoke|instrumental)\y' then 'instrumental'
    when v_text ~ '\y(slowed|sped up|nightcore|reverb)\y' then 'altered' end;
  if v_kind is not null then
    return v_kind || ':' || replace(public._fold(regexp_replace(p_part, 'official|music|video|audio', '', 'gi')), ' ', '');
  end if;
  if v_text ~ '\y(official|video|videoclip|clip officiel|audio|lyrics?|visuali[sz]er|hd|hq|4k|uhd|remaster(ed)?|mono|stereo|explicit|clean|single version|album version|original mix|music video|mv|m v|full song|letra|paroles|from the|anniversary|deluxe|version originale)\y'
     or v_text ~ '^\d{4}$' then return ''; end if;
  return null;
end $$;

create function public._artist_key(p_artist text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select replace(regexp_replace(public._fold(regexp_replace(regexp_replace(coalesce(p_artist, ''), '\s*-\s*Topic$', '', 'i'), '(VEVO|Official)$', '', 'i')), '^(the )+(?=.)', ''), ' ', '');
$$;

create function public._lead_artist(p_artist text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select btrim((regexp_split_to_array(btrim(regexp_replace(coalesce(p_artist, ''), '\s*[(\[]?\s*\y(feat|ft|featuring)\y\.?\s+([^()\[\]]+)[)\]]?', '', 'i')), '\s*(,|;|\yx\y|×|\yvs\.?\y)\s*', 'i'))[1]);
$$;

create function public._title_key(p_title text)
returns text language sql immutable set search_path = public, pg_temp as $$
  with words as (
    select n, coalesce((jsonb_build_object('2','to','4','for','u','you','ur','your','r','are','n','and','pt','part','ii','2','iii','3','iv','4'))->>w, w) as w
    from regexp_split_to_table(public._fold(p_title), ' ') with ordinality as t(w, n) where w <> ''
  ), told as (select string_agg(w, ' ' order by n) as line from words)
  select coalesce(replace(regexp_replace(line, '^((the|a|an) )+(?=.)', ''), ' ', ''), '') from told;
$$;

-- "WilkinsonVEVO", "Wilkinson - Sweet Lies ft. Karen Harding (Official Video)" → wilkinson, sweetlies, original.
create function public._who_is(p_artist text, p_title text, out artist_key text, out title_key text, out version text)
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_lead text := public._artist_key(public._lead_artist(p_artist));
  v_part text[];
  v_note text;
begin
  version := 'original';
  v_title := regexp_replace(v_title, '\s*[(\[]?\s*\y(feat|ft|featuring)\y\.?\s+([^()\[\]]+)[)\]]?', ' ', 'i');
  loop
    v_part := regexp_match(v_title, '^(.*?)[(\[【]([^()\[\]【】]*)[)\]】](.*)$');
    exit when v_part is null;
    v_note := public._title_note(v_part[2]);
    if v_note <> '' then version := v_note; end if;
    v_title := v_part[1] || ' ' || case when v_note is null then v_part[2] else '' end || ' ' || v_part[3];
  end loop;
  loop
    v_part := regexp_match(btrim(v_title), '^(.+)\s+[-–—|]\s+([^-–—|]+)$');
    exit when v_part is null;
    v_note := public._title_note(v_part[2]);
    exit when v_note is null;
    if v_note <> '' then version := v_note; end if;
    v_title := v_part[1];
  end loop;
  -- Titles of videos often begin with the artist, or end with them.
  v_part := regexp_match(btrim(v_title), '^(.+?)\s+[-–—|]\s+(.+)$');
  if v_part is not null then
    if v_lead = '' then v_lead := public._artist_key(public._lead_artist(v_part[1])); v_title := v_part[2];
    elsif public._artist_key(public._lead_artist(v_part[1])) = v_lead then v_title := v_part[2];
    elsif public._artist_key(public._lead_artist(v_part[2])) = v_lead then v_title := v_part[1]; end if;
  end if;
  artist_key := v_lead;
  title_key := public._title_key(v_title);
end $$;

-- ── Questions: whose they are, and about which song ─────────────────────────

alter table public.quiz_entries
  add column owner_id uuid references auth.users(id) on delete cascade,
  add column song_id uuid references public.songs(id) on delete set null,
  -- The right answer as text, for recognising the same question written twice.
  add column answer_key text not null default '',
  -- What the Forge knows about the recording. Only the Forge can write these.
  add column recording_mbid text,
  add column isrcs text[] not null default '{}';
-- Whoever adds a song owns it. The Forge has no account, so its songs go to the Grand Library.
alter table public.quiz_entries alter column owner_id set default auth.uid();
create index quiz_entries_owner_idx on public.quiz_entries (owner_id);

-- A–D. Old songs store the answer as text.
create function public._right_letter(p_options jsonb, p_correct text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case when btrim(coalesce(p_correct, '')) ~* '^[A-D]$' then upper(btrim(p_correct))
    else coalesce((select chr(64 + t.ord::integer) from jsonb_array_elements_text(case when jsonb_typeof(p_options) = 'array' then p_options else '[]' end) with ordinality as t(opt, ord)
      where lower(btrim(t.opt)) = lower(btrim(p_correct)) and btrim(t.opt) <> '' order by t.ord limit 1), btrim(coalesce(p_correct, ''))) end;
$$;

-- What a personal question needs to be played in somebody's game.
create function public._playable(q public.quiz_entries)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select q.is_active and q.youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'
    and char_length(btrim(q.prompt_text)) between 1 and 400
    and q.clip_start_seconds >= 0 and q.clip_end_seconds - q.clip_start_seconds between 1 and 60
    and jsonb_typeof(q.answer_options) = 'array' and jsonb_array_length(q.answer_options) = 4
    and not exists (select 1 from jsonb_array_elements(q.answer_options) o where jsonb_typeof(o) <> 'string' or char_length(btrim(o #>> '{}')) not between 1 and 200)
    and public._right_letter(q.answer_options, q.correct_answer) ~ '^[A-D]$'
    and char_length(coalesce(q.title, '')) <= 300 and char_length(coalesce(q.artist, '')) <= 300;
$$;

create function public.identify_question()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k record;
  v_letter text := public._right_letter(new.answer_options, new.correct_answer);
begin
  new.answer_key := replace(public._fold(case when v_letter ~ '^[A-D]$' then new.answer_options ->> (ascii(v_letter) - 65) else v_letter end), ' ', '');
  select * into k from public._who_is(new.artist, new.title);
  new.song_id := null;
  if k.artist_key <> '' and k.title_key <> '' then
    insert into public.songs (identity_key, work_key, artist_key, artist, title)
      values (concat_ws('|', k.artist_key, k.title_key, k.version), concat_ws('|', k.artist_key, k.title_key), k.artist_key, coalesce(new.artist, ''), new.title)
      on conflict (identity_key) do nothing;
    select id into new.song_id from public.songs where identity_key = concat_ws('|', k.artist_key, k.title_key, k.version);
  end if;
  return new;
end $$;
create trigger quiz_entries_identify before insert or update of title, artist, answer_options, correct_answer on public.quiz_entries
  for each row execute function public.identify_question();

-- Which questions somebody has ever written. Stays when the question is changed or deleted, because
-- they still know the answer; goes with the account.
create table public.authored_questions (
  account_id uuid not null references auth.users(id) on delete cascade,
  song_id uuid references public.songs(id) on delete cascade,
  youtube_video_id text not null,
  answer_key text not null,
  unique nulls not distinct (account_id, song_id, youtube_video_id, answer_key)
);
create index authored_questions_answer_idx on public.authored_questions (answer_key);
alter table public.authored_questions enable row level security;
revoke all on public.authored_questions from public, anon, authenticated;
grant all on public.authored_questions to service_role;

create function public.remember_author()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.owner_id is not null and new.answer_key <> '' then
    insert into public.authored_questions (account_id, song_id, youtube_video_id, answer_key)
      values (new.owner_id, new.song_id, new.youtube_video_id, new.answer_key) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger quiz_entries_author after insert or update of owner_id, title, artist, youtube_video_id, answer_options, correct_answer on public.quiz_entries
  for each row execute function public.remember_author();

-- The songs that are there already find out who they are. Nothing else about them changes.
update public.quiz_entries set title = title;

-- ── Who may do what ─────────────────────────────────────────────────────────

-- Nobody is above the rules any more: the keeper's account becomes an ordinary one. The list
-- app_admins and is_admin() stay for the version before, but no rule asks them.
drop policy quiz_entries_admin on public.quiz_entries;
drop policy answers_admin on public.answers;
drop policy players_admin on public.players;
drop policy rooms_admin on public.rooms;
drop policy room_players_admin on public.room_players;
drop policy rounds_admin on public.rounds;
drop policy round_secrets_admin on public.round_secrets;
revoke all on public.answers, public.players, public.rooms, public.room_players, public.rounds, public.round_secrets from anon, authenticated;

create or replace function public.hosts_room(p_room_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.rooms where id = p_room_id and host_user_id = auth.uid());
$$;

-- Everybody reads and writes their own library and nothing else. Whose a song is, which recording it
-- is and what the Forge knows of it cannot be written from a browser at all.
revoke all on public.quiz_entries from anon, authenticated;
grant select, delete on public.quiz_entries to authenticated;
grant insert (title, artist, category, creator, youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode, prompt_text, answer_options, correct_answer, is_active),
      update (title, artist, category, creator, youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode, prompt_text, answer_options, correct_answer, is_active)
  on public.quiz_entries to authenticated;
create policy quiz_entries_own on public.quiz_entries for all to authenticated
  using (owner_id = (select public._account()))
  with check (owner_id = (select public._account()));

-- No screen listens to this table, and announcements of deletions ignore the rules above.
do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quiz_entries') then
    alter publication supabase_realtime drop table public.quiz_entries;
  end if;
end $$;

-- ── The profile ─────────────────────────────────────────────────────────────

-- Makes the profile at the first visit, with the name chosen when signing up.
create function public.my_profile()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := public._account();
  p public.profiles;
begin
  if v_id is null then raise exception 'no_account'; end if;
  select * into p from public.profiles where id = v_id;
  if not found then
    insert into public.profiles (id, player_name)
      select v_id, case when char_length(n.name) >= 2 then n.name else 'Player' end
      from (select btrim(left(public._tidy_name(u.raw_user_meta_data ->> 'player_name'), 16)) as name from auth.users u where u.id = v_id) n
      on conflict (id) do nothing;
    select * into p from public.profiles where id = v_id;
  end if;
  return jsonb_build_object('player_name', p.player_name, 'created_at', p.created_at,
    'songs', (select count(*) from public.quiz_entries where owner_id = v_id),
    'playable', (select count(*) from public.quiz_entries q where q.owner_id = v_id and public._playable(q)));
end $$;

create function public.set_player_name(p_name text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := public._tidy_name(p_name);
begin
  perform public.my_profile();
  if char_length(v_name) not between 2 and 16 then raise exception 'nickname_invalid'; end if;
  update public.profiles set player_name = v_name where id = public._account();
end $$;

-- Deletes the account with its profile and its whole library. Games that were played keep their
-- players, questions and points; only the link to the account goes. Asks for a password entered in
-- the last ten minutes, which the browser does by signing in once more.
create function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := public._account();
begin
  if v_id is null then raise exception 'no_account'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m
                 where m ->> 'method' = 'password' and (m ->> 'timestamp')::bigint > extract(epoch from now()) - 600) then
    raise exception 'sign_in_again';
  end if;
  delete from auth.users where id = v_id;
end $$;

revoke all on function public._account(), public._tidy_name(text), public._fold(text), public._title_note(text), public._artist_key(text), public._lead_artist(text),
  public._title_key(text), public._who_is(text, text), public._right_letter(jsonb, text), public._playable(public.quiz_entries), public.identify_question(), public.remember_author()
  from public, anon, authenticated;
grant execute on function public._account() to authenticated; -- the policy above asks it
revoke all on function public.my_profile(), public.set_player_name(text), public.delete_my_account() from public, anon;
grant execute on function public.my_profile(), public.set_player_name(text), public.delete_my_account() to authenticated;

notify pgrst, 'reload schema';
