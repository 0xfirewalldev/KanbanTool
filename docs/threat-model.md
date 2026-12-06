# Vertex: Threat Model

Scope: `main` branch. Every control below names the file that implements it. Status: ✅ implemented · ⚠️ partial / has a documented gap · 🔲 planned. This document describes the code as it is, including its weaknesses; it is updated when the code changes.

## 1. System overview

- **Stack:** Next.js 16 (App Router, server actions), Prisma 7 on PostgreSQL (Neon), self-hosted auth (scrypt password hashes, emailed address verification, direct Google/GitHub OAuth with PKCE), attachments stored in Postgres and served through an access-checked route, optional Redis (`ioredis`) for rate limiting.
- **Session model:** the app issues its own cookie (`user_session`) containing a signed user id, expiry and **session version**. The edge guard verifies the signature and expiry; server-side reads additionally compare the version to `Profile.sessionVersion`, so a password change revokes every existing cookie.
- **Route guard:** `proxy.ts` (Edge runtime) verifies the cookie signature for `/home`, `/settings`, `/teams`, `/invite`. It does **not** authorize; authorization happens in each server action.

## 2. Assets

| Asset | Why it matters |
|---|---|
| User accounts and sessions | Account takeover exposes all of a user's workspaces |
| Team / project / task / comment / chat data | Confidentiality between workspaces is the core tenancy guarantee; membership is an explicit `TeamMember` row carrying a role |
| Attachments (Postgres `FileObject`) | May contain sensitive files |
| Password hashes | Offline cracking if the database leaks |
| `SESSION_SECRET` | Anyone holding it can mint a valid session for any user id |

## 3. Actors

Anonymous visitor · authenticated user in workspace A attacking workspace B (primary adversary) · member of a workspace acting beyond intended privilege · attacker with a stolen session cookie · attacker with a leaked invite link.

## 4. Trust boundaries

1. Browser → Next.js (`proxy.ts` + server actions / route handlers)
2. Next.js → PostgreSQL via Prisma
3. Next.js → Google / GitHub OAuth endpoints (authorize, token exchange, userinfo)
4. Next.js → email provider (password-reset delivery)
5. Browser → Next.js only (CSP `connect-src 'self'`)

## 5. Controls and status

### Authentication and sessions

| Threat | Control | Status | Evidence |
|---|---|---|---|
| Forged session by guessing a user id | Cookie is `<userId>.<exp>.<sessionVersion>.<base64url(HMAC-SHA256)>`; verified with a constant-time comparison | ✅ | `lib/auth/session.ts` |
| Weak/missing signing secret | Throws in production if `SESSION_SECRET` is unset | ✅ | `lib/auth/session.ts` `getSecret()` |
| Cookie theft via script / downgrade | `httpOnly`, `secure` in production, `SameSite=Lax`, 7-day `maxAge` | ✅ | `setSessionCookie()` |
| Stolen cookie reuse | The token carries a signed `exp` (enforced) and a `sessionVersion`. Password reset increments `Profile.sessionVersion`, so every previously issued cookie is rejected by `getSessionUserId()` without rotating `SESSION_SECRET`. | ✅ | `signToken()`, `verifyToken()`, `getSessionUserId()`, `app/actions/reset-password.ts` |
| Password storage | scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte random salt) with constant-time verification; no plaintext or reversible encoding | ✅ | `lib/auth/password.ts` |
| Authorization drift from a stale cookie | Edge guard checks signature only; each server action re-checks DB membership | ✅ | `proxy.ts`, `app/actions/*` |
| Auth bypass in non-production | `getSessionUserId()` falls back to `TEST_USER_ID` when `NODE_ENV !== "production"`. Safe only if no reachable deployment runs with a non-production `NODE_ENV` | ⚠️ | `lib/auth/session.ts`, `app/actions/auth.ts` |
| Credential brute force | 5 attempts/min per IP on sign-in, sign-up, forgot-password (shared key) | ⚠️ see rate limiting | `app/actions/auth.ts` |
| Account enumeration via reset | Generic success message regardless of registration | ✅ | `lib/auth/forgot-password.ts` |
| OAuth code interception / login CSRF | PKCE (S256, 32 random bytes) plus a random `state`; both held in `httpOnly`, 10-minute cookies bound to the initiating browser and compared/cleared on callback | ✅ | `lib/auth/oauth.ts`, `app/api/auth/{google,github}/route.ts`, `app/api/auth/callback/route.ts` |
| Unverified provider email | Google `email_verified: false` is rejected; GitHub must return a verified address | ✅ | `lib/auth/oauth.ts` |
| Open redirect after login | `next` is accepted only if it starts with `/` and not `//` | ✅ | `app/api/auth/callback/route.ts` |
| Account merge on email collision | Accounts are keyed by email, but OAuth attaches only to profiles whose address is already verified; an unverified password row is never linked. Still trusts the provider's verified email claim | ✅ | `upsertOAuthProfile()` |

**Why a custom session instead of an established library:** the guard runs on the Edge runtime where Prisma/Node APIs are unavailable, and the goal was a cookie verifiable with Web Crypto alone. Expiry and revocation are now covered by the signed `exp`/`sessionVersion` pair; the DB check lives in a Node-only module (`lib/auth/session-user.ts`) so the Edge bundle stays Prisma-free.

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
| Account pre-hijacking | A password sign-up is created with `emailVerifiedAt = null` and, when mail is configured, gets **no session**; `upsertOAuthProfile` refuses to attach a provider-verified identity to an unverified row (including on a concurrent-insert retry). With a mail transport the real owner can claim the row through the verification link or a password reset, both of which set `emailVerifiedAt`; without one, only the password chosen at sign-up opens it | ✅ | `lib/auth/sign-up.ts`, `lib/auth/oauth.ts`, `app/actions/email-verification.ts`, `app/actions/reset-password.ts` |
| Unverified accounts when mail is unavailable | `isEmailDeliveryConfigured()` is false only when `RESEND_API_KEY` or `EMAIL_FROM` is missing. In that configuration a correct password signs in an unverified account, and a **newly created** password account starts a session immediately; re-registering an existing unverified address still returns an error and never starts a session. A verification token is still issued: development logs the link to the console (so verification remains possible there), production cannot deliver it. OAuth linking to any unverified row stays refused. The flag is evaluated per request, so configuring mail later blocks unverified sign-in until the address is verified | ⚠️ by design | `isEmailDeliveryConfigured()` in `lib/email.ts`, `lib/auth/sign-in.ts`, `lib/auth/sign-up.ts` |
| Verification token reuse / forgery | 32 random bytes, only SHA-256 stored, 24-hour expiry; when a token flips the account to verified, every token row for that user is deleted, and resend replaces the previous link | ✅ | `lib/auth/email-verification.ts` |
| Mail bombing through resend | Unauthenticated resend is capped at 5/min per IP and only emails addresses with an unverified account | ⚠️ per IP only | `app/actions/email-verification.ts` |
| Sign-up account enumeration | A verified account returns "already exists" while an unverified one silently re-sends a link, so existence is still distinguishable on sign-up | ⚠️ | `lib/auth/sign-up.ts` |
| Attachment record forgery | `addTaskAttachment` accepts only `/api/files/<id>` URLs and requires the referenced `FileObject` to be owned by the caller; the stored name and size come from the database, not the client | ✅ | `addTaskAttachment()` |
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
| Path traversal / overwrite | Filename sanitized to `[\w.-]`; IDs are generated UUIDs, never client paths | ✅ | `sanitizeFileName()` |
| Unauthorized file reads | `/api/files/[id]` requires a session and allows only the owner or a member of the workspace that owns the attached task; responses are `private, no-store` with `nosniff` | ✅ | `app/api/files/[id]/route.ts` |
| Stored file bytes | Kept in Postgres (`FileObject`), deleted when the last attachment referencing them is removed | ✅ | `deleteTaskAttachment()` |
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

Neon, OAuth-provider (Google/GitHub) and hosting/platform security; physical or device compromise; secrets stored outside the repo being managed correctly (`SESSION_SECRET` ≥ 32 random bytes, OAuth client secrets never exposed to the client).

## 7. Roadmap (priority order)

1. Replace the CSP with a nonce-based policy (drop `unsafe-inline`/`unsafe-eval`).
2. Make invite links revocable and expiring (`TeamInvitation.expiresAt` is unused because invite links are team UUIDs).
3. Authz regression tests (cross-team read/write/delete per action) in CI, plus CodeQL and Dependabot.
4. Add per-account (not just per-IP) throttling on sign-in.
5. Move large attachments out of Postgres if average file size grows (object storage + signed URLs).
