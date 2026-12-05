# Vertex: Threat Model

Scope: `main` branch. Every control below names the file that implements it. Status: ✅ implemented · ⚠️ partial / has a documented gap · 🔲 planned. This document describes the code as it is, including its weaknesses; it is updated when the code changes.

## 1. System overview

- **Stack:** Next.js 16 (App Router, server actions), Prisma 7 on PostgreSQL (Supabase), Supabase Auth (REST) for credentials and Google/GitHub identity, Supabase Storage for attachments, optional Redis (`ioredis`) for rate limiting.
- **Session model:** the app issues its own cookie (`user_session`) after Supabase authenticates the user. The cookie is a signed pointer to a user id, verifiable at the edge without a database call.
- **Route guard:** `proxy.ts` (Edge runtime) verifies the cookie signature for `/home`, `/settings`, `/teams`, `/invite`. It does **not** authorize; authorization happens in each server action.

## 2. Assets

| Asset | Why it matters |
|---|---|
| User accounts and sessions | Account takeover exposes all of a user's workspaces |
| Team / project / task / comment / chat data | Confidentiality between workspaces is the core tenancy guarantee; membership is an explicit `TeamMember` row carrying a role |
| Attachments (Supabase Storage) | May contain sensitive files |
| `SESSION_SECRET` | Anyone holding it can mint a valid session for any user id |
| `SUPABASE_SERVICE_KEY` | Bypasses RLS; used server-side by the upload route |

## 3. Actors

Anonymous visitor · authenticated user in workspace A attacking workspace B (primary adversary) · member of a workspace acting beyond intended privilege · attacker with a stolen session cookie · attacker with a leaked invite link.

## 4. Trust boundaries

1. Browser → Next.js (`proxy.ts` + server actions / route handlers)
2. Next.js → PostgreSQL via Prisma
3. Next.js → Supabase Auth (password grant, PKCE code exchange, recover)
4. Next.js → Supabase Storage using the service key
5. Browser → Supabase Realtime (allowed by CSP `connect-src`)

## 5. Controls and status

### Authentication and sessions

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Forged session by guessing a user id | Cookie is `<userId>.<base64url(HMAC-SHA256)>`; verified with a constant-time comparison | ✅ | `lib/auth/session.ts` |
| Weak/missing signing secret | Throws in production if `SESSION_SECRET` is unset | ✅ | `lib/auth/session.ts` `getSecret()` |
| Cookie theft via script / downgrade | `httpOnly`, `secure` in production, `SameSite=Lax`, 7-day `maxAge` | ✅ | `setSessionCookie()` |
| Stolen cookie reuse | The token now carries a signed `exp` that verification enforces, so a captured cookie expires server-side. There is still no server-side session record, so an unexpired token cannot be revoked early (logout elsewhere, password change) without rotating `SESSION_SECRET` | ⚠️ | `signToken()`, `verifyToken()` |
| Authorization drift from a stale cookie | Edge guard checks signature only; each server action re-checks DB membership | ✅ | `proxy.ts`, `app/actions/*` |
| Auth bypass in non-production | `getSessionUserId()` falls back to `TEST_USER_ID` when `NODE_ENV !== "production"`. Safe only if no reachable deployment runs with a non-production `NODE_ENV` | ⚠️ | `lib/auth/session.ts`, `app/actions/auth.ts` |
| Credential brute force | 5 attempts/min per IP on sign-in, sign-up, forgot-password (shared key) | ⚠️ see rate limiting | `app/actions/auth.ts` |
| Account enumeration via reset | Generic success message regardless of registration | ✅ | `lib/auth/forgot-password.ts` |
| OAuth code interception / login CSRF | PKCE (S256, 32 random bytes); verifier held in an `httpOnly`, 10-minute cookie bound to the initiating browser and cleared after the callback | ✅ | `lib/auth/oauth.ts`, `app/api/auth/{google,github}/route.ts`, `app/api/auth/callback/route.ts` |
| Open redirect after login | `next` is accepted only if it starts with `/` and not `//` | ✅ | `app/api/auth/callback/route.ts` |
| Account merge on email collision | If an OAuth profile's email already exists under another id, that existing row is kept (with all its attached data) and only its name/avatar are refreshed; the session is issued for the existing profile id. The primary key is no longer re-keyed. Still trusts the provider's verified email claim | ⚠️ | `upsertOAuthProfile()`, `lib/auth/sign-in.ts`, `lib/auth/sign-up.ts` |

**Why a custom session instead of an established library:** the guard runs on the Edge runtime where Prisma/Node APIs are unavailable, and the goal was a cookie verifiable with Web Crypto alone. The cost is the missing expiry/revocation above. The planned fix is in section 7.

### Authorization (IDOR/BOLA)

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Access to another workspace's project/task by id | Every task/project/comment/attachment action resolves the session, then resolves the resource's **parent project → team** from the database and checks membership. The client never supplies the parent | ✅ | `verifyProjectAccess()`, `verifyTaskAccess()` in `app/actions/tasks.ts` |
| Creating projects in a foreign team | `createProject` requires `teamId` and verifies membership | ✅ | `createProject()` |
| Modifying others' comments/attachments | Delete restricted to the author, plus access check | ✅ | `deleteTaskComment()`, `deleteTaskAttachment()` |
| Reading another team's chat | Membership check before chat reads/writes | ✅ | `app/actions/chat.ts` |
| Dependency edges across projects | Access verified on both tasks | ✅ | `addTaskDependency()` |
| Fail-open on teamless projects | `verifyProjectAccess` now **denies** when `project.teamId` is null, and `getProjects()` derives the caller's teams from the session instead of a client argument | ✅ | `verifyProjectAccess()`, `getProjects()` |
| Privilege separation inside a workspace | Explicit `TeamMember` join table with `owner`/`admin`/`member`. Project deletion requires an owner or admin; owners and admins can remove members, but admins cannot remove the owner or other admins, and the owner cannot leave | ✅ | `verifyProjectAdmin()`, `removeTeamMember()` |
| Invite link abuse | Invite link is the permanent team UUID; anyone with it can join; no expiry, revocation, or approval | ⚠️ | `joinTeamViaInvite()` |
| Attachment record forgery | `addTaskAttachment` stores client-supplied `fileUrl`, `fileName`, `fileSize` without checking the URL points at this app's bucket under the caller's prefix | ⚠️ | `addTaskAttachment()` |
| Illegal state values | `column`/`priority` are normalized to known values, and free-text fields are trimmed, control-stripped and length-capped by `lib/validation.ts` | ✅ | `normalizeColumn()`, `normalizePriority()`, `updateTask()` |
| Task dependency cycles | `addTaskDependency` runs a transitive DFS and rejects edges that would close a loop, not just self-dependencies | ✅ | `wouldCreateCycle()` |
| Reading another workspace's projects | `getProjects()` derives the caller's workspaces from the session and ignores any supplied ids | ✅ | `getProjects()` |
| Reading another workspace's activity feed | `getRecentActivity()` scopes the feed to the caller's project memberships and rejects foreign `projectId`s | ✅ | `getRecentActivity()` |
| Invite preview leaking contact details | `getTeamInviteInfo()` returns only the creator's display name, never their email | ✅ | `getTeamInviteInfo()` |

### Uploads

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Anonymous upload | Session required (401 otherwise) | ✅ | `app/api/upload/route.ts` |
| Oversized files | `Content-Length` is rejected before the body is read, with a 20 MB cap and a post-buffer length check | ✅ | `app/api/upload/route.ts` |
| Dangerous types | Extension allowlist (images, pdf, txt, csv, zip, Office); `Content-Type` is set from the allowlist, never from the client | ✅ | `SAFE_EXTENSION_MAP` |
| Extension/content mismatch | Magic-byte checks for png, jpg, gif, webp, pdf, zip; legacy `doc`/`xls` must carry the OLE2 header; `docx`/`xlsx` must be ZIP containers containing the OOXML manifest; HTML/script heuristics on the first 1 KB of txt/csv | ✅ | same |
| Path traversal / overwrite | Filename sanitized to `[\w.-]`, object path `<userId>/<timestamp>-<name>`, `x-upsert: false` | ✅ | `sanitizeFileName()` |
| Public readability | Files are served from the bucket's public URL; access is by URL knowledge only | ⚠️ | `publicUrl` |
| Malware in archives/documents | Not scanned | 🔲 | n/a |
| Upload flooding | 20 uploads/min per authenticated user | ✅ | same |

### Rate limiting

Backends in order: Redis (`INCR` + `EXPIRE`) → PostgreSQL atomic upsert (`ON CONFLICT … RETURNING`) → in-process memory (`lib/auth/rate-limit.ts`).

- Redis and PostgreSQL tiers are shared across instances. The in-memory tier is **per instance** and is reached automatically if both fail, so the limiter degrades to fail-open for multi-instance deployments.
- Keys are per endpoint (`rate:auth:signin`, `:signup`, `:forgot`, `rate:upload`), so a mistyped sign-in no longer consumes the reset budget.
- The `RateLimit` table is created by a migration (not runtime DDL) and an expired window resets inside the atomic upsert, so no full-table prune scan runs per request.
- The key is the first `X-Forwarded-For` hop. That value is trustworthy only when the platform overwrites the header (Vercel does); behind other proxies it is spoofable.
- Limits are per IP, not per account, so distributed credential stuffing against one account is not throttled by this layer.

### Browser hardening

`next.config.ts` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HSTS (1 year, preload), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a CSP with `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and `frame-ancestors 'none'`. **The CSP still allows `'unsafe-inline'` and `'unsafe-eval'` in `script-src`, so it does not mitigate script injection**; it limits framing, objects, connections, and fonts. No `dangerouslySetInnerHTML` appears in `app/` or `components/`. A nonce-based CSP is still planned.

### Injection

Prisma parameterizes queries. The only raw SQL is in `rate-limit.ts` (`$executeRawUnsafe` / `$queryRawUnsafe`) with static statements and bound parameters; no user-controlled SQL fragments.

## 6. Out of scope / assumptions

Supabase and Vercel platform security; physical or device compromise; secrets stored outside the repo being managed correctly (`SESSION_SECRET` ≥ 32 random bytes, service key never exposed to the client).

## 7. Roadmap (priority order)

1. Add a server-side session/token-version check so logout and password change revoke already-issued tokens (token `exp` is now enforced).
2. Replace the CSP with a nonce-based policy (drop `unsafe-inline`/`unsafe-eval`).
3. Make invite links revocable and expiring; add role management UI for promoting admins.
4. Validate `fileUrl` against the caller's own storage prefix; move to private bucket + signed URLs.
5. Authz regression tests (cross-team read/write/delete per action) in CI, plus CodeQL and Dependabot.
