import { test, expect } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Teacher & Admin End-to-End Workflows', () => {
  test('teacher accesses dashboard, creates a new course, and views affective analytics', async ({ page }) => {
    await installMockApi(page, 'teacher');
    await seedAuthenticatedSession(page, 'teacher');

    await page.goto('/teacher');
    await expect(page).toHaveURL(/\/teacher/);
    await expect(page.getByRole('button', { name: /create new course/i })).toBeVisible();

    // Open CourseEditorModal and create a new course
    await page.getByRole('button', { name: /create new course/i }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.locator('input[type="text"]').first().fill('E2E Distributed Systems');
    await modal.locator('textarea').first().fill('Distributed consensus, replication, and fault tolerance.');
    await modal.getByRole('button', { name: /save changes/i }).click();
    await expect(page.getByText('E2E Distributed Systems').first()).toBeVisible({ timeout: 10_000 });

    await page.goto('/teacher/analytics');
    await expect(page).toHaveURL(/\/teacher\/analytics/);
  });

  test('admin navigates user, course, live-class, system monitoring, and audit-log views', async ({ page }) => {
    await installMockApi(page, 'admin');
    await seedAuthenticatedSession(page, 'admin');

    const adminRoutes = [
      '/admin',
      '/admin/users',
      '/admin/teachers',
      '/admin/students',
      '/admin/courses',
      '/admin/live-classes',
      '/admin/system',
      '/admin/audit-logs',
      '/admin/settings',
    ];

    for (const route of adminRoutes) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(route.replace('/', '\\/')));
    }
  });
});
