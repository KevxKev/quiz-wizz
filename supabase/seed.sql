-- Synthetic test data for the DEVELOPMENT database only. Nothing here comes from the live game.
-- Clips are the Blender Foundation's open films. Safe to run again.
-- The last three songs store the answer as text, like older songs do, to test that conversion.

do $$
begin
  if exists (select 1 from public.quiz_entries where creator is distinct from 'seed') then
    raise exception 'This database already has real songs. Seed data is for the development database only.';
  end if;
end $$;

insert into public.quiz_entries (id, title, artist, category, creator, youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode, prompt_text, answer_options, correct_answer, is_active) values
  ('00000000-0000-4000-8000-a00000000001', 'Big Buck Bunny', 'Test Artist 1', 'Test', 'seed', 'aqz-KE-bpKQ', 60, 75, 'audio-video', 'Name this test clip', '["Big Buck Bunny","Tears of Steel","Cosmos Laundromat","Sprite Fright"]', 'A', true),
  ('00000000-0000-4000-8000-a00000000002', 'Sintel', 'Test Artist 2', 'Test', 'seed', 'eRsGyueVLvQ', 60, 75, 'audio-video', 'Name this test clip', '["Elephants Dream","Sintel","Spring","Charge"]', 'B', true),
  ('00000000-0000-4000-8000-a00000000003', 'Tears of Steel', 'Test Artist 3', 'Test', 'seed', 'R6MlUcmOul8', 60, 75, 'audio-video', 'Name this test clip', '["Cosmos Laundromat","Sprite Fright","Tears of Steel","Agent 327"]', 'C', true),
  ('00000000-0000-4000-8000-a00000000004', 'Elephants Dream', 'Test Artist 4', 'Test', 'seed', 'TLkA0RELQ1g', 60, 75, 'audio-video', 'Name this test clip', '["Spring","Charge","Llamigos","Elephants Dream"]', 'D', true),
  ('00000000-0000-4000-8000-a00000000005', 'Cosmos Laundromat', 'Test Artist 5', 'Test', 'seed', 'Y-rmzh0PI3c', 60, 75, 'audio-video', 'Name this test clip', '["Cosmos Laundromat","Sprite Fright","Agent 327","Gran Dillama"]', 'A', true),
  ('00000000-0000-4000-8000-a00000000006', 'Spring', 'Test Artist 6', 'Test', 'seed', 'WhWc3b3KhnY', 60, 75, 'audio-video', 'Name this test clip', '["Charge","Spring","Llamigos","Coffee Run"]', 'B', true),
  ('00000000-0000-4000-8000-a00000000007', 'Sprite Fright', 'Test Artist 7', 'Test', 'seed', '_cMxraX_5RE', 60, 75, 'audio-video', 'Name this test clip', '["Agent 327","Gran Dillama","Sprite Fright","Big Buck Bunny"]', 'C', true),
  ('00000000-0000-4000-8000-a00000000008', 'Charge', 'Test Artist 8', 'Test', 'seed', 'UXqq0ZvbOnk', 60, 75, 'audio-video', 'Name this test clip', '["Llamigos","Coffee Run","Sintel","Charge"]', 'D', true),
  ('00000000-0000-4000-8000-a00000000009', 'Agent 327', 'Test Artist 9', 'Test', 'seed', 'mN0zPOpADL4', 60, 75, 'audio-video', 'Name this test clip', '["Agent 327","Gran Dillama","Big Buck Bunny","Tears of Steel"]', 'A', true),
  ('00000000-0000-4000-8000-a00000000010', 'Llamigos', 'Test Artist 10', 'Test', 'seed', 'SkVqJ1SGeL0', 30, 45, 'audio-video', 'Name this test clip', '["Coffee Run","Llamigos","Sintel","Elephants Dream"]', 'Llamigos', true),
  ('00000000-0000-4000-8000-a00000000011', 'Gran Dillama', 'Test Artist 11', 'Test', 'seed', 'Z4C82eyhwgU', 30, 45, 'audio-video', 'Name this test clip', '["Big Buck Bunny","Tears of Steel","Gran Dillama","Cosmos Laundromat"]', 'Gran Dillama', true),
  ('00000000-0000-4000-8000-a00000000012', 'Coffee Run', 'Test Artist 12', 'Test', 'seed', 'PVGeM40dABA', 60, 75, 'audio-video', 'Name this test clip', '["Sintel","Elephants Dream","Spring","Coffee Run"]', 'Coffee Run', true)
on conflict (id) do nothing;

-- One room waiting in the lobby, one finished 5-round game (Test Apollo wins).
insert into public.rooms (id, code, status, current_round_number, total_rounds, winner_name) values
  ('00000000-0000-4000-8000-b00000000001', 'TEST2', 'lobby', 0, 5, null),
  ('00000000-0000-4000-8000-b00000000002', 'TEST3', 'finished', 5, 5, 'Test Apollo')
on conflict (id) do nothing;

insert into public.players (id, nickname) values
  ('00000000-0000-4000-8000-c00000000001', 'Host Screen'),
  ('00000000-0000-4000-8000-c00000000002', 'Test Athena'),
  ('00000000-0000-4000-8000-c00000000003', 'Test Hermes'),
  ('00000000-0000-4000-8000-c00000000004', 'Host Screen'),
  ('00000000-0000-4000-8000-c00000000005', 'Test Apollo'),
  ('00000000-0000-4000-8000-c00000000006', 'Test Artemis')
on conflict (id) do nothing;

insert into public.room_players (id, room_id, player_id, nickname, is_host) values
  ('00000000-0000-4000-8000-f00000000001', '00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-c00000000001', 'Host Screen', true),
  ('00000000-0000-4000-8000-f00000000002', '00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-c00000000002', 'Test Athena', false),
  ('00000000-0000-4000-8000-f00000000003', '00000000-0000-4000-8000-b00000000001', '00000000-0000-4000-8000-c00000000003', 'Test Hermes', false),
  ('00000000-0000-4000-8000-f00000000004', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-c00000000004', 'Host Screen', true),
  ('00000000-0000-4000-8000-f00000000005', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-c00000000005', 'Test Apollo', false),
  ('00000000-0000-4000-8000-f00000000006', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-c00000000006', 'Test Artemis', false)
on conflict (id) do nothing;

insert into public.player_secrets (room_player_id)
select id from public.room_players where not is_host and id::text like '00000000-0000-4000-8000-f%'
on conflict (room_player_id) do nothing;

insert into public.rounds (id, room_id, round_number, quiz_entry_id, prompt_text, answer_options, correct_answer, youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode, entry_title, entry_artist, entry_category, state)
select ('00000000-0000-4000-8000-d' || lpad(n::text, 11, '0'))::uuid, '00000000-0000-4000-8000-b00000000002', n, q.id, q.prompt_text, q.answer_options, q.correct_answer,
       q.youtube_video_id, q.clip_start_seconds, q.clip_end_seconds, q.playback_mode, q.title, q.artist, q.category, 'closed'
from generate_series(1, 5) n
join public.quiz_entries q on q.id = ('00000000-0000-4000-8000-a' || lpad(n::text, 11, '0'))::uuid
on conflict (id) do nothing;

update public.rooms set current_round_id = '00000000-0000-4000-8000-d00000000005' where id = '00000000-0000-4000-8000-b00000000002' and current_round_id is null;

insert into public.answers (id, room_id, round_id, player_id, answer_text, answered_after_ms) values
  ('00000000-0000-4000-8000-e00000000001', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-c00000000005', 'A', 2300),
  ('00000000-0000-4000-8000-e00000000002', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000001', '00000000-0000-4000-8000-c00000000006', 'A', 3800),
  ('00000000-0000-4000-8000-e00000000003', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000002', '00000000-0000-4000-8000-c00000000005', 'B', 2600),
  ('00000000-0000-4000-8000-e00000000004', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000002', '00000000-0000-4000-8000-c00000000006', 'B', 4100),
  ('00000000-0000-4000-8000-e00000000005', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000003', '00000000-0000-4000-8000-c00000000005', 'C', 2900),
  ('00000000-0000-4000-8000-e00000000006', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000003', '00000000-0000-4000-8000-c00000000006', 'D', 4400),
  ('00000000-0000-4000-8000-e00000000007', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000004', '00000000-0000-4000-8000-c00000000005', 'D', 3200),
  ('00000000-0000-4000-8000-e00000000008', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000004', '00000000-0000-4000-8000-c00000000006', 'A', 4700),
  ('00000000-0000-4000-8000-e00000000009', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000005', '00000000-0000-4000-8000-c00000000005', 'A', 3500),
  ('00000000-0000-4000-8000-e00000000010', '00000000-0000-4000-8000-b00000000002', '00000000-0000-4000-8000-d00000000005', '00000000-0000-4000-8000-c00000000006', 'B', 5000)
on conflict (id) do nothing;
