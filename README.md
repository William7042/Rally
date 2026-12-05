# Rally

Step 0 scaffold for a volunteer coordination app. See [CONTRACT.md](CONTRACT.md)
for file ownership, data types, and API shapes.

## Start locally

Use Node.js 22 or later.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 for links to the organizer and member pages.
The example environment enables simulated data. Mock writes live in memory
for the current page session. The API routes serve static examples, and
production integrations are placeholders.

```sh
npm run typecheck
npm run build
```
