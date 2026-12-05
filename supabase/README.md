# Rally data layer

## Local setup

With Docker running, install the npm dependencies and start Supabase from the repo root.

```sh
npm ci
npx supabase start
cp .env.example .env.local
```

Set `NEXT_PUBLIC_MOCK=0` in `.env.local`. Copy the local Supabase API URL,
publishable/anon key, and service-role key from `npx supabase status` to
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` respectively. Keep the service-role key in
server-side tooling. Set `RALLY_DEMO_PASSWORD` to a local demo password of
at least 12 characters if you want the simulated accounts.

```sh
npm run seed:demo
npm run dev
```

The seed prints the simulated account emails and join code. The outsider account
starts without a group membership. Remove the demo records and identities with
`npm run reset:demo`. Use these accounts in a dedicated development project.
The seed leaves live location sharing off.

For phones, run Next.js with `npm run dev -- --hostname 0.0.0.0` and set
`NEXT_PUBLIC_SUPABASE_URL` to a Supabase URL reachable by both phones.
For a local stack, use your computer's LAN IP and port 54321 if the network
permits it. Both phones use the same Rally URL and different test accounts.
Browser geolocation requires a secure origin. Use HTTPS for device location
testing. On a hosted Supabase development project, disable Confirm email under
the email provider to match the local configuration.

## Integration with P2, P3, and P4

With `NEXT_PUBLIC_MOCK=0`, the P1 client supports email/password sessions,
group creation and joining, profile updates, mission and task reads and writes,
plan approval, private proof upload and review, and opt-in location sharing.
Use `subscribeMission(id, onChange)` to refetch mission and location data.
It receives private invalidations containing the mission ID. Database policies
govern which rows each authenticated user can then read.

The organizer and member pages need their owners' UI work for an in-app
two-phone walkthrough. Plan approval applies a pending plan written to
`plan_versions` by P2. P2 endpoints are still owned by P2.

The contract gives tasks explicit transport, lifting, and certification
requirements. For approval, assignments must fit the mission's time window and
staffing limit, and cannot overlap non-cancelled tasks for the same user.
Radius is measured from the mission point because the schema has no volunteer
origin. Blank availability is unrestricted. A nonblank availability value is a
JSON list of absolute time windows, each with `starts_at` and `ends_at` in ISO
8601. The contract has no task-side age or mobility requirement fields.
The database restricts location visibility for minors independently of matching.

Run `npm run smoke:data` against the running development app to exercise real
signup, joining a group by code, plan approval, a member receiving the private
Realtime update, and outsider isolation. The command uses `RALLY_TEST_URL`
(default `http://localhost:3000`), creates temporary users and rows, and
removes them afterward.
