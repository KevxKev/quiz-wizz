-- Which release steps this database already has. Only reads; run it as often as you like.
select step, case when done then 'yes' else 'NOT YET' end as done from (values
  (0, 'Secured database (the state before the release)', to_regclass('public.app_admins') is not null and to_regclass('public.round_secrets') is not null),
  (1, '20261223180000_host_without_login', to_regprocedure('public.hosts_room(uuid)') is not null),
  (2, '20261223200000_opening_cinematic', coalesce((select prosrc like '%12 seconds%' from pg_proc where oid = to_regprocedure('public.start_game(uuid,integer,uuid,uuid)')), false)),
  (3, '20261224120000_reliable_rooms', to_regclass('public.return_requests') is not null),
  (4, '20261224180000_lighter_readings', to_regprocedure('public.host_state(uuid,bigint,uuid,text)') is not null),
  (5, '20261224210000_eight_players', coalesce((select prosrc like '%>= 8 then%' from pg_proc where oid = to_regprocedure('public.keep_room_size()')), false)),
  (7, '20261224130000_private_rooms', to_regclass('public.return_requests') is not null and not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'rooms_public_read')),
  (8, '20261225100000_next_song_and_close_room', to_regprocedure('public.close_room(uuid)') is not null and to_regprocedure('public.host_next_song(uuid)') is not null),
  (9, '20261225200000_close_library (only the keeper sees the songs)', not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'quiz_entries_open')),
  (10, '20261226100000_accounts_and_libraries', to_regclass('public.profiles') is not null and to_regclass('public.authored_questions') is not null),
  (11, '20261226110000_divine_mix', to_regclass('public.game_songs') is not null and to_regprocedure('public.host_set_catalogue(uuid,text)') is not null),
  (12, '20261227100000_two_tongues', to_regprocedure('public.keep_translations()') is not null),
  (13, '20261228100000_dead_songs', to_regprocedure('public.host_replace_song(uuid,text,text[])') is not null),
  (14, '20261229100000_grand_keeper', to_regprocedure('public.grand_save(jsonb,uuid)') is not null),
  (15, '20261230100000_grand_is_nobodys', coalesce((select prosrc like '%belongs%to nobody%' from pg_proc where oid = to_regprocedure('public._draw_game(uuid,integer,integer,uuid[])')), false)),
  (16, '20261231100000_heard_songs', to_regclass('public.heard_songs') is not null and to_regprocedure('public.remember_heard()') is not null),
  (17, '20270101100000_older_half', coalesce((select prosrc like '%ntile(2)%' from pg_proc where oid = to_regprocedure('public._draw_game(uuid,integer,integer,uuid[])')), false)),
  (18, '20270102100000_tv_starts', to_regprocedure('public.player_set_total_rounds(uuid,uuid,integer)') is null),
  (19, 'Songs in the collection: ' || (select count(*) from public.quiz_entries), true)
) as steps (number, step, done) order by number;
