-- Daily Routine: schema, row-level security and functions.
-- Run this whole file once in the Supabase SQL Editor (Dashboard → SQL Editor → New query).
-- Safe to re-run: it drops and recreates the functions, and only creates tables that don't exist.

-- ───────────────────────── Tables ─────────────────────────

-- What you track hours for (your priorities).
create table if not exists activities (
  id                text primary key,                -- short slug, e.g. 'nn'
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label             text not null,
  color             text not null default '#5B6170',
  daily_target_min  int,                             -- e.g. 300 for 5 h of neural networks
  is_signal         boolean not null default false,  -- your Jobs-style "signal" goal
  sort              int not null default 0
);

-- Your routine template. Edit rows here (Table Editor) to change your day.
create table if not exists routine_blocks (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title           text not null,
  start_time      time not null,
  end_time        time,                              -- null for point-in-time blocks ("Eat banana ~3:50")
  kind            text not null check (kind in ('fixed', 'flex', 'choice', 'signal')),
  activity_id     text references activities (id),   -- hours go here when checked (fixed/flex/signal)
  options         text[] not null default '{}',      -- activity ids offered by a choice block
  default_option  text references activities (id),   -- what a one-tap check (widget) logs for a choice block
  note            text,                              -- shown under the title, e.g. 'Merry-Go-Round of Life'
  active_from     date,                              -- block only exists on/after this day
  active_until    date,                              -- ...and on/before this day
  sort            int not null default 0
);

-- One row per block per day. Created by ensure_today(); this is the "daily reset".
-- Template fields are copied in, so editing the routine never rewrites history.
create table if not exists day_blocks (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day             date not null,
  block_id        uuid references routine_blocks (id) on delete set null,
  title           text not null,
  start_time      time not null,
  end_time        time,
  kind            text not null,
  activity_id     text,
  options         text[] not null default '{}',
  default_option  text,
  block_note      text,
  sort            int not null default 0,
  status          text not null default 'pending'
                  check (status in ('pending', 'done', 'auto', 'missed', 'skipped')),
  completed_at    timestamptz,
  progress_note   text,                              -- "Finished Week 3 backprop videos"
  unique (user_id, day, block_id)
);
create index if not exists day_blocks_user_day on day_blocks (user_id, day);

-- Minutes spent per activity, attached to the block they happened in.
create table if not exists time_logs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day_block_id  uuid not null references day_blocks (id) on delete cascade,
  day           date not null,
  activity_id   text not null,
  minutes       int not null check (minutes > 0)
);
create index if not exists time_logs_user_day on time_logs (user_id, day);

-- One-off tasks that carry over until done.
create table if not exists errands (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null,
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_day    date
);

-- Tiny table the keep-alive GitHub Action reads, so the free project isn't paused.
create table if not exists keepalive (id int primary key, touched_at timestamptz default now());
insert into keepalive (id) values (1) on conflict do nothing;

-- ───────────────────────── Row-level security ─────────────────────────
-- Your GitHub Pages code (and its anon key) is public, so every row is locked to its owner.

alter table activities     enable row level security;
alter table routine_blocks enable row level security;
alter table day_blocks     enable row level security;
alter table time_logs      enable row level security;
alter table errands        enable row level security;
alter table keepalive      enable row level security;

do $$
declare t text;
begin
  foreach t in array array['activities', 'routine_blocks', 'day_blocks', 'time_logs', 'errands'] loop
    execute format('drop policy if exists owner_all on %I', t);
    execute format('create policy owner_all on %I for all to authenticated
                    using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

drop policy if exists keepalive_read on keepalive;
create policy keepalive_read on keepalive for select to anon, authenticated using (true);

revoke all on activities, routine_blocks, day_blocks, time_logs, errands from anon;
grant select, insert, update, delete on activities, routine_blocks, day_blocks, time_logs, errands to authenticated;
grant select on keepalive to anon, authenticated;

-- ───────────────────────── Functions ─────────────────────────
-- All run as the signed-in user (security invoker), so the policies above still apply.

-- Minutes a block lasts (0 for point-in-time blocks).
create or replace function block_minutes(p_start time, p_end time)
returns int language sql immutable as $$
  select case when p_end is null then 0
              else greatest(0, (extract(epoch from (p_end - p_start)) / 60)::int) end
$$;

-- Logs the default hours for a block that was checked without a split
-- (fixed/flex/signal → its activity; choice → its default option).
create or replace function log_default_minutes(p_id uuid)
returns void language sql security invoker as $$
  insert into time_logs (user_id, day_block_id, day, activity_id, minutes)
  select db.user_id, db.id, db.day,
         case when db.kind = 'choice' then db.default_option else db.activity_id end,
         block_minutes(db.start_time, db.end_time)
  from day_blocks db
  where db.id = p_id
    and block_minutes(db.start_time, db.end_time) > 0
    and (case when db.kind = 'choice' then db.default_option else db.activity_id end) is not null
$$;

-- Creates today's rows if missing, closes out earlier days, and auto-checks
-- fixed blocks that have ended. Both the web app and the widget call this on load.
--   p_day:     the "logical" day (the client resets at 4 am, so 1 am still counts as yesterday)
--   p_now_min: minutes since midnight of p_day (1 am the next morning = 1500)
create or replace function ensure_today(p_day date, p_now_min int)
returns setof day_blocks language plpgsql security invoker as $$
declare r record;
begin
  insert into day_blocks (user_id, day, block_id, title, start_time, end_time, kind,
                          activity_id, options, default_option, block_note, sort)
  select rb.user_id, p_day, rb.id, rb.title, rb.start_time, rb.end_time, rb.kind,
         rb.activity_id, rb.options, rb.default_option, rb.note, rb.sort
  from routine_blocks rb
  where rb.user_id = auth.uid()
    and (rb.active_from  is null or rb.active_from  <= p_day)
    and (rb.active_until is null or rb.active_until >= p_day)
  on conflict (user_id, day, block_id) do nothing;

  -- Earlier days: unchecked fixed blocks happened anyway; anything else unchecked was missed.
  update day_blocks set status = 'missed'
  where user_id = auth.uid() and day < p_day and status = 'pending' and kind <> 'fixed';

  for r in
    update day_blocks set status = 'auto', completed_at = now()
    where user_id = auth.uid() and status = 'pending' and kind = 'fixed'
      and (day < p_day
           or (day = p_day and extract(epoch from coalesce(end_time, start_time)) / 60 <= p_now_min))
    returning id
  loop
    perform log_default_minutes(r.id);
  end loop;

  return query
    select * from day_blocks
    where user_id = auth.uid() and day = p_day
    order by start_time, sort;
end $$;

-- Checks off a block.
--   p_logs: optional split, e.g. '{"nn": 45, "piano": 30}'. Omit it to log the default.
--   p_note: optional progress note.
create or replace function complete_block(p_id uuid, p_logs jsonb default null, p_note text default null)
returns day_blocks language plpgsql security invoker as $$
declare result day_blocks;
begin
  update day_blocks
     set status = 'done', completed_at = now(),
         progress_note = coalesce(nullif(trim(p_note), ''), progress_note)
   where id = p_id and user_id = auth.uid()
  returning * into result;
  if result.id is null then
    raise exception 'Block % not found', p_id;
  end if;

  delete from time_logs where day_block_id = p_id;
  if p_logs is null then
    perform log_default_minutes(p_id);
  else
    insert into time_logs (user_id, day_block_id, day, activity_id, minutes)
    select result.user_id, p_id, result.day, key, value::int
    from jsonb_each_text(p_logs)
    where value::int > 0;
  end if;
  return result;
end $$;

-- Unchecks a block (or marks it skipped) and removes its hours.
create or replace function reset_block(p_id uuid, p_status text default 'pending')
returns day_blocks language plpgsql security invoker as $$
declare result day_blocks;
begin
  if p_status not in ('pending', 'skipped') then
    raise exception 'Status must be pending or skipped';
  end if;
  delete from time_logs where day_block_id = p_id and user_id = auth.uid();
  update day_blocks set status = p_status, completed_at = null
   where id = p_id and user_id = auth.uid()
  returning * into result;
  return result;
end $$;

grant execute on function block_minutes(time, time), log_default_minutes(uuid),
  ensure_today(date, int), complete_block(uuid, jsonb, text), reset_block(uuid, text) to authenticated;
revoke execute on function log_default_minutes(uuid), ensure_today(date, int),
  complete_block(uuid, jsonb, text), reset_block(uuid, text) from anon, public;
