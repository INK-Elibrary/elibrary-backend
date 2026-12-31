# INK E-Library — Current Delivery Plan

> **Version:** 2.1
> **Last updated:** December 31, 2026
> **Source of truth:** Current code in `elibrary-backend`, `elibrary-admin`, and `elibrary-frontend`
> **Product definition:** [PRD.md](PRD.md)
> **Architecture:** [DIAGRAM.md](DIAGRAM.md)
> **Work status:** [TASKS.md](TASKS.md) and [BACKLOG.md](BACKLOG.md)

## 1. Purpose

This plan describes the system that exists now and the work needed to harden
it. It replaces the original week-by-week launch plan, which no longer covered
the current reading, citation, OAuth, 2FA, review, feedback, media, and realtime
features.

External production availability was not checked during this documentation
audit. “Implemented” below means the required code is present in the local
repositories; it does not by itself prove a successful production deployment.

## 2. Repository baseline

| Application | Directory | Current role |
|---|---|---|
| Backend API | `elibrary-backend` | Express/Sequelize REST API, PostgreSQL, R2, Socket.IO, Gemini, email, Web Push |
| Admin dashboard | `elibrary-admin` | Next.js dashboard for catalog, users/RBAC, reviews, feedback, downloads, settings, and audit logs |
| Student frontend | `elibrary-frontend` | Next.js public catalog, media pages, account/profile, PDF reader, library, reviews, feedback, and push UI |

## 3. Current implementation status

| Workstream | Status | Evidence in the repositories |
|---|---|---|
| Authentication and RBAC | Implemented | JWT access/refresh, password reset, roles, permissions, protected admin routes |
| OAuth | Implemented | Google, Facebook, and GitHub backend routes plus student callback flow |
| Two-factor authentication | Implemented for backend/admin | TOTP, recovery codes, face descriptor endpoints, admin login/settings proxy and UI |
| Catalog management | Implemented | Books, categories, departments, material types, publishers, authors, editors, media, soft deletion |
| Student catalog | Implemented | Search, category filter, sorting, pagination, detail pages, authors, related books |
| Digital media | Implemented | PDF streaming/download, signed video/audio URLs, covers and avatars through R2 |
| Reading state | Implemented | PostgreSQL progress, completion, page bookmarks, highlights, notes, AI note summaries, and My Library aggregation |
| Reading preferences & onboarding | Implemented | `user_preferences` table, `/api/user/preferences`, `/api/books/recommendations`, `@onboardjs` + `driver.js` onboarding |
| Admin reports & exports | Implemented | `/api/admin/reports/:type` (13 report types), PDF/Excel exports, 11 `reports.*` permissions, `/dashboard/reports` |
| Multi-language student UI | Implemented | `next-intl` English (`en.json`) and Khmer (`km.json`) localization in `elibrary-frontend` |
| Local personal state | Implemented | Per-user browser favorites, recent history, and reading-time fallback |
| Reviews and feedback | Implemented | Public/user/admin review flows and anonymous/authenticated feedback management |
| AI | Implemented | Gemini recommendations, trending, similar, personalized, chat, book summaries, and reading-note summaries |
| Realtime and notifications | Implemented | Socket.IO admin/broadcast events and Web Push subscribe/unsubscribe |
| Database migrations | Implemented | 14 Sequelize migrations from idempotent baseline `20260401000000-create-base-tables.js` through `20260803000001-create-user-preferences.js` |
| Automated tests | Not implemented | No project-owned unit/integration/E2E test or spec files are present |

## 4. Delivered architecture

### 4.1 Backend

- CommonJS Node.js application starting from `src/index.js`.
- API mounted at `/api`; a root health message is available at `/`.
- PostgreSQL accessed through Sequelize models and 14 versioned migrations.
- 26 application tables, including account-scoped reading and preference tables.
- JWT authentication with role- and permission-based authorization (29 seeded permissions).
- Cloudflare R2 uploads and signed/streamed media access.
- Admin reporting and PDF/Excel exports (`pdfkit` with Kantumruy Pro Khmer font, `exceljs`).
- Google Gemini 2.0 Flash calls for recommendations, book summaries, and reading-note summaries.
- Socket.IO events, Web Push, Gmail SMTP, and optional vector-search service.
- Docker, backup/restore, migration, health, and monitoring scripts.

### 4.2 Admin dashboard

- Next.js 16.5 application running on port 3001 in development.
- Dashboard overview, catalog metadata CRUD, book CRUD/read pages, user/RBAC
  management, downloads, reports (PDF/Excel export), reviews, feedback, settings,
  profile, and audit logs.
- Same-origin auth/media proxy routes with HTTP-only cookie handling.
- Admin 2FA login and settings experience.
- Redux Toolkit services, TanStack tables, forms, charts, Socket.IO notices,
  themes, command navigation, and Sentry dependency.

### 4.3 Student frontend

- Next.js 16.5 application running on port 3000 in development.
- Home, book catalog/detail/reader, authors, videos, audios, library, profile,
  about, contact, and authentication routes, localized in English and Khmer (`next-intl`).
- Same-origin API proxies protect access/refresh tokens in HTTP-only cookies.
- Server-backed reading progress, page bookmarks, notes/highlights, AI note
  summaries, Reading and Completed tabs, onboarding/reading preferences, and
  citation generation.
- Browser-backed favorites, recent history, reading time, and progress fallback.
- Reviews, feedback, OAuth, QR/social sharing, SEO routes, Socket.IO, and Web Push.

## 5. Immediate work plan

### P0 — Security and correctness

| ID | Task | Acceptance criteria |
|---|---|---|
| P0-00 | ~~Restore Express dependency declaration~~ | ✅ Done (Dec 2026) — `express@^5.3.0` declared in `package.json` and `package-lock.json` |
| P0-01 | Protect publisher mutations | `POST`, `PUT`, and `DELETE /api/publishers` require authentication and the same book permissions used by other metadata routes |
| P0-02 | Align RBAC role & permission mismatches | Align `authController.register` default role (`'user'` → `'student'`) and `POST /api/settings` permission (`manage.users`) with seeded roles/permissions |
| P0-03 | Complete backend environment template | Document/add `FORGOT_PASSWORD_SECRET`, `DB_SSL`, `REPORT_FONT_PATH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_EMAIL` in `.env.example` |
| P0-04 | Add automated auth/RBAC coverage | Register/login/refresh/reset, protected route, role permission, 2FA, and ownership-isolation tests run in CI |
| P0-05 | Add reading ownership tests | Two users cannot read, edit, or delete each other’s progress, bookmarks, or notes |
| P0-06 | ~~Validate migration on a clean database~~ | ✅ Done (Dec 2026) — idempotent baseline migration `20260401000000-create-base-tables.js` verified against empty PostgreSQL (Neon) |

### P1 — Product consistency

| ID | Task | Acceptance criteria |
|---|---|---|
| P1-01 | Sync favorites to accounts | Favorites are available on another browser after sign-in; local data migrates safely |
| P1-02 | Decide recent-history persistence | Either add a server history table/API or clearly keep history browser-only |
| P1-03 | Expose full catalog filters | Student catalog supports department, material type, year, language, and author filters already accepted by the backend |
| P1-04 | Complete student 2FA experience | If student 2FA is in scope, add the proxy/UI for OTP and recovery-code login and profile settings |
| P1-05 | Build visual scan-search UI | Student UI uploads a cover image to `/api/books/scan-search` and displays ranked matches |
| P1-06 | Add reading-feature E2E tests | Reader progress debounce/flush, bookmarks, notes, completion, library tabs, and citations are covered |

### P2 — Operations and maintainability

| ID | Task | Acceptance criteria |
|---|---|---|
| P2-01 | Add API contract generation | Route and payload documentation can be generated or checked against code |
| P2-02 | Add structured health endpoints | Liveness and readiness distinguish API process health from database/R2 dependencies |
| P2-03 | Add restore drill | A documented backup restores into an empty database and passes schema/data checks |
| P2-04 | Consolidate stale/dead UI configuration | Placeholder Clerk/billing documentation and unused mock content are removed from admin code |
| P2-05 | Add frontend accessibility checks | Keyboard, focus, labels, contrast, reduced motion, and PDF reader controls are tested |

## 6. Release workflow

1. Create a branch for one bounded change.
2. Update the Sequelize model and add a migration for every schema change.
3. Update backend validation, controller/service, route, and authorization.
4. Update same-origin Next.js proxy handlers before browser-facing API calls.
5. Update RTK Query/service types and UI states.
6. Run lint/build/tests in each affected repository.
7. Run `npm run db:migrate:status` and apply migrations in a safe environment.
8. Verify ownership and permission boundaries with at least two user accounts.
9. Update `docs/PRD.md`, `docs/DIAGRAM.md`, `docs/TASKS.md`, the relevant README, and any
   feature-specific document.
10. Deploy backend/migrations before frontend code that depends on new APIs.

## 7. Verification matrix

| Area | Minimum verification |
|---|---|
| Backend | Start succeeds, database connects, root/API info respond, affected endpoint happy/error paths pass |
| Database | Migration up/down reviewed; keys, nullability, indexes, checks, and cascading behavior verified |
| Admin | `npm run build`; role/permission access; loading, empty, validation, error, and success states |
| Student | `npm run lint` and `npm run build`; desktop/mobile; authenticated and anonymous flows |
| Reading | Resume position, completion, bookmark uniqueness, note ownership, fallback behavior, citation output |
| Media | Cover, PDF stream/download, video, audio, avatar, invalid MIME type, and maximum size |
| Auth | Password login, refresh, logout, OAuth callback, OTP reset, 2FA OTP/recovery, expired/invalid tokens |
| Operations | Backup created, backup inspected, restore rehearsed, migrations current, logs contain no secrets |

## 8. Definition of done

A task is complete only when:

- implementation and authorization match the intended users;
- database changes have reversible migrations and required indexes/constraints;
- automated tests exist for new behavior, or the missing coverage is explicitly
  recorded as technical debt;
- lint/build/test commands pass for affected applications;
- empty/loading/error/success states work;
- responsive and keyboard behavior have been checked for UI changes;
- environment and deployment changes are documented without real credentials;
- documentation reflects the implemented route, schema, and persistence model.

## 9. Risks

| Risk | Current concern | Mitigation |
|---|---|---|
| Missing automated tests | Regressions can reach production unnoticed | Prioritize P0 test harness and CI |
| PDF.js v3 upstream advisory | `@react-pdf-viewer@3.12.0` pins `pdfjs-dist@3.4.120` (`GHSA-wgrm-67xf-hhpq`) | Mitigated at runtime via `isEvalSupported: false` in `PdfReader.tsx`; plan migration to PDF.js v4/v5 viewer |
| Inconsistent route protection | Publisher mutation routes currently differ from other metadata routes | Standardize auth/permission middleware and test every mutation group |
| Split local/server library state | Favorites/history and reading progress behave differently across devices | Make persistence explicit and add migration/sync rules |
| Secret handling | Example configuration can be copied into real deployments | Use placeholders, secret managers, rotation, and scanning |
| External service failure | R2, Gemini, email, Web Push, vector search, and managed DB are dependencies | Timeouts, fallbacks, health signals, and operational alerts |
| Documentation drift | Three repositories evolve independently | Update documents in the same change as routes/schema/features |

## 10. Documentation map

| File | Purpose |
|---|---|
| [README.md](../README.md) | Backend setup, scripts, backup, restore, and database operations |
| [PRD.md](PRD.md) | Current product and technical requirements |
| [DIAGRAM.md](DIAGRAM.md) | Architecture, data, and interaction diagrams |
| [TASKS.md](TASKS.md) | Verified current implementation and open work |
| [BACKLOG.md](BACKLOG.md) | Prioritized product requests |
| [READING_FEATURES.md](READING_FEATURES.md) | Reading progress/bookmark/note/summary implementation and deployment |
| [REPORTS.md](REPORTS.md) | Admin reports, permissions, and PDF/Excel export guide |
| [elibrary-frontend/README.md](../../elibrary-frontend/README.md) | Student frontend setup, routes, proxies, and state ownership |
