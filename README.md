# RFApp

Attendance and HR platform with a three-factor step-up for the actions that move money or time.

- **Mobile** — React Native (Expo SDK 58, New Architecture), Android-first.
- **Web** — Next.js 15 HR portal.
- **API** — NestJS 11, Drizzle ORM, PostgreSQL 17, Valkey 8.
- **Shared** — one TypeScript implementation of the canonical payload, SHA-256 and policy matrix, used by the device _and_ the server.

---

## The security model in one page

Two assurance levels, decided **only** on the server:

| Level    | Proof                                                                        | Used for                                                                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AAL1** | Password login + a fingerprint-gated session on a bound device               | Browsing, own attendance/leave/corrections (portal), HR admin: onboarding, removal, manual attendance, leave + regularisation decisions, office locations, auto punch-out settings, payroll lock/export |
| **AAL2** | Fingerprint + live selfie match + location proof, bound to one exact request | Punch in/out, apply/cancel leave (mobile), regularisation submit (mobile)                                                                                                                               |

AAL2 is not a flag the client can set. It is established by this flow:

```
body ──► payloadHash = sha256(canonicalJson(body))
                     │
challenge ◄──────────┘   server stores {nonceHash, payloadHash, deviceId} in Valkey
   │
   ├─ device signs canonical{challengeId, nonce, payloadHash, deviceId, signedAt,
   │                         location, livenessScore, faceEmbeddingDigest}
   │                         with a P-256 key in the Android Keystore,
   │                         gated by BiometricPrompt
   │
verify ──► ECDSA verify + liveness threshold + 1:1 face match + geofence
   │        └─► mint single-use action token (jti, action, payloadHash, 120s TTL)
   │
POST /attendance/punch  +  X-Action-Token
   └─► guard re-hashes the received body and compares it to the token
       └─► proof (location, face score) is read server-side and burned
           └─► event appended to a per-employee hash chain
```

Consequences that are enforced by construction:

- **Replay** — challenges are consumed with `GETDEL`; action tokens are single-use.
- **Tampering** — the action token is bound to the body hash. Changing one field fails.
- **Stolen session** — an AAL1 token cannot punch, and cannot mint the mobile leave proof; the
  guard demands an action token on the AAL2 paths. A portal leave request is recorded as
  `channel = portal` with no biometric evidence, so it can never be mistaken for one.
- **Spoofed location** — mock-location flag is rejected, geofence is re-checked server-side.
- **Silent edits** — attendance and audit rows are append-only and hash-chained.

Location policy is per action (`packages/shared/src/aal.ts`): `geofence_required` for punches,
`record_only` for leave (people apply from home).

## Who can do what (role matrix)

Effective permissions are the union of the roles a user holds; the matrix lives in
`packages/policy/src/roles.ts` and is enforced by one global guard.

| Capability                                   | employee | manager | hr_exec | hr_admin | auditor | super_admin |
| -------------------------------------------- | :------: | :-----: | :-----: | :------: | :-----: | :---------: |
| Punch, own attendance, own leave (AAL2)      |    ✔     |    ✔    |    ✔    |    ✔     |   ✔*    |      ✔      |
| Apply for leave in the portal (AAL1)         |    ✔     |    ✔    |    ✔    |    ✔     |         |      ✔      |
| See own data only (server-scoped)            |    ✔     |    ✔    |    ✔    |    ✔     |    ✔    |      ✔      |
| Team attendance (direct reports)             |          |    ✔    |    ✔    |    ✔     |    ✔    |      ✔      |
| Site-wide attendance                         |          |         |    ✔    |    ✔     |    ✔    |      ✔      |
| Whole-organisation attendance                |          |         |         |    ✔     |    ✔    |      ✔      |
| See pending leave queue                      |          |    ✔    |    ✔    |    ✔     |    ✔    |      ✔      |
| Approve / reject leave (portal, note req.)   |          |    ✔    |    ✔    |    ✔     |         |      ✔      |
| Onboard employees (invite-code flow)         |          |         |         |    ✔     |         |      ✔      |
| Remove employees (soft delete)               |          |         |         |    ✔     |         |      ✔      |
| Manual attendance with mandatory reason      |          |         |         |    ✔     |         |      ✔      |
| Set office location and 10–30 m punch radius |          |         |         |    ✔     |         |      ✔      |
| Configure auto punch-out time                |          |         |         |    ✔     |         |      ✔      |
| Lock / export monthly payroll                |          |         |         |          |         |     ✔**     |

\* auditors read but never mutate. \*\* `payroll` role also has it.

Deliberate AAL1 portal actions: **manual attendance**, **portal leave applications**, **portal
leave decisions**, **regularisation decisions**, the **monthly payroll lock**, and
**office/automation settings**. A browser cannot mint a biometric proof, so instead the API
requires a written reason (attendance, leave, payroll) or note (decisions), stamps the acting
user, and writes an audit entry. Attendance corrections are appended to the same hash chain with
`source = hr_manual` — employees see who corrected their attendance and why. Portal leave requests
are stored with `channel = portal` and null evidence columns; the mobile application keeps the
AAL2 path. Office locations and attendance automation use `SITE_WRITE` /
`ATTENDANCE_SETTINGS_WRITE`: they change where and when evidence may be created, not whose
biometric it is. Punching and the mobile leave application stay AAL2 everywhere; the mobile app
can also decide leave and corrections with the full three-factor proof.

### Session hardening

- **Refresh rotation** — every refresh token is one row in `refresh_sessions`. Renewal revokes the
  old token, records its successor, and a replayed (already-rotated) token is rejected and audited
  as `auth.refresh_reuse`. Suspending a user blocks all renewal immediately.
- **Login throttling** — 10 failed password or invite-code attempts per email in 15 minutes returns
  `429` with `retryAfterSeconds` (Valkey-backed; successful login clears it).

---

## Repository layout

```
apps/
  api/        NestJS API, Drizzle schema, migrations, seed, smoke test
  web/        Next.js HR portal (httpOnly cookie session)
  mobile/     Expo app + local RFSecurity native module
packages/
  shared/     AAL matrix, Zod schemas, canonical JSON, pure SHA-256, step-up payload
  crypto/     ECDSA verify, hash chain, Node-side hash helpers
  policy/     Roles, permissions, role→permission matrix, authorize()
infra/docker/ init.sql (pgcrypto, vector, pg_trgm)
```

The shared package is deliberately dependency-light: `canonicalJson`, `sha256Hex` and
`buildStepUpSignedPayload` run unchanged in Hermes, Node and the browser. If the device and the
server ever produced different bytes, every signature would fail — so there is exactly one
implementation.

---

## Running it

### 1. Infrastructure

```bash
pnpm install
pnpm docker:up          # postgres :55432, valkey :56379, mailpit :8025
```

Host ports are non-default so this stack does not collide with other local projects.
The Postgres image includes pgvector; MinIO is intentionally absent (see _Known limitations_).

Production containers are built from `infra/docker/Dockerfile.api` and `Dockerfile.web`
(multi-stage, non-root-friendly, standalone Next output) and run with:

```bash
docker compose --profile app up --build     # api :4000, web :3000
```

For HTTPS in production, put a TLS-terminating reverse proxy (Caddy, nginx or a cloud load
balancer) in front of the API and portal and set `API_PUBLIC_URL` / `NEXT_PUBLIC_API_URL` to the
public HTTPS URLs; cookies and tokens are transported over TLS end to end.

### 2. API

```bash
pnpm db:migrate
pnpm db:seed
pnpm --filter @rfapp/api build
pnpm --filter @rfapp/api start        # http://localhost:4100/api
```

- Swagger: <http://localhost:4100/docs>
- Health: <http://localhost:4100/api/health>

`db:seed` creates:

| Item          | Value                                           |
| ------------- | ----------------------------------------------- |
| Tenant        | `demo`                                          |
| Admin login   | `admin@demo.local` / `ChangeMe123!`             |
| Manager login | `manager@demo.local` / `ChangeMe123!`           |
| Employees     | `EMP001` (admin, reports to `EMP002`), `EMP002` |
| Leave         | 7 types + current-year balances for both        |
| Site          | `HQ` at `12.9716, 77.5946`, radius 25 m         |
| Site link     | seeded employees assigned to HQ                 |
| Face template | deterministic 512-dim embedding (seed 42)       |
| Device key    | `apps/api/.dev/device-key.json` (gitignored)    |

`EMP001` reports to `EMP002` so the approval workflow is exercisable end to end; self-approval
is rejected by the service even for a super admin.

### Demo role accounts

`pnpm --filter @rfapp/api demo:users` idempotently provisions one account per role (no
biometrics, devices or attendance are touched) and verifies each login against the running API.
Every account uses the password `ChangeMe123!` in tenant `demo`:

| Role              | Email                 | Code     | Stored roles                   |
| ----------------- | --------------------- | -------- | ------------------------------ |
| Super admin       | `admin@demo.local`    | `EMP001` | employee, manager, super_admin |
| Manager           | `manager@demo.local`  | `EMP002` | employee, manager              |
| Employee          | `employee@demo.local` | `EMP003` | employee                       |
| HR executive      | `hrexec@demo.local`   | `EMP004` | employee, hr_exec              |
| HR admin          | `hr@demo.local`       | `EMP005` | employee, hr_admin             |
| Regional director | `director@demo.local` | `EMP006` | regional_director              |
| Payroll           | `payroll@demo.local`  | `EMP007` | payroll                        |
| Auditor           | `auditor@demo.local`  | `EMP008` | auditor                        |

#### Onboarding a new employee

HR never sets a password, registers a device or captures a face. The flow is:

1. **HR creates the record** in the web portal at `/admin` (or `POST /employees`): name, work
   email, employee code, site and access level. The account is created as `invited` with an
   unusable password.
2. The API returns a **one-time invite code** (shown once — only its SHA-256 hash is stored,
   valid for 7 days). Reissue it with `POST /employees/:id/invite` if it expires.
3. **The employee activates on their own phone**: open the app, choose _Activate with your
   invite code_, enter email + code, and pick a password only they know (`POST /auth/activate`).
4. The app then registers **this phone's device key** and prompts for **face enrolment**, both
   generated on the device. HR can see _whether_ they are enrolled, never replace them.

`POST /employees` is permission-checked (`EMPLOYEE_WRITE`) and audited. It is AAL1 on purpose:
the portal is a browser session with no step-up hardware, and creating a record grants no
biometric authority. Punching and the mobile leave application remain AAL2; portal leave requests
are AAL1 with a written reason and an audit entry; the payroll lock is AAL1 with a written reason
and an audit entry.

### 3. Web portal

```bash
pnpm --filter @rfapp/web build
pnpm --filter @rfapp/web start        # http://localhost:3100
```

Pages: dashboard, own attendance, team attendance, leave, payroll (`/payroll`, visible to `payroll`
and `super_admin`), onboarding and employee editing (`/admin`, visible to `hr_admin` and
`super_admin`), and the audit log (`/audit`, visible to `auditor` and `super_admin`). Team
attendance is scoped by role on the server: direct reports for managers, the caller's site for
`hr_exec`, and the whole tenant for HR admin, auditor and super admin. Leave shows balances, an
apply form, the caller's requests (labelled as applied in the portal or in the app), and (when the
role allows it) the pending-approval queue with Approve/Reject controls. Employees apply from the
portal at AAL1 with a written reason, or from the mobile app with the AAL2 proof. HR decides leave
from the portal with a mandatory note; cancelling stays mobile-only because it needs the AAL2
proof. Payroll opens a month, previews live figures, locks the snapshot with a reason and downloads
the CSV. The portal defaults to dark and offers an optional light theme from the header toggle; the
choice is remembered in the browser.

### 4. Mobile

```bash
pnpm --filter @rfapp/mobile start     # Expo dev server
pnpm --filter @rfapp/mobile android   # needs Android SDK; compiles RFSecurity
```

- **Expo Go** works for UI and the full AAL2 flow using a _software_ signing key
  (`hardwareBacked: false`). Good for demos, not for production.
- **Dev build / release** uses the local `modules/rf-security` module: the key lives in the
  Android Keystore and every signature needs a fresh fingerprint.
- The API URL is derived from Expo's dev host automatically. Override with
  `EXPO_PUBLIC_API_URL` (see `apps/mobile/.env.example`).
- Appearance: dark by default, with an optional light theme on the sign-in screen and in Profile;
  the choice is stored on the device.

---

## Verification

```bash
# unit tests: canonical JSON, SHA-256 parity with node:crypto, hash chain, policy
pnpm -r --filter "./packages/**" test

# guard against NestJS DI breakage from type-only imports (runs before API build)
pnpm check:di

# full API flow with a real ECDSA signature: punch, tamper/replay rejection,
# leave apply → idempotent retry → self-approval rejection → manager approval →
# cancel tamper/replay rejection, then team/org attendance scoping, then the
# full HR onboarding path (create → activate → face → punch), role fences,
# payroll open → preview → lock → export → re-open → delete, plus office
# geofence radius/move rejection, auto punch-out run/idempotency, and portal
# self-service leave apply/idempotent replay
pnpm --filter @rfapp/api smoke

# the exact mobile signing primitive, verified by node:crypto
pnpm --filter @rfapp/mobile verify:signer

# the mobile protocol against a running API (registers a device, punches,
# applies and cancels leave)
pnpm --filter @rfapp/mobile verify:flow
```

All of the above are green. `verify:flow` needs the API running and the seed applied.

The smoke gate is repeatable: it books leave in a year no earlier run has touched (derived from
the caller's existing requests), so a full casual balance is always available. Each run leaves
two role-testing fixtures behind — a plain employee and an HR admin (emails like
`onboard.*@demo.local`), both soft-removed at the end of the run. To purge them completely:

```bash
# Fixture accounts are referenced from evidence rows (attendance `recorded_by`,
# leave `decided_by`), so detach those first; the accounts then cascade cleanly.
docker exec rfapp-postgres psql -U rfapp -d rfapp \
  -c "delete from attendance_events where employee_id in (select e.id from employees e join users u on u.id = e.user_id where u.email like 'onboard.%@demo.local');" \
  -c "update leave_requests set decided_by = null where decided_by in (select e.id from employees e join users u on u.id = e.user_id where u.email like 'onboard.%@demo.local');" \
  -c "delete from users where email like 'onboard.%@demo.local';"
```

Employee, device and enrolment rows cascade from the user.

---

## Data model (16 tables)

`tenants`, `users`, `user_roles`, `sites`, `attendance_settings`, `employees`, `devices`,
`biometric_enrollments`, `action_tokens`, `attendance_events`, `leave_types`, `leave_balances`,
`leave_requests`, `payroll_periods`, `payroll_entries`, `audit_log`.

Notable choices:

- `attendance_events` carries `prev_hash`/`hash`, `payload_hash`, `action_token_jti`,
  `face_score`, `liveness_score`, `location`, `in_geofence`, `offline_verified`.
  A per-employee advisory lock serialises appends so the chain cannot fork.
- `sites` stores the office coordinates and a `radius_meters` bounded by a check constraint to
  10–30 m. `attendance_settings` is one row per tenant: auto-punch-out switch, `HH:MM` and IANA
  zone; absent means defaults (disabled, 18:30 UTC).
- `action_tokens` is the durable record of every step-up (jti, action, payload hash, used_at).
  The short-lived proof itself lives in Valkey and is consumed once.
- `leave_requests` stores the channel (`step_up` or `portal`), the AAL2 evidence when present
  (`payload_hash`, `action_token_jti`, `location`, face/liveness scores), and an idempotency key
  (`client_request_id`). A check constraint forces `step_up` rows to have the evidence and
  `portal` rows to have none, so the assurance level is inspectable. `leave_balances` tracks
  `entitled`/`used`/`pending`, and every mutation runs under a per-employee advisory lock so two
  concurrent requests cannot spend the same day.
- `payroll_periods` is one UTC calendar month per tenant, with a `status` of `open` or `locked` and
  who locked it. `payroll_entries` is the immutable snapshot written at lock time: one row per
  employee with present/leave/overlap/payable days, manual-correction counts, first IN and last
  OUT. Names and codes are copied into the snapshot, so a later rename does not rewrite a paid
  month. Re-opening is a super-admin action, requires a reason, and is audited.
- Face embeddings are `jsonb`, not pgvector: matching is 1:1 on personal devices, so there is
  no 1:N search to index. pgvector is installed for future tenant-wide dedupe.

---

## Roles and permissions

`packages/policy` holds the additive role→permission matrix. The API has one global guard that
always runs in the same order: **session → action token → permission → AAL**. There is no route
where the ordering can be misconfigured.

| Role          | Scope                                                 |
| ------------- | ----------------------------------------------------- |
| `employee`    | own attendance, leave, payslips                       |
| `manager`     | + team attendance, leave approvals, regularisations   |
| `hr_exec`     | + site attendance, employee directory                 |
| `hr_admin`    | + org attendance, edits, policy, device management    |
| `payroll`     | org attendance read, monthly payroll sheet and export |
| `auditor`     | read-only across org, audit log, devices              |
| `super_admin` | everything                                            |

The web portal filters navigation by role; the API re-checks every request independently. Portal leave
applications use a separate `LEAVE_APPLY_PORTAL` permission, so the AAL1 browser path never shares
the AAL2 `LEAVE_APPLY` grant that the mobile step-up uses.

---

## Attendance

| Endpoint                                           | Assurance | Who                                                      |
| -------------------------------------------------- | --------- | -------------------------------------------------------- |
| `POST /attendance/punch`                           | **AAL2**  | any employee (inside their assigned office, 10–30 m)     |
| `GET /attendance/me`                               | AAL1      | any employee (own events)                                |
| `GET /attendance/team?from&to`                     | AAL1      | manager (direct reports), hr_exec (own site), HR/auditor |
| `POST /attendance/manual`                          | AAL1      | HR admin / super admin, reason required                  |
| `GET /attendance/settings`                         | AAL1      | HR admin / super admin                                   |
| `PUT /attendance/settings`                         | AAL1      | HR admin / super admin                                   |
| `POST /attendance/auto-punch-out/run`              | AAL1      | super admin only (manual trigger)                        |
| `GET /attendance/command-center?date=`             | AAL1      | HR/payroll/auditor (org), hr_exec (own site)             |
| `POST /attendance/regularisations`                 | **AAL2**  | any employee (submit a missed-punch correction)          |
| `GET /attendance/regularisations/me`               | AAL1      | the requester                                            |
| `GET /attendance/regularisations/pending`          | AAL1      | manager (direct reports), HR, auditor (read-only)        |
| `POST /attendance/regularisations/decision`        | **AAL2**  | manager of record, or HR/super_admin                     |
| `POST /attendance/regularisations/decision/portal` | AAL1      | approver roles, written note required                    |
| `GET /attendance/register?from=&to=`               | AAL1      | manager/HR/payroll/auditor (role-scoped)                 |
| `GET /attendance/register/csv`                     | AAL1      | same scope, Excel-friendly CSV download                  |

`POST /attendance/manual` appends an `source = hr_manual` event to the same per-employee hash
chain with the acting HR user and a mandatory reason. It is not a biometric assertion; nothing is
edited in place, and the employee sees the correction and the reason in their history.

**Shifts, holidays and the daily engine.** Shifts carry 1-3 wall-clock segments (an end earlier
than its start crosses midnight), with per-shift grace, half-day, full-day and overtime
thresholds, assigned through date-ranged `shift_assignments`. The tenant holiday calendar lives
in `holidays` and weekly offs in `attendance_settings.weekly_off_days` (default Sat+Sun). One
pure function, `computeDailyStatus`, turns a day's events into `present / half_day / absent /
on_leave / holiday / week_off / in_progress / unscheduled` plus late/early-exit/OT flags — the
command center (`/command-center` in the portal, `GET /attendance/command-center`) and the
statutory register both read from it, so a "late" in the portal can never disagree with payroll.

### Office geofence

A punch is only accepted inside the office the employee is **assigned to** (`employees.site_id`) —
not any tenant site they happen to pass. The radius is hard-bounded to **10–30 m** in the shared
Zod contract and by a database check constraint; moving a site immediately changes where its
employees may punch. Step-up resolves the location against that single site and rejects with a
clear message when the employee has no active office, is outside the fence, or the assignment
changed between step-up and punch. The demo `HQ` uses a 25 m radius.

### Auto punch-out

`attendance_settings` holds one row per tenant: `enabled`, a wall-clock `HH:MM`, and an IANA
`time_zone` (default disabled, 18:30 UTC). At the closing time an in-process scheduler (60 s tick,
idempotent) appends an `OUT` to every session still open from the last 7 days. The event joins the
same per-employee hash chain as a device punch, at AAL1 with `source = auto_punch_out`, no device
and no action token. `client_event_id` is derived deterministically from tenant + local date +
employee, so restarts and concurrent instances cannot double-write; the run is also marked once
per tenant/day in the audit log. `POST /attendance/auto-punch-out/run` lets a super admin trigger
the same job immediately for verification.

`GET /attendance/team` derives its boundary from the caller's roles on the server — never from a
query parameter. The range is inclusive UTC calendar dates, defaults to the last 7 days, and is
capped at 92 days so one request cannot scan an unbounded slice of the chain.

---

## Leave

| Endpoint                               | Assurance | Who                                        |
| -------------------------------------- | --------- | ------------------------------------------ |
| `GET /leave/types`                     | AAL1      | any employee                               |
| `GET /leave/balances?year=`            | AAL1      | any employee (own balances)                |
| `GET /leave/me`                        | AAL1      | any employee (own requests)                |
| `GET /leave/pending`                   | AAL1      | manager (direct reports), HR/auditor (org) |
| `POST /leave/requests`                 | **AAL2**  | any employee                               |
| `POST /leave/requests/portal`          | AAL1      | any employee, written reason required      |
| `POST /leave/requests/cancel`          | **AAL2**  | the requester, while pending               |
| `POST /leave/requests/decision`        | **AAL2**  | manager of record, or HR/super_admin       |
| `POST /leave/requests/decision/portal` | AAL1      | approver roles, written note required      |

Details that matter:

- Applying in the app is `record_only` for location: the captured location is stored as audit
  evidence but never blocks a request, because people apply from home.
- The portal applies at AAL1: `channel = portal`, a written reason of at least 5 characters, no
  face/liveness/location evidence, and an audit entry naming the actor. The request still needs a
  manager/HR decision, so a portal application cannot approve itself.
- `clientRequestId` is an idempotency key. A retry after a lost response returns the original
  request; the proof is only consumed once.
- Balance arithmetic is serialised per employee with a Postgres advisory lock, and the balance
  is re-checked inside the lock, so concurrent requests cannot overspend.
- A manager cannot approve their own request, and cannot decide for someone outside their team.
- Cancelling still needs the mobile app's AAL2 proof. Decisions can be made from either channel:
  the app uses AAL2, the portal uses AAL1 with a mandatory written note (`channel=portal` in the
  audit entry).

---

## Payroll

A payroll period is one UTC calendar month. While it is `open`, the preview is recomputed from
the attendance chain and approved leave on every read. Locking writes one immutable row per
employee into `payroll_entries`; from then on punches, leave decisions and HR corrections no
longer change the month.

| Endpoint                           | Assurance | Who                                |
| ---------------------------------- | --------- | ---------------------------------- |
| `GET /payroll/periods`             | AAL1      | payroll / super admin              |
| `POST /payroll/periods`            | AAL1      | payroll / super admin, `{ month }` |
| `GET /payroll/periods/:id/preview` | AAL1      | payroll / super admin              |
| `POST /payroll/periods/:id/lock`   | AAL1      | payroll / super admin, reason >= 5 |
| `POST /payroll/periods/:id/unlock` | AAL1      | super admin only, reason >= 5      |
| `DELETE /payroll/periods/:id`      | AAL1      | payroll / super admin, open only   |
| `GET /payroll/periods/:id/export`  | AAL1      | payroll / super admin, locked only |

Computation, per employee:

- `daysPresent` — distinct UTC dates with an IN event (device punch or HR correction).
- `daysLeave` — approved leave days overlapping the period; a half-day counts `0.5`.
- `overlapDays` — leave value on a date that also has a punch.
- `payableDays` — `daysPresent + daysLeave − overlapDays`.
- `daysManual` — distinct dates whose IN came from `hr_manual`.
- `manualCorrections` — every `hr_manual` event (IN and OUT) in the period.

Locking is AAL1 because the portal cannot mint a biometric proof and the action moves no money; it
is guarded by `PAYROLL_RUN`, a mandatory written reason, an actor-stamped audit entry and a
one-way snapshot. Re-opening is the escape hatch and is reserved for a super admin, also with a
reason; both actions stay in the audit log. Export is CSV (RFC 4180) from the frozen snapshot only,
so a live month is never payable evidence. HR admin and auditor deliberately do **not** hold
payroll permissions.

---

## Employee administration

| Endpoint                     | Assurance | Who                                              |
| ---------------------------- | --------- | ------------------------------------------------ |
| `GET /employees`             | AAL1      | hr_exec, hr_admin, auditor, payroll, super_admin |
| `GET /sites`                 | AAL1      | same as above                                    |
| `POST /sites`                | AAL1      | hr_admin / super_admin                           |
| `PATCH /sites/:id`           | AAL1      | hr_admin / super_admin                           |
| `POST /employees`            | AAL1      | hr_admin / super_admin                           |
| `PATCH /employees/:id`       | AAL1      | hr_admin / super_admin                           |
| `POST /employees/:id/invite` | AAL1      | hr_admin / super_admin                           |
| `DELETE /employees/:id`      | AAL1      | hr_admin / super_admin                           |

Editing covers name, site, manager and access level. The employee code is immutable because payroll
and the attendance chain key on it. HR cannot change their own access level, and the last active
super admin cannot be demoted or removed. Removal is a soft deactivate: sign-in and token refresh
are blocked, devices revoked, face template deactivated, and the hash-chained attendance and leave
history is preserved. Every change is audited.

`POST /sites` and `PATCH /sites/:id` manage office coordinates, the 10–30 m radius, rename and
active state. `GET /sites` includes coordinates, radius, active state and the active headcount.
Every edit is audited with before/after values, and moving a site takes effect for punches
immediately.

## Audit log

`GET /audit?limit=` (AAL1, `AUDIT_READ`: auditor and super admin) returns the tenant's hash-chained
log newest-first with the actor's name. Each entry commits to the previous one, so a silent edit or
delete is detectable. The portal's `/audit` page renders it with a text filter and is read-only by
design — the log is the evidence, not something to change.

---

## Extension points already in place

- **Leave** — full lifecycle is live: `GET /leave/types|balances|me|pending`, AAL2
  `POST /leave/requests`, `/leave/requests/cancel`, `/leave/requests/decision`, and the AAL1
  portal paths `POST /leave/requests/portal` + `/leave/requests/decision/portal`. The target id
  for cancel/decision is in the **body**, so the payload-hash-bound action token cannot be
  replayed against a different request. Approval is a **two-tier chain**: the reporting manager
  decides first (`approval_stage = manager`), then HR gives the final approval (`hr`) — manager
  approval only advances the chain and never consumes balance. Employees without a manager start
  at the HR tier. Days are charged in **working days**: weekly offs and the tenant holiday
  calendar are excluded by `countWorkingDays`, so a Friday-to-Monday request costs two days and a
  request that lands entirely on non-working days is rejected. A new leave type is a row in
  `leave_types`; quotas, half days and balance arithmetic need no code change.
- **Regularisation** — missed-punch corrections are live end-to-end: AAL2
  `POST /attendance/regularisations` (submit from the app), `GET .../me|pending`, and decisions at
  AAL2 `POST /attendance/regularisations/decision` or AAL1 `.../decision/portal` with a mandatory
  note. Approval appends IN/OUT events to the same hash-chained ledger with `source =
  regularisation`; nothing is edited in place. The mobile app has a **Corrections** tab
  (submit + approve/reject with the full AAL2 proof, protocol script:
  `apps/mobile/scripts/regularisation-flow.mts`); the portal view is `/regularisation`.
- **Connectivity** — the app is online-only by design. Every API call checks connectivity first and
  fails fast with a clear message, and a persistent banner above the navigator tells the user to
  reconnect. There is no local queue; `client_event_id` stays an idempotency key for safe retries,
  and `offline_verified` is reserved for a future offline mode.
- **Payroll** — the monthly sheet, snapshot lock and CSV export are live. Next: payslips, tax and
  deductions, multi-currency, and pushing the snapshot to a payroll provider. `payroll_entries` is
  the stable seam for all of that.
- **Selfie retention** — the step-up accepts an optional `selfieB64`; wire S3 + a retention job
  per tenant policy before storing any image.
- **Key attestation + Play Integrity** — both fields are stored/forwarded; add server-side
  chain validation to require genuine hardware keys.
- **Multi-site / multi-tenant** — every table is tenant-scoped; `sites` already supports many
  geofences and BSSID allow-lists.

---

## Known limitations

- **On-device face model is live.** The Android build compiles and runs: BlazeFace detection
  (MediaPipe Tasks, x86_64 included) + a 112x112 MobileFaceNet TFLite embedding model + a passive
  anti-spoof heuristic, all inside the local `rf-security` native module. Only the 192-dim
  embedding and scores leave the phone. Verified on the emulator: enrollment stored a real
  `mobilenet-face-v1` template. The demo shim remains only for Expo Go / protocol scripts.
- **Liveness is a heuristic (v1).** Face size, Laplacian sharpness and grey-spread — not a trained
  presentation-attack model. Server threshold default 0.6; swap in a trained PAD model per
  `livenessVersion` when needed.
- **MinIO/S3 unavailable.** The registry is blocked in this environment, so selfie retention and
  exports are unimplemented. The `selfieB64` field is optional and ignored.
- **Site/shift management** - office locations are fully editable in `/admin` (coordinates,
  10-30 m radius, active state), and the punch geofence follows the employee's assigned office.
  Shifts (1-2 blocks, overnight-aware), the holiday calendar and date-ranged roster assignments
  are managed from `/admin` → _Workforce rules_; the daily status engine, command center,
  register and payroll all read from them. Shift editing/deactivation and rotation templates are
  the remaining polish (they exist in the API).
  The audit log, employee administration and payroll are live: `/audit` reads the hash-chained log
  at AAL1 (auditor / super admin), HR can edit name, site and access level from `/admin`, and the
  `payroll` / `super_admin` roles can open, lock and export a month from `/payroll`.
- **Online-only** - there is no offline queue. The app checks connectivity before every request,
  blocks the action with a clear message and shows a persistent banner until the device reconnects.
  This is a product decision, not an omission.
- **Web refresh rotation** - the API rotates refresh tokens on every renewal (single-use, revokes
  the predecessor, detects replay: `refresh_sessions` table). The _portal_ still does not silently
  renew on access-token expiry; the mobile app already refreshes transparently.
- **JWT secrets are dev values** in `.env`. Rotate them and use a KMS/secret manager in prod.

---

## Tooling notes

- Biome's `useImportType` rule is **disabled**. NestJS resolves constructor dependencies from
  the `design:paramtypes` metadata TypeScript emits, and rewriting an injected class to
  `import type` erases it — the app then fails at boot with
  `Nest can't resolve dependencies of X (?)`, which type-checking cannot catch.
  `scripts/check-di-imports.mjs` (`pnpm check:di`) enforces this and runs automatically
  before every API build.
- `apps/api/tsconfig.json` sets `incremental: false`: Nest deletes `dist/` before each build,
  and a stale `.tsbuildinfo` would otherwise make tsc skip emitting files.

---

## Useful commands

```bash
pnpm docker:up / docker:down / docker:reset
pnpm db:generate / db:migrate / db:seed
pnpm check:di
pnpm lint / lint:fix / format
pnpm -r typecheck
```
