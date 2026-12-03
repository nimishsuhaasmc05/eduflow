import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam } from './helpers/mockApi';

test.describe('Developer-Only Webcam QA & Shadow Challenger Diagnostics', () => {
  test('renders /dev/shadow-qa in dev mode, handles denied camera, and resets session cleanly without page errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await installMockApi(page, 'student');
    await mockWebcam(page, 'denied');
    await page.goto('/dev/shadow-qa?devShadowQa=1');

    await expect(page.getByText('Physical Webcam QA & Shadow Challenger Diagnostics')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Candidate C v2a Expanded')).toBeVisible();
    await expect(page.getByText('Candidate E Smooth Ord Exp')).toBeVisible();
    await expect(page.getByText('Production Reference Path')).toBeVisible();
    await expect(page.getByText('Session Comparison Diagnostics')).toBeVisible();

    // Trigger camera start -> should transition to PERMISSION_DENIED cleanly
    await page.getByRole('button', { name: /start camera/i }).click();
    await expect(page.getByText('PERMISSION_DENIED').first()).toBeVisible({ timeout: 10_000 });

    // Reset session -> increments to Session #2 and records SESSION_RESET
    await page.getByRole('button', { name: /reset \/ end session/i }).click();
    await expect(page.getByText(/Session #2/)).toBeVisible();
    await expect(page.getByText('SESSION_RESET')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
