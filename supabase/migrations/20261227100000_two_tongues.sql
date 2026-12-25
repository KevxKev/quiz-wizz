-- Questions in two languages.
--
-- prompt_text and answer_options stay what they were. `translations` adds another wording for
-- another language: {"fr": {"prompt_text": "…", "answer_options": ["…", null, null, null]}}.
-- What is null or missing there is the same in every language: titles, artists, words of a song.
-- A question written in French has "en" in here. The letters A to D, and with them the right
-- answer, are the same in all languages; nothing about scoring or identity reads this column.

create function public._translations_ok(p jsonb)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(p) <> 'object' or octet_length(p::text) > 8000 then false else not exists (
    select 1 from jsonb_each(p) as t(tongue, w)
    where t.tongue not in ('en', 'fr') or case when jsonb_typeof(w) <> 'object' then true else
      coalesce(jsonb_typeof(w -> 'prompt_text'), 'null') not in ('string', 'null')
      or char_length(coalesce(w ->> 'prompt_text', '')) > 400
      or case coalesce(jsonb_typeof(w -> 'answer_options'), 'null') when 'null' then false when 'array' then
           jsonb_array_length(w -> 'answer_options') <> 4
           or exists (select 1 from jsonb_array_elements(w -> 'answer_options') o where jsonb_typeof(o) not in ('string', 'null') or char_length(coalesce(o #>> '{}', '')) > 200)
         else true end end) end;
$$;

alter table public.quiz_entries add column translations jsonb not null default '{}'::jsonb
  constraint quiz_entries_translations_check check (public._translations_ok(translations));
grant insert (translations), update (translations) on public.quiz_entries to authenticated;

-- The list of songs of a game is fixed when it is drawn, in every language.
alter table public.game_songs add column translations jsonb not null default '{}'::jsonb;
create function public.keep_translations()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.translations := coalesce((select q.translations from public.quiz_entries q where q.id = new.quiz_entry_id), '{}'::jsonb);
  return new;
end $$;
create trigger game_songs_translations before insert on public.game_songs for each row execute function public.keep_translations();
revoke execute on function public.keep_translations() from public, anon, authenticated;

-- As before, with the translations of the current question.
CREATE OR REPLACE FUNCTION public._room_picture(r rooms, p_host boolean, p_player_id uuid, p_round uuid, p_people text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- The finished rounds up to this number are on the screen already.
  v_from integer := coalesce((select d.round_number from public.rounds d where d.id = p_round and d.room_id = r.id and d.state = 'closed'), 0);
  v_players jsonb;
  v_people text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', rp.id, 'player_id', rp.player_id, 'nickname', rp.nickname, 'is_ready', rp.is_ready,
      'worthy_vote', case when p_host or rp.player_id = p_player_id then rp.worthy_vote end,
      'removed', rp.removed_at is not null) order by rp.joined_at, rp.id), '[]')
    into v_players
  from public.room_players rp
  where rp.room_id = r.id and not rp.is_host and (rp.removed_at is null or (rp.in_results and r.status = 'finished'));
  v_people := left(md5(v_players::text), 12);

  return jsonb_build_object(
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'current_round_id', r.current_round_id,
      'current_round_number', r.current_round_number, 'total_rounds', r.total_rounds, 'phase_started_at', r.phase_started_at,
      'phase_ends_at', r.phase_ends_at, 'last_active_at', r.last_active_at)
      || case when r.status in ('lobby', 'finished') then jsonb_build_object('catalogue', r.catalogue, 'libraries', (
           select count(*) from public.room_players rp where rp.room_id = r.id and rp.removed_at is null and rp.contributes and rp.account_id is not null)) else '{}'::jsonb end,
    'from', v_from,
    'people', v_people,
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'round_number', d.round_number, 'state', d.state, 'correct_answer', d.correct_answer,
          'clip_start_seconds', d.clip_start_seconds, 'clip_end_seconds', d.clip_end_seconds)
        || case when d.id is distinct from r.current_round_id then '{}'::jsonb
           -- Phones learn the question when it is asked, not during the pause before.
           when r.status = 'playing' and not p_host then jsonb_build_object('playback_mode', d.playback_mode)
           else jsonb_build_object('playback_mode', d.playback_mode, 'prompt_text', d.prompt_text, 'answer_options', d.answer_options,
             'entry_title', d.entry_title, 'entry_artist', d.entry_artist)
             -- In the same moment as the question, and only when there is something to say.
             || coalesce((select jsonb_build_object('translations', g.translations) from public.game_songs g
                  where g.room_id = r.id and g.round_number = d.round_number and g.quiz_entry_id = d.quiz_entry_id and g.translations <> '{}'::jsonb), '{}'::jsonb)
             || case when p_host then jsonb_build_object('youtube_video_id', coalesce(d.youtube_video_id,
                  (select s.youtube_video_id from public.round_secrets s where s.round_id = d.id))) else '{}'::jsonb end
             || case when d.state in ('revealed', 'leaderboard', 'closed') then coalesce((select jsonb_build_object('library', g.contributor_name)
                  from public.game_songs g where g.room_id = r.id and g.round_number = d.round_number and g.source = 'personal'), '{}'::jsonb) else '{}'::jsonb end
           end order by d.round_number)
      -- The current round is always sent: the last one of a game is finished and still on the screen.
      from public.rounds d where d.room_id = r.id and (d.round_number > v_from or d.id = r.current_round_id)), '[]'),
    -- [round number, player, letter, milliseconds], and once revealed: points. Phones: revealed
    -- rounds, and their own answer, with the Muse's Rule if it applied to them.
    'answers', coalesce((
      select jsonb_agg(jsonb_build_array(d.round_number, a.player_id, a.answer_text, a.answered_after_ms)
        || case when d.state not in ('revealed', 'leaderboard', 'closed') then '[]'::jsonb
           when a.rule is null or a.player_id is distinct from p_player_id then jsonb_build_array(a.points) else jsonb_build_array(a.points, a.rule) end)
      from public.rounds d join public.answers a on a.round_id = d.id
      where d.room_id = r.id and d.round_number > v_from
        and (p_host or a.player_id = p_player_id or d.state in ('revealed', 'leaderboard', 'closed'))), '[]'))
    || case when p_people = v_people then '{}'::jsonb else jsonb_build_object('players', v_players) end;
end $function$;
