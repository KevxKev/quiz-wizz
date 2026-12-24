-- Lighter readings: a screen says which part of the game it already has, and gets the rest.
--
-- A finished round never changes, so nobody needs to read it twice. `p_round` is the newest finished
-- round the screen holds completely; it gets only the rounds after it, and `from` says where they
-- begin. A round that is not known here (another game, a rematch) counts for nothing: the whole game
-- is sent. In the same way `p_people` is the fingerprint of the player list the screen has; the list
-- is sent only when it is another one.
--
-- What a screen may know does not change: the rules for phones are the ones of 20261224130000.
-- Both parameters may be left out, so screens of the version before keep working. Run it before
-- the new version of the game goes live.

drop function public.host_state(uuid, bigint);
drop function public.player_state(uuid, uuid, bigint);
drop function public._room_picture(public.rooms, boolean, uuid);

create function public._room_picture(r public.rooms, p_host boolean, p_player_id uuid, p_round uuid, p_people text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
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
      'phase_ends_at', r.phase_ends_at, 'last_active_at', r.last_active_at),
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
             || case when p_host then jsonb_build_object('youtube_video_id', coalesce(d.youtube_video_id,
                  (select s.youtube_video_id from public.round_secrets s where s.round_id = d.id))) else '{}'::jsonb end
           end order by d.round_number)
      -- The current round is always sent: the last one of a game is finished and still on the screen.
      from public.rounds d where d.room_id = r.id and (d.round_number > v_from or d.id = r.current_round_id)), '[]'),
    -- [round number, player, letter, milliseconds]. Phones: revealed rounds, and their own answer.
    'answers', coalesce((
      select jsonb_agg(jsonb_build_array(d.round_number, a.player_id, a.answer_text, a.answered_after_ms))
      from public.rounds d join public.answers a on a.round_id = d.id
      where d.room_id = r.id and d.round_number > v_from
        and (p_host or a.player_id = p_player_id or d.state in ('revealed', 'leaderboard', 'closed'))), '[]'))
    || case when p_people = v_people then '{}'::jsonb else jsonb_build_object('players', v_players) end;
end $$;

create function public.host_state(p_room_id uuid, p_known bigint default null, p_round uuid default null, p_people text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms where id = p_room_id;
  if not found or r.closed_at is not null or auth.uid() is null or not public.hosts_room(p_room_id) then
    return jsonb_build_object('gone', 'room_closed');
  end if;
  if p_known = r.revision then return jsonb_build_object('revision', r.revision); end if;
  return public._room_picture(r, true, null, p_round, p_people) || jsonb_build_object('revision', r.revision, 'requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'nickname', rp.nickname, 'number', q.number, 'room_player_id', rp.id,
        'removed', rp.removed_at is not null) order by q.created_at)
    from public.return_requests q join public.room_players rp on rp.id = q.room_player_id
    where q.room_id = r.id and q.status = 'pending' and q.created_at > now() - interval '10 minutes'), '[]'));
end $$;

create function public.player_state(p_room_player_id uuid, p_secret uuid, p_known bigint default null, p_round uuid default null, p_people text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r public.rooms;
  p public.room_players;
begin
  select * into p from public.room_players where id = p_room_player_id;
  if not found then return jsonb_build_object('gone', 'room_closed'); end if;
  select * into r from public.rooms where id = p.room_id;
  if r.closed_at is not null or r.last_active_at < now() - interval '24 hours' then return jsonb_build_object('gone', 'room_closed'); end if;
  if p.removed_at is not null then return jsonb_build_object('gone', 'removed'); end if;
  if not exists (select 1 from public.player_secrets s where s.room_player_id = p.id and s.secret = p_secret) then
    return jsonb_build_object('gone', 'replaced');
  end if;
  if p_known = r.public_revision then return jsonb_build_object('revision', r.public_revision); end if;
  return public._room_picture(r, false, p.player_id, p_round, p_people) || jsonb_build_object('revision', r.public_revision,
    -- Somebody else says they are this player; whoever really is should know.
    'claimed', exists (select 1 from public.return_requests q where q.room_player_id = p.id and q.status = 'pending' and q.created_at > now() - interval '10 minutes'));
end $$;

revoke all on function public._room_picture(public.rooms, boolean, uuid, uuid, text), public.host_state(uuid, bigint, uuid, text),
  public.player_state(uuid, uuid, bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.host_state(uuid, bigint, uuid, text) to authenticated, service_role;
grant execute on function public.player_state(uuid, uuid, bigint, uuid, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
