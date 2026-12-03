import { Page, Route } from '@playwright/test';

export type TestRole = 'student' | 'teacher' | 'admin';
export type WebcamMockMode = 'available' | 'denied' | 'unavailable';

export interface MockUser {
  id: number;
  email: string;
  username: string;
  full_name: string;
  role: TestRole;
  is_active: boolean;
  is_verified: boolean;
}

export const TEST_USERS: Record<TestRole, MockUser> = {
  student: {
    id: 101,
    email: 'e2e.student@eduflow.test',
    username: 'e2e_student',
    full_name: 'E2E Student',
    role: 'student',
    is_active: true,
    is_verified: true,
  },
  teacher: {
    id: 201,
    email: 'e2e.teacher@eduflow.test',
    username: 'e2e_teacher',
    full_name: 'E2E Teacher',
    role: 'teacher',
    is_active: true,
    is_verified: true,
  },
  admin: {
    id: 301,
    email: 'e2e.admin@eduflow.test',
    username: 'e2e_admin',
    full_name: 'E2E Admin',
    role: 'admin',
    is_active: true,
    is_verified: true,
  },
};

export async function seedAuthenticatedSession(page: Page, role: TestRole, token = 'e2e-jwt-token') {
  const user = TEST_USERS[role];
  await page.addInitScript(
    ({ u, t }) => {
      localStorage.setItem('token', t);
      localStorage.setItem('eduflow_token', t);
      localStorage.setItem('eduflow_access_token', t);
      localStorage.setItem('user', JSON.stringify(u));
    },
    { u: user, t: token }
  );
}

export async function mockWebcam(page: Page, mode: WebcamMockMode) {
  await page.addInitScript((m: WebcamMockMode) => {
    const fakeMediaDevices = {
      enumerateDevices: async () =>
        m === 'unavailable'
          ? []
          : [{ deviceId: 'e2e-cam-1', kind: 'videoinput', label: 'E2E Virtual Camera', groupId: 'g1' }],
      getUserMedia: async () => {
        if (m === 'denied') {
          throw new DOMException('Permission denied', 'NotAllowedError');
        }
        if (m === 'unavailable') {
          throw new DOMException('Requested device not found', 'NotFoundError');
        }
        const track = {
          kind: 'video',
          id: 'e2e-track-1',
          label: 'E2E Virtual Camera',
          enabled: true,
          readyState: 'live',
          stop: () => {
            track.readyState = 'ended';
          },
          getSettings: () => ({ width: 640, height: 480, frameRate: 30 }),
        };
        return {
          id: 'e2e-stream-1',
          active: true,
          getTracks: () => [track],
          getVideoTracks: () => [track],
          getAudioTracks: () => [],
        } as unknown as MediaStream;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: fakeMediaDevices,
    });
  }, mode);
}

export async function installMockApi(page: Page, role: TestRole = 'student') {
  const user = TEST_USERS[role];
  let enrolledIds = [1];
  let completedModuleIds: number[] = [];
  let courses = [
    {
      id: 1,
      title: 'Algorithms & Data Structures',
      description: 'Core computer science foundations.',
      category: 'Computer Science',
      difficulty: 'Intermediate',
      teacher_id: 201,
      is_published: true,
      is_enrolled: true,
      progress_percentage: 50,
      modules: [
        {
          id: 11,
          course_id: 1,
          title: 'Binary Search Fundamentals',
          description: 'Divide and conquer search on sorted arrays.',
          order: 1,
          duration_minutes: 15,
          video_url: 'https://example.com/binary-search.mp4',
          is_completed: false,
        },
      ],
    },
    {
      id: 2,
      title: 'Applied Machine Learning',
      description: 'Supervised and unsupervised learning.',
      category: 'AI & ML',
      difficulty: 'Beginner',
      teacher_id: 201,
      is_published: true,
      is_enrolled: false,
      progress_percentage: 0,
      modules: [],
    },
  ];

  await page.route('**/api/v1/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    const json = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });

    // Auth endpoints
    if (path.endsWith('/auth/login') && method === 'POST') {
      return json({ access_token: 'e2e-jwt-token', refresh_token: 'e2e-refresh-token', token_type: 'bearer', user });
    }
    if (path.endsWith('/auth/register') && method === 'POST') {
      return json({ message: 'Verification email sent', user: { ...user, is_verified: false } }, 201);
    }
    if (path.endsWith('/auth/me')) {
      return json(user);
    }
    if (path.endsWith('/users/me/activities')) {
      return json([]);
    }
    if (path.endsWith('/users/leaderboard')) {
      return json([user]);
    }
    if (path.endsWith('/users')) {
      return json([TEST_USERS.student, TEST_USERS.teacher, TEST_USERS.admin]);
    }

    // Courses & Certificates
    if (path.endsWith('/courses/certificates/my')) {
      return json([
        {
          id: 'cert-1',
          course_id: 1,
          course_title: 'Algorithms & Data Structures',
          student_name: user.full_name,
          issued_at: '2026-11-28T00:00:00Z',
        },
      ]);
    }
    if (path.endsWith('/courses/enrollments/my')) {
      return json(enrolledIds.map((id) => ({ course_id: id, progress_percentage: 50 })));
    }
    if (path.endsWith('/courses') && method === 'GET') {
      return json(courses);
    }
    if (path.endsWith('/courses') && method === 'POST') {
      const body = req.postDataJSON() || {};
      const created = {
        id: courses.length + 1,
        title: body.title || 'New E2E Course',
        description: body.description || 'Created during E2E test',
        category: body.category || 'General',
        difficulty: body.difficulty || 'Beginner',
        teacher_id: user.id,
        is_published: body.is_published ?? true,
        modules: [],
      };
      courses = [...courses, created];
      return json(created, 201);
    }
    if (path.match(/\/courses\/\d+\/enroll$/) && method === 'POST') {
      const id = Number(path.split('/').slice(-2, -1)[0]);
      if (!enrolledIds.includes(id)) enrolledIds.push(id);
      return json({ course_id: id, enrolled: true, progress_percentage: 0 });
    }
    if (path.match(/\/courses\/\d+\/claim-certificate$/) && method === 'POST') {
      const id = Number(path.split('/').slice(-2, -1)[0]);
      const found = courses.find((c) => c.id === id) || courses[0];
      return json({
        certificate_id: 'cert-1',
        course_id: found.id,
        course_title: found.title,
        student_name: user.full_name,
        issued_at: '2026-11-28T00:00:00Z',
      });
    }
    if (path.match(/\/courses\/\d+\/final-assessment\/proctoring\/report$/)) {
      return json({ detail: 'No proctoring report yet' }, 404);
    }
    if (path.match(/\/courses\/\d+\/final-assessment$/)) {
      return json({
        id: 1,
        course_id: 1,
        title: 'Algorithms Final Assessment',
        passing_score_percentage: 70,
        max_retakes: 3,
        attempts_used: 0,
        questions: [
          {
            id: 1,
            question: 'What is the time complexity of Binary Search?',
            options: ['O(log n)', 'O(n)', 'O(n^2)', 'O(1)'],
          },
        ],
      });
    }
    if (path.match(/\/courses\/\d+$/) && method === 'GET') {
      const id = Number(path.split('/').pop());
      const found = courses.find((c) => c.id === id) || courses[0];
      return json({
        ...found,
        is_enrolled: enrolledIds.includes(found.id),
        modules: found.modules.map((m) => ({
          ...m,
          is_completed: completedModuleIds.includes(m.id),
        })),
      });
    }
    if (path.includes('/progress') && method === 'POST') {
      const body = req.postDataJSON() || {};
      if (body.module_id && !completedModuleIds.includes(body.module_id)) {
        completedModuleIds.push(body.module_id);
      }
      return json({ status: 'saved', completed_modules: completedModuleIds, progress_percentage: 100 });
    }

    // Video knowledge & AI Tutor / Explainer
    if (path.match(/\/videos\/module\/\d+\/knowledge$/)) {
      return json({ topic: 'Binary Search Fundamentals', status: 'READY' });
    }
    if (path.match(/\/explainer\/history\/\d+$/)) {
      return json([]);
    }
    if (path.endsWith('/explainer/ask') || path.includes('/ai-tutor/') || path.includes('/ai/tutor')) {
      return json({
        id: 'exp-1',
        question: 'How does binary search work?',
        answer: 'Binary search halves the sorted search space on each iteration.',
        simplified_explanation: 'Cut the sorted array in half each step until the target is found.',
        analogies: ['Like finding a word in a dictionary by opening to the middle.'],
        relevant_section_title: 'Binary Search Fundamentals',
        timestamp_seconds: 0,
        grounding_type: 'VIDEO_GROUNDED',
      });
    }

    // Quizzes
    if (path.endsWith('/quizzes/generate')) {
      return json({
        quiz_id: 10,
        questions: [
          {
            id: 'q-e2e-1',
            question: 'What is the time complexity of Binary Search?',
            options: ['O(log n)', 'O(n^2)', 'O(2^n)', 'O(n!)'],
            correct_answer: 0,
            explanation: 'Binary search halves the search space on each step, giving O(log n).',
          },
        ],
      });
    }
    if (path.endsWith('/quizzes/submit')) {
      return json({ score_percentage: 100, passed: true, xp_awarded: 25 });
    }
    if (path.includes('/assessments') || path.includes('/quiz')) {
      return json({ score_percentage: 90, passed: true, certificate_eligible: true });
    }

    // Adaptive & Analytics
    if (path.includes('/adaptive/interventions/active')) {
      return json({ active: false });
    }
    if (path.includes('/adaptive/personalization-hub')) {
      return json({
        selected_course_id: 1,
        courses: [{ id: 1, title: 'Algorithms & Data Structures' }],
        recommendations: [
          {
            id: 'rec-1',
            type: 'revision',
            title: 'Review Binary Search Edge Cases',
            concept: 'Binary Search',
            course_id: 1,
            module_id: 11,
            priority: 'high',
            reason: 'Reinforce boundary conditions.',
            suggested_action: 'Practice 3 edge-case questions',
            action_label: 'Start Practice',
          },
        ],
        learning_path: [
          { module_id: 11, title: 'Binary Search Fundamentals', status: 'in_progress', order: 1 },
        ],
        revision_plan: [],
        mastery_score: 0.85,
      });
    }
    if (path.includes('/adaptive/student-analytics')) {
      return json({
        narrative_summary: 'Strong grasp of Binary Search fundamentals with consistent focus.',
        observed_learning_preferences: ['Visual Examples', 'Step-by-Step Walkthroughs'],
        overall_course_progress: 85,
        total_courses_enrolled: 2,
        average_quiz_score: 90,
        mastered_concepts_count: 3,
        concept_mastery_breakdown: {
          all_concepts: [
            { concept: 'Binary Search', score_percentage: 92, attempts: 3, status: 'mastered' },
          ],
        },
        quiz_performance_trends: [{ score_percentage: 90 }],
        revision_recommendations: [],
      });
    }
    if (path.includes('/adaptive/profile/me')) {
      return json({
        composite_mastery_index: 0.85,
        cognitive_load_state: 'OPTIMAL_FLOW',
        adaptive_recommendation: 'Consistent engagement detected. Keep up the steady pace!',
        radar_metrics: {
          attention_focus: 88,
          assessment_mastery: 90,
          inquiry_curiosity: 82,
          learning_consistency: 85,
          conceptual_retention: 86,
        },
        mastered_topics: ['Binary Search', 'Algorithm Fundamentals'],
        review_topics: ['Graph Cycles'],
      });
    }
    if (path.includes('/adaptive/report/generate')) {
      return json({
        id: 'rep-1',
        summary: 'Student demonstrates 85% composite mastery across Algorithms & Data Structures.',
        generated_at: '2026-11-28T00:00:00Z',
      });
    }
    if (path.match(/\/teacher\/courses\/\d+\/students$/)) {
      return json([]);
    }
    if (path.includes('/adaptive/class-intelligence/')) {
      return json({
        total_enrolled: 24,
        avg_completion_rate: 86,
        avg_cohort_quiz_score: 88,
        class_confusion_hotspots: [],
        teaching_recommendations: [],
        student_summaries: [],
      });
    }
    if (path.includes('/teacher/courses/')) {
      return json({
        course_id: 1,
        avg_attention: 88,
        avg_engagement: 86,
        students: [],
        hotspots: [],
      });
    }
    if (path.includes('/adaptive') || path.includes('/personalization')) {
      return json({ recommendations: [], mastery_score: 0.85, due_revisions: [] });
    }
    if (path.includes('/analytics') || path.includes('/reports')) {
      return json({
        summary: { attention_avg: 0.86, completion_rate: 0.9, active_students: 24 },
        trends: [],
      });
    }

    // Live Classes
    if (path.endsWith('/live-classes/capabilities')) {
      return json({
        default_mode: 'webrtc',
        webrtc: { available: true, label: 'Native WebRTC' },
        zoom: { configured: false, available: false, mode: 'disabled', reason: 'Not configured' },
      });
    }
    if (path.endsWith('/live-classes/validate-join') && method === 'POST') {
      return json({
        valid: true,
        class_id: 1,
        title: 'Live Algorithms Office Hours',
        teacher_name: 'E2E Teacher',
        course_title: 'Algorithms & Data Structures',
        class_code: 'ALG101',
        join_token: 'e2e-room-1',
        status: 'live',
        mode: 'webrtc',
      });
    }
    if (path.match(/\/live-classes\/\d+\/join$/) && method === 'POST') {
      return json({ joined: true, status: 'live', class_id: 1, join_token: 'e2e-room-1' });
    }
    if (path.match(/\/live-classes\/\d+\/analytics$/)) {
      return json({
        total_participants: 1,
        camera_active_count: 0,
        avg_engagement: 0.85,
        avg_focus: 0.88,
        avg_confusion: 0.1,
        avg_distraction: 0.05,
        avg_cognitive_load: 0.4,
        engagement_timeline: [],
        student_cards: [],
        confusion_hotspot_detected: false,
      });
    }
    if (path.includes('/live-classes')) {
      if (method === 'POST') {
        return json({ join_token: 'e2e-room-1', status: 'live', mode: 'webrtc' });
      }
      return json([
        {
          id: 1,
          title: 'Live Algorithms Office Hours',
          teacher_name: 'E2E Teacher',
          course_title: 'Algorithms & Data Structures',
          class_code: 'ALG101',
          join_token: 'e2e-room-1',
          join_url: '/live/e2e-room-1',
          scheduled_at: '2026-11-28T15:00:00Z',
          status: 'live',
          mode: 'webrtc',
          active_participants_count: 5,
        },
      ]);
    }

    // AI Videos
    if (path.endsWith('/ai-video/my-videos')) {
      return json([]);
    }

    // Admin
    if (path.includes('/admin/dashboard')) {
      return json({ metrics: { total_users: 10, total_courses: 2, active_sessions: 3 } });
    }
    if (path.includes('/admin/')) {
      return json({ items: [], total: 0, status: 'ok', cpu_percent: 22, memory_percent: 45 });
    }

    return json({ ok: true });
  });
}
