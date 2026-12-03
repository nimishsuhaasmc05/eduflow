import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Adaptive Learning Loop: Check-In -> Support Workspace -> Outcome -> AI Tutor', () => {
  test('completes full adaptive check-in, loads transcript-grounded support, marks complete, and continues in AI Tutor', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await mockWebcam(page, 'unavailable');
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');

    const sessionId = 'chk-e2e-loop-1';
    let supportRequestedCount = 0;
    let outcomeRecordedPayload: { action_id: string; outcome: string } | null = null;
    let explainerAutoSentQuestion: string | null = null;

    // Override adaptive/interventions and explainer routes for the full loop
    await page.route('**/api/v1/adaptive/interventions/active**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          active: true,
          session_id: sessionId,
          status: 'OFFERED',
          prompt_title: 'Quick learning check-in',
          prompt_message: 'Would you like to answer three short questions about what you just learned?',
          question_count: 3,
        }),
      });
    });

    await page.route(`**/api/v1/adaptive/interventions/${sessionId}/respond`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: sessionId,
          status: 'ACCEPTED',
          questions: [
            {
              index: 0,
              question_type: 'concept_recall',
              allow_skip: true,
              question: 'What is the prerequisite for running Binary Search on a list?',
              options: ['The list must be sorted', 'The list must have even length', 'The list must contain strings'],
            },
            {
              index: 1,
              question_type: 'concept_application',
              allow_skip: true,
              question: 'How does Binary Search reduce the search space on each step?',
              options: ['By checking every element', 'By halving the search interval', 'By sorting the array again'],
            },
            {
              index: 2,
              question_type: 'confidence_check',
              allow_skip: true,
              question: 'How confident do you feel about Binary Search bounds?',
              options: ['I need a clearer example', 'Somewhat confident', 'Very confident'],
            },
          ],
        }),
      });
    });

    await page.route(`**/api/v1/adaptive/interventions/${sessionId}/complete`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: sessionId,
          status: 'COMPLETED',
          correct_count: 1,
          graded_count: 1,
          skipped_count: 1,
          total_questions: 3,
          score_percentage: 100,
          recommended_next_action: 'explain_differently',
          next_action_details: {
            action_id: 'explain_differently',
            label: 'Explain Differently',
            guidance: 'You skipped Q1 and asked for a clearer example — let us revisit the sorted-array requirement with a fresh analogy.',
            non_punitive: true,
            jump_back_timestamp_seconds: 42,
          },
          feedback: [
            {
              index: 0,
              question_type: 'concept_recall',
              is_graded: true,
              skipped: true,
              question: 'What is the prerequisite for running Binary Search on a list?',
              chosen_index: null,
              correct_option_index: 0,
              is_correct: null,
              explanation: 'Skipped — no penalty! Binary Search requires the input to be sorted.',
            },
            {
              index: 1,
              question_type: 'concept_application',
              is_graded: true,
              skipped: false,
              question: 'How does Binary Search reduce the search space on each step?',
              chosen_index: 1,
              correct_option_index: 1,
              is_correct: true,
              explanation: 'Correct! Comparing the midpoint eliminates half of the remaining elements.',
            },
            {
              index: 2,
              question_type: 'confidence_check',
              is_graded: false,
              skipped: false,
              question: 'How confident do you feel about Binary Search bounds?',
              chosen_index: 0,
              correct_option_index: null,
              is_correct: null,
              explanation: 'Thanks for sharing — we will walk through a concrete example.',
            },
          ],
          cooldown_seconds: 300,
          formal_assessment_impact: false,
          mastery_impact: false,
        }),
      });
    });

    await page.route(`**/api/v1/adaptive/interventions/${sessionId}/support`, async (route) => {
      supportRequestedCount += 1;
      const body = route.request().postDataJSON() || {};
      const actionId = body.action_id || 'explain_differently';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: sessionId,
          action_id: actionId,
          action_label: actionId === 'show_example' ? 'Show Example' : 'Explain Differently',
          jump_back_timestamp_seconds: 42,
          transcript_grounded: {
            has_grounded_content: true,
            grounding_mode: 'transcript_segment',
            segments_used: [
              {
                title: 'Sorted Precondition & Midpoint Check',
                start_seconds: 42,
                end_seconds: 95,
                source_evidence: 'Because the array is already sorted, comparing the middle element lets us discard half the array.',
              },
            ],
            key_points: ['Sorted order is what makes discarding half the array valid.'],
          },
          ai_elaboration: {
            used_ai: true,
            content: 'Think of looking up a word in a physical dictionary: you open near the middle and immediately rule out half the book.',
            steps: [
              'Ensure the list is sorted in ascending order.',
              'Inspect the middle element between low and high.',
              'Discard the half where the target cannot exist.',
            ],
            practice_question: {
              question: 'If the middle value is smaller than your target, which side do you keep?',
              options: ['The left half', 'The right half'],
              correct_index: 1,
              explanation: 'Since the list is sorted, larger values live in the right half.',
            },
            limitation_note: null,
          },
        }),
      });
    });

    await page.route(`**/api/v1/adaptive/interventions/${sessionId}/action-outcome`, async (route) => {
      outcomeRecordedPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: sessionId,
          action_id: outcomeRecordedPayload?.action_id || 'explain_differently',
          outcome: outcomeRecordedPayload?.outcome || 'completed',
          recorded: true,
          duplicate_prevented: false,
          formal_assessment_impact: false,
          mastery_impact: false,
        }),
      });
    });

    await page.route('**/api/v1/explainer/ask', async (route) => {
      const body = route.request().postDataJSON() || {};
      explainerAutoSentQuestion = body.question || null;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 999,
          course_id: 1,
          module_id: 1,
          timestamp_seconds: body.timestamp_seconds ?? 42,
          timestamp_label: '00:42',
          question: body.question,
          answer: 'In the dictionary analogy, sorted order guarantees every entry to the right is larger.',
          simplified_explanation: 'Sorted order lets you safely skip half the remaining pages.',
          analogies: ['Opening a dictionary in the middle'],
          suggested_followups: ['Walk through an example with 7 numbers'],
          relevant_section_title: 'Sorted Precondition & Midpoint Check',
          jump_back_label: '00:42',
          jump_back_timestamp_seconds: 42,
          grounded_transcript_segment: 'Because the array is already sorted, comparing the middle element lets us discard half the array.',
        }),
      });
    });

    await page.goto('/course/1');
    await expect(page).toHaveURL(/\/course\/1/);

    // Switch to Interactive Video Player tab
    await page.getByRole('button', { name: /interactive video player/i }).click();
    await expect(page.getByText('Quick learning check-in')).toBeVisible({ timeout: 10_000 });

    // Accept the check-in offer
    await page.getByRole('button', { name: /take check-in/i }).click();
    await expect(page.getByText('Question 1 of 3')).toBeVisible({ timeout: 10_000 });

    // Q1: Skip Question
    await page.getByRole('button', { name: /skip question/i }).click();
    await expect(page.getByText('Question 2 of 3')).toBeVisible();

    // Q2: Answer and advance
    await page.getByRole('button', { name: /By halving the search interval/i }).click();
    await page.getByRole('button', { name: /next question/i }).click();
    await expect(page.getByText('Question 3 of 3')).toBeVisible();

    // Q3: Answer and submit
    await page.getByRole('button', { name: /I need a clearer example/i }).click();
    await page.getByRole('button', { name: /submit check-in/i }).click();

    // Verify completion + Recommended Support Workspace loaded
    await expect(page.getByTestId('recommended-support-workspace')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Grounded in Lesson Transcript')).toBeVisible({ timeout: 10_000 });
    expect(supportRequestedCount).toBeGreaterThanOrEqual(1);
    await expect(page.getByText(/comparing the middle element lets us discard half the array/i)).toBeVisible();
    await expect(page.getByText('Learning Support Explanation')).toBeVisible();
    await expect(page.getByText(/looking up a word in a physical dictionary/i)).toBeVisible();

    // Mark support complete
    await page.getByRole('button', { name: /mark support complete/i }).click();
    await expect(page.getByRole('button', { name: /support completed/i })).toBeDisabled();
    expect(outcomeRecordedPayload).toEqual({ action_id: 'explain_differently', outcome: 'completed' });

    // Continue in AI Tutor (auto-sends contextual prompt via eduflow:open-explainer)
    await page.getByRole('button', { name: /continue in ai tutor/i }).click();
    await expect(page.getByText(/sorted order guarantees every entry to the right is larger/i)).toBeVisible({ timeout: 10_000 });
    expect(explainerAutoSentQuestion).toContain('Context from check-in support');

    expect(pageErrors).toEqual([]);
  });
});
