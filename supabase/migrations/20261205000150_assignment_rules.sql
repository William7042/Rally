-- Mutations that change eligibility or assignments take this same advisory lock
-- before touching rows. It serializes scheduling across missions and groups.
create function private.assert_assignment(p_task public.tasks, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.missions;
  p public.profiles;
  availability_text text;
  task_end timestamptz := p_task.starts_at + make_interval(mins => p_task.minutes);
  distance_km double precision;
begin
  select * into strict m from public.missions where id = p_task.mission_id;
  select * into p from public.profiles where user_id = p_user_id;
  select availability into availability_text from public.memberships
    where group_id = m.group_id and user_id = p_user_id;

  if availability_text is null or p.user_id is null then
    raise exception 'Assignees must be group members with a complete profile';
  end if;
  if m.status = 'done' or p_task.starts_at < m.starts_at or task_end > m.ends_at then
    raise exception 'Task must fit within an unfinished mission';
  end if;
  if array_position(array['none','bike','car','truck'], p.transport::text)
        < array_position(array['none','bike','car','truck'], p_task.req_transport::text)
     or array_position(array['none','light','heavy'], p.lifting::text)
        < array_position(array['none','light','heavy'], p_task.req_lifting::text)
     or not (p.certs @> p_task.req_certs) then
    raise exception 'Assignee does not meet transport, lifting, or certification requirements';
  end if;

  -- The mission point is the only reference coordinate in the contract.
  distance_km := 12742 * asin(sqrt(least(1.0,
    sin(radians(p_task.lat - m.lat) / 2)^2
    + cos(radians(m.lat)) * cos(radians(p_task.lat))
      * sin(radians(p_task.lng - m.lng) / 2)^2)));
  if distance_km > p.radius_km then
    raise exception 'Task is outside the assignee radius from the mission point';
  end if;
  if trim(availability_text) <> '' then
    begin
      if not exists (
        select 1 from jsonb_array_elements(availability_text::jsonb) a
        where (a->>'starts_at')::timestamptz <= p_task.starts_at
          and (a->>'ends_at')::timestamptz >= task_end
      ) then
        raise exception 'Task is outside the assignee availability';
      end if;
    exception when invalid_text_representation or invalid_parameter_value
      or invalid_datetime_format or datetime_field_overflow then
      raise exception 'Assignee availability must contain explicit time windows';
    end;
  end if;

  if exists (
    select 1 from public.assignments a join public.tasks t on t.id = a.task_id
    where a.user_id = p_user_id and a.status <> 'declined'
      and t.id <> p_task.id and t.status <> 'cancelled'
      and tstzrange(t.starts_at, t.starts_at + make_interval(mins => t.minutes))
        && tstzrange(p_task.starts_at, task_end)
  ) then
    raise exception 'Assignee is double-booked';
  end if;
end;
$$;
revoke all on function private.assert_assignment(public.tasks, uuid) from public;
