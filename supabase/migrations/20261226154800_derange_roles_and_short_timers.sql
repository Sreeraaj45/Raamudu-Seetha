-- No player keeps the same chit next round. Add 15s and 20s guess timers.

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.rooms'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%timer_seconds%'
  loop
    execute format('alter table public.rooms drop constraint %I', c);
  end loop;
end $$;

alter table public.rooms add constraint rooms_timer_seconds_check
  check (timer_seconds in (15, 20, 30, 60, 90, 120));

create or replace function public.set_timer(p_code text, p_secret text, p_seconds integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.host_player_id <> me.id then raise exception 'Only the host can set the timer.'; end if;
  if p_seconds not in (15, 20, 30, 60, 90, 120) then raise exception 'Pick 15, 20, 30, 60, 90, or 120 seconds.'; end if;
  if rm.phase = 'play' then raise exception 'Set the timer before the chits are dealt.'; end if;
  update public.rooms set timer_seconds = p_seconds, updated_at = now() where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.deal_round(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  n integer;
  next_round integer;
  prev_round integer;
  ramudu uuid;
  seetha uuid;
  ids uuid[];
  prev integer[];
  assigned integer[];
  attempt integer;
  i integer;
  j integer;
  swap integer;
  ok boolean;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.host_player_id <> me.id then raise exception 'Only the host can deal.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if n < 3 then raise exception 'Need 3 players.'; end if;

  select coalesce(max(round), 0) into prev_round from public.round_roles where room_id = rm.id;

  if rm.phase = 'result' and rm.round >= rm.total_rounds then
    update public.players set score = 0, ramudu_count = 0 where room_id = rm.id;
    update public.rooms set round = 0, last_ramudu_id = null, last_seetha_id = null, result = null where id = rm.id;
    rm.round := 0;
    rm.last_ramudu_id := null;
    rm.last_seetha_id := null;
  end if;

  next_round := case when rm.phase = 'play' then rm.round else rm.round + 1 end;

  select array_agg(p.id order by p.seat), array_agg(coalesce(rr.role, -1) order by p.seat)
  into ids, prev
  from public.players p
  left join public.round_roles rr on rr.room_id = p.room_id and rr.round = prev_round and rr.player_id = p.id
  where p.room_id = rm.id;

  attempt := 0;
  loop
    attempt := attempt + 1;
    assigned := array(select g from generate_series(0, n - 1) as g);
    for i in reverse n..2 loop
      j := 1 + floor(random() * i)::int;
      swap := assigned[i];
      assigned[i] := assigned[j];
      assigned[j] := swap;
    end loop;
    ok := true;
    if prev_round > 0 then
      for i in 1..n loop
        if prev[i] >= 0 and assigned[i] = prev[i] then ok := false; exit; end if;
      end loop;
    end if;
    exit when ok or attempt >= 80;
  end loop;

  if not ok and prev_round > 0 then
    for attempt in 1..n loop
      assigned := assigned[2:n] || assigned[1];
      ok := true;
      for i in 1..n loop
        if prev[i] >= 0 and assigned[i] = prev[i] then ok := false; exit; end if;
      end loop;
      exit when ok;
    end loop;
  end if;

  delete from public.round_roles where room_id = rm.id and round = next_round;
  for i in 1..n loop
    insert into public.round_roles (room_id, round, player_id, role) values (rm.id, next_round, ids[i], assigned[i]);
    if assigned[i] = 0 then ramudu := ids[i]; end if;
    if assigned[i] = 1 then seetha := ids[i]; end if;
  end loop;

  update public.players set ramudu_count = ramudu_count + 1 where id = ramudu;
  update public.rooms set
    phase = 'play',
    round = next_round,
    last_ramudu_id = ramudu,
    last_seetha_id = seetha,
    result = null,
    deadline = now() + make_interval(secs => timer_seconds),
    updated_at = now()
  where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

grant execute on function public.set_timer(text, text, integer) to anon, authenticated;
grant execute on function public.deal_round(text, text) to anon, authenticated;
