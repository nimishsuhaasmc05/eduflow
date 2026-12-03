import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Student Learning, Adaptive Quiz, AI Tutor, Reports & Certificates', () => {
  test.beforeEach(async ({ page }) => {
    await mockWebcam(page, 'unavailable');
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
  });

  test('accesses course, opens video learning player, runs adaptive quiz, and interacts with AI tutor', async ({ page }) => {
    await page.goto('/explore');
    await expect(page).toHaveURL(/\/explore/);
    await expect(page.getByText('Algorithms & Data Structures').first()).toBeVisible();

    await page.goto('/course/1');
    await expect(page).toHaveURL(/\/course\/1/);
    await expect(page.getByText('Algorithms & Data Structures').first()).toBeVisible();

    // Switch to Interactive Video Player tab
    await page.getByRole('button', { name: /interactive video player/i }).click();
    await expect(page.getByText('Binary Search Fundamentals').first()).toBeVisible();

    // Open Adaptive / Interactive Quiz modal and answer question (clicking option submits immediately)
    await page.getByRole('button', { name: /interactive quiz/i }).click();
    await expect(page.getByText(/What is the time complexity of Binary Search\?/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /O\(log n\)/i }).click();
    await expect(page.getByText(/Binary search halves the search space/i)).toBeVisible();

    // Close quiz modal
    await page.keyboard.press('Escape');

    // Interact with AI Tutor Sidebar
    const tutorInput = page.getByPlaceholder(/Ask about what's taught/i);
    await expect(tutorInput).toBeVisible();
    await tutorInput.fill('How does binary search work?');
    await tutorInput.press('Enter');
    await expect(page.getByText(/Binary search halves the sorted search space on each iteration\./i)).toBeVisible({ timeout: 10_000 });
  });

  test('opens Personalization Hub, Cognitive Reports, and Profile Certificates', async ({ page }) => {
    await page.goto('/personalization-hub');
    await expect(page).toHaveURL(/\/personalization-hub/);
    await expect(page.getByText(/Personalization Hub/i).first()).toBeVisible();

    await page.goto('/analytics');
    await expect(page).toHaveURL(/\/analytics/);
    await expect(page.getByText(/Student Learning Intelligence & Analytics/i)).toBeVisible();
    await expect(page.getByText(/Strong grasp of Binary Search fundamentals/i)).toBeVisible();

    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByText(/Algorithms & Data Structures/i).first()).toBeVisible();
  });
});
