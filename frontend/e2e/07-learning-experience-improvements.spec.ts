import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Learning Experience Improvements (Modal Centering, Check-In, Telemetry & Library)', () => {
  test.beforeEach(async ({ page }) => {
    await mockWebcam(page, 'unavailable');
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
  });

  test('Quick Mindful Check-in modal is portaled to document.body and viewport-centered even after page scroll', async ({ page }) => {
    await page.goto('/course/1');
    await page.getByRole('button', { name: /interactive video player/i }).click();
    await expect(page.getByText('Binary Search Fundamentals').first()).toBeVisible();

    // Scroll down so <main class="ef-enter"> is scrolled
    await page.evaluate(() => window.scrollTo(0, 450));
    await page.waitForTimeout(150);

    // Open Quick Mindful Check-in
    await page.getByRole('button', { name: /Check-In/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Quick Mindful Check-in/i)).toBeVisible();

    // Verify modal is portaled directly under document.body (outside <main class="ef-enter">)
    const isDirectChildOfBody = await dialog.evaluate((el) => {
      const overlay = el.parentElement;
      return Boolean(overlay && overlay.parentElement === document.body);
    });
    expect(isDirectChildOfBody).toBe(true);

    // Verify dialog is centered within the browser viewport
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box).not.toBeNull();
    if (box) {
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      expect(Math.abs(centerX - viewport.width / 2)).toBeLessThan(24);
      expect(Math.abs(centerY - viewport.height / 2)).toBeLessThan(40);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 2);
    }

    // Escape closes and restores focus cleanly
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('3-question Optional Adaptive Check-In is viewport-centered and works on AI-video / MP4 lessons', async ({ page }) => {
    // Override /adaptive/interventions/active to return an ACCEPTED 3-question check-in
    await page.route('**/api/v1/adaptive/interventions/active*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          active: true,
          session_id: 'CHK-E2E-123',
          status: 'ACCEPTED',
          question_count: 3,
          questions: [
            { index: 0, question: 'Q1: What is O(log n)?', options: ['Halving search space', 'Linear scan', 'Quadratic loop', 'Constant'] },
            { index: 1, question: 'Q2: Precondition for binary search?', options: ['Sorted input', 'Random input', 'Linked list', 'Stack'] },
            { index: 2, question: 'Q3: Midpoint formula?', options: ['low + (high - low) // 2', 'low * high', 'high - low', '0'] },
          ],
        }),
      });
    });

    await page.route('**/api/v1/adaptive/interventions/CHK-E2E-123/complete', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: 'CHK-E2E-123',
          status: 'COMPLETED',
          correct_count: 3,
          graded_count: 3,
          total_questions: 3,
          score_percentage: 100,
          cooldown_seconds: 300,
          feedback: [
            { index: 0, question: 'Q1', selected_option_index: 0, correct_option_index: 0, is_correct: true, explanation: 'Correct!' },
            { index: 1, question: 'Q2', selected_option_index: 0, correct_option_index: 0, is_correct: true, explanation: 'Correct!' },
            { index: 2, question: 'Q3', selected_option_index: 0, correct_option_index: 0, is_correct: true, explanation: 'Correct!' },
          ],
        }),
      });
    });

    await page.goto('/course/1');
    await page.getByRole('button', { name: /interactive video player/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Optional Adaptive Check-In/i)).toBeVisible();
    await expect(page.getByText(/Question 1 of 3/i)).toBeVisible();

    const box = await dialog.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box).not.toBeNull();
    if (box) {
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      expect(Math.abs(centerX - viewport.width / 2)).toBeLessThan(24);
      expect(Math.abs(centerY - viewport.height / 2)).toBeLessThan(40);
    }

    // Answer all 3 questions and submit
    await page.getByRole('button', { name: 'Halving search space' }).click();
    await page.getByRole('button', { name: 'Next Question' }).click();
    await page.getByRole('button', { name: 'Sorted input' }).click();
    await page.getByRole('button', { name: 'Next Question' }).click();
    await page.getByRole('button', { name: 'low + (high - low) // 2' }).click();
    await page.getByRole('button', { name: 'Submit Check-In' }).click();

    await expect(page.getByText(/Check-In Complete/i)).toBeVisible();
    await expect(page.getByText(/Understanding check: 3 of 3 answered \(100%\)/i)).toBeVisible();
    await page.getByRole('button', { name: 'Resume Video' }).click();
    await expect(dialog).toBeHidden();
  });

  test('Digital Library displays consolidated resources and opens reader modal cleanly', async ({ page }) => {
    await page.goto('/library');
    await expect(page).toHaveURL(/\/library/);
    await expect(page.getByText('Facial Landmark Detection & Mesh Geometry').first()).toBeVisible();
    await expect(page.getByText('Affective Computing & Closed-Loop Feedback').first()).toBeVisible();

    // Open reader modal for Affective Computing paper and navigate to Page 1 & Page 12
    await page.getByText('Affective Computing & Closed-Loop Feedback').first().click();
    const readerDialog = page.getByRole('dialog');
    await expect(readerDialog).toBeVisible({ timeout: 10_000 });
    await expect(readerDialog.getByText(/CLOSED-LOOP PEDAGOGICAL SYSTEMS/i)).toBeVisible({ timeout: 10_000 });
    await readerDialog.getByRole('button', { name: /PAGE 012/i }).click();
    await expect(readerDialog.getByText(/60 seconds/i)).toBeVisible({ timeout: 10_000 });
  });
});
