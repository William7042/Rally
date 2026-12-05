create function public.approve_plan(p_id uuid, p_approve boolean, p_changes jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  plan public.plan_versions;
  m public.missions;
  t public.tasks;
  payload jsonb;
  change jsonb;
  fields jsonb;
  person jsonb;
  affected uuid[] := '{}';
  assignee uuid;
begin
  perform pg_advisory_xact_lock(94120501);
  select * into plan from public.plan_versions where id = p_id for update;
  select * into m from public.missions where id = plan.mission_id for update;
  if not coalesce(private.is_group_organizer(m.group_id), false) then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if plan.status <> 'pending' then raise exception 'Plan is no longer pending'; end if;
  if p_approve is null then raise exception 'Approval decision is required'; end if;
  if not p_approve then
    update public.plan_versions set status = 'rejected' where id = p_id;
    return;
  end if;
  if m.status = 'done' or m.ends_at <= now() then raise exception 'Mission has ended'; end if;
  payload := coalesce(p_changes, plan.changes);
  if jsonb_typeof(payload->'changes') is distinct from 'array'
     or jsonb_typeof(payload->'summary') is distinct from 'string'
     or jsonb_typeof(payload->'why_time') is distinct from 'string'
     or jsonb_typeof(payload->'supplies') is distinct from 'array'
     or jsonb_typeof(payload->'risks') is distinct from 'array' then
    raise exception 'Invalid plan changes';
  end if;
  for change in select value from jsonb_array_elements(payload->'changes') loop
    if change->>'op' = 'add' then
      fields := change->'task';
      if jsonb_typeof(fields->'assignees') is distinct from 'array' then
        raise exception 'New tasks require an assignees list';
      end if;
      insert into public.tasks (mission_id, title, steps, place, lat, lng, starts_at, minutes,
        people_needed, req_transport, req_lifting, req_certs, proof_needed)
      select m.id, candidate.title, candidate.steps, candidate.place, candidate.lat,
        candidate.lng, candidate.starts_at, candidate.minutes, candidate.people_needed,
        candidate.req_transport, candidate.req_lifting, candidate.req_certs, candidate.proof_needed
      from jsonb_populate_record(null::public.tasks, fields ||
        jsonb_build_object('req_transport', fields#>'{requires,transport}',
          'req_lifting', fields#>'{requires,lifting}', 'req_certs', fields#>'{requires,certs}')) candidate
      returning * into t;
    elsif change->>'op' in ('update', 'cancel') then
      select * into t from public.tasks
        where id = (change->>'task_id')::uuid and mission_id = m.id for update;
      if not found or t.status = 'verified' then
        raise exception 'Task does not exist in this mission or is verified';
      end if;
      if change->>'op' = 'cancel' then
        update public.tasks set status = 'cancelled' where id = t.id;
        continue;
      end if;
      if t.status = 'cancelled' then raise exception 'Cancelled tasks cannot be updated'; end if;
      fields := change->'fields';
      if jsonb_typeof(fields) is distinct from 'object' then raise exception 'Invalid task fields'; end if;
      update public.tasks existing set (title, steps, place, lat, lng, starts_at, minutes,
        people_needed, req_transport, req_lifting, req_certs, proof_needed) =
        (candidate.title, candidate.steps, candidate.place, candidate.lat, candidate.lng,
         candidate.starts_at, candidate.minutes, candidate.people_needed,
         candidate.req_transport, candidate.req_lifting, candidate.req_certs, candidate.proof_needed)
        from jsonb_populate_record(t, fields - array['req_transport','req_lifting','req_certs'] ||
          case when fields ? 'requires' then jsonb_build_object(
            'req_transport', fields#>'{requires,transport}', 'req_lifting', fields#>'{requires,lifting}',
            'req_certs', fields#>'{requires,certs}') else '{}'::jsonb end) candidate
        where existing.id = t.id returning existing.* into t;
    else
      raise exception 'Unknown plan change operation';
    end if;

    if fields ? 'assignees' then
      delete from public.assignments a where a.task_id = t.id
        and not exists (select 1 from jsonb_array_elements(fields->'assignees') x
          where (x->>'user_id')::uuid = a.user_id);
      for person in select value from jsonb_array_elements(fields->'assignees') loop
        insert into public.assignments (task_id, user_id, status, reason)
        values (t.id, (person->>'user_id')::uuid, 'offered', person->>'reason')
        on conflict (task_id, user_id) do update set reason = excluded.reason,
          status = case when assignments.status::text = 'declined' then excluded.status else assignments.status end;
      end loop;
      if t.status in ('open', 'assigned', 'accepted') then
        update public.tasks set status = case
          when exists (select 1 from public.assignments where task_id = t.id and status = 'accepted')
            then 'accepted'
          when exists (select 1 from public.assignments where task_id = t.id and status = 'offered')
            then 'assigned'
          else 'open' end
        where id = t.id;
      end if;
    end if;
    affected := array_append(affected, t.id);
  end loop;

  -- Check the final schedule so a plan can move or cancel overlapping work atomically.
  for t in select * from public.tasks where id = any(affected) and status <> 'cancelled' loop
    if t.starts_at < m.starts_at or t.starts_at + make_interval(mins => t.minutes) > m.ends_at then
      raise exception 'Task must fit within the mission';
    end if;
    if (select count(*) from public.assignments where task_id = t.id and status <> 'declined') > t.people_needed then
      raise exception 'Task exceeds its staffing capacity';
    end if;
    for assignee in select user_id from public.assignments where task_id = t.id and status <> 'declined' loop
      perform private.assert_assignment(t, assignee);
    end loop;
  end loop;

  update public.missions set summary = payload->>'summary', why_time = payload->>'why_time',
    supplies = array(select jsonb_array_elements_text(payload->'supplies')),
    risks = array(select jsonb_array_elements_text(payload->'risks')), status = 'active'
    where id = m.id;
  update public.plan_versions set changes = payload, status = 'approved' where id = p_id;
end;
$$;

create function public.share_location(p_location jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.missions;
  actor uuid := auth.uid();
begin
  select * into m from public.missions where id = (p_location->>'mission_id')::uuid for share;
  if not coalesce(private.is_group_member(m.group_id), false) then
    raise exception 'Group membership required' using errcode = '42501';
  end if;
  if m.status <> 'active' or m.ends_at <= now() then raise exception 'Mission is not active'; end if;

  insert into public.locations (user_id, mission_id, lat, lng, accuracy_m, updated_at)
  values (actor, m.id, (p_location->>'lat')::double precision, (p_location->>'lng')::double precision,
    (p_location->>'accuracy_m')::double precision, clock_timestamp())
  on conflict (user_id, mission_id) do update set lat = excluded.lat, lng = excluded.lng,
    accuracy_m = excluded.accuracy_m, updated_at = excluded.updated_at
  where locations.updated_at <= excluded.updated_at - interval '15 seconds';
end;
$$;

create function public.stop_sharing_location(p_mission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_group_member(private.mission_group(p_mission_id)), false) then
    raise exception 'Group membership required' using errcode = '42501';
  end if;
  delete from public.locations where mission_id = p_mission_id and user_id = auth.uid();
end;
$$;

revoke all on function public.approve_plan(uuid, boolean, jsonb),
  public.share_location(jsonb), public.stop_sharing_location(uuid) from public, anon;
grant execute on function public.approve_plan(uuid, boolean, jsonb),
  public.share_location(jsonb), public.stop_sharing_location(uuid) to authenticated;
