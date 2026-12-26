-- After a room is created, the host chooses Ramudu Seetha or SHOW.
-- Hands stay hidden. Also includes 15/20s timers and no repeated Ramudu roles.

alter table public.rooms add column if not exists game text;
alter table public.rooms add column if not exists show_category text;
alter table public.rooms add column if not exists show_names text[] not null default '{}';
alter table public.rooms add column if not exists show_shower uuid;
alter table public.rooms add column if not exists show_order uuid[] not null default '{}';
alter table public.rooms add column if not exists show_wait_until timestamptz;

alter table public.players add column if not exists ready boolean not null default false;
alter table public.players add column if not exists out boolean not null default false;

update public.rooms set game = 'ramudu' where game is null and phase <> 'lobby';

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.rooms'::regclass and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%timer_seconds%'
        or pg_get_constraintdef(oid) ilike '%phase%'
      )
  loop
    execute format('alter table public.rooms drop constraint %I', c);
  end loop;
end $$;

alter table public.rooms add constraint rooms_timer_seconds_check
  check (timer_seconds in (15, 20, 30, 60, 90, 120));
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'play', 'react', 'result'));
alter table public.rooms drop constraint if exists rooms_game_check;
alter table public.rooms add constraint rooms_game_check
  check (game is null or game in ('ramudu', 'show'));

create table if not exists public.show_categories (
  name text primary key,
  names text[] not null
);

create table if not exists public.show_hands (
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  hand text[] not null default '{}',
  pick integer,
  reacted boolean not null default false,
  primary key (room_id, player_id)
);
alter table public.show_hands add column if not exists reacted_at timestamptz;

alter table public.show_categories enable row level security;
alter table public.show_hands enable row level security;
revoke all on public.show_categories, public.show_hands from anon, authenticated;

insert into public.show_categories (name, names) values ('Tollywood Tier 1 Heroes', array['Mahesh Babu', 'Prabhas', 'Jr NTR', 'Ram Charan', 'Allu Arjun', 'Pawan Kalyan', 'Chiranjeevi', 'Balakrishna', 'Nagarjuna', 'Venkatesh', 'Ravi Teja', 'Nani', 'Vijay Deverakonda', 'Ram Pothineni', 'Naga Chaitanya']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Tollywood Heroines', array['Samantha', 'Anushka', 'Kajal', 'Tamannaah', 'Rashmika', 'Sai Pallavi', 'Keerthy Suresh', 'Sreeleela', 'Pooja Hegde', 'Trisha', 'Soundarya', 'Nayanthara', 'Mrunal Thakur', 'Krithi Shetty', 'Anupama']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Telugu Directors', array['Rajamouli', 'Sukumar', 'Trivikram', 'Koratala Siva', 'Puri Jagannadh', 'Sandeep Vanga', 'Anil Ravipudi', 'Boyapati', 'Sekhar Kammula', 'Vamsi', 'Nag Ashwin', 'Krish', 'Harish Shankar', 'Maruthi', 'Gopichand Malineni']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Cricketers', array['Kohli', 'Dhoni', 'Rohit', 'Bumrah', 'Sachin', 'Jadeja', 'Hardik', 'Pant', 'Gill', 'Siraj', 'Sehwag', 'Dravid', 'Yuvraj', 'Kapil Dev', 'Ashwin']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Animals', array['Tiger', 'Lion', 'Elephant', 'Monkey', 'Horse', 'Cow', 'Dog', 'Cat', 'Deer', 'Bear', 'Fox', 'Wolf', 'Camel', 'Zebra', 'Rabbit']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Birds', array['Peacock', 'Parrot', 'Crow', 'Pigeon', 'Sparrow', 'Eagle', 'Owl', 'Swan', 'Duck', 'Hen', 'Crane', 'Kingfisher', 'Cuckoo', 'Myna', 'Ostrich']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Countries', array['India', 'Japan', 'China', 'Nepal', 'France', 'Brazil', 'Canada', 'Egypt', 'Italy', 'Spain', 'Kenya', 'Russia', 'Germany', 'Mexico', 'Australia']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Indian States', array['Andhra Pradesh', 'Telangana', 'Kerala', 'Karnataka', 'Tamil Nadu', 'Goa', 'Punjab', 'Gujarat', 'Bihar', 'Assam', 'Odisha', 'Sikkim', 'Rajasthan', 'Maharashtra', 'Manipur']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('AP Places', array['Rajahmundry', 'Vizag', 'Vijayawada', 'Tirupati', 'Guntur', 'Kakinada', 'Nellore', 'Kurnool', 'Anantapur', 'Eluru', 'Ongole', 'Kadapa', 'Srikakulam', 'Araku', 'Amaravati']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Fruits', array['Mango', 'Banana', 'Apple', 'Orange', 'Grapes', 'Guava', 'Papaya', 'Jackfruit', 'Pineapple', 'Watermelon', 'Sapota', 'Pomegranate', 'Lychee', 'Kiwi', 'Custard Apple']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Vegetables', array['Tomato', 'Potato', 'Onion', 'Brinjal', 'Okra', 'Carrot', 'Cabbage', 'Drumstick', 'Beans', 'Pumpkin', 'Radish', 'Beetroot', 'Cucumber', 'Spinach', 'Bitter Gourd']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Telugu Foods', array['Biryani', 'Pulihora', 'Pesarattu', 'Gongura', 'Pootharekulu', 'Ariselu', 'Bobbatlu', 'Garelu', 'Idli', 'Dosa', 'Upma', 'Sakinalu', 'Kaja', 'Laddu', 'Avakaya']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Flowers', array['Rose', 'Lotus', 'Jasmine', 'Marigold', 'Sunflower', 'Lily', 'Hibiscus', 'Tulip', 'Orchid', 'Daisy', 'Champa', 'Tuberose', 'Dahlia', 'Crossandra', 'Oleander']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Colours', array['Red', 'Blue', 'Green', 'Yellow', 'Pink', 'Purple', 'Orange', 'Black', 'White', 'Brown', 'Grey', 'Maroon', 'Violet', 'Gold', 'Silver']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Sports', array['Cricket', 'Kabaddi', 'Kho Kho', 'Chess', 'Football', 'Hockey', 'Tennis', 'Badminton', 'Volleyball', 'Carrom', 'Boxing', 'Golf', 'Wrestling', 'Archery', 'Swimming']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Vehicles', array['Car', 'Bike', 'Bus', 'Auto', 'Lorry', 'Train', 'Ship', 'Boat', 'Cycle', 'Tractor', 'Scooter', 'Jeep', 'Van', 'Metro', 'Helicopter']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Car Brands', array['Tata', 'Mahindra', 'Maruti', 'Hyundai', 'Toyota', 'Honda', 'Kia', 'BMW', 'Audi', 'Benz', 'Ford', 'Skoda', 'Renault', 'Nissan', 'Volvo']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Ramayana', array['Rama', 'Seetha', 'Lakshmana', 'Hanuman', 'Bharata', 'Shatrughna', 'Sugreeva', 'Vibheeshana', 'Jambavantha', 'Ravana', 'Angada', 'Jatayu', 'Dasharatha', 'Kausalya', 'Shabari']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Professions', array['Doctor', 'Teacher', 'Farmer', 'Police', 'Driver', 'Lawyer', 'Engineer', 'Pilot', 'Chef', 'Tailor', 'Barber', 'Nurse', 'Soldier', 'Painter', 'Singer']) on conflict (name) do update set names = excluded.names;
insert into public.show_categories (name, names) values ('Household Items', array['Chair', 'Table', 'Fan', 'Cot', 'Mirror', 'Clock', 'Spoon', 'Plate', 'Bucket', 'Broom', 'Lamp', 'Sofa', 'Fridge', 'Pillow', 'Kettle']) on conflict (name) do update set names = excluded.names;

create or replace function public.shuffle_text(p_items text[])
returns text[]
language plpgsql set search_path = public as $$
declare
  i integer;
  j integer;
  swap text;
begin
  for i in reverse coalesce(array_length(p_items, 1), 0)..2 loop
    j := 1 + floor(random() * i)::int;
    swap := p_items[i];
    p_items[i] := p_items[j];
    p_items[j] := swap;
  end loop;
  return p_items;
end;
$$;

create or replace function public.show_live_ids(p_room uuid)
returns uuid[]
language sql stable set search_path = public as $$
  select coalesce(array_agg(id order by seat), '{}')
  from public.players
  where room_id = p_room and out = false;
$$;

create or replace function public.show_try_pass(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  n integer;
  i integer;
  pid uuid;
  nxt uuid;
  card text;
  incoming text[];
  next_hands text[];
  rec public.show_hands;
begin
  select * into rm from public.rooms where id = p_room;
  n := coalesce(array_length(rm.show_order, 1), 0);
  if n < 1 then return; end if;
  if exists (
    select 1 from public.show_hands h
    where h.room_id = p_room and h.player_id = any(rm.show_order) and h.pick is null
  ) then
    return;
  end if;

  incoming := array_fill(null::text, array[n]);
  for i in 1..n loop
    pid := rm.show_order[i];
    select * into rec from public.show_hands where room_id = p_room and player_id = pid;
    card := rec.hand[rec.pick + 1];
    incoming[(i % n) + 1] := card;
    update public.show_hands set
      hand = rec.hand[1:rec.pick] || rec.hand[rec.pick + 2:4],
      pick = null
    where room_id = p_room and player_id = pid;
  end loop;

  for i in 1..n loop
    pid := rm.show_order[i];
    select hand into next_hands from public.show_hands where room_id = p_room and player_id = pid;
    update public.show_hands set hand = next_hands || incoming[i]
    where room_id = p_room and player_id = pid;
  end loop;

  update public.rooms set show_wait_until = null, updated_at = now() where id = p_room;
end;
$$;

create or replace function public.show_finish_react(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  missed uuid[];
  loser uuid;
  left_n integer;
  winner uuid;
  react_order uuid[];
begin
  select * into rm from public.rooms where id = p_room;
  if rm.phase <> 'react' then return; end if;

  select coalesce(array_agg(h.player_id), '{}') into missed
  from public.show_hands h
  where h.room_id = p_room and h.player_id = any(rm.show_order) and h.reacted = false;

  if coalesce(array_length(missed, 1), 0) > 0 then
    loser := missed[1 + floor(random() * array_length(missed, 1))::int];
  else
    select h.player_id into loser
    from public.show_hands h
    where h.room_id = p_room and h.player_id = any(rm.show_order)
    order by h.reacted_at desc nulls last
    limit 1;
  end if;

  update public.players set out = true where id = loser;
  select count(*) into left_n from public.players where room_id = p_room and out = false;
  if left_n = 1 then
    select id into winner from public.players where room_id = p_room and out = false;
  end if;

  select coalesce(array_agg(h.player_id order by h.reacted_at), '{}') into react_order
  from public.show_hands h
  where h.room_id = p_room and h.player_id = any(rm.show_order) and h.reacted;

  update public.rooms set
    phase = 'result',
    deadline = null,
    show_wait_until = null,
    result = jsonb_build_object('loser', loser, 'winner', winner, 'order', to_jsonb(react_order)),
    updated_at = now()
  where id = p_room;
end;
$$;

create or replace function public.show_apply_clocks(p_room uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  waiting boolean;
begin
  select * into rm from public.rooms where id = p_room;
  if rm.game is distinct from 'show' then return; end if;

  if rm.phase = 'react' and rm.deadline is not null and now() >= rm.deadline then
    perform public.show_finish_react(p_room);
    return;
  end if;

  if rm.phase <> 'play' then return; end if;

  select exists (
    select 1
    from public.players p
    join public.show_hands h on h.player_id = p.id and h.room_id = p.room_id
    where p.room_id = p_room and p.id = any(rm.show_order) and p.online = false and h.pick is null
  ) into waiting;

  if not waiting then
    if rm.show_wait_until is not null then
      update public.rooms set show_wait_until = null where id = p_room;
    end if;
    return;
  end if;

  if rm.show_wait_until is null then
    update public.rooms set show_wait_until = now() + interval '20 seconds' where id = p_room;
    return;
  end if;

  if now() < rm.show_wait_until then return; end if;

  update public.show_hands h set pick = floor(random() * 4)::int
  from public.players p
  where h.room_id = p_room and p.id = h.player_id and p.online = false and h.pick is null
    and h.player_id = any(rm.show_order);

  perform public.show_try_pass(p_room);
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
begin
  live := public.show_live_ids(p_room);
  n := coalesce(array_length(live, 1), 0);
  if n < 2 then raise exception 'Need 2 players still in.'; end if;

  select show_names into names from public.rooms where id = p_room;
  names := names[1:n];
  foreach nm in array names loop
    deck := deck || array[nm, nm, nm, nm];
  end loop;
  deck := public.shuffle_text(deck);

  delete from public.show_hands where room_id = p_room;
  for i in 1..n loop
    insert into public.show_hands (room_id, player_id, hand)
    values (p_room, live[i], deck[(i - 1) * 4 + 1:i * 4]);
  end loop;

  update public.rooms set
    phase = 'play',
    round = round + 1,
    show_order = live,
    show_shower = null,
    show_wait_until = null,
    deadline = null,
    result = null,
    updated_at = now()
  where id = p_room;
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
    'hand', coalesce(to_jsonb(my_hand), '[]'::jsonb),
    'picked', my_pick is not null,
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
        'picked', sh.pick is not null,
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

create or replace function public.join_room(p_code text, p_name text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rm public.rooms;
  existing public.players;
  n integer;
  cap integer;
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
  cap := case when rm.game = 'ramudu' then 10 else 15 end;
  if n >= cap then raise exception 'This room is full.'; end if;
  insert into public.players (room_id, name, secret_hash, seat)
  values (rm.id, left(trim(p_name), 16), public.hash_secret(p_secret), n);
  perform public.touch_room(rm.id);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.set_game(p_code text, p_secret text, p_game text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  n integer;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  if rm.host_player_id <> me.id then raise exception 'Only the host can choose the game.'; end if;
  if rm.phase <> 'lobby' then raise exception 'Choose the game before it starts.'; end if;
  if p_game not in ('ramudu', 'show') then raise exception 'Pick Ramudu Seetha or SHOW.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if p_game = 'ramudu' and n > 10 then raise exception 'Ramudu Seetha is for 3 to 10 players.'; end if;
  update public.players set ready = false where room_id = rm.id;
  update public.rooms set
    game = p_game,
    show_category = case when p_game = 'show' then coalesce(show_category, 'Animals') else show_category end,
    updated_at = now()
  where id = rm.id;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_ready(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' then raise exception 'This room is not playing SHOW.'; end if;
  if rm.phase <> 'lobby' then raise exception 'Ready is only in the lobby.'; end if;
  if rm.host_player_id = me.id then raise exception 'The host starts the game.'; end if;
  update public.players set ready = not ready where id = me.id;
  perform public.touch_room(rm.id);
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_setup(p_code text, p_secret text, p_category text default null, p_names text[] default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  cleaned text[] := '{}';
  item text;
  trimmed text;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id;
  if rm.host_player_id <> me.id then raise exception 'Only the host can set the names.'; end if;
  if rm.game is distinct from 'show' or rm.phase <> 'lobby' then raise exception 'Set the names before SHOW starts.'; end if;

  if p_category is not null and exists (select 1 from public.show_categories where name = p_category) then
    update public.rooms set show_category = p_category, show_names = '{}', updated_at = now() where id = rm.id;
  end if;

  if p_names is not null then
    foreach item in array p_names loop
      trimmed := left(trim(item), 20);
      if trimmed <> '' and not trimmed = any(cleaned) then
        cleaned := cleaned || trimmed;
      end if;
    end loop;
    cleaned := cleaned[1:15];
    update public.rooms set show_category = 'Custom', show_names = cleaned, updated_at = now() where id = rm.id;
  end if;

  return public.room_view(rm.code, p_secret);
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

  update public.players set out = false where room_id = rm.id;
  update public.rooms set show_names = names, round = 0 where id = rm.id;
  perform public.show_start_round(rm.id);
  return public.room_view(rm.code, p_secret);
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
  if p_index not in (0, 1, 2, 3) then raise exception 'Pick one of your four chits.'; end if;
  select * into rec from public.show_hands where room_id = rm.id and player_id = me.id;
  if rec.pick is not null then raise exception 'You already passed a chit.'; end if;
  update public.show_hands set pick = p_index where room_id = rm.id and player_id = me.id;
  perform public.show_try_pass(rm.id);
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
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' or rm.phase <> 'play' then raise exception 'SHOW is only during a round.'; end if;
  if me.out or not (me.id = any(rm.show_order)) then raise exception 'You are out.'; end if;
  select * into rec from public.show_hands where room_id = rm.id and player_id = me.id;
  if rec.hand is null or array_length(rec.hand, 1) <> 4 or rec.hand[1] is distinct from rec.hand[2]
     or rec.hand[1] is distinct from rec.hand[3] or rec.hand[1] is distinct from rec.hand[4] then
    raise exception 'You need four matching chits.';
  end if;

  select count(*) into live from public.players where room_id = rm.id and out = false;
  if live <= 2 then
    update public.rooms set
      phase = 'result',
      show_shower = me.id,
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
      show_wait_until = null,
      deadline = now() + interval '5 seconds',
      result = null,
      updated_at = now()
    where id = rm.id;
  end if;
  return public.room_view(rm.code, p_secret);
end;
$$;

create or replace function public.show_react(p_code text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.players;
  rm public.rooms;
  left_n integer;
begin
  me := public.require_player(p_code, p_secret);
  select * into rm from public.rooms where id = me.room_id for update;
  perform public.show_apply_clocks(rm.id);
  select * into rm from public.rooms where id = me.room_id;
  if rm.game is distinct from 'show' or rm.phase <> 'react' then raise exception 'Nothing to react to.'; end if;
  if me.out or not (me.id = any(rm.show_order)) then raise exception 'You are out.'; end if;
  update public.show_hands set reacted = true, reacted_at = coalesce(reacted_at, now())
  where room_id = rm.id and player_id = me.id and reacted = false;
  select count(*) into left_n
  from public.show_hands
  where room_id = rm.id and player_id = any(rm.show_order) and reacted = false;
  if left_n = 0 then perform public.show_finish_react(rm.id); end if;
  perform public.touch_room(rm.id);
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
  if rm.result ? 'winner' and rm.result->>'winner' is not null then raise exception 'The game is over.'; end if;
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
  update public.players set out = false, ready = false where room_id = rm.id;
  update public.rooms set
    phase = 'lobby',
    round = 0,
    show_order = '{}',
    show_shower = null,
    show_wait_until = null,
    deadline = null,
    result = null,
    updated_at = now()
  where id = rm.id;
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
  if rm.game is distinct from 'ramudu' then raise exception 'This room is not playing Ramudu Seetha.'; end if;
  select count(*) into n from public.players where room_id = rm.id;
  if n < 3 then raise exception 'Need 3 players.'; end if;
  if n > 10 then raise exception 'Ramudu Seetha is for 3 to 10 players.'; end if;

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
grant execute on function public.room_view(text, text) to anon, authenticated;
grant execute on function public.join_room(text, text, text) to anon, authenticated;
grant execute on function public.deal_round(text, text) to anon, authenticated;
grant execute on function public.set_game(text, text, text) to anon, authenticated;
grant execute on function public.show_ready(text, text) to anon, authenticated;
grant execute on function public.show_setup(text, text, text, text[]) to anon, authenticated;
grant execute on function public.show_start(text, text) to anon, authenticated;
grant execute on function public.show_pick(text, text, integer) to anon, authenticated;
grant execute on function public.show_call(text, text) to anon, authenticated;
grant execute on function public.show_react(text, text) to anon, authenticated;
grant execute on function public.show_next(text, text) to anon, authenticated;
grant execute on function public.show_restart(text, text) to anon, authenticated;
