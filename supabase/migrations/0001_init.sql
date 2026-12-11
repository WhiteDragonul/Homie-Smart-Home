-- Homie cloud: one row per house, its phones, the live state, phone commands and push notifications.
-- Every table has row level security. The hub signs in as its own user (role 'hub'); phones are 'member'.

create extension if not exists pgcrypto;

create table public.homes (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Homie' check (char_length(name) <= 40),
  created_at timestamptz not null default now()
);

create table public.home_members (
  home_id uuid not null references public.homes on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('hub', 'member')),
  name text not null default '' check (char_length(name) <= 40),
  created_at timestamptz not null default now(),
  primary key (home_id, user_id)
);
create unique index one_hub_per_home on public.home_members (home_id) where role = 'hub';
create index home_members_user on public.home_members (user_id);

create table public.home_state (
  home_id uuid primary key references public.homes on delete cascade,
  state jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table public.commands (
  id bigint generated always as identity primary key,
  home_id uuid not null references public.homes on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  cmd text not null,
  args jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'done', 'failed', 'expired')),
  result jsonb,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index commands_pending on public.commands (home_id, id) where status = 'pending';

create table public.notifications (
  id bigint generated always as identity primary key,
  home_id uuid not null references public.homes on delete cascade,
  level text not null check (level in ('info', 'warning', 'critical')),
  code text not null,
  body text not null check (char_length(body) <= 300),
  created_at timestamptz not null default now()
);
create index notifications_home on public.notifications (home_id, id desc);

create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table public.home_invites (
  code_hash text primary key,
  home_id uuid not null references public.homes on delete cascade,
  expires_at timestamptz not null
);

create table public.join_attempts (
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now()
);
create index join_attempts_user on public.join_attempts (user_id, at);

-- --- helpers (security definer: they read home_members without recursing into its own policies) ---
create function public.is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from home_members where home_id = h and user_id = auth.uid());
$$;

create function public.is_hub(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from home_members where home_id = h and user_id = auth.uid() and role = 'hub');
$$;

-- What a phone may ask the house to do. The hub checks the same list again (hub/homie/cloud.py).
create function public.phone_command_ok(cmd text, args jsonb) returns boolean
language sql immutable as $$
  select cmd in ('light.set', 'device.set', 'room.off', 'scene.run', 'lock.set', 'alarm.set', 'sos.trigger',
                 'emergency.cancel', 'med.taken', 'wellbeing.ok', 'away.start', 'away.stop', 'vacation.start',
                 'vacation.stop', 'intercom.reject', 'homie.ask')
     and (cmd <> 'lock.set' or args -> 'locked' = 'true'::jsonb)
     and (cmd <> 'alarm.set' or args -> 'armed' = 'true'::jsonb)
     and pg_column_size(args) < 2000;
$$;

-- --- row level security ---
alter table public.homes enable row level security;
alter table public.home_members enable row level security;
alter table public.home_state enable row level security;
alter table public.commands enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.home_invites enable row level security;     -- no policy: only the functions below touch it
alter table public.join_attempts enable row level security;    -- same

create policy "members read their home" on public.homes for select using (is_member(id));

create policy "members see each other" on public.home_members for select using (is_member(home_id));
create policy "a phone leaves" on public.home_members for delete using (user_id = auth.uid() and role = 'member');
create policy "the hub removes phones" on public.home_members for delete using (is_hub(home_id) and role = 'member');

create policy "members read the state" on public.home_state for select using (is_member(home_id));
create policy "the hub writes the state" on public.home_state for insert with check (is_hub(home_id));
create policy "the hub updates the state" on public.home_state for update using (is_hub(home_id));

create policy "members read commands" on public.commands for select using (is_member(home_id));
create policy "phones queue allowed commands" on public.commands for insert
  with check (user_id = auth.uid() and status = 'pending' and is_member(home_id) and not is_hub(home_id)
              and phone_command_ok(cmd, args));
create policy "the hub marks commands" on public.commands for update using (is_hub(home_id));

create policy "members read notifications" on public.notifications for select using (is_member(home_id));

create policy "own push subscriptions" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- --- functions the apps call ---

-- The hub's first sign-in: makes its home (once) and returns the id.
create function public.register_hub(p_name text default 'Homie') returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select home_id into h from home_members where user_id = auth.uid() and role = 'hub';
  if h is null then
    if exists (select 1 from home_members where user_id = auth.uid()) then
      raise exception 'this account is a phone, not a hub';
    end if;
    insert into homes (name) values (left(coalesce(p_name, 'Homie'), 40)) returning id into h;
    insert into home_members (home_id, user_id, role, name) values (h, auth.uid(), 'hub', 'hub');
  end if;
  return h;
end $$;

-- The hub makes a one-time code for a new phone (10 minutes). Only its hash is stored.
create function public.create_invite(p_home uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- no 0/O, 1/I/L
  code text := '';
  bytes bytea := gen_random_bytes(8);
begin
  if not is_hub(p_home) then raise exception 'not the hub of this home'; end if;
  for i in 0..7 loop
    code := code || substr(alphabet, 1 + get_byte(bytes, i) % length(alphabet), 1);
  end loop;
  delete from home_invites where home_id = p_home or expires_at < now();
  insert into home_invites values (encode(digest(code, 'sha256'), 'hex'), p_home, now() + interval '10 minutes');
  return code;
end $$;

-- A signed-in phone joins a house with the code from its screen. Returns null for a wrong code.
-- 5 wrong codes an hour, then wait.
create function public.join_home(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from join_attempts where user_id = auth.uid() and at > now() - interval '1 hour') >= 5 then
    raise exception 'too many tries, wait an hour';
  end if;
  delete from home_invites
   where code_hash = encode(digest(upper(replace(coalesce(p_code, ''), ' ', '')), 'sha256'), 'hex') and expires_at > now()
   returning home_id into h;
  if h is null then   -- null, not an exception: an exception would roll back the counted try
    insert into join_attempts (user_id) values (auth.uid());
    return null;
  end if;
  if exists (select 1 from home_members where user_id = auth.uid() and role = 'hub') then
    raise exception 'a hub account cannot join as a phone';
  end if;
  insert into home_members (home_id, user_id, role, name)
  values (h, auth.uid(), 'member', left(coalesce(nullif(trim(p_name), ''), 'Phone'), 40))
  on conflict (home_id, user_id) do nothing;
  delete from join_attempts where user_id = auth.uid();
  return h;
end $$;

revoke all on function public.register_hub(text), public.create_invite(uuid), public.join_home(text, text) from public, anon;
grant execute on function public.register_hub(text), public.create_invite(uuid), public.join_home(text, text) to authenticated;

-- Old rows go away: commands after a day, notifications after 30 days (run daily with pg_cron if enabled).
create function public.cleanup() returns void language sql security definer set search_path = public as $$
  delete from commands where created_at < now() - interval '1 day';
  delete from notifications where created_at < now() - interval '30 days';
  delete from join_attempts where at < now() - interval '1 day';
$$;
revoke all on function public.cleanup() from public, anon, authenticated;

-- Live updates for the phone app
alter publication supabase_realtime add table public.home_state, public.notifications, public.commands;
