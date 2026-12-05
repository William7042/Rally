PROJECT: Rally. Volunteer groups type one goal; AI builds a plan on a live map,
assigns members by profile, repairs it when things change, and members submit photo proof.
Mission types: food, cleanup, relief, custom. No speech input.

STACK: Next.js App Router, TypeScript, Tailwind, Supabase (auth, Postgres, storage,
realtime), Leaflet with OpenStreetMap, OpenAI API (server only).

ENV: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY, OPENAI_MODEL, NEXT_PUBLIC_MOCK
Never commit secrets.

FILE OWNERSHIP (do not edit others' files; ask the owner)
 P1: package.json, supabase/, lib/types.ts, lib/data/, lib/server/, app/api/ (except AI routes)
 P2: lib/ai/, app/api/missions/[id]/plan, .../replan, app/api/help, app/api/submissions/[id]/check
 P3: app/(organizer)/, components/organizer/, components/map/
 P4: app/(member)/, app/page.tsx, app/layout.tsx, app/globals.css, components/member/, components/ui/

TABLES (uuid ids, created_at)
 profiles(user_id, name, skills[], certs[], transport none|bike|car|truck,
   lifting none|light|heavy, mobility[], languages[], interests[], age_band minor|adult,
   radius_km, notes)
 groups(id, name, type, join_code)
 memberships(group_id, user_id, role organizer|member, availability)
 missions(id, group_id, type, goal, lat, lng, starts_at, ends_at,
   status draft|active|done, summary, why_time, supplies[], risks[])
 tasks(id, mission_id, title, steps[], place, lat, lng, starts_at, minutes,
   people_needed, req_transport, req_lifting, req_certs[], proof_needed,
   status open|assigned|accepted|in_progress|submitted|verified|needs_help|cancelled)
 assignments(task_id, user_id, status offered|accepted|declined, reason)
 submissions(id, task_id, user_id, photo_path, note, ai_verdict, ai_note, decision)
 reports(id, mission_id, user_id, type, text, lat, lng)
 plan_versions(id, mission_id, changes jsonb, status pending|approved|rejected)
 agent_log(id, mission_id, tool, summary)
 locations(user_id, mission_id, lat, lng, accuracy_m, updated_at)  one row per user per mission

TYPES (lib/types.ts)
 PlanTask = {title, steps[], place, lat, lng, starts_at, minutes, people_needed,
   requires:{transport, lifting, certs[]}, proof_needed, assignees:[{user_id, reason}]}
 Change = {op:'add', task:PlanTask}
        | {op:'update', task_id, fields:Partial<PlanTask>}
        | {op:'cancel', task_id}
 PlanVersion.changes = {summary, why_time, supplies[], risks[], changes:Change[]}
 The first plan is a list of 'add' changes.

API (JSON; header Authorization: Bearer <supabase token>; errors {error:string})
 P1 POST /api/groups {name,type} -> {group}
 P1 POST /api/groups/join {code} -> {group}
 P1 PUT  /api/profile {profile} -> {profile}
 P1 POST /api/missions {group_id,type,goal,lat,lng,starts_at,ends_at} -> {mission}
 P1 POST /api/plans/:id/approve {approve:boolean, changes?} -> {ok}
 P1 POST /api/tasks/:id/respond {action:accept|decline|start|help|join, note?} -> {task}
 P1 POST /api/tasks/:id/submit  multipart photo, note -> {submission}
 P1 POST /api/submissions/:id/review {decision:approve|redo, note?} -> {ok}
 P1 POST /api/location {mission_id,lat,lng,accuracy_m} -> {ok}
 P1 DELETE /api/location?mission_id= -> {ok}
 P2 POST /api/missions/:id/plan -> {plan_version_id}
 P2 POST /api/missions/:id/replan {reason} -> {plan_version_id}
 P2 POST /api/help {group_id,message} -> {reply, suggestions:[{task_id,why}]} (max 3)
 P2 POST /api/submissions/:id/check -> {ai_verdict:ok|unclear|mismatch, ai_note}

CLIENT DATA (lib/data, written by P1; UI never queries Supabase directly)
 getSession, signIn, signUp, getMyGroups, getGroup, getMembers, getMissions,
 getMission(id) -> {mission,tasks,assignments,submissions,plan_versions,agent_log},
 getMyTasks, getLocations(mission_id), subscribeMission(id, onChange),
 and one function per P1 and P2 endpoint.
 With NEXT_PUBLIC_MOCK=1 every function returns realistic fake data.

LIVE LOCATION RULES
 Off by default. The member taps 'Share my location' for one mission and can stop anytime.
 Visible only to that mission's group: organizers see all sharers; members see people on
 their own tasks. Minors are visible to organizers only.
 Send at most every 15 s. Keep latest position only, no history. Delete on stop or when
 the mission ends. Show 'last seen' and mark positions older than 2 minutes as stale.
 Never show non-sharing people, aid recipients or homeless individuals on the map.

GLOBAL RULES
 AI proposes, code checks hard rules, organizer approves. Never invent external data.
 Label seeded demo data as simulated. Mobile friendly. Commit small, pull often.

use subagents if possible 
