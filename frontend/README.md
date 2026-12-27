# Frontend

Next.js App Router interface for the public certification catalogue, PDF-import, and Question Builder workflows.

## Local development with Docker (recommended)

Use the repository root instructions: `docker compose up --build`. The frontend runs in a Node 22 container at `http://localhost:3001`; its API proxy talks to the backend using the private Compose service name. No Node installation is required on the host.

For manual host development, Node.js 22 and npm are required:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` to the browser-reachable NestJS API base URL (normally `http://localhost:3000`). `API_SERVER_BASE_URL` is used for server-rendered catalogue requests and falls back to the public URL when unset. Authenticated requests use a same-origin gateway that requires `API_SERVER_BASE_URL` or `ADMIN_API_BASE_URL`, without a localhost fallback in production. Docker Compose sets both to `http://backend:3000`, while host development can use `http://localhost:3000`. For local PDF imports, `ADMIN_API_BASE_URL` defaults to `http://127.0.0.1:3000`. No development token or client-supplied role is used.

## Routes and API integration

- `/register` — public account registration; a verified email is required before sign-in.
- `/login` — account sign-in.
- `/resend-verification` — request another verification email with a generic response.
- `/verify-email?token=…` — email verification from the account email.
- `/forgot-password` — request a password-reset email.
- `/reset-password?token=…` — set a new password from the reset email.
- `/` — published catalogue with text search, provider code, level, and API-backed pagination.
- `/certifications/[slug]` — public certification details and exact minor-unit price formatting.
- `/admin/certifications` — list of published certifications and links to administration workflows.
- `/admin/certifications/new` — select or create a provider, save a certification draft, and explicitly publish it.
- `/admin/imports` — local development upload, processing, batch review and explicitly confirmed publication workflow.
- `/admin/question-builder` — manually create, review, reorder, and publish questionnaire versions; the route checks the server-side session and `content:edit` permission before rendering.

Catalogue requests use the API's documented `page`, `limit`, `q`, `provider`, `level`, and `sortOrder` parameters. Only public certification fields are mapped into page data.

The development import screen runs only on localhost and requires a valid CONTENT_EDITOR or ADMIN session for backend access. It supports multiple PDFs per batch, asynchronous status/retry, page transcript provenance, manual corrections and a separate explicit validation and publication step. The Question Builder is available in production behind the same session and role protections; configure `API_SERVER_BASE_URL` (or `ADMIN_API_BASE_URL`) to an API hostname reachable from the frontend server. Use HTTPS for external production API targets; Docker Compose uses the internal `http://backend:3000` service address. Its API proxy forwards only same-origin requests and keeps backend session, role, and CSRF checks enabled. Pasted screenshots are sent to the backend for in-memory OCR with French and English and are not written to files, databases, attachments, or application logs. Authentication forms use the same-origin gateway with credentialed requests and the required request-origin marker. Session cookies are HttpOnly; the browser never reads or constructs session tokens. Session-bound CSRF tokens are obtained through the gateway and sent only with mutations. The UI does not store passwords or session tokens after submission.

Certification and provider creation also require an ADMIN or CONTENT_EDITOR session and use credentialed same-origin gateway requests. Saving creates a draft; publication requires a separate explicit action. The draft ID and, while creation is unconfirmed, the submitted fields are kept in session storage so the same tab can resume after reloading. If publication fails, retry it on the same draft. After an ambiguous creation failure or conflict, use the verification action to recover only a matching draft; if none is found, creation can be retried, with verification available again if a late first request causes a conflict.

The current public API does not provide real question counts, objectives/domains, or user entitlements. The interface does not infer or claim any of them.
