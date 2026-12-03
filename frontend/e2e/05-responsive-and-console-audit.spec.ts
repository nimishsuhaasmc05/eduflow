import { test, expect, Page } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

interface AuditCollectors {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
}

function attachAuditListeners(page: Page): AuditCollectors {
  const collectors: AuditCollectors = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
  };

  page.on('pageerror', (err) => {
    collectors.pageErrors.push(err.message || String(err));
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      collectors.consoleErrors.push(msg.text());
    }
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      collectors.serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return collectors;
}

function assertNoAuditErrors(collectors: AuditCollectors, contextLabel: string) {
  expect(collectors.pageErrors, `${contextLabel}: unexpected pageerror`).toEqual([]);
  expect(collectors.consoleErrors, `${contextLabel}: unexpected console.error`).toEqual([]);
  expect(collectors.serverErrors, `${contextLabel}: unexpected >=500 response`).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${contextLabel}: horizontal overflow (${overflow.scrollWidth} > ${overflow.innerWidth + 2})`
  ).toBeLessThanOrEqual(overflow.innerWidth + 2);
}

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
} as const;

test.describe('Responsive Layout, Console & Server Error Audit', () => {
  test('Landing (/) renders cleanly with no horizontal overflow at Desktop, Tablet, and Mobile', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const audit = attachAuditListeners(page);
    await installMockApi(page, 'student');
    await mockWebcam(page, 'available');

    for (const [label, viewport] of Object.entries(VIEWPORTS)) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByText(/EduFlow/i).first()).toBeVisible({ timeout: 15_000 });
      await assertNoHorizontalOverflow(page, `Landing (${label})`);
    }

    assertNoAuditErrors(audit, 'Landing');
  });

  test('Login (/login) renders cleanly at Desktop and Mobile with zero errors', async ({ page }) => {
    const audit = attachAuditListeners(page);
    await installMockApi(page, 'student');
    await mockWebcam(page, 'available');

    for (const label of ['desktop', 'mobile'] as const) {
      await page.setViewportSize(VIEWPORTS[label]);
      await page.goto('/login');
      await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible({ timeout: 15_000 });
      await assertNoHorizontalOverflow(page, `Login (${label})`);
    }

    assertNoAuditErrors(audit, 'Login');
  });

  test('Student routes (/dashboard, /explore, /profile) render cleanly at Desktop and Mobile', async ({ page }) => {
    const audit = attachAuditListeners(page);
    await installMockApi(page, 'student');
    await mockWebcam(page, 'available');
    await seedAuthenticatedSession(page, 'student');

    const routes: Array<{ path: string; readyText: RegExp }> = [
      { path: '/dashboard', readyText: /algorithms|enrolled|courses|welcome|live/i },
      { path: '/explore', readyText: /explore courses/i },
      { path: '/profile', readyText: /e2e student|profile/i },
    ];

    for (const { path, readyText } of routes) {
      for (const label of ['desktop', 'mobile'] as const) {
        await page.setViewportSize(VIEWPORTS[label]);
        await page.goto(path);
        const main = page.locator('main');
        await expect(main).toBeVisible({ timeout: 15_000 });
        await expect(main.getByText(readyText).first()).toBeVisible({ timeout: 15_000 });
        await assertNoHorizontalOverflow(page, `${path} (${label})`);
      }
    }

    assertNoAuditErrors(audit, 'Student routes');
  });

  test('Teacher Dashboard (/teacher) renders real/empty KPIs without static 156/78%/88% values', async ({ page }) => {
    const audit = attachAuditListeners(page);
    await installMockApi(page, 'teacher');
    await page.route('**/api/v1/courses/*/final-assessment/proctoring/report', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
    );
    await mockWebcam(page, 'available');
    await seedAuthenticatedSession(page, 'teacher');

    await page.setViewportSize(VIEWPORTS.desktop);
    await page.goto('/teacher');
    await expect(page.getByRole('button', { name: /create new course/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Total Courses/i).first()).toBeVisible();
    await expect(page.getByText(/Avg Completion/i).first()).toBeVisible();
    await expect(page.getByText(/Avg Attention/i).first()).toBeVisible();

    const kpiGrid = page.locator('main > div > div.grid').first();
    await expect(kpiGrid).toBeVisible();
    const kpiText = await kpiGrid.innerText();
    expect(kpiText).toContain('—');
    expect(kpiText).not.toMatch(/\b156\b/);
    expect(kpiText).not.toContain('78%');
    expect(kpiText).not.toContain('88%');

    await assertNoHorizontalOverflow(page, 'Teacher Dashboard (desktop)');
    assertNoAuditErrors(audit, 'Teacher Dashboard');
  });

  test('Admin Dashboard (/admin) renders cleanly and student is redirected from /admin and /teacher', async ({ page }) => {
    const adminAudit = attachAuditListeners(page);
    await installMockApi(page, 'admin');
    await mockWebcam(page, 'available');
    await seedAuthenticatedSession(page, 'admin');

    await page.setViewportSize(VIEWPORTS.desktop);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin/);
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
    await assertNoHorizontalOverflow(page, 'Admin Dashboard (desktop)');
    assertNoAuditErrors(adminAudit, 'Admin Dashboard');

    // Unauthorized redirects for student role
    const studentPage = await page.context().newPage();
    try {
      const studentAudit = attachAuditListeners(studentPage);
      await installMockApi(studentPage, 'student');
      await mockWebcam(studentPage, 'available');
      await seedAuthenticatedSession(studentPage, 'student');

      await studentPage.goto('/admin');
      await studentPage.waitForURL(/\/dashboard/, { timeout: 15_000 });

      await studentPage.goto('/teacher');
      await studentPage.waitForURL(/\/dashboard/, { timeout: 15_000 });

      assertNoAuditErrors(studentAudit, 'Student RBAC redirects');
    } finally {
      await studentPage.close();
    }
  });
});
