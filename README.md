# Stringing Desk

A lightweight badminton stringing job tracker built with React, TypeScript and FastAPI. It runs as one Cloudflare Python Worker, which serves the built React site and the FastAPI backend (`backend/src/main.py`). Data is stored in Cloudflare D1, Cloudflare's hosted SQLite.

## Run locally

Requires Node 22 or newer and [uv](https://docs.astral.sh/uv/getting-started/installation/), which installs Python and the backend packages for you.

```bash
npm install
npm run db:migrate:local
npm run dev:api
```

Open `http://localhost:8787`. This serves the built site and the API, using a local database in `backend/.wrangler/`. No Cloudflare account is needed. The first start takes longer while the Python runtime downloads.

For live reload while editing the frontend, leave that running, start `npm run dev` in a second terminal and open `http://localhost:5173`.

## Deploy to Cloudflare

**The app has no login of its own.** Anyone who can reach the URL can read and change customer names, phone numbers and jobs. Complete step 4 before importing or entering real data.

1. Sign in and create the database:

   ```bash
   npx wrangler login
   npx wrangler d1 create stringing-desk
   ```

2. Put the `database_id` it prints into `backend/wrangler.toml`, replacing the placeholder. Then create the tables:

   ```bash
   npm run db:migrate:remote
   ```

3. Deploy the site and the API together. This prints the site's `workers.dev` address:

   ```bash
   npm run deploy
   ```

4. Restrict who can open it with Cloudflare Access (Zero Trust must be enabled on your account):
   1. In the dashboard, go to **Workers & Pages** and select **stringing-desk**.
   2. Open the **Access** tab and select **Protect this Worker behind Access**.
   3. Choose **All traffic**. **Previews only** would leave the live site open.
   4. Choose a policy that allows only the people you want, then select **Apply Access**.
   5. Open the site in a private window and confirm that it asks you to sign in.

   See [Cloudflare's instructions](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

Run `npm run deploy` again to publish later changes. If you add a file to `backend/migrations/`, run `npm run db:migrate:remote` first.

## Copy data from an existing SQLite database

Do this on the computer that has `stringing.db`, after deploying and before adding jobs to the new site. The export needs only Python 3. The import needs Node, `npm install`, `npx wrangler login`, and the same `backend/wrangler.toml` with your real `database_id`.

1. Stop the old backend so no jobs are added during the copy. Updating this folder to the new version leaves `backend/stringing.db` in place.

2. Export the data. This only reads the old database, and prints row counts and total revenue:

   ```bash
   python3 scripts/sqlite_to_d1.py backend/stringing.db
   ```

3. Import it:

   ```bash
   npx wrangler d1 execute stringing-desk --remote -c backend/wrangler.toml --file=d1-import.sql
   ```

4. Compare the totals with those from step 2:

   ```bash
   npx wrangler d1 execute stringing-desk --remote -c backend/wrangler.toml --command "SELECT (SELECT COUNT(*) FROM locations) AS locations, (SELECT COUNT(*) FROM inventory) AS inventory, (SELECT COUNT(*) FROM jobs) AS jobs, (SELECT SUM(total_cents) / 100.0 FROM jobs) AS revenue"
   ```

5. Delete `d1-import.sql`. It contains customer details. Keep `stringing.db` as a backup.

IDs, notes, stock usage and locations are preserved, and your locations replace the default ones. To rehearse first, run `npm run db:migrate:local` and use `--local` instead of `--remote` in steps 3 and 4.

If the import stops with `target_database_is_not_empty`, the new database already has jobs or inventory and nothing was imported.
