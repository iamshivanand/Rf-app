# RFApp Production Operations & Security Runbook

## 1. Environment Variables (`apps/api`)

- **Required secrets**: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (must not start with `dev-only-change-me` in `NODE_ENV=production`), `DATABASE_URL`, `REDIS_URL`.
- **Android Key Attestation**:
  - `ATTESTATION_MIN_LEVEL`: `none` (dev) | `software` | `tee` | `strongbox` (prod recommended: `tee`).
  - `ATTESTATION_REQUIRE_TRUSTED_ROOT`: `true` in production to enforce Google Hardware Attestation Root CA chain validation.
  - `ATTESTATION_EXTRA_ROOT_SHA256`: optional comma-separated SHA-256 hex fingerprints for enterprise/internal roots.
- **Google Play Integrity**:
  - `PLAY_INTEGRITY_PACKAGE_NAME`, `PLAY_INTEGRITY_SERVICE_ACCOUNT_EMAIL`, `PLAY_INTEGRITY_PRIVATE_KEY`
  - `PLAY_INTEGRITY_ENFORCE`: `true` in production to reject non-`PLAY_RECOGNIZED` / rooted devices at `/api/devices/register`.
- **Rate Limiting & Metrics**:
  - `RATE_LIMIT_MAX` (default `300` in prod, `1000` non-prod) per `RATE_LIMIT_WINDOW_SEC` (default `60`s).
  - `METRICS_TOKEN`: Bearer token for Prometheus scraping `GET /api/metrics` (also accepts `super_admin` JWT).

## 2. Observability & Alerts

- Every API response includes `x-request-id`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security` (in production).
- API logs emit structured JSON with `requestId`, `method`, `path`, `status`, and `durationMs`.
- Scrape `GET /api/metrics` every 15s (`http_requests_total`, `http_request_duration_seconds`, `process_uptime_seconds`).

## 3. Backup & Restore Drills

- Run `scripts/db-backup.sh` (or `scripts/db-backup.ps1` on Windows) daily via cron / scheduled task.
- Periodically verify backups into an isolated database using `scripts/db-restore.sh <dump-file>`.

## 4. Mobile Release Checklist

- **Android**: Use `com.google.ai.edge.litert:litert:1.4.0` + `com.google.mediapipe:tasks-vision:0.10.29` (16 KB ELF aligned). Verify `llvm-readelf -l libtensorflowlite_jni.so` shows `0x4000` alignment. Supply `RFAPP_UPLOAD_STORE_*` env vars for release signing.
- **iOS**: `apps/mobile/modules/rf-security/ios/` provides Secure Enclave signing + Vision PAD (`RfSecurity.podspec`). Build via EAS (`eas build --platform ios`) or Xcode on macOS.
