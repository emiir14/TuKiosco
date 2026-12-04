# Security Summary

We reviewed 19 core backend, frontend, and runtime files covering authentication, webhook ingestion, multi-tenant D1 storage, static file serving, and Excel export (`server.ts`, `worker/index.ts`, `worker/d1Store.ts`, `worker/crypto.ts`, `worker/groq.ts`, `src/utils/excelExport.ts`, `src/App.tsx`, `src/components/DashboardApp.tsx`, `src/components/SalesTablesView.tsx`, `src/components/UsersPanel.tsx`, and `public/_headers`). We identified and resolved 6 true-positive security issues and verified 6 defensive controls across the application.

### Issues Resolved

| Risk Area | File(s) Fixed | Fix Applied |
| :--- | :--- | :--- |
| Unauthenticated webhook spoofing & fallback verify token | `worker/index.ts`, `worker/crypto.ts`, `worker/d1Store.ts` | Removed the hardcoded fallback verification token so verification fails closed with `403` when `WHATSAPP_VERIFY_TOKEN` is unset. Made `verifyWhatsappSignature` return `false` when `WHATSAPP_APP_SECRET` is unset, and updated `POST /api/webhook/whatsapp` to require either valid Meta HMAC signatures or a valid `x-tenant-token` header scoped strictly to that single tenant (removing query-string tokens and cross-tenant phone lookup when un-HMAC'd). Added a 512 KB body cap (`413`). |
| Static server path boundary escape & malformed URL crash | `server.ts` | Wrapped `decodeURIComponent` in `try/catch` returning `400`, rejected null bytes (`\0`), and enforced strict `path.resolve` confinement checking `targetFile.startsWith(resolvedDist + path.sep)` returning `403` on escape attempts. |
| Spreadsheet formula execution in exported Excel files | `src/utils/excelExport.ts` | Added `sanitizeExcelCell` across all 7 exported worksheets (`Ventas`, `Fiados`, `Proveedores y Gastos`, `Envases`, `Lo más vendido`, `Resumen Fiados`, `Equipo y Turnos`) to quote strings starting with `=`, `+`, `-`, `@`, tab, or carriage return (even after leading whitespace/control chars). |
| Session token acceptance in URL query strings | `worker/index.ts` | Removed `?token=...` parsing in `requireAuth` so bearer session tokens are accepted strictly via `Authorization: Bearer` headers and never logged in URLs or `Referer` headers. |
| Unbounded input sizes & raw patch objects | `worker/index.ts` | Added a 128-character ceiling on passwords (protecting 100k PBKDF2 hashing within Cloudflare Free Tier CPU limits), capped string lengths across auth, ARCA waitlist, support tickets, voice text parsing (`4000` chars), and draft confirmation arrays (`<= 50` items), and replaced raw `body` forwarding on `PATCH /api/sales/:id` and `PATCH /api/tenant/voice-settings` with explicit allowlisted fields and numeric bounds. |
| Incomplete cross-origin & browser security headers | `worker/index.ts`, `public/_headers`, `server.ts` | Applied `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), geolocation=(), microphone=(self)` globally while keeping iframe compatibility intact, added `enforceSameOrigin` (checking `x-forwarded-host`) to `POST /api/auth/demo`, and aligned `UsersPanel.tsx` password length validation (`minLength={6}`) with the backend. |

### Safeguards Verified

| Control | Scope & Implementation |
| :--- | :--- |
| Multi-tenant SQL isolation | Every query on sales, notifications, profiles, customer fiados, voice settings, and exports binds `tenant_id` from the verified session token in `worker/d1Store.ts`. |
| Role & 1-hour operator edit lock | `PATCH /api/sales/:id` enforces `canEditSaleItem` server-side, `DELETE /api/sales/:id` enforces owner-only `canDeleteSaleItem`, and team/settings/fiado mutations enforce `auth.role === 'owner'`. |
| Password & token cryptography | 100,000-iteration PBKDF2-SHA256 password hashing with random 16-byte salts and constant-time comparison; HMAC-SHA256 signed session tokens with 7-day expiry (`worker/crypto.ts`). |
| Subscription pause read-only lock | Mutation routes (`transcribe`, `parse-text`, `confirm`, `patch/delete/settle/return`) return `402` when `subscriptionStatus === 'paused'`, while preserving read & Excel backup access. |
| Audio budget & file size limits | Server rejects audio payloads above `4.5 MB` (`413`) and blocks Groq transcription when configured daily or monthly budgets reach 100% (`429`). |
| Secret separation | `GROQ_API_KEY`, `SESSION_SECRET`, `WHATSAPP_APP_SECRET`, and `WHATSAPP_ACCESS_TOKEN` remain strictly server-side in Worker `env` secrets, never exposed to client bundles. |

---

## PoC Verification

Each vulnerability fix was verified against concrete exploitation paths after the edits:

1. **Unauthenticated WhatsApp Webhook Forgery & Fallback Token**:
   - *Scenario A (GET verification without configured secret)*: Sending `GET /api/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=kioscovoz_verify&hub.challenge=123` when `WHATSAPP_VERIFY_TOKEN` is unset reaches `worker/index.ts` where `expected = c.env.WHATSAPP_VERIFY_TOKEN?.trim()` evaluates `undefined`, failing closed with `403 Forbidden`.
   - *Scenario B (POST spoofing a kiosco's phone without HMAC)*: Sending `POST /api/webhook/whatsapp` with JSON containing a victim tenant's phone number in `messages[0].from` without `WHATSAPP_APP_SECRET` or `x-tenant-token` hits `if (!tokenHeader) return c.json(..., 403)` in `worker/index.ts`. Even if an attacker supplies their own `x-tenant-token` and puts a second tenant's phone inside `messages[0].from`, `resolveWhatsappSenderForWebhook` in `worker/d1Store.ts` scopes lookup strictly to `[tokenTenant]` and its active profiles, preventing cross-tenant injection.
2. **Bearer Token in URL Query String**:
   - Sending `GET /api/sales?token=<valid_jwt>` without an `Authorization: Bearer` header executes `requireAuth` in `worker/index.ts`, which reads `rawToken = header && header.startsWith('Bearer ') ? ... : ''`, resulting in empty `rawToken` and immediate `401 Sesión no iniciada`.
3. **Static Path Boundary Escape & Malformed Percent Encoding (`server.ts`)**:
   - *Malformed URI*: Requesting `/%E0%A4%A` triggers `decodeURIComponent` inside `try/catch`, returning `400 Bad Request` instead of throwing an unhandled exception.
   - *Directory Traversal / Sibling Prefix*: Requesting `/../../etc/passwd` resolves via `path.resolve(resolvedDist, relativePath)`, fails `!targetFile.startsWith(resolvedDist + path.sep)`, and returns `403 Forbidden`.
4. **Spreadsheet Formula Injection (`src/utils/excelExport.ts`)**:
   - Verified by unit tests in `src/lib/salesLogic.test.ts` (`sanitizeExcelCell`): payloads including `=CMD|"/C calc"!A0`, `+SUM(A1:A2)`, `-1+1`, `@SUM(1,1)`, leading-space `  =HYPERLINK(...)`, and tab-prefixed `\t=1+1` are prefixed with `'` before `XLSX.utils.json_to_sheet` serializes any worksheet cell.
5. **Oversized Auth Password & Unbounded Input Payloads (`worker/index.ts`)**:
   - Submitting a 10,000-character password to `POST /api/auth/register` or `POST /api/auth/login` is rejected at the `password.length > 128` guard before `hashPassword` or `verifyPassword` runs 100,000 PBKDF2 iterations, protecting Worker CPU time.
   - Sending unknown fields in `PATCH /api/sales/:id` or > 50 drafts in `POST /api/sales/confirm` is filtered to explicit allowlisted schema fields and bounded numeric/string limits.
