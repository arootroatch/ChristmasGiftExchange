# Idea: Fixed staging site at staging.gift-exchange-generator.com

Status: **parked**. Brainstormed 2026-12-02 to 2026-12-04, not approved, nothing built.

## Why

Today, every push to `main` uploads a draft deploy to Netlify, and each one gets a new URL.
The goal is one fixed address to check work before it reaches production:
`staging.gift-exchange-generator.com`.

## How it works today

- `.github/workflows/vitest.yml` runs on every push to `main`: lint, CodeQL, gitleaks, unit tests, e2e.
  If all pass, `deploy-staging` runs migrations and syncs indexes against the `gift-exchange-staging`
  database, then uploads a draft with `netlify-cli deploy --dir=dist` (no `--prod`). That draft is the
  changing URL.
- `.github/workflows/deploy-production.yml` runs by hand. It checks that the commit had a green
  "Test and Deploy" run, runs migrations against `gift-exchange`, and deploys with `--prod`.
- PRs target `main`. No tests run on PRs. `main` has no branch protection.

## Shared plan (applies to both options)

### Branch flow

1. Feature PRs target `staging`. Tests run on the PR, and branch protection requires them to pass.
2. Merging into `staging` runs the full test suite again. Then it updates the staging database and
   deploys the staging site.
3. Open a PR from `staging` into `main`. A required check rejects PRs into `main` that do not come from
   this repo's `staging` branch. A fork with a branch named `staging` must not pass.
4. Merging into `main` deploys production automatically, but only when both are true:
   - the merge came from `staging`. Check the merge commit's second parent, or look up the PR through
     the GitHub API.
   - the staging commit that was merged had a fully green run, including its staging deploy.
     Also confirm that `main` contains exactly that code: the merge commit's tree matches the staging
     commit's tree.

   If either check fails, production does not change.
5. This needs **merge commits**. A squash merge creates a new commit with no green run, so the check
   would fail.
6. Keep the manual "Deploy Production" button for redeploys and rollbacks, with the same checks.

### Staging must not touch production

Before going live, check each of these:

- **Database:** staging must use `gift-exchange-staging`. A wrong value would let staging change real
  user data.
- **`JWT_SECRET`:** staging needs its own secret. With a shared secret, a staging login token would
  also work on production.
- **Email links:** `absoluteUrl()` in `netlify/shared/links.mjs` uses `process.env.URL`. Two templates
  hardcode the production dashboard link:
  - `netlify/shared/emails/secretSanta.mjs`
  - `netlify/shared/emails/wishlistNotification.mjs`

  Staging emails would send people to production.
- **Real emails:** staging sends through Postmark. Decide whether that is OK, or send only to an
  allowlist.
- **Login origin check:** `validateOrigin()` in `netlify/shared/middleware.mjs` matches with
  `includes("gift-exchange-generator.com")`, so the staging subdomain already passes. No change needed.

## Option A: Netlify branch subdomain + build hook

Netlify builds the `staging` branch itself, and its branch subdomain gives the fixed URL.
Branch subdomains need Netlify DNS. The domain already uses it (NS1 name servers `dns*.p07.nsone.net`).

**Why Netlify has to build:** Netlify's CLI docs say an `--alias` deploy "doesn't create a branch
deploy and can't be used in conjunction with the branch subdomain feature." So GitHub can't upload the
build as it does today.

**How tests and migrations still come first:**

1. In `netlify.toml`, set `[build] ignore = "exit 0"`. Netlify then skips every build that a push
   starts.
2. Create a Netlify **build hook** for the `staging` branch. A build hook is a private URL that starts a
   build when called. Store it as a GitHub secret.
3. The staging workflow does its work in this order: run tests, run migrations, sync indexes, call the
   hook.

   Netlify's docs say the ignore command "won't cancel a build triggered by a build hook, regardless of
   exit code."
4. **Don't use** Netlify's "Stop builds" setting. It also blocks build hooks.

**Gap: the hook builds the branch's latest commit, not a chosen one.**

- **Problem:** the docs list no way to pick a commit. Suppose someone merges while tests are still
  running. Netlify could then build newer code that hasn't been tested.
- **Fix:** GitHub sends the tested commit's ID in the hook body. Netlify's build reads it from
  `INCOMING_HOOK_BODY` (URL-encoded) and fails if it doesn't match `COMMIT_REF`.
- **Result:** the newer commit goes through its own tests.

**Other notes:**

- **Not confirmed in the docs:** whether a hook build of a non-production branch updates the branch
  subdomain. Test this first.
- **Settings:** values that differ for staging must be set for the `staging` branch in the Netlify UI.
  Netlify only passes `URL`, `SITE_NAME` and `SITE_ID` to functions while they run. Variables set in
  `netlify.toml` don't reach functions. So a staging-specific URL needs its own variable.
- **Rollout risk:** if Netlify builds are currently stopped, turning them on could let pushes to `main`
  build and publish production without our checks. Put `ignore = "exit 0"` on `main` *before* turning
  builds on.
- **Known risk, also true today:** if the Netlify build fails after migrations ran, the old code runs
  against the migrated database.

## Option B: Second Netlify site for staging (preferred when parked)

Create a separate Netlify site whose production domain is `staging.gift-exchange-generator.com`.
GitHub keeps building and uploading, as it does today, but deploys with `--prod` to the staging site.

**Why it was preferred:**

- **No extra build machinery:** no hook, no skipped builds and no commit-matching. GitHub deploys
  exactly the commit it tested.
- **Separate settings:** staging has its own environment variables, so the database name and
  `JWT_SECRET` can't mix with production.
- **Links follow the site:** `URL` is the staging domain on the staging site, so `absoluteUrl()` links
  point to staging. The two hardcoded email links still need fixing.

**Costs:**

- There are two sites to configure.
- It doesn't use Netlify's branch subdomain feature.
- Check whether production deploys on the second site cost extra on your Netlify plan.

**Setup:**

1. Create the site and add the custom domain. Netlify DNS adds the record.
2. Add `NETLIFY_STAGING_SITE_ID` as a GitHub secret.
3. Point the staging deploy step at that site with `--prod`.

## Trying it without changing `main`

GitHub runs a push's workflow from the file on the branch that was pushed. So:

1. Build the setup on a feature branch.
2. Create `staging` from that branch and test it end to end.

To back out, delete the `staging` branch and the second site. The automatic production deploy stays off
until the work merges into `main`, so test its checks separately.

## Not considered further

**Option C: fixed alias** (`--alias staging`, giving `staging--giftexchangegenerator.netlify.app`).

- **Why it was dropped:** it isn't the custom domain, and staging would share settings with production.
- **Why it might still be useful:** it's the smallest change if a fixed `netlify.app` URL is good
  enough. The origin check already accepts it.
