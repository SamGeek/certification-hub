# Frontend

Next.js App Router interface for the public certification catalogue and a localhost-only development PDF-import workflow.

## Local development

Requirements: Node.js 22 and npm.

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` to the base URL of the NestJS API (for example `http://localhost:3000`). The frontend requests `/api/certifications` and `/api/certifications/:slug` from that server. The variable is required; the application does not fall back to mock or demonstration data.

For local PDF imports, generate a random 32-byte development token (for example, `openssl rand -hex 32`) and set the same value in `ADMIN_DEV_TOKEN` in `backend/.env` and `frontend/.env.local`. Set `ADMIN_API_BASE_URL=http://127.0.0.1:3000` in `.env.local`; do not prefix the token with `NEXT_PUBLIC_`. Configure a dedicated `ADMIN_DEV_OPERATOR_EMAIL` in the backend environment. Start the API and frontend using their development commands: both bind to loopback, and the frontend's same-origin proxy adds the token server-side. Do not expose either server on a public interface.

The backend requires Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`) and Tesseract with English and French language data. Uploaded PDFs are held outside the public directory in a private local storage directory. Apply the committed Prisma migrations before importing. See the repository [local setup](../README.md#backend-quick-start) for system packages, migration commands, storage location and processing limits.

Available scripts:

```bash
npm run dev
npm run build
npm run start
npm run lint
npm test
```

## Routes and API integration

- `/` — published catalogue with text search (`q`), provider code, level, and API-backed pagination.
- `/certifications/[slug]` — public certification details and exact minor-unit price formatting.
- `/admin/certifications` — read-only list of published certifications and administration access state.
- `/admin/certifications/new` — disabled form showing the unavailable dependencies.
- `/admin/imports` — local development upload, processing, batch review and explicitly confirmed publication workflow.

Catalogue requests use the API's `page`, `limit`, `q`, `provider`, `level`, and `sortOrder` parameters. Only the API's documented public certification fields are mapped into page data.

The development import screen is enabled only with the server-side token and runs only on localhost. It supports multiple PDFs per batch, asynchronous status/retry, page transcript provenance, manual corrections and a separate explicit validation and publication step. The token is not sent to browser code; the proxy only forwards to a loopback API. Production admin API routes remain fail-closed with 403 until proper authentication and RBAC are implemented. Certification CRUD remains disabled, and no provider options are fabricated.

The current public API does not provide real question counts, objectives/domains, or user entitlements. The interface does not infer or claim any of them. It does not include question content, checkout, downloads, AI Training, or community discussions.
