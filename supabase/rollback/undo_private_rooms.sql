-- EMERGENCY ONLY: goes back from 20261224130000_private_rooms.sql, so that the version of the game
-- before the release works again. Run this first, then bring the old version back in Vercel.
-- Room codes can be listed from outside again while this is in force. No songs are touched.
-- To go forward again later, run 20261224130000_private_rooms.sql once more.
begin;

grant select, references, trigger, maintain on public.rooms, public.room_players, public.rounds, public.answers to anon;
grant references, trigger, maintain on public.players to anon;

create policy answers_public_read on public.answers for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM (rounds rd
     JOIN rooms r ON ((r.id = rd.room_id)))
  WHERE ((rd.id = answers.round_id) AND (rd.state = ANY (ARRAY['revealed'::text, 'leaderboard'::text, 'closed'::text])) AND (r.last_active_at > (now() - '24:00:00'::interval))))));
create policy rooms_public_read on public.rooms for select to anon, authenticated
  using ((last_active_at > (now() - '24:00:00'::interval)));
create policy room_players_public_read on public.room_players for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM rooms r
  WHERE ((r.id = room_players.room_id) AND (r.last_active_at > (now() - '24:00:00'::interval))))));
create policy rounds_public_read on public.rounds for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM rooms r
  WHERE ((r.id = rounds.room_id) AND (r.last_active_at > (now() - '24:00:00'::interval))))));

create policy rooms_host_update on public.rooms for update to authenticated
  using (host_user_id = auth.uid()) with check (host_user_id = auth.uid());
create policy room_players_host_update on public.room_players for update to authenticated
  using (public.hosts_room(room_id)) with check (public.hosts_room(room_id));
create policy answers_host_read on public.answers for select to authenticated
  using (public.hosts_room(room_id));
create policy round_secrets_host_read on public.round_secrets for select to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and public.hosts_room(r.room_id)));

CREATE OR REPLACE FUNCTION public.get_my_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_answer text;
begin
  perform public._player_room(p_room_player_id, p_secret);
  select a.answer_text into v_answer
  from public.answers a
  join public.room_players rp on rp.player_id = a.player_id
  where rp.id = p_room_player_id and a.round_id = p_round_id;
  return v_answer;
end $function$;
CREATE OR REPLACE FUNCTION public.join_room(p_code text, p_nickname text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_room public.rooms;
  v_nickname text := btrim(coalesce(p_nickname, ''));
  v_player_id uuid;
  v_room_player_id uuid;
  v_secret uuid;
begin
  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then
    raise exception 'nickname_invalid';
  end if;

  select * into v_room from public.rooms where code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'room_not_found';
  end if;

  if exists (
    select 1 from public.room_players
    where room_id = v_room.id and lower(nickname) = lower(v_nickname)
  ) then
    raise exception 'nickname_taken';
  end if;

  insert into public.players (nickname) values (v_nickname) returning id into v_player_id;

  begin
    insert into public.room_players (room_id, player_id, nickname, is_host)
    values (v_room.id, v_player_id, v_nickname, false)
    returning id into v_room_player_id;
  exception when unique_violation then
    raise exception 'nickname_taken';
  end;

  insert into public.player_secrets (room_player_id) values (v_room_player_id)
  returning secret into v_secret;

  -- Joining counts as activity, so an idle room becomes readable again.
  update public.rooms set last_active_at = now() where id = v_room.id;

  return json_build_object(
    'room_id', v_room.id,
    'room_code', v_room.code,
    'player_id', v_player_id,
    'room_player_id', v_room_player_id,
    'nickname', v_nickname,
    'secret', v_secret
  );
end $function$;

grant execute on function public.get_my_answer(uuid,uuid,uuid), public.join_room(text,text) to public, anon, authenticated, service_role;
grant execute on function public.create_room(text) to authenticated;

alter publication supabase_realtime add table public.rooms, public.room_players, public.rounds, public.answers;

commit;
notify pgrst, 'reload schema';
