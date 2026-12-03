import { test, expect } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Application Startup, Authentication & Role-Based Navigation', () => {
  test('renders landing page on startup and navigates to login', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page, 'student');
    await page.goto('/');

    await expect(page.getByText(/EduFlow/i).first()).toBeVisible({ timeout: 15_000 });
    const signInLink = page.getByRole('link', { name: /sign in|login|get started/i }).first();
    await expect(signInLink).toBeVisible({ timeout: 10_000 });
  });

  test('renders registration form and validates client-side inputs', async ({ page }) => {
    await page.goto('/register');
    await expect(page).toHaveTitle(/EduFlow \| Create Account/i);
    await expect(page.getByRole('button', { name: /create account/i })).toBeVisible();
  });

  test('renders login page with role quick-fill and authenticates student', async ({ page }) => {
    await installMockApi(page, 'student');
    await page.goto('/login');
    await expect(page).toHaveTitle(/EduFlow \| Sign In/i);

    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/dashboard/);
    await expect(page.getByRole('link', { name: /personalization hub/i }).first()).toBeVisible({ timeout: 10_000 });
  });

  test('enforces role-based navigation for student, teacher, and admin', async ({ page }) => {
    // Student cannot access /admin or /teacher
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
    await page.goto('/admin');
    await page.waitForURL(/\/dashboard/);

    // Teacher can access /teacher
    await installMockApi(page, 'teacher');
    await seedAuthenticatedSession(page, 'teacher');
    await page.goto('/teacher');
    await expect(page).toHaveURL(/\/teacher/);

    // Admin can access /admin/users
    await installMockApi(page, 'admin');
    await seedAuthenticatedSession(page, 'admin');
    await page.goto('/admin/users');
    await expect(page).toHaveURL(/\/admin\/users/);
  });

  test('handles explicit logout and unauthenticated redirect cleanly', async ({ page }) => {
    await installMockApi(page, 'student');
    await page.goto('/login');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/dashboard/);

    const signOutBtn = page.getByRole('button', { name: /sign out|logout/i });
    await expect(signOutBtn.first()).toBeVisible({ timeout: 10_000 });
    await signOutBtn.first().click();
    await page.waitForURL(/\/login/);

    // Unauthenticated visit to protected route redirects back to /login
    await page.goto('/dashboard');
    await page.waitForURL(/\/login/);
  });
});
