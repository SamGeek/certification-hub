# Frontend

Next.js App Router interface for the public certification catalogue and a non-operational administration shell.

## Local development

Requirements: Node.js 22 and npm.

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` to the base URL of the NestJS API (for example `http://localhost:3000`). The frontend requests `/api/certifications` and `/api/certifications/:slug` from that server. The variable is required; the application does not fall back to mock or demonstration data.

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

Catalogue requests use the API's `page`, `limit`, `q`, `provider`, `level`, and `sortOrder` parameters. Only the API's documented public certification fields are mapped into page data.

Administration mutations remain disabled. The API returns 403 for writes while Identity/RBAC is unavailable. The API also has no provider-list endpoint, so no provider options are fabricated. A server-authorized response is required before any future mutation can be shown as successful.

The current public API does not provide real question counts, objectives/domains, or user entitlements. The interface does not infer or claim any of them. It does not include question content, checkout, downloads, AI Training, or community discussions.
