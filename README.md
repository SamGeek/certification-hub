# Certification Hub

Multi-certification platform for certification exam preparation.

## Repository layout

- `docs/`: product, UX, architecture and data-model specifications.
- `prisma/schema.prisma`: PostgreSQL data model.
- `backend/`: NestJS API (modular monolith).
- `frontend/`: Next.js App Router catalogue and administration shell.
- `compose.yaml`: complete local Docker development environment.

## Local development with Docker (recommended)

Requirements: Docker Desktop with Docker Compose. Node.js, Poppler and Tesseract do not need to be installed on the Mac.

1. Create the local environment files:

   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```

2. In `frontend/.env.local`, set `ADMIN_API_BASE_URL=http://backend:3000` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000`. Compose sets `API_SERVER_BASE_URL=http://backend:3000` for the server-rendered catalogue; `NEXT_PUBLIC_API_BASE_URL` remains browser-reachable localhost. Never commit either environment file.

3. Start the stack:

   ```bash
   LOCAL_UID="$(id -u)" LOCAL_GID="$(id -g)" docker compose up --build
   ```

   Compose starts PostgreSQL, the Node 22 backend with Poppler and Tesseract English/French, and the Next.js frontend. Host UID/GID values ensure private local email files in the backend bind mount are owned by the host user. The backend applies committed Prisma migrations and generates Prisma Client on startup. Source code is bind-mounted for hot reload.

4. Open:

   - Frontend: [http://localhost:3001](http://localhost:3001)
   - PDF import workspace: [http://localhost:3001/admin/imports](http://localhost:3001/admin/imports)
   - API health: [http://localhost:3000/api/health](http://localhost:3000/api/health)

The application ports are published only on host loopback. PDF files are stored in the persistent private `import_storage` Docker volume, PostgreSQL data in `postgres_data`. Do not use `docker compose down -v` unless you intentionally want to delete these local databases and imported files.

Useful commands:

```bash
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
docker compose exec backend tesseract --list-langs
docker compose down
```

To stop containers without deleting data, use `docker compose down`. To rebuild after Dockerfile or dependency changes, use `docker compose up --build`.

### Local email verification

In Docker Compose, development emails are written as private `0600` files in
`/workspace/backend/.local-auth-mail` inside the backend container. This is
within the `./backend:/workspace/backend` bind mount, so the same files appear
on the host in `backend/.local-auth-mail/`. After registering or requesting a
verification email, view the newest message with:

```bash
latest_mail=$(ls -t backend/.local-auth-mail/*.txt | head -n 1)
cat "$latest_mail"
```

Or from inside the container:

```bash
docker compose exec backend sh -c 'latest_mail=$(ls -t /workspace/backend/.local-auth-mail/*.txt | head -n 1); cat "$latest_mail"'
```

To verify the flow manually, open `http://localhost:3001/register`, register
with an unused address, inspect the newest message and open its verification
link. The account should then be able to log in. To request another link,
follow the link from `/login` to `/resend-verification` and enter the same address. The
same generic confirmation is shown for eligible and unknown addresses.

To validate SMTP instead of local files, run outside the development Compose
configuration with `NODE_ENV` other than `development`, set `AUTH_PUBLIC_URL`,
`SMTP_URL` and `SMTP_FROM`, then register or request a reset email and confirm
delivery at the configured mailbox. Use `smtp://` with STARTTLS or `smtps://`,
URL-encode credentials, and keep the SMTP URL and sender in environment
secrets. The backend requires TLS and verifies server certificates; external
SMTP delivery is not covered by automated tests.

### Local PDF import behavior

The local import interface is available only in development and requires a verified, active account with the `CONTENT_EDITOR` or `ADMIN` role. Every operation is authorized by the backend using the HttpOnly session cookie; mutations also require the session-bound CSRF token and a trusted Origin. The same-origin frontend proxy forwards the session and CSRF headers only to the loopback backend or the fixed Docker Compose service. It does not create identities or grant roles.

The worker processes queued PDFs asynchronously in the API process. Poppler extracts selectable text per page; Tesseract English and French OCR is used only when a page has no meaningful selectable text. OCR is transcription only. Unrecognized layouts and OCR pages require review against the retained page transcript; manual corrections must faithfully reflect the source and must not generate or complete content. Uploads accept up to five PDFs per batch, at most 50 MiB each and 1,000 pages each. Publication requires every file to finish and the batch to be explicitly validated.

Select an editable existing version to add PDFs, or leave the selection empty and edit the proposed UTC timestamp identifier before submitting. A new version is created when the upload starts. If the upload fails after creation, retry using the selected version rather than creating another. Duplicate identifiers must be changed or selected as existing versions.

## Running tests

Backend and frontend scripts are documented in their respective package manifests. CI runs lint, tests and production builds.

Deployments use `prisma migrate deploy`, never `migrate dev`.

### PostgreSQL identity integration tests

These tests change roles and delete accounts, sessions and audit records. Use
**only disposable test databases**, never the Compose development database or
production. The auth database must initially have no ADMIN assignments. The
bootstrap database must be separate, initially have no ADMIN assignments or
`ADMIN_BOOTSTRAPPED` events, and be named `certification_hub_bootstrap_test`
(enforced by the test). `DATABASE_URL` and `AUTH_TEST_DATABASE_URL`, if set,
must name different databases from the bootstrap database. The name alone does
not make an existing database safe.
Do not run either suite concurrently against the same databases.

For example, with Docker running, create a separate ephemeral PostgreSQL
container (this does not use or change the Compose stack or its `.env` files):

```bash
docker run -d --name certification-hub-test-postgres --rm \
  -e POSTGRES_USER=test -e POSTGRES_DB=certification_hub_auth_test \
  -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1::5432 postgres:16-alpine
until docker exec certification-hub-test-postgres pg_isready -U test -d certification_hub_auth_test; do sleep 1; done
docker exec certification-hub-test-postgres createdb -U test certification_hub_bootstrap_test
TEST_PORT=$(docker port certification-hub-test-postgres 5432/tcp | sed 's/.*://')
export AUTH_TEST_DATABASE_URL="postgresql://test@127.0.0.1:${TEST_PORT}/certification_hub_auth_test?schema=public"
export BOOTSTRAP_TEST_DATABASE_URL="postgresql://test@127.0.0.1:${TEST_PORT}/certification_hub_bootstrap_test?schema=public"
cd backend
npm install
npm run prisma:generate
DATABASE_URL="$AUTH_TEST_DATABASE_URL" npm run prisma:migrate:deploy
DATABASE_URL="$BOOTSTRAP_TEST_DATABASE_URL" npm run prisma:migrate:deploy
DATABASE_URL="$AUTH_TEST_DATABASE_URL" npm run test:e2e
npm run lint
cd ..
docker stop certification-hub-test-postgres
unset AUTH_TEST_DATABASE_URL BOOTSTRAP_TEST_DATABASE_URL TEST_PORT
```

The container has no persistent volume; stopping it deletes both databases.
If a command fails, still run `docker stop certification-hub-test-postgres`
to clean up. With either URL missing the corresponding suite skips locally;
CI requires both URLs, migrates separate disposable PostgreSQL services and runs
the full E2E suite. To run just bootstrap, use
`npm --prefix backend run test:e2e -- --runTestsByPath test/bootstrap-admin.e2e-spec.ts`
with its URL set as above.

### First administrator bootstrap

Start the Compose stack and wait for the backend to finish applying migrations.
Register an account with a password at [http://localhost:3001/register](http://localhost:3001/register)
and verify it using the link in `backend/.local-auth-mail/` as described above.
The account must be active. Run the following on the host with access to the
running backend container, substituting the registered email:

   ```bash
   docker compose exec -w /workspace/backend backend npm run build
   docker compose exec -w /workspace/backend \
     -e BOOTSTRAP_ADMIN_CONFIRM=YES \
     -e BOOTSTRAP_ADMIN_EMAIL=admin@example.test \
     backend npm run admin:bootstrap
   ```

The command uses the container's `DATABASE_URL` and requires database access
and applied migrations. It normalizes the email, locks and rechecks the account,
and grants ADMIN and records `ADMIN_BOOTSTRAPPED` in one transaction. Competing
bootstrap attempts are serialized; a failure grants nothing. It refuses to run
if any ADMIN assignment exists or a bootstrap audit event already exists, even
if the original ADMIN was subsequently removed. Preserve audit events: deleting
them undermines the one-time check. Do not modify roles or audit records directly;
use the authorized administration API. Restrict command and database access to
trusted operators. There is no HTTP bootstrap endpoint, and the explicit
`BOOTSTRAP_ADMIN_CONFIRM=YES` is for this invocation only: never persist it in
an environment file or deployment configuration.

Sign out and sign back in as the promoted account, then open
[administration](http://localhost:3001/admin/certifications). ADMIN automatically inherits
CONTENT_EDITOR permissions; no separate editor assignment is required. If the
command refuses to run, check account verification/status and existing ADMIN
assignments; do not delete the audit event to retry.

Certification editors can list providers with `GET /api/admin/providers` and
create one with `POST /api/admin/providers` using `{ "code": "example",
"name": "Example" }`. Codes use lowercase letters, digits and hyphens (up to
64 characters); names must be nonblank and at most 200 characters. Both routes
require an editor session (ADMIN inherits this role); creation also requires the
standard origin, requested-with and CSRF headers. Providers are not seeded.
Editors can also use `GET /api/admin/certifications/by-slug/:slug` to retrieve
the status and submitted fields of a certification, including drafts, for
recovery after an interrupted creation. The route returns 404 if it is absent.
Published certifications can be edited from the administration catalogue; saving metadata does not change their publication status or replace their question banks.

## Identity API

The backend exposes `POST /api/auth/register` (`email`, `displayName`, `password`),
`verify-email` (`token`), `resend-verification` (`email`), `login` (`email`,
`password`), `forgot-password` (`email`), `reset-password` (`token`, `password`),
and `logout`; `GET /api/auth/me` returns the current profile and, for a valid session, the CSRF token needed after a reload. Passwords must be
12–128 characters. Registration, resend and forgot return the same generic
response whether an account is eligible or not. Public input cannot set roles,
status or verification. Verification links expire after 24 hours; reset links
expire after one hour. New links replace previous links of the same kind.

All POSTs require an exact `Origin` in `CORS_ORIGINS` and the header
`X-Requested-With: certification-hub`. Login returns `csrfToken` and sets
HttpOnly, host-only, SameSite=Lax cookies scoped to `/` (Secure except in
development). Send credentials on requests. Logout and protected admin
mutations additionally require the `X-CSRF-Token` header; `/me` returns the
CSRF token for a valid session after a page reload. Browser authentication and
authenticated certification requests use the frontend's same-origin gateway,
which forwards requests to `API_SERVER_BASE_URL` (or `ADMIN_API_BASE_URL`).
Set one of these server-side URLs to the actual backend; use HTTPS outside local
development, and do not use loopback in production. Configure `CORS_ORIGINS`
on the backend with the exact public frontend origin. The gateway preserves the
backend's cookie attributes and the original Origin; it does not grant roles or
replace backend session, RBAC, or CSRF checks. Use HTTPS in production.

Previously login went directly to the API hostname, so its host-only cookies
were not sent to frontend SSR or same-origin admin proxies when hostnames
differed. This code path confirms the failure mechanism; deployed hostnames
and cookie headers must still be checked to confirm a particular incident.
Existing API-host cookies cannot be migrated by the frontend: users with those
cookies must sign in once through the frontend after deployment. Because the
backend sees the gateway as the client IP, configure a trusted edge rate limiter
for authentication in production rather than trusting client-supplied
forwarded IP headers.

`/me` returns effective `roles` and
`permissions`: all users get
`account:read`, CONTENT_EDITOR gets `content:edit`, and ADMIN inherits that
role and also gets `admin:access`. These describe identity, not a replacement
for server-side route authorization. Certification writes and import
operations require `CONTENT_EDITOR` (inherited by `ADMIN`); only `ADMIN` may
use `POST` or `DELETE /api/admin/users/:userId/roles/:role` to manage
`CONTENT_EDITOR` and `ADMIN` assignments. Public catalogue and health routes
remain public.

Set `AUTH_PUBLIC_URL` to the frontend's public HTTPS base URL and configure
`SMTP_URL` and `SMTP_FROM`. SMTP requires TLS (STARTTLS or SMTPS) with normal
certificate verification. Credentials belong in environment secrets, not
source control. In development only, `AUTH_MAIL_DIR` is required and writes
private local mail files instead of using SMTP; these contain live tokens and
must not be shared or committed. In Docker Compose the exact path is
`/workspace/backend/.local-auth-mail` in the container and
`backend/.local-auth-mail/` on the host. Delete them after use. The links target
`/verify-email` and `/reset-password` on the frontend. The frontend sets a restrictive referrer
policy to protect tokens in these links.

Delivery is asynchronous and best-effort, not a durable queue. Failures are
logged with a sanitized category, message and stack; tokens, addresses and
SMTP credentials/URLs are redacted. Monitor these diagnostics and configure a
reliable SMTP service. Messages can be lost on process shutdown,
are not automatically retried, and mail configuration errors surface only on
delivery attempts. Verify SMTP TLS and delivery in the target environment;
the tests do not exercise an external SMTP server. Generic responses do not
guarantee constant-time behavior. Per-process IP/route limits (20 requests per 15
minutes) are a baseline, not a distributed limiter; use a trusted edge limiter
in multi-instance deployments and account for reverse-proxy IP handling.
Expired records may need periodic operational
cleanup. Session expiry is configured with `AUTH_SESSION_TTL_SECONDS` (300 to
2592000; default 604800). The migration normalizes existing email addresses and
fails if they collide; resolve duplicate accounts before deployment.
