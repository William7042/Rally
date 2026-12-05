create function public.create_group(p_name text, p_type text)
returns public.groups
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  result public.groups;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if coalesce(length(btrim(p_name)), 0) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Enter a group name.';
  end if;

  insert into public.groups(name, type, join_code)
  values (btrim(p_name), p_type, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)))
  returning * into result;

  insert into public.memberships(group_id, user_id, role) values (result.id, actor, 'organizer');
  return result;
end;
$$;

create function public.join_group(p_code text)
returns public.groups
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  result public.groups;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  select * into result from public.groups where join_code = upper(btrim(p_code));
  if not found then raise exception using errcode = 'P0002', message = 'Join code not found.'; end if;

  insert into public.memberships(group_id, user_id, role) values (result.id, actor, 'member')
  on conflict (group_id, user_id) do nothing;
  return result;
end;
$$;

create function public.update_profile(p_profile jsonb)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  input public.profiles := jsonb_populate_record(null::public.profiles, p_profile);
  result public.profiles;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if coalesce(length(btrim(input.name)), 0) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Enter a profile name.';
  end if;

  perform pg_advisory_xact_lock(94120501);

  insert into public.profiles(user_id, name, skills, certs, transport, lifting, mobility, languages,
    interests, age_band, radius_km, notes)
  values (actor, btrim(input.name), input.skills, input.certs, input.transport, input.lifting,
    input.mobility, input.languages, input.interests, input.age_band, input.radius_km, input.notes)
  on conflict (user_id) do update set
    name = excluded.name, skills = excluded.skills, certs = excluded.certs, transport = excluded.transport,
    lifting = excluded.lifting, mobility = excluded.mobility, languages = excluded.languages,
    interests = excluded.interests, age_band = excluded.age_band, radius_km = excluded.radius_km,
    notes = excluded.notes
  returning * into result;
  return result;
end;
$$;

create function public.create_mission(p_mission jsonb)
returns public.missions
language plpgsql security definer set search_path = ''
as $$
declare
  input public.missions := jsonb_populate_record(null::public.missions, p_mission);
  result public.missions;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if not private.is_group_organizer(input.group_id) then
    raise exception using errcode = '42501', message = 'Only group organizers can create missions.';
  end if;
  if coalesce(length(btrim(input.goal)), 0) not between 1 and 5000 then
    raise exception using errcode = '22023', message = 'Enter a mission goal.';
  end if;
  if input.starts_at is null or input.ends_at is null or input.starts_at >= input.ends_at then
    raise exception using errcode = '22023', message = 'Mission ends_at must be later than starts_at.';
  end if;

  insert into public.missions(group_id, type, goal, lat, lng, starts_at, ends_at)
  values (input.group_id, input.type, btrim(input.goal), input.lat, input.lng, input.starts_at, input.ends_at)
  returning * into result;
  return result;
end;
$$;

create function public.respond_to_task(p_id uuid, p_action text, p_note text)
returns public.tasks
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  task_row public.tasks;
  mission_row public.missions;
  assignment_status text;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if p_action is null or p_action not in ('accept', 'decline', 'start', 'help', 'join') or length(p_note) > 2000 then
    raise exception using errcode = '22023', message = 'Invalid task response.';
  end if;

  perform pg_advisory_xact_lock(94120501);
  select * into task_row from public.tasks where id = p_id for update;
  select * into mission_row from public.missions where id = task_row.mission_id;
  if not found or not private.is_group_member(mission_row.group_id) then
    raise exception using errcode = 'P0002', message = 'Task not found.';
  end if;
  if mission_row.status <> 'active' or mission_row.ends_at <= now()
    or task_row.status in ('cancelled', 'verified', 'submitted') then
    raise exception 'This task is no longer available.';
  end if;

  select status into assignment_status from public.assignments where task_id = p_id and user_id = actor;

  case p_action
    when 'join' then
      if assignment_status = 'accepted' then return task_row; end if;
      if task_row.status not in ('open', 'assigned', 'accepted') then raise exception 'This task is no longer open for joining.'; end if;
      if assignment_status is distinct from 'offered' and (
        select count(*) from public.assignments where task_id = p_id and status <> 'declined'
      ) >= task_row.people_needed then
        raise exception 'This task has no remaining slots.';
      end if;
      perform private.assert_assignment(task_row, actor);
      insert into public.assignments(task_id, user_id, status, reason)
      values (p_id, actor, 'accepted', coalesce(p_note, ''))
      on conflict (task_id, user_id) do update set status = 'accepted', reason = coalesce(p_note, assignments.reason);
    when 'accept' then
      if assignment_status = 'accepted' then return task_row; end if;
      if assignment_status is distinct from 'offered' then raise exception 'You do not have an offer for this task.'; end if;
      perform private.assert_assignment(task_row, actor);
      update public.assignments set status = 'accepted', reason = coalesce(p_note, reason)
      where task_id = p_id and user_id = actor;
    when 'decline' then
      if assignment_status = 'declined' then return task_row; end if;
      if assignment_status is null then raise exception 'You do not have an assignment for this task.'; end if;
      update public.assignments set status = 'declined', reason = coalesce(p_note, reason)
      where task_id = p_id and user_id = actor;
    else
      if assignment_status is distinct from 'accepted' then
        raise exception using errcode = '42501', message = 'Accept the task before starting or requesting help.';
      end if;
      if p_action = 'help' then
        insert into public.reports(mission_id, user_id, type, text, lat, lng)
        values (mission_row.id, actor, 'task_help', coalesce(p_note, ''), task_row.lat, task_row.lng);
      end if;
  end case;

  update public.tasks set status = case
    when p_action = 'start' then 'in_progress'
    when p_action = 'help' then 'needs_help'
    when task_row.status in ('in_progress', 'needs_help') and exists (
      select 1 from public.assignments where task_id = p_id and status = 'accepted'
    ) then task_row.status
    when exists (select 1 from public.assignments where task_id = p_id and status = 'accepted') then 'accepted'
    when exists (select 1 from public.assignments where task_id = p_id and status = 'offered') then 'assigned'
    else 'open'
  end where id = p_id returning * into task_row;

  return task_row;
end;
$$;

create function public.submit_task(p_id uuid, p_photo_path text, p_note text)
returns public.submissions
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  task_row public.tasks;
  mission_row public.missions;
  result public.submissions;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if length(p_note) > 2000 then raise exception using errcode = '22023', message = 'The note is too long.'; end if;
  select * into task_row from public.tasks where id = p_id for update;
  select * into mission_row from public.missions where id = task_row.mission_id;
  if not found or not private.is_group_member(mission_row.group_id) then
    raise exception using errcode = 'P0002', message = 'Task not found.';
  end if;
  if not exists (select 1 from public.assignments where task_id = p_id and user_id = actor and status = 'accepted') then
    raise exception using errcode = '42501', message = 'Only assigned volunteers can submit proof.';
  end if;

  select * into result from public.submissions where photo_path = p_photo_path and task_id = p_id and user_id = actor;
  if found then return result; end if;

  if mission_row.status <> 'active' or mission_row.ends_at <= now()
    or task_row.status not in ('accepted', 'in_progress', 'needs_help') then
    raise exception 'This task is no longer accepting submissions.';
  end if;
  if split_part(p_photo_path, '/', 1) is distinct from actor::text
    or split_part(p_photo_path, '/', 2) is distinct from p_id::text then
    raise exception using errcode = '22023', message = 'Upload a photo for this task first.';
  end if;
  perform 1 from storage.objects
  where bucket_id = 'submission-photos' and name = p_photo_path and owner_id = actor::text
  for share;
  if not found then
    raise exception using errcode = '22023', message = 'Upload a photo for this task first.';
  end if;

  insert into public.submissions(task_id, user_id, photo_path, note)
  values (p_id, actor, p_photo_path, coalesce(p_note, '')) returning * into result;

  update public.tasks set status = 'submitted' where id = p_id;
  return result;
end;
$$;

create function public.review_submission(p_id uuid, p_decision text, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  submission_row public.submissions;
  task_row public.tasks;
  mission_row public.missions;
begin
  if actor is null then raise exception using errcode = '28000', message = 'Sign in to continue.'; end if;
  if p_decision is null or p_decision not in ('approve', 'redo') or length(p_note) > 2000 then
    raise exception using errcode = '22023', message = 'Invalid submission decision.';
  end if;
  select * into submission_row from public.submissions where id = p_id;
  select * into task_row from public.tasks where id = submission_row.task_id for update;
  select * into mission_row from public.missions where id = task_row.mission_id;
  if not found or not private.is_group_member(mission_row.group_id) then
    raise exception using errcode = 'P0002', message = 'Submission not found.';
  end if;
  if not private.is_group_organizer(mission_row.group_id) then
    raise exception using errcode = '42501', message = 'Only group organizers can review submissions.';
  end if;

  select * into submission_row from public.submissions where id = p_id for update;
  if submission_row.decision = p_decision then return; end if;
  if submission_row.decision is not null or task_row.status <> 'submitted' then
    raise exception 'This submission is no longer pending review.';
  end if;

  update public.submissions set decision = p_decision where id = p_id;
  update public.tasks set status = case p_decision when 'approve' then 'verified' else 'in_progress' end
    where id = task_row.id;
  if coalesce(length(p_note), 0) > 0 then
    insert into public.reports(mission_id, user_id, type, text, lat, lng)
    values (mission_row.id, submission_row.user_id, 'submission_review', p_note, task_row.lat, task_row.lng);
  end if;
end;
$$;

revoke all on function
  public.create_group(text, text),
  public.join_group(text),
  public.update_profile(jsonb),
  public.create_mission(jsonb),
  public.respond_to_task(uuid, text, text),
  public.submit_task(uuid, text, text),
  public.review_submission(uuid, text, text)
from public, anon, authenticated;

grant execute on function
  public.create_group(text, text),
  public.join_group(text),
  public.update_profile(jsonb),
  public.create_mission(jsonb),
  public.respond_to_task(uuid, text, text),
  public.submit_task(uuid, text, text),
  public.review_submission(uuid, text, text)
to authenticated;
