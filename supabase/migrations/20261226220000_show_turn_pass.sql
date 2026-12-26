-- SHOW passes one player at a time. Each turn lasts 10 seconds.

alter table public.rooms add column if not exists show_turn uuid;

create or replace function public.show_next_player(p_order uuid[], p_player uuid)
returns uuid
language sql immutable set search_path = public as $$
  select p_order[(idx % n) + 1]
  from (
    select coalesce(array_length(p_order, 1), 0) as n,
           coalesce(array_position(p_order, p_player), 1) as idx
  ) s
  where n > 0;
$$;

create or replace function public.show_pass_card(p_room uuid, p_player uuid, p_index integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  rec public.show_hands;
  nxt uuid;
  card text;
  kept text[];
begin
  select * into rm from public.rooms where id = p_room;
  if rm.phase <> 'play' or rm.show_turn is distinct from p_player then return; end if;
  select * into rec from public.show_hands where room_id = p_room and player_id = p_player;
  if rec.hand is null or p_index < 0 or p_index >= coalesce(array_length(rec.hand, 1), 0) then return; end if;

  card := rec.hand[p_index + 1];
  kept := rec.hand[1:p_index] || rec.hand[p_index + 2:coalesce(array_length(rec.hand, 1), 0)];
  nxt := public.show_next_player(rm.show_order, p_player);

  update public.show_hands set hand = kept, pick = null where room_id = p_room and player_id = p_player;
  update public.show_hands set hand = hand || card, pick = null where room_id = p_room and player_id = nxt;
  update public.rooms set
    show_turn = nxt,
    deadline = now() + interval '10 seconds',
    show_wait_until = null,
    updated_at = now()
  where id = p_room;
end;
$$;

create or replace function public.show_try_pass(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  return;
end;
$$;

create or replace function public.show_apply_clocks(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  rec public.show_hands;
  guard integer;
  idx integer;
begin
  select * into rm from public.rooms where id = p_room;
  if rm.game is distinct from 'show' then return; end if;

  if rm.phase = 'react' and rm.deadline is not null and now() >= rm.deadline then
    perform public.show_finish_react(p_room);
    return;
  end if;

  if rm.phase <> 'play' then return; end if;

  for guard in 1..30 loop
    select * into rm from public.rooms where id = p_room;
    exit when rm.phase <> 'play' or rm.show_turn is null or rm.deadline is null or now() < rm.deadline;
    select * into rec from public.show_hands where room_id = p_room and player_id = rm.show_turn;
    exit when rec.hand is null or coalesce(array_length(rec.hand, 1), 0) < 1;
    idx := floor(random() * array_length(rec.hand, 1))::int;
    perform public.show_pass_card(p_room, rm.show_turn, idx);
  end loop;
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
  live := public.show_live_ids(p_room);
  n := coalesce(array_length(live, 1), 0);
  if n < 2 then raise exception 'Need 2 players still in.'; end if;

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
    'picked', rm.show_turn is distinct from me.id,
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
        'picked', rm.show_turn is distinct from p.id,
        'reacted', coalesce(sh.reacted, false),
        'gained', case when open and rm.game = 'ramudu' then coalesce((rm.result->'gained'->>p.id::text)::int, 0) else null end,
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

create or replace function public.show_pick(p_code text, p_secret text, p_index integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  rec public.show_hands;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' or rm.phase <> 'play' then raise exception 'Wait for the next chits.'; end if;
  if me.out or not (me.id = any(rm.show_order)) then raise exception 'You are out.'; end if;
  if rm.show_turn is distinct from me.id then raise exception 'Wait for your turn.'; end if;
  select * into rec from public.show_hands where room_id = rm.id and player_id = me.id;
  if rec.hand is null or p_index < 0 or p_index >= coalesce(array_length(rec.hand, 1), 0) then
    raise exception 'Pick one of your chits.';
  end if;
  perform public.show_pass_card(rm.id, me.id, p_index);
  perform public.touch_room(rm.id);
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
  live integer;
  matched boolean;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' or rm.phase <> 'play' then raise exception 'SHOW is only during a round.'; end if;
  if me.out or not (me.id = any(rm.show_order)) then raise exception 'You are out.'; end if;
  select * into rec from public.show_hands where room_id = rm.id and player_id = me.id;
  select exists (
    select 1 from unnest(rec.hand) as card
    group by card
    having count(*) >= 4
  ) into matched;
  if rec.hand is null or not matched then
    raise exception 'You need four matching chits.';
  end if;

  select count(*) into live from public.players where room_id = rm.id and out = false;
  if live <= 2 then
    update public.rooms set
      phase = 'result',
      show_shower = me.id,
      show_turn = null,
      show_wait_until = null,
      deadline = null,
      result = jsonb_build_object('winner', me.id, 'loser', null, 'order', '[]'::jsonb),
      updated_at = now()
    where id = rm.id;
  else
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
  end if;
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
  update public.players set out = false, ready = false where room_id = rm.id;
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

grant execute on function public.room_view(text, text) to anon, authenticated;
grant execute on function public.show_pick(text, text, integer) to anon, authenticated;
grant execute on function public.show_call(text, text) to anon, authenticated;
grant execute on function public.show_restart(text, text) to anon, authenticated;
