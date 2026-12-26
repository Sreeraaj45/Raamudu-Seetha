-- Deal against the round just played, and never give a player the same chit twice in a row.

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
  shift integer;
  ok boolean;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.host_player_id <> me.id then raise exception 'Only the host can deal.'; end if;
  if rm.game is distinct from 'ramudu' then raise exception 'This room is not playing Ramudu Seetha.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if n < 3 then raise exception 'Need 3 players.'; end if;
  if n > 10 then raise exception 'Ramudu Seetha is for 3 to 10 players.'; end if;

  prev_round := rm.round;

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
  ok := false;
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
    exit when ok or attempt >= 120;
  end loop;

  if not ok and prev_round > 0 then
    shift := 1 + floor(random() * (n - 1))::int;
    for i in 1..n loop
      assigned[i] := prev[((i - 1 + shift) % n) + 1];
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

grant execute on function public.deal_round(text, text) to anon, authenticated;
