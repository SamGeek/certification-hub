# Frontend

Next.js App Router interface for the public certification catalogue and a localhost-only development PDF-import workflow.

## Local development with Docker (recommended)

Use the repository root instructions: `docker compose up --build`. The frontend runs in a Node 22 container at `http://localhost:3001`; its API proxy talks to the backend using the private Compose service name. No Node installation is required on the host.

For manual host development, Node.js 22 and npm are required:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` to the NestJS API base URL (normally `http://localhost:3000`). For local PDF imports, set the same random 32-byte `ADMIN_DEV_TOKEN` in `backend/.env` and `frontend/.env.local`. The token is server-side only and must never use a `NEXT_PUBLIC_` prefix. Host-based development uses `ADMIN_API_BASE_URL=http://127.0.0.1:3000`; Docker Compose uses the fixed internal service address `http://backend:3000`.

## Routes and API integration

- `/login` — account sign-in.
- `/verify-email?token=…` — email verification from the account email.
- `/forgot-password` — request a password-reset email.
- `/reset-password?token=…` — set a new password from the reset email.
- `/` — published catalogue with text search, provider code, level, and API-backed pagination.
- `/certifications/[slug]` — public certification details and exact minor-unit price formatting.
- `/admin/certifications` — read-only list of published certifications and administration access state.
- `/admin/certifications/new` — disabled form showing the unavailable dependencies.
- `/admin/imports` — local development upload, processing, batch review and explicitly confirmed publication workflow.

Catalogue requests use the API's documented `page`, `limit`, `q`, `provider`, `level`, and `sortOrder` parameters. Only public certification fields are mapped into page data.

The development import screen is enabled only with the server-side token and runs only on localhost. It supports multiple PDFs per batch, asynchronous status/retry, page transcript provenance, manual corrections and a separate explicit validation and publication step. Authentication forms call the backend auth endpoints directly with credentialed requests and the required request-origin marker. Session cookies are HttpOnly; the browser never reads or constructs session tokens. The UI does not store passwords or tokens after submission. Production admin API routes remain fail-closed with 403 until session-based RBAC is implemented.

The current public API does not provide real question counts, objectives/domains, or user entitlements. The interface does not infer or claim any of them.
