# Certifications module

## Routes
- `GET /api/certifications?page=1&limit=20&q=azure&provider=microsoft&level=associate`
- `GET /api/certifications/:slug`
- `POST /api/certifications` (admin only)
- `PATCH /api/certifications/:id` (admin only)
- `PATCH /api/certifications/:id/publication` with `{"published":true|false}` (admin only)

Public responses contain catalogue metadata only. They never include question records, answer keys, package contents or entitlements. Monetary minor units are serialized as strings to avoid JavaScript integer precision loss.

## Authorization boundary (important)
Identity/session authentication and role resolution are not implemented yet. Therefore all write endpoints use `AdminOnlyGuard`, which deliberately denies every request with HTTP 403. This is fail-closed, not a substitute for RBAC. When Identity is implemented, replace the guard with one that validates a server-side authenticated principal and checks the persisted ADMIN role. Never trust a client-supplied role, header or body field.

## Constraints
- Only PUBLISHED certifications are visible publicly.
- Unique slug and (providerId, code) are enforced by PostgreSQL.
- DTOs reject unknown fields through the global ValidationPipe.
- Price is an integer in minor currency units; currency is an uppercase three-letter code.
- A zero free quota is valid. Negative quota or price is rejected.
- Publication state is metadata only; it does not publish or expose a question package.
