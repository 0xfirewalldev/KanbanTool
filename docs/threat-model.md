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
| Team / project / task / comment / chat data | Confidentiality between workspaces is the core tenancy guarantee |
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
| Stolen cookie reuse | **Token has no `iat`/`exp` and there is no server-side session record.** The 7-day limit is enforced only by the browser's cookie `maxAge`; logout only deletes the cookie; a captured token stays valid until `SESSION_SECRET` is rotated | ⚠️ | `signToken()`, `clearSessionCookie()` |
| Authorization drift from a stale cookie | Edge guard checks signature only; each server action re-checks DB membership | ✅ | `proxy.ts`, `app/actions/*` |
| Auth bypass in non-production | `getSessionUserId()` falls back to `TEST_USER_ID` when `NODE_ENV !== "production"`. Safe only if no reachable deployment runs with a non-production `NODE_ENV` | ⚠️ | `lib/auth/session.ts`, `app/actions/auth.ts` |
| Credential brute force | 5 attempts/min per IP on sign-in, sign-up, forgot-password (shared key) | ⚠️ see rate limiting | `app/actions/auth.ts` |
| Account enumeration via reset | Generic success message regardless of registration | ✅ | `lib/auth/forgot-password.ts` |
| OAuth code interception / login CSRF | PKCE (S256, 32 random bytes); verifier held in an `httpOnly`, 10-minute cookie bound to the initiating browser and cleared after the callback | ✅ | `lib/auth/oauth.ts`, `app/api/auth/{google,github}/route.ts`, `app/api/auth/callback/route.ts` |
| Open redirect after login | `next` is accepted only if it starts with `/` and not `//` | ✅ | `app/api/auth/callback/route.ts` |
| Account merge on email collision | If an OAuth profile's email already exists under another id, the existing profile row is **re-keyed to the new id** (also in password sign-in). This trusts the provider's email claim | ⚠️ | `upsertOAuthProfile()`, `lib/auth/sign-in.ts` |

**Why a custom session instead of an established library:** the guard runs on the Edge runtime where Prisma/Node APIs are unavailable, and the goal was a cookie verifiable with Web Crypto alone. The cost is the missing expiry/revocation above. The planned fix is in section 7.

### Authorization (IDOR/BOLA)

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Access to another workspace's project/task by id | Every task/project/comment/attachment action resolves the session, then resolves the resource's **parent project → team** from the database and checks membership. The client never supplies the parent | ✅ | `verifyProjectAccess()`, `verifyTaskAccess()` in `app/actions/tasks.ts` |
| Creating projects in a foreign team | `createProject` requires `teamId` and verifies membership | ✅ | `createProject()` |
| Modifying others' comments/attachments | Delete restricted to the author, plus access check | ✅ | `deleteTaskComment()`, `deleteTaskAttachment()` |
| Reading another team's chat | Membership check before chat reads/writes | ✅ | `app/actions/chat.ts` |
| Dependency edges across projects | Access verified on both tasks | ✅ | `addTaskDependency()` |
| Fail-open on teamless projects | `verifyProjectAccess` skips the membership check when `project.teamId` is null, so any signed-in user could act on such a project. Today only the seeded default project can be teamless | ⚠️ | `verifyProjectAccess()` |
| Privilege separation inside a workspace | **There is no role model.** Any member can delete projects; the only privileged actor is the workspace creator (kick/leave). Treat Vertex as flat-membership, not RBAC | ⚠️ | `deleteProject()`, `removeTeamMember()` |
| Invite link abuse | Invite link is the permanent team UUID; anyone with it can join; no expiry, revocation, or approval | ⚠️ | `joinTeamViaInvite()` |
| Attachment record forgery | `addTaskAttachment` stores client-supplied `fileUrl`, `fileName`, `fileSize` without checking the URL points at this app's bucket under the caller's prefix | ⚠️ | `addTaskAttachment()` |
| Illegal state values | `column`, `priority` are free strings server-side (no enum validation) | ⚠️ | `updateTaskColumn()`, `createTask()` |

### Uploads

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Anonymous upload | Session required (401 otherwise) | ✅ | `app/api/upload/route.ts` |
| Oversized files | 20 MB cap | ⚠️ the body is parsed before the size check | same |
| Dangerous types | Extension allowlist (images, pdf, txt, csv, zip, Office); `Content-Type` is set from the allowlist, never from the client | ✅ | `SAFE_EXTENSION_MAP` |
| Extension/content mismatch | Magic-byte checks for png, jpg, gif, webp, pdf, zip, docx, xlsx; HTML/script heuristics on the first 1 KB of txt/csv. Legacy `doc`/`xls` have no content check | ⚠️ | same |
| Path traversal / overwrite | Filename sanitized to `[\w.-]`, object path `<userId>/<timestamp>-<name>`, `x-upsert: false` | ✅ | `sanitizeFileName()` |
| Public readability | Files are served from the bucket's public URL; access is by URL knowledge only | ⚠️ | `publicUrl` |
| Malware in archives/documents | Not scanned | 🔲 | n/a |
| Upload flooding | No rate limit on this route | 🔲 | n/a |

### Rate limiting

Backends in order: Redis (`INCR` + `EXPIRE`) → PostgreSQL atomic upsert (`ON CONFLICT … RETURNING`) → in-process memory (`lib/auth/rate-limit.ts`).

- Redis and PostgreSQL tiers are shared across instances. The in-memory tier is **per instance** and is reached automatically if both fail, so the limiter degrades to fail-open for multi-instance deployments.
- The key is the first `X-Forwarded-For` hop. That value is trustworthy only when the platform overwrites the header (Vercel does); behind other proxies it is spoofable.
- Limits are per IP, not per account, so distributed credential stuffing against one account is not throttled by this layer.

### Browser hardening

`next.config.ts` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HSTS (1 year, preload), `Referrer-Policy: strict-origin-when-cross-origin`, and a CSP. **The CSP currently allows `'unsafe-inline'` and `'unsafe-eval'` in `script-src`, so it does not mitigate script injection**; it limits framing, connections, and fonts. No `dangerouslySetInnerHTML` appears in `app/` or `components/`. A nonce-based CSP is planned.

### Injection

Prisma parameterizes queries. The only raw SQL is in `rate-limit.ts` (`$executeRawUnsafe` / `$queryRawUnsafe`) with static statements and bound parameters; no user-controlled SQL fragments.

## 6. Out of scope / assumptions

Supabase and Vercel platform security; physical or device compromise; secrets stored outside the repo being managed correctly (`SESSION_SECRET` ≥ 32 random bytes, service key never exposed to the client).

## 7. Roadmap (priority order)

1. Add `iat`/`exp` to the session payload, enforce expiry on verify, and add a server-side session/token-version check so logout and password change revoke sessions.
2. Make `verifyProjectAccess` deny when `teamId` is null.
3. Replace the CSP with a nonce-based policy (drop `unsafe-inline`/`unsafe-eval`).
4. Add roles (owner/admin/member) and gate `deleteProject`, member removal, and invite management; make invite links revocable and expiring.
5. Validate `fileUrl` against the caller's own storage prefix; add upload rate limiting; move to private bucket + signed URLs.
6. Server-side schema validation (zod) for enum-like and free-text fields.
7. Authz regression tests (cross-team read/write/delete per action) in CI, plus CodeQL and Dependabot.
