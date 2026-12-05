create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Volunteer',
  skills text[] not null default '{}',
  certs text[] not null default '{}',
  transport text not null default 'none' check (transport in ('none', 'bike', 'car', 'truck')),
  lifting text not null default 'none' check (lifting in ('none', 'light', 'heavy')),
  mobility text[] not null default '{}',
  languages text[] not null default '{}',
  interests text[] not null default '{}',
  age_band text not null default 'minor' check (age_band in ('minor', 'adult')),
  radius_km double precision not null default 0 check (radius_km between 0 and 40000),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  type text not null check (type in ('food', 'cleanup', 'relief', 'custom')),
  join_code text not null unique,
  created_at timestamptz not null default now()
);

create table public.memberships (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  role text not null check (role in ('organizer', 'member')),
  availability text not null default '',
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.missions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  type text not null check (type in ('food', 'cleanup', 'relief', 'custom')),
  goal text not null check (length(btrim(goal)) > 0),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'draft' check (status in ('draft', 'active', 'done')),
  summary text not null default '',
  why_time text not null default '',
  supplies text[] not null default '{}',
  risks text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  steps text[] not null default '{}',
  place text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  starts_at timestamptz not null,
  minutes integer not null check (minutes > 0),
  people_needed integer not null check (people_needed > 0),
  req_transport text not null check (req_transport in ('none', 'bike', 'car', 'truck')),
  req_lifting text not null check (req_lifting in ('none', 'light', 'heavy')),
  req_certs text[] not null default '{}',
  proof_needed boolean not null,
  status text not null default 'open' check (status in (
    'open', 'assigned', 'accepted', 'in_progress', 'submitted', 'verified', 'needs_help', 'cancelled'
  )),
  created_at timestamptz not null default now()
);

create table public.assignments (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null check (status in ('offered', 'accepted', 'declined')),
  reason text not null default '',
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  photo_path text not null unique,
  note text not null default '',
  ai_verdict text check (ai_verdict in ('ok', 'unclear', 'mismatch')),
  ai_note text,
  decision text check (decision in ('approve', 'redo')),
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  type text not null,
  text text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now()
);

create table public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  changes jsonb not null check (jsonb_typeof(changes) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table public.agent_log (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  tool text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

create table public.locations (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m double precision not null check (accuracy_m >= 0 and accuracy_m < 'Infinity'::float8),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, mission_id)
);

create index memberships_user_idx on public.memberships(user_id);
create index missions_group_idx on public.missions(group_id);
create index tasks_mission_idx on public.tasks(mission_id);
create index assignments_user_idx on public.assignments(user_id);
create index submissions_task_idx on public.submissions(task_id);
create index reports_mission_idx on public.reports(mission_id);
create index plan_versions_mission_idx on public.plan_versions(mission_id);
create index agent_log_mission_idx on public.agent_log(mission_id);
create index locations_mission_idx on public.locations(mission_id);

create function private.create_signup_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(user_id) values (new.id);
  return new;
end;
$$;
create trigger rally_signup_profile after insert on auth.users
for each row execute function private.create_signup_profile();

insert into public.profiles(user_id) select id from auth.users on conflict do nothing;

create function private.is_group_member(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships where group_id = p_group_id and user_id = (select auth.uid())
  );
$$;

create function private.is_group_organizer(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships
    where group_id = p_group_id and user_id = (select auth.uid()) and role = 'organizer'
  );
$$;

create function private.mission_group(p_mission_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select group_id from public.missions where id = p_mission_id;
$$;

create function private.task_mission(p_task_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select mission_id from public.tasks where id = p_task_id;
$$;

-- Also used to choose recipients of location invalidations. A former sharer
-- remaining in locations cannot be read after their group membership is removed.
create function private.location_recipients(p_mission_id uuid, p_sharer uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = '' as $$
  select viewer.user_id
  from public.missions mission
  join public.memberships sharer on sharer.group_id = mission.group_id and sharer.user_id = p_sharer
  join public.memberships viewer on viewer.group_id = mission.group_id
  join public.profiles profile on profile.user_id = p_sharer
  where mission.id = p_mission_id and (
    viewer.role = 'organizer' or (
      profile.age_band = 'adult' and exists (
        select 1 from public.tasks task
        join public.assignments mine on mine.task_id = task.id and mine.status = 'accepted'
        join public.assignments theirs on theirs.task_id = task.id and theirs.status = 'accepted'
        where task.mission_id = mission.id and task.status not in ('cancelled', 'verified')
          and mine.user_id = viewer.user_id and theirs.user_id = p_sharer
      )
    )
  );
$$;

create function private.can_read_location(p_mission_id uuid, p_sharer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.missions where id = p_mission_id and status = 'active' and ends_at > now()
  ) and exists (
    select 1 from private.location_recipients(p_mission_id, p_sharer)
    where user_id = (select auth.uid())
  );
$$;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.memberships enable row level security;
alter table public.missions enable row level security;
alter table public.tasks enable row level security;
alter table public.assignments enable row level security;
alter table public.submissions enable row level security;
alter table public.reports enable row level security;
alter table public.plan_versions enable row level security;
alter table public.agent_log enable row level security;
alter table public.locations enable row level security;

revoke all on public.profiles, public.groups, public.memberships, public.missions,
  public.tasks, public.assignments, public.submissions, public.reports,
  public.plan_versions, public.agent_log, public.locations from public, anon, authenticated;
grant select on public.profiles, public.groups, public.memberships, public.missions,
  public.tasks, public.assignments, public.submissions, public.reports,
  public.plan_versions, public.agent_log, public.locations to authenticated;
grant all on public.profiles, public.groups, public.memberships, public.missions,
  public.tasks, public.assignments, public.submissions, public.reports,
  public.plan_versions, public.agent_log, public.locations to service_role;

create policy profile_self on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy group_members on public.groups for select to authenticated using (private.is_group_member(id));
create policy membership_self_or_organizer on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.is_group_organizer(group_id));
create policy mission_group on public.missions for select to authenticated using (private.is_group_member(group_id));
create policy task_group on public.tasks for select to authenticated
  using (private.is_group_member(private.mission_group(mission_id)));
create policy assignment_group on public.assignments for select to authenticated
  using (private.is_group_member(private.mission_group(private.task_mission(task_id))));
create policy submission_group on public.submissions for select to authenticated
  using (private.is_group_member(private.mission_group(private.task_mission(task_id))));
create policy report_group on public.reports for select to authenticated
  using (
    private.is_group_member(private.mission_group(mission_id)) and (
      type <> 'submission_review' or user_id = (select auth.uid())
      or private.is_group_organizer(private.mission_group(mission_id))
    )
  );
create policy plan_version_group on public.plan_versions for select to authenticated
  using (private.is_group_member(private.mission_group(mission_id)));
create policy agent_log_group on public.agent_log for select to authenticated
  using (private.is_group_member(private.mission_group(mission_id)));
create policy location_audience on public.locations for select to authenticated
  using (private.can_read_location(mission_id, user_id));

create function public.get_group_members(p_group_id uuid)
returns table (
  user_id uuid, name text, skills text[], certs text[], transport text, lifting text,
  mobility text[], languages text[], interests text[], age_band text, radius_km double precision,
  notes text, created_at timestamptz, role text, availability text
)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.name, p.skills,
    case when visibility.full_profile then p.certs end,
    case when visibility.full_profile then p.transport end,
    case when visibility.full_profile then p.lifting end,
    case when visibility.full_profile then p.mobility end,
    case when visibility.full_profile then p.languages end,
    case when visibility.full_profile then p.interests end,
    case when visibility.full_profile then p.age_band end,
    case when visibility.full_profile then p.radius_km end,
    case when visibility.full_profile then p.notes end,
    case when visibility.full_profile then p.created_at end,
    m.role,
    case when visibility.full_profile then m.availability end
  from public.memberships m
  join public.profiles p on p.user_id = m.user_id
  cross join lateral (
    select p.user_id = (select auth.uid()) or private.is_group_organizer(p_group_id) as full_profile
  ) visibility
  where m.group_id = p_group_id and private.is_group_member(p_group_id)
  order by p.name, p.user_id;
$$;
revoke all on function public.get_group_members(uuid) from public, anon;
grant execute on function public.get_group_members(uuid) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('submission-photos', 'submission-photos', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'image/avif']);

create function private.can_upload_photo(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(storage.foldername(p_path)) = 2
    and (storage.foldername(p_path))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.assignments a
      join public.tasks t on t.id = a.task_id
      join public.missions m on m.id = t.mission_id
      where a.user_id = (select auth.uid()) and a.status = 'accepted'
        and t.id::text = (storage.foldername(p_path))[2]
        and t.status in ('accepted', 'in_progress', 'needs_help')
        and m.status = 'active' and m.ends_at > now()
        and private.is_group_member(m.group_id)
    );
$$;

create function private.can_read_photo(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.submissions s
    join public.tasks t on t.id = s.task_id
    join public.missions m on m.id = t.mission_id
    where s.photo_path = p_path
      and private.is_group_member(m.group_id)
      and (s.user_id = (select auth.uid()) or private.is_group_organizer(m.group_id))
  );
$$;

create function private.is_own_orphan_photo(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_path))[1] = (select auth.uid())::text
    and not exists (select 1 from public.submissions where photo_path = p_path);
$$;

create policy submission_photo_insert on storage.objects for insert to authenticated
with check (bucket_id = 'submission-photos' and private.can_upload_photo(name));
create policy submission_photo_read on storage.objects for select to authenticated
using (bucket_id = 'submission-photos' and (
  private.can_read_photo(name) or private.is_own_orphan_photo(name)
));
create policy submission_photo_delete_orphan on storage.objects for delete to authenticated
using (bucket_id = 'submission-photos' and private.is_own_orphan_photo(name));

-- Broadcast identifiers only. Postgres Changes does not apply row policies to DELETE
-- payloads, which could disclose the identities of location sharers.
create policy rally_private_mission_events on realtime.messages for select to authenticated
using (
  extension = 'broadcast' and
  (select realtime.topic()) = 'rally:user:' || (select auth.uid())::text
);

create function private.broadcast_mission_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  changed jsonb;
  mission_id uuid;
  target_group_id uuid;
  recipient uuid;
begin
  changed := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  case tg_table_name
    when 'missions' then
      mission_id := (changed ->> 'id')::uuid;
      target_group_id := (changed ->> 'group_id')::uuid;
    when 'assignments', 'submissions' then
      mission_id := private.task_mission((changed ->> 'task_id')::uuid);
    else
      mission_id := (changed ->> 'mission_id')::uuid;
  end case;
  if tg_table_name = 'locations' then
    for recipient in
      select user_id from private.location_recipients(mission_id, (changed ->> 'user_id')::uuid)
    loop
      perform realtime.send(jsonb_build_object('mission_id', mission_id),
        'mission_changed', 'rally:user:' || recipient::text, true);
    end loop;
  else
    target_group_id := coalesce(target_group_id, private.mission_group(mission_id));
    for recipient in
      select m.user_id from public.memberships m where m.group_id = target_group_id
    loop
      perform realtime.send(jsonb_build_object('mission_id', mission_id),
        'mission_changed', 'rally:user:' || recipient::text, true);
    end loop;
  end if;
  return null;
end;
$$;

create trigger rally_mission_changed after insert or update or delete on public.missions
for each row execute function private.broadcast_mission_change();
create trigger rally_task_changed after insert or update or delete on public.tasks
for each row execute function private.broadcast_mission_change();
create trigger rally_assignment_changed after insert or update or delete on public.assignments
for each row execute function private.broadcast_mission_change();
create trigger rally_submission_changed after insert or update or delete on public.submissions
for each row execute function private.broadcast_mission_change();
create trigger rally_plan_changed after insert or update or delete on public.plan_versions
for each row execute function private.broadcast_mission_change();
create trigger rally_agent_log_changed after insert or update or delete on public.agent_log
for each row execute function private.broadcast_mission_change();
create trigger rally_location_changed after insert or update or delete on public.locations
for each row execute function private.broadcast_mission_change();

create function private.clear_ended_mission_locations() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'active' or new.ends_at <= clock_timestamp() then
    delete from public.locations where mission_id = new.id;
  end if;
  return new;
end;
$$;
create trigger rally_clear_ended_mission_locations after update of status, ends_at on public.missions
for each row execute function private.clear_ended_mission_locations();

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('rally-clear-ended-locations', '* * * * *', $cron$
  delete from public.locations
  using public.missions
  where locations.mission_id = missions.id
    and (missions.status <> 'active' or missions.ends_at <= clock_timestamp());
$cron$);

revoke all on all functions in schema private from public;
grant execute on function private.is_group_member(uuid), private.is_group_organizer(uuid),
  private.mission_group(uuid), private.task_mission(uuid), private.can_read_location(uuid, uuid),
  private.can_upload_photo(text), private.can_read_photo(text), private.is_own_orphan_photo(text)
  to authenticated, service_role;
