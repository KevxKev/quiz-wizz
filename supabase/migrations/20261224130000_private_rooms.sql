-- Private rooms: nobody can list rooms, players, rounds or answers any more. The TV and the phones
-- read their own room through host_state and player_state, and joining needs the exact code.
--
-- Part 2 of 2, after 20261224120000_reliable_rooms.sql. Run it once the new version of the game is
-- live: the version before it reads these tables directly and stops working.

drop policy rooms_public_read on public.rooms;
drop policy room_players_public_read on public.room_players;
drop policy rounds_public_read on public.rounds;
drop policy answers_public_read on public.answers;

-- The TV acts through functions too.
drop policy rooms_host_update on public.rooms;
drop policy room_players_host_update on public.room_players;
drop policy answers_host_read on public.answers;
drop policy round_secrets_host_read on public.round_secrets;

revoke all on public.rooms, public.room_players, public.players, public.rounds, public.answers from anon;

-- Replaced by enter_room, open_room and player_state.
drop function public.join_room(text, text);
drop function public.get_my_answer(uuid, uuid, uuid);
revoke all on function public.create_room(text) from authenticated;

-- The screens are told about changes by a message without content.
alter publication supabase_realtime drop table public.rooms, public.room_players, public.rounds, public.answers;

notify pgrst, 'reload schema';
