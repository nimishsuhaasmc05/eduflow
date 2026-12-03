import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Live-Class Workflow & Webcam Edge Cases', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
  });

  test('completes live-class listing, lobby validation, and classroom entry', async ({ page }) => {
    await mockWebcam(page, 'available');

    await page.goto('/live');
    await expect(page).toHaveURL(/\/live/);
    await expect(page.getByText('Live Algorithms Office Hours').first()).toBeVisible();

    await page.goto('/live/e2e-room-1');
    await expect(page).toHaveURL(/\/live\/e2e-room-1/);
    await expect(page.getByText('Live Algorithms Office Hours').first()).toBeVisible();

    await page.getByRole('button', { name: /join.*class|enter.*classroom|join live/i }).first().click();
    await page.waitForURL(/\/live\/e2e-room-1\/room/);
  });

  test('handles webcam permission denied gracefully in live class lobby', async ({ page }) => {
    await mockWebcam(page, 'denied');
    await page.goto('/live/e2e-room-1');

    await expect(
      page.getByText(/Camera permission denied\. Allow camera access in your browser or join with camera off\./i)
    ).toBeVisible();
    await expect(page.getByText(/Camera is OFF/i)).toBeVisible();
  });

  test('handles unavailable camera device gracefully in live class lobby', async ({ page }) => {
    await mockWebcam(page, 'unavailable');
    await page.goto('/live/e2e-room-1');

    await expect(
      page.getByText(/No camera device detected\. You can still join the classroom without video\./i)
    ).toBeVisible();
    await expect(page.getByText(/Camera is OFF/i)).toBeVisible();
  });

  test('handles camera disabled toggle in live class lobby and persists preference on join', async ({ page }) => {
    await mockWebcam(page, 'available');
    await page.goto('/live/e2e-room-1');

    const toggleCamBtn = page.getByRole('button', { name: /turn camera off/i });
    await expect(toggleCamBtn).toBeVisible();
    await toggleCamBtn.click();

    await expect(page.getByText(/Camera is OFF/i)).toBeVisible();

    await page.getByRole('button', { name: /join.*class|enter.*classroom|join live/i }).first().click();
    await page.waitForURL(/\/live\/e2e-room-1\/room/);

    const camPref = await page.evaluate(() => sessionStorage.getItem('live_cam_e2e-room-1'));
    expect(camPref).toBe('false');
  });
});
