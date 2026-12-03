# Phase 7 — Frontend Consistency, Accessibility & Test Harness (`T-10`, `T-11`, `T-12`)

## Summary of Completed Work

### 1. Standardized `StatePanel` Rollout (`T-11`)
- Extended [`StatePanel.tsx`](../frontend/src/components/common/StatePanel.tsx) with an `unavailable` variant alongside `loading`, `empty`, `error`, and `success` (`role="status"` / `role="alert"`, `aria-live="polite"`, and optional retry action).
- Rolled out `StatePanel` across all non-live-class pages missing standardized states:
  - [`AdminUserManagement.tsx`](../frontend/src/pages/AdminUserManagement.tsx)
  - [`AdminTeacherManagement.tsx`](../frontend/src/pages/AdminTeacherManagement.tsx)
  - [`AdminStudentManagement.tsx`](../frontend/src/pages/AdminStudentManagement.tsx)
  - [`AdminCourseManagement.tsx`](../frontend/src/pages/AdminCourseManagement.tsx)
  - [`AdminLiveClasses.tsx`](../frontend/src/pages/AdminLiveClasses.tsx)
  - [`AdminSystemMonitoring.tsx`](../frontend/src/pages/AdminSystemMonitoring.tsx)
  - [`AdminAuditLogs.tsx`](../frontend/src/pages/AdminAuditLogs.tsx)
  - [`AdminSettings.tsx`](../frontend/src/pages/AdminSettings.tsx)
  - [`DigitalLibraryPage.tsx`](../frontend/src/pages/DigitalLibraryPage.tsx)
  - [`LeaderboardPage.tsx`](../frontend/src/pages/LeaderboardPage.tsx)
  - [`PlayZonePage.tsx`](../frontend/src/pages/PlayZonePage.tsx)
  - [`ProfilePage.tsx`](../frontend/src/pages/ProfilePage.tsx) (also migrated raw `fetch('/api/v1/admin/dashboard')` to `api.get('/admin/dashboard')`).

### 2. Centralized `resolveMediaUrl()` Helper (`T-11`)
- Created [`media.ts`](../frontend/src/utils/media.ts) and re-exported `resolveMediaUrl` and `getBackendOrigin` from [`api.ts`](../frontend/src/services/api.ts).
- Safely handles `http://`, `https://`, `data:`, `blob:`, protocol-relative `//`, relative `/uploads/...` and `uploads/...` (stripping `/api/v1` from `VITE_API_URL`), empty/null values, and malformed/unsafe schemes (`javascript:`, `vbscript:`, `ftp:`, whitespace-broken paths).
- Replaced ad-hoc URL string manipulation in [`Navbar.tsx`](../frontend/src/components/common/Navbar.tsx), [`ProfilePage.tsx`](../frontend/src/pages/ProfilePage.tsx), [`CourseEditorModal.tsx`](../frontend/src/components/teacher/CourseEditorModal.tsx), and [`LearningPlayer.tsx`](../frontend/src/components/student/LearningPlayer.tsx).

### 3. Modal Accessibility & Keyboard Navigation (`T-12`)
- Created [`Modal.tsx`](../frontend/src/components/common/Modal.tsx) exporting `<Modal>`, `useDialogA11y`, `getFocusableElements`, and `computeNextTrapFocusIndex`:
  - `role="dialog"`, `aria-modal="true"`, `aria-labelledby`
  - `Escape` key dismissal
  - Initial focus inside the modal on open
  - `Tab` / `Shift+Tab` focus-trap cycling
  - Focus restoration to trigger element on close
- Applied to `CertificateModal.tsx`, `CourseEditorModal.tsx`, `AdaptiveQuizModal.tsx`, `VerifyEmailModal.tsx`, `DocumentReaderModal.tsx`, `AdaptiveReportModal.tsx`, `AttentionActivityModal.tsx`, `AIVideoCreatorModal.tsx`, `CourseUploadModal.tsx`, and the role-change modal in `AdminUserManagement.tsx`.
- Added `aria-label` to icon-only buttons in `Navbar.tsx`, `Sidebar.tsx` (plus `role="dialog"` / `aria-modal="true"` on mobile drawer), `DigitalLibraryPage.tsx`, and modals.

### 4. Forgot-Password UI in `Login.tsx`
- Added `authApi.forgotPassword(email)` and `authApi.resetPassword(token, newPassword)` in `api.ts`.
- Added an accessible "Forgot password?" modal in [`Login.tsx`](../frontend/src/pages/Login.tsx) supporting email reset requests, honest display of dev-mode reset tokens/instructions when returned by the backend, and password reset confirmation.

### 5. `npm test` Wiring & Verification (`T-10`)
- Updated [`package.json`](../frontend/package.json) `"test"` script:
  `node --test tests/*.test.mjs && node --experimental-strip-types --test src/services/__tests__/affectNetService.test.ts`
- Added [`phase7_frontend_a11y_state.test.mjs`](../frontend/tests/phase7_frontend_a11y_state.test.mjs).
- Verified in `frontend/`:
  - `npm.cmd run build` (`tsc && vite build`): passed (exit code 0)
  - `npm.cmd run lint` (`eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0`): passed (exit code 0)
  - `npm.cmd test`: 36/36 `.test.mjs` tests passed + 8/8 `affectNetService.test.ts` tests passed (44/44 total, exit code 0).
