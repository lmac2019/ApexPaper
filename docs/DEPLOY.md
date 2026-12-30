# Deploy ApexPaper on Cloudflare

Use a Cloudflare account with Workers Free and D1, Node.js 24 and the version of Wrangler locked in this project. One Worker serves both static assets and the API. A workers.dev subdomain is sufficient. Keep paid upgrades disabled. The free plan has request, database and CPU limits. Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

## GitHub Actions

[The workflow](../.github/workflows/apexpaper.yml) tests pushes to main, pull requests targeting main and manual runs. It uses Node 24, the npm lockfile, local D1, a Worker dry run and Chromium. Pull requests and default manual runs only run checks. The main branch runs the archived M33 comparison using the pinned reference from recovery/m33. Keep that branch available.

Production releases require the tested commit to still be the tip of main. The workflow verifies a D1 recovery bookmark before migrations. A failed Worker deployment does not undo completed migrations. If short trades exist, deploy a forward fix using a Worker that understands signed holdings. An older Worker will misstate cash and net worth.

1. In [Environments](https://github.com/lmac2019/ApexPaper/settings/environments), select **ApexPaper** and set environment secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Scope the token to the target account with Workers Scripts Edit and D1 Edit. Keep application authentication secrets in Cloudflare.
2. For one release, dispatch the workflow from main and select **Publish the tested main commit to production** or run `gh workflow run apexpaper.yml --ref main -f deploy=true`. Confirm the deploy job succeeded and check the live site. Manual runs from other branches cannot deploy.
3. Automatic releases are enabled by default. Each successful main push builds the tested commit, checks the branch tip, applies remote migrations, deploys the Worker and checks /api/me. Deployment jobs run one at a time.
4. Review [Actions runs](https://github.com/lmac2019/ApexPaper/actions/workflows/apexpaper.yml). Set the [repository variable](https://github.com/lmac2019/ApexPaper/settings/variables/actions) `APEXPAPER_AUTO_DEPLOY` to `false` to pause automatic deployments. For an incident, check migration compatibility before rolling back the Worker in Cloudflare.

## Existing deployment

[ApexPaper](https://apexpaper.tradepractice.workers.dev) is deployed as the `apexpaper` Worker. The checked-in D1 binding targets its production database. Market data is the default feed. Replay uses a separate D1 table added by migration 0003. Migration 0004 adds queued Market orders and a settlement trigger. Apply 0005_profiles.sql before publishing the profile and rankings routes. Apply 0006_ranking_consent.sql before deploying public portfolio values. Existing users must explicitly rejoin before their total value can appear. Apply 0007_public_history.sql before deploying trade history sharing. Existing rankings remain visible and trade histories stay private by default. The authentication secret is stored on Cloudflare. Only sign-in by email and password is currently configured.

For an update, verify the intended Cloudflare account and database before running `npm run deploy`. Do not create a second database or replace the authentication secret for routine updates. Use step 6 below to grant monitoring to a specific app account.

A restricted development environment needs `api.cloudflare.com` for deployment and `apexpaper.tradepractice.workers.dev` for direct smoke tests. Add the latter to existing network rules while preserving other hosts. This local restriction does not govern visitors to the published site.

## First deployment in a separate account

1. From a trusted terminal in the project root, sign in to your Cloudflare account and create a D1 database.

   ```sh
   npm ci
   npx wrangler login
   npx wrangler d1 create apexpaper
   ```

2. In `wrangler.jsonc`, replace the existing production UUID in `d1_databases[0].database_id` with the ID Cloudflare returned. Keep the binding name `DB` and the database name `apexpaper`. Check that this Worker name is unused in your account. If needed, change the top-level Worker name before deploying. Set up a workers.dev subdomain in Cloudflare if this is your first Worker.

3. Choose the sign-in method before inviting users. For the free CPU budget, prefer a [GitHub OAuth App](https://github.com/settings/developers). Set the homepage to the exact HTTPS Worker origin and the callback to that origin followed by `/api/auth/callback/github`. With both GitHub credentials present ApexPaper uses GitHub sign-in exclusively. The Worker must be able to reach GitHub's OAuth and user APIs. The alternative email/password mode uses Better Auth's password hashing, which can exceed the free Worker CPU budget. It has no email verification or password recovery. Validate sign-in on the deployed Worker before sharing.

4. Make a private file named `.env.deploy` in the project root. It is ignored by Git. Generate a new high-entropy session secret of at least 32 random bytes with a password manager and store it securely. Never reuse the local development secret or paste secrets in chat. Use the following key names with your own values. Omit both GitHub lines for email/password development. No secret should have a VITE_ prefix.

   ```dotenv
   BETTER_AUTH_SECRET=
   GITHUB_CLIENT_ID=
   GITHUB_CLIENT_SECRET=
   ```

5. Run the dry run. The second command below applies the schema to the **remote** database and publishes the site. Back up an existing database before applying changes. Keep the secret file private and out of the static output directory.

   ```sh
   npm run check:deploy
   npm run deploy -- --secrets-file .env.deploy
   ```

   The deploy script forwards the secrets file to Wrangler. Subsequent deploys can use `npm run deploy` after the secrets have been stored on the Worker. The `DEFAULT_FEED` setting in `wrangler.jsonc` controls the starting feed. Use `practice` for an offline development environment.

6. Open the URL printed by Wrangler and create your own account. Open **My account** and copy the account ID. Grant that account access to the aggregate site activity view.

   ```sh
   npm run owner:remote -- YOUR_ACCOUNT_ID
   ```

   Reload the page and open your initials menu again. Anyone with database management access can revoke a grant through the D1 console using `DELETE FROM monitors WHERE owner = 'YOUR_ACCOUNT_ID'`. This leaves trades and login intact.

7. Run `npm run check:market -- https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev`. Check the visible quote time during an open market. If the upstream refuses requests, switch to Practice and leave market trading unavailable until an appropriate feed is connected. Confirm that a second user cannot read the owner dashboard. Test a small practice buy, reload the page and sell the position. Start a replay, advance one session, then reopen it to check the saved date and fills.

## Scheduled paper orders

Deploy `wrangler.jsonc` with the Worker. The Cloudflare Cron Trigger `* 13-20 * * MON-FRI` covers US daylight and standard time in UTC. Verify this trigger in the Worker dashboard after deployment. The scheduler checks New York time and the quote provider's regular session. It never fills on simulated data, after hours, with a quote older than two minutes or with one predating the order. There is no public execution endpoint.

The Worker reads up to 20 pending orders per invocation, oldest check first, and shares one quote per symbol. Larger backlogs take additional minutes. Each selected order updates its last check time. During a regular 390-minute session with 20 pending orders, this can mean around 7,800 status updates plus index and settlement writes. Monitor D1 rows, Worker CPU and provider availability. Check the timestamp under each active order in the app. Cloudflare can take several minutes to propagate schedule changes.

`npm test` uses isolated local D1 and a simulated opening bell to test order processing. Local Wrangler does not run Cron Triggers automatically. To invoke the handler manually on a running local development server, use `curl http://localhost:3000/cdn-cgi/local/scheduled`. Its market-hours checks still apply.

## Operations

- Monitor Worker requests, CPU errors and D1 row usage in the Cloudflare dashboard. Polling is opt-in for the selected chart. A full 6.5-hour session at 15 seconds is about 1,560 selected-chart requests per user, plus account, watchlist, ranking and comparison requests.
- Most active and Analyze share a ranking snapshot. Each history request covers up to 20 symbols. A week or year sort across the full 331-symbol maximum can request 17 batches. History uses the existing provider and needs no extra key, scheduled job or D1 table. Run `npm run check:market -- https://apexpaper.tradepractice.workers.dev --analyze` to verify the deployed rankings and reference prices.
- Market lookup routes are public. Authentication routes use Better Auth's rate limiter. Restrict access or add rate limits for public market and visitor routes before wider use. Sign-up is open to users of the configured login method.
- Use D1 backup and restore tools before database changes. Local test accounts are never uploaded during deployment.
- The Worker origin is also the auth origin. Always use HTTPS in deployment. A domain change requires updating the GitHub OAuth callback.
- This deployment does not require a persistent process on a personal computer. Cloudflare hosts the Worker and data. The development server is independent.

### ETF income rollout

Migration 0008 records its UTC start time, indexes prior Market fills and creates a private credit ledger. Existing wallets default to cash. Apply it before publishing the Worker. The existing weekday cron checks up to three tickers every ten minutes during regular hours, rotating through previously traded symbols with a six-hour cooldown. Check Worker logs for failed ETF checks. No new API key or cron is required. Verify an eligible payout after the first applicable ex-date plus seven days. Check cash, shares, reinvestment fill and unchanged totals on retry. Use isolated local D1 for synthetic credits.
