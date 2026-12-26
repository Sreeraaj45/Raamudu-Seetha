-- SHOW uses chosen rounds. A valid SHOW ends the round and scores the table by reaction order.

create or replace function public.show_finish_react(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  ranked uuid[];
  pid uuid;
  place integer := 0;
  points integer;
  gained jsonb := '{}'::jsonb;
  top integer;
  winner uuid;
begin
  select * into rm from public.rooms where id = p_room;
  if rm.phase <> 'react' then return; end if;

  select coalesce(array_agg(h.player_id order by h.reacted_at), '{}') into ranked
  from public.show_hands h
  where h.room_id = p_room and h.player_id = any(rm.show_order) and h.reacted;

  foreach pid in array ranked loop
    place := place + 1;
    points := greatest(100, 1000 - (place - 1) * 200);
    gained := gained || jsonb_build_object(pid::text, points);
    update public.players set score = score + points where id = pid;
  end loop;

  update public.players set out = false where room_id = p_room;

  if rm.round >= rm.total_rounds then
    select max(score) into top from public.players where room_id = p_room;
    if (select count(*) from public.players where room_id = p_room and score = top) = 1 then
      select id into winner from public.players where room_id = p_room and score = top;
    end if;
  end if;

  update public.rooms set
    phase = 'result',
    deadline = null,
    show_turn = null,
    show_wait_until = null,
    result = jsonb_build_object(
      'shower', rm.show_shower,
      'winner', winner,
      'loser', null,
      'order', to_jsonb(ranked),
      'gained', gained
    ),
    updated_at = now()
  where id = p_room;
end;
$$;

create or replace function public.show_start_round(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  live uuid[];
  n integer;
  names text[];
  deck text[] := '{}';
  i integer;
  nm text;
  prev integer;
  starter uuid;
begin
  select coalesce(array_agg(id order by seat), '{}') into live
  from public.players where room_id = p_room;
  n := coalesce(array_length(live, 1), 0);
  if n < 3 then raise exception 'Need 3 players.'; end if;

  select show_names, round into names, prev from public.rooms where id = p_room;
  names := names[1:n];
  foreach nm in array names loop
    deck := deck || array[nm, nm, nm, nm];
  end loop;
  deck := public.shuffle_text(deck);
  starter := live[1 + (prev % n)];

  delete from public.show_hands where room_id = p_room;
  for i in 1..n loop
    insert into public.show_hands (room_id, player_id, hand)
    values (p_room, live[i], deck[(i - 1) * 4 + 1:i * 4]);
  end loop;

  update public.players set out = false where room_id = p_room;
  update public.rooms set
    phase = 'play',
    round = prev + 1,
    show_order = live,
    show_turn = starter,
    show_shower = null,
    show_wait_until = null,
    deadline = now() + interval '10 seconds',
    result = null,
    updated_at = now()
  where id = p_room;
end;
$$;

create or replace function public.show_start(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  n integer;
  names text[];
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  if rm.host_player_id <> me.id then raise exception 'Only the host can start.'; end if;
  if rm.game is distinct from 'show' or rm.phase <> 'lobby' then raise exception 'SHOW is not ready to start.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if n < 3 then raise exception 'Need 3 players.'; end if;
  if exists (select 1 from public.players where room_id = rm.id and id <> me.id and ready = false) then
    raise exception 'Everyone must be ready.';
  end if;

  if rm.show_category is distinct from 'Custom' then
    select c.names into names from public.show_categories c where c.name = rm.show_category;
    if names is null then raise exception 'Pick a category.'; end if;
    names := names[1:n];
  else
    names := rm.show_names;
  end if;
  if coalesce((select count(distinct x) from unnest(names) as x), 0) < n then
    raise exception 'Add % different names.', n;
  end if;

  update public.players set out = false, score = 0 where room_id = rm.id;
  update public.rooms set show_names = names, round = 0 where id = rm.id;
  perform public.show_start_round(rm.id);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_call(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  rec public.show_hands;
  matched boolean;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' or rm.phase <> 'play' then raise exception 'SHOW is only during a round.'; end if;
  if not (me.id = any(rm.show_order)) then raise exception 'You are not in this round.'; end if;
  select * into rec from public.show_hands where room_id = rm.id and player_id = me.id;
  select exists (
    select 1 from unnest(rec.hand) as card
    group by card
    having count(*) >= 4
  ) into matched;
  if rec.hand is null or not matched then
    raise exception 'You need four matching chits.';
  end if;

  update public.show_hands set pick = null, reacted = false, reacted_at = null where room_id = rm.id;
  update public.show_hands set reacted = true, reacted_at = now() where room_id = rm.id and player_id = me.id;
  update public.rooms set
    phase = 'react',
    show_shower = me.id,
    show_turn = null,
    show_wait_until = null,
    deadline = now() + interval '5 seconds',
    result = null,
    updated_at = now()
  where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_next(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  if rm.host_player_id <> me.id then raise exception 'Only the host can start the next round.'; end if;
  if rm.game is distinct from 'show' or rm.phase <> 'result' then raise exception 'Finish this round first.'; end if;
  if rm.round >= rm.total_rounds then raise exception 'The game is over.'; end if;
  perform public.show_start_round(rm.id);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_restart(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  if rm.host_player_id <> me.id then raise exception 'Only the host can restart.'; end if;
  if rm.game is distinct from 'show' then raise exception 'This room is not playing SHOW.'; end if;
  delete from public.show_hands where room_id = rm.id;
  update public.players set out = false, ready = false, score = 0 where room_id = rm.id;
  update public.rooms set
    phase = 'lobby',
    round = 0,
    show_order = '{}',
    show_turn = null,
    show_shower = null,
    show_wait_until = null,
    deadline = null,
    result = null,
    updated_at = now()
  where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.room_view(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  open boolean;
  my_role integer;
  ramudu uuid;
  my_hand text[];
  my_pick integer;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  update public.players set online = true where id = me.id;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  open := rm.phase = 'result';
  select role into my_role from public.round_roles where room_id = rm.id and round = rm.round and player_id = me.id;
  select player_id into ramudu from public.round_roles where room_id = rm.id and round = rm.round and role = 0;
  select hand, pick into my_hand, my_pick from public.show_hands where room_id = rm.id and player_id = me.id;
  return jsonb_build_object(
    'phase', rm.phase,
    'round', rm.round,
    'rounds', rm.total_rounds,
    'timer', rm.timer_seconds,
    'deadline', rm.deadline,
    'code', rm.code,
    'game', rm.game,
    'showCategory', rm.show_category,
    'showNames', to_jsonb(rm.show_names),
    'showCategories', (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from public.show_categories),
    'shower', rm.show_shower,
    'turn', rm.show_turn,
    'hand', coalesce(to_jsonb(my_hand), '[]'::jsonb),
    'picked', rm.phase = 'play' and rm.show_turn is distinct from me.id,
    'isHost', rm.host_player_id = me.id,
    'host', rm.host_player_id,
    'me', me.id,
    'myRole', case when rm.phase = 'lobby' then null else my_role end,
    'ramudu', ramudu,
    'result', rm.result,
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'score', p.score,
        'online', p.online,
        'ready', p.ready,
        'out', p.out,
        'picked', rm.phase = 'play' and rm.show_turn is distinct from p.id,
        'reacted', coalesce(sh.reacted, false),
        'gained', case
          when open and rm.game = 'show' then coalesce((rm.result->'gained'->>p.id::text)::int, 0)
          when open and rm.game = 'ramudu' then coalesce((rm.result->'gained'->>p.id::text)::int, 0)
          else null
        end,
        'role', case when open and rm.game = 'ramudu' then rr.role else null end
      ) order by p.seat), '[]'::jsonb)
      from public.players p
      left join public.round_roles rr on rr.room_id = p.room_id and rr.round = rm.round and rr.player_id = p.id
      left join public.show_hands sh on sh.room_id = p.room_id and sh.player_id = p.id
      where p.room_id = rm.id
    )
  );
end;
$$;

grant execute on function public.room_view(text, text) to anon, authenticated;
grant execute on function public.show_start(text, text) to anon, authenticated;
grant execute on function public.show_call(text, text) to anon, authenticated;
grant execute on function public.show_next(text, text) to anon, authenticated;
grant execute on function public.show_restart(text, text) to anon, authenticated;
