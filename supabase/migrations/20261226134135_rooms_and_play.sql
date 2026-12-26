-- Ramudu Seetha rooms, hidden chits, and authoritative play RPCs.
create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  phase text not null default 'lobby' check (phase in ('lobby', 'play', 'result')),
  round integer not null default 0,
  total_rounds integer not null default 5 check (total_rounds in (3, 5, 7, 10)),
  host_player_id uuid,
  last_ramudu_id uuid,
  last_seetha_id uuid,
  timer_seconds integer not null default 60 check (timer_seconds in (15, 20, 30, 60, 90, 120)),
  deadline timestamptz,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null,
  secret_hash text not null,
  score integer not null default 0,
  online boolean not null default true,
  seat integer not null,
  ramudu_count integer not null default 0,
  unique (room_id, secret_hash)
);

create table if not exists public.round_roles (
  room_id uuid not null references public.rooms(id) on delete cascade,
  round integer not null,
  player_id uuid not null references public.players(id) on delete cascade,
  role integer not null,
  primary key (room_id, round, player_id)
);

create table if not exists public.round_results (
  room_id uuid not null references public.rooms(id) on delete cascade,
  round integer not null,
  ramudu_id uuid not null,
  seetha_id uuid not null,
  target_id uuid,
  is_right boolean not null,
  timeout boolean not null default false,
  gained jsonb not null,
  primary key (room_id, round)
);

alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.round_roles enable row level security;
alter table public.round_results enable row level security;

revoke all on public.rooms, public.players, public.round_roles, public.round_results from anon, authenticated;
grant select on public.rooms to anon, authenticated;

drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to anon, authenticated using (true);

do $$ begin
  alter publication supabase_realtime add table public.rooms;
exception when duplicate_object then null;
when others then
  if SQLERRM not like '%already member of publication%' then raise; end if;
end $$;

create or replace function public.touch_room(p_room uuid) returns void
language sql security definer set search_path = public as $$
  update public.rooms set updated_at = now() where id = p_room;
$$;

create or replace function public.hash_secret(p_secret text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(digest(p_secret, 'sha256'), 'hex');
$$;

create or replace function public.new_room_code() returns text
language plpgsql set search_path = public as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  room_code text;
  i integer;
begin
  loop
    room_code := '';
    for i in 1..6 loop
      room_code := room_code || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from public.rooms r where r.code = room_code);
  end loop;
  return room_code;
end;
$$;

create or replace function public.require_player(p_code text, p_secret text)
returns public.players
language plpgsql security definer set search_path = public as $$
declare
  rec public.players;
begin
  select p.* into rec
  from public.players p
  join public.rooms r on r.id = p.room_id
  where r.code = upper(p_code) and p.secret_hash = public.hash_secret(p_secret);
  if rec.id is null then
    raise exception 'No room with that code. Check the code and try again.';
  end if;
  return rec;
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
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  update public.players set online = true where id = me.id;
  open := rm.phase = 'result';
  select role into my_role from public.round_roles where room_id = rm.id and round = rm.round and player_id = me.id;
  select player_id into ramudu from public.round_roles where room_id = rm.id and round = rm.round and role = 0;
  return jsonb_build_object(
    'phase', rm.phase,
    'round', rm.round,
    'rounds', rm.total_rounds,
    'timer', rm.timer_seconds,
    'deadline', rm.deadline,
    'code', rm.code,
    'isHost', rm.host_player_id = me.id,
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
        'gained', case when open then coalesce((rm.result->'gained'->>p.id::text)::int, 0) else null end,
        'role', case when open then rr.role else null end
      ) order by p.seat), '[]'::jsonb)
      from public.players p
      left join public.round_roles rr on rr.room_id = p.room_id and rr.round = rm.round and rr.player_id = p.id
      where p.room_id = rm.id
    )
  );
end;
$$;

create or replace function public.create_room(p_name text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  pid uuid;
begin
  if length(trim(p_name)) < 1 then raise exception 'Enter your name first.'; end if;
  insert into public.rooms (code) values (public.new_room_code()) returning * into rm;
  insert into public.players (room_id, name, secret_hash, seat)
  values (rm.id, left(trim(p_name), 16), public.hash_secret(p_secret), 0)
  returning id into pid;
  update public.rooms set host_player_id = pid where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.join_room(p_code text, p_name text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  existing public.players;
  n integer;
begin
  select * into rm from public.rooms where code = upper(p_code);
  if rm.id is null then raise exception 'No room with that code. Check the code and try again.'; end if;
  select * into existing from public.players where room_id = rm.id and secret_hash = public.hash_secret(p_secret);
  if existing.id is not null then
    update public.players set online = true, name = left(trim(p_name), 16) where id = existing.id;
    perform public.touch_room(rm.id);
    return public.room_view(rm.code, p_secret);
  end if;
  if rm.phase <> 'lobby' then raise exception 'This game has already started.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if n >= 10 then raise exception 'This room is full.'; end if;
  insert into public.players (room_id, name, secret_hash, seat)
  values (rm.id, left(trim(p_name), 16), public.hash_secret(p_secret), n);
  perform public.touch_room(rm.id);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.set_rounds(p_code text, p_secret text, p_rounds integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.host_player_id <> me.id then raise exception 'Only the host can set the rounds.'; end if;
  if p_rounds not in (3, 5, 7, 10) then raise exception 'Pick 3, 5, 7, or 10 rounds.'; end if;
  if not (rm.phase = 'lobby' or (rm.phase = 'result' and rm.round >= rm.total_rounds)) then
    raise exception 'Rounds can be changed before the game starts.';
  end if;
  update public.rooms set total_rounds = p_rounds, updated_at = now() where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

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

create or replace function public.finish_round(p_room uuid, p_right boolean, p_target uuid, p_timeout boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  rec record;
  pts integer[] := array[1000, 0, 900, 800, 700, 600, 500, 400, 300, 100];
  gained jsonb := '{}'::jsonb;
  add integer;
begin
  select * into rm from public.rooms where id = p_room;
  if rm.phase <> 'play' then return; end if;
  for rec in
    select rr.player_id, rr.role from public.round_roles rr
    where rr.room_id = rm.id and rr.round = rm.round
  loop
    add := case
      when rec.role = 0 then case when p_right then 1000 else 0 end
      when rec.role = 1 then case when p_right then 0 else 1000 end
      else pts[rec.role + 1]
    end;
    gained := gained || jsonb_build_object(rec.player_id::text, add);
    update public.players set score = score + add where id = rec.player_id;
  end loop;
  insert into public.round_results (room_id, round, ramudu_id, seetha_id, target_id, is_right, timeout, gained)
  values (
    rm.id, rm.round,
    (select player_id from public.round_roles where room_id = rm.id and round = rm.round and role = 0),
    (select player_id from public.round_roles where room_id = rm.id and round = rm.round and role = 1),
    p_target, p_right, p_timeout, gained
  )
  on conflict (room_id, round) do update set target_id = excluded.target_id, is_right = excluded.is_right, timeout = excluded.timeout, gained = excluded.gained;
  update public.rooms set
    phase = 'result',
    deadline = null,
    result = jsonb_build_object('right', p_right, 'target', p_target, 'timeout', p_timeout, 'gained', gained),
    updated_at = now()
  where id = rm.id;
end;
$$;

create or replace function public.submit_guess(p_code text, p_secret text, p_target uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  ramudu uuid;
  seetha uuid;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.phase <> 'play' then raise exception 'Wait for the next round.'; end if;
  if rm.deadline is not null and now() > rm.deadline then
    perform public.finish_round(rm.id, false, null, true);
    return public.room_view(rm.code, p_secret);
  end if;
  select player_id into ramudu from public.round_roles where room_id = rm.id and round = rm.round and role = 0;
  select player_id into seetha from public.round_roles where room_id = rm.id and round = rm.round and role = 1;
  if me.id <> ramudu then raise exception 'Only Ramudu can guess.'; end if;
  if p_target = me.id or not exists (select 1 from public.players where id = p_target and room_id = rm.id) then
    raise exception 'Choose another player.';
  end if;
  perform public.finish_round(rm.id, p_target = seetha, p_target, false);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.expire_round(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.phase = 'play' and rm.deadline is not null and now() >= rm.deadline then
    perform public.finish_round(rm.id, false, null, true);
  end if;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.leave_room(p_code text, p_secret text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
begin
  me := public.require_player(p_code, p_secret);
  update public.players set online = false where id = me.id;
  perform public.touch_room(me.room_id);
end;
$$;

grant execute on function public.room_view(text, text) to anon, authenticated;
grant execute on function public.create_room(text, text) to anon, authenticated;
grant execute on function public.join_room(text, text, text) to anon, authenticated;
grant execute on function public.set_rounds(text, text, integer) to anon, authenticated;
grant execute on function public.set_timer(text, text, integer) to anon, authenticated;
grant execute on function public.deal_round(text, text) to anon, authenticated;
grant execute on function public.submit_guess(text, text, uuid) to anon, authenticated;
grant execute on function public.expire_round(text, text) to anon, authenticated;
grant execute on function public.leave_room(text, text) to anon, authenticated;
