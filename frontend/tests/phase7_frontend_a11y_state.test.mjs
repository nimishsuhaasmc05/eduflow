import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const FRONTEND_DIR = process.cwd();
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');

async function loadPhase7Modules() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    FRONTEND_DIR,
    `.tmp_phase7_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );

  const entrySrc = `
    export { resolveMediaUrl, getBackendOrigin } from ${JSON.stringify(path.join(FRONTEND_SRC, 'utils/media.ts'))};
    export { StatePanel } from ${JSON.stringify(path.join(FRONTEND_SRC, 'components/common/StatePanel.tsx'))};
    export {
      Modal,
      computeNextTrapFocusIndex,
      getFocusableElements,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'components/common/Modal.tsx'))};
  `;

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['react', 'react-dom', 'lucide-react'],
    outfile: tmpOut,
  });

  const mod = await import(pathToFileURL(tmpOut).href);
  return { mod, tmpOut };
}

test('T-11: resolveMediaUrl handles absolute, data/blob, relative /uploads, empty, and malformed URLs', async (t) => {
  const { mod, tmpOut } = await loadPhase7Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  const { resolveMediaUrl, getBackendOrigin } = mod;

  assert.equal(getBackendOrigin('http://localhost:8000/api/v1'), 'http://localhost:8000');
  assert.equal(getBackendOrigin('https://api.eduflow.ai/api/v1/'), 'https://api.eduflow.ai');
  assert.equal(getBackendOrigin('/api/v1'), '');

  // Absolute URLs
  assert.equal(resolveMediaUrl('https://cdn.example.com/avatar.png'), 'https://cdn.example.com/avatar.png');
  assert.equal(resolveMediaUrl('http://localhost:9000/video.mp4'), 'http://localhost:9000/video.mp4');

  // Data and blob URLs
  assert.equal(resolveMediaUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(resolveMediaUrl('blob:https://eduflow.ai/1234-5678'), 'blob:https://eduflow.ai/1234-5678');

  // Relative /uploads/... and uploads/... paths with /api/v1 stripped
  assert.equal(
    resolveMediaUrl('/uploads/avatars/u1.png', 'http://localhost:8000/api/v1'),
    'http://localhost:8000/uploads/avatars/u1.png'
  );
  assert.equal(
    resolveMediaUrl('uploads/videos/lesson1.mp4', 'https://api.eduflow.ai/api/v1/'),
    'https://api.eduflow.ai/uploads/videos/lesson1.mp4'
  );
  assert.equal(resolveMediaUrl('/uploads/a.png', '/api/v1'), '/uploads/a.png');

  // Missing / empty values
  assert.equal(resolveMediaUrl(null), null);
  assert.equal(resolveMediaUrl(undefined), null);
  assert.equal(resolveMediaUrl(''), null);
  assert.equal(resolveMediaUrl('   '), null);
  assert.equal(resolveMediaUrl('null'), null);
  assert.equal(resolveMediaUrl('undefined'), null);

  // Malformed or unsafe URLs
  assert.equal(resolveMediaUrl('javascript:alert(1)'), null);
  assert.equal(resolveMediaUrl('vbscript:msgbox(1)'), null);
  assert.equal(resolveMediaUrl('http://'), null);
  assert.equal(resolveMediaUrl('ftp://example.com/file.mp4'), null);
  assert.equal(resolveMediaUrl('data:invalid'), null);
  assert.equal(resolveMediaUrl('/uploads/bad path with spaces.png'), null);

  // Verify api.ts re-exports resolveMediaUrl
  const apiSource = fs.readFileSync(path.join(FRONTEND_SRC, 'services/api.ts'), 'utf8');
  assert.match(apiSource, /export\s*\{[^}]*resolveMediaUrl[^}]*\}\s*from\s*['"]\.\.\/utils\/media['"]/);
});

test('T-11: StatePanel renders loading, empty, error, unavailable, and success variants cleanly', async (t) => {
  const { mod, tmpOut } = await loadPhase7Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  const { StatePanel } = mod;

  const loadingHtml = renderToStaticMarkup(
    React.createElement(StatePanel, {
      variant: 'loading',
      message: 'Fetching courses...',
    })
  );
  assert.match(loadingHtml, /role="status"/);
  assert.match(loadingHtml, /aria-live="polite"/);
  assert.match(loadingHtml, /Fetching courses\.\.\./);

  const errorHtml = renderToStaticMarkup(
    React.createElement(StatePanel, {
      variant: 'error',
      title: 'Load failed',
      message: 'Network timeout',
      actionLabel: 'Retry Now',
      onAction: () => {},
    })
  );
  assert.match(errorHtml, /role="alert"/);
  assert.match(errorHtml, /Load failed/);
  assert.match(errorHtml, /Network timeout/);
  assert.match(errorHtml, /Retry Now/);

  const unavailableHtml = renderToStaticMarkup(
    React.createElement(StatePanel, {
      variant: 'unavailable',
      title: 'AI Service Unavailable',
      message: 'Using fallback deck',
      actionLabel: 'Reconnect',
      onAction: () => {},
    })
  );
  assert.match(unavailableHtml, /role="status"/);
  assert.match(unavailableHtml, /AI Service Unavailable/);
  assert.match(unavailableHtml, /Using fallback deck/);
  assert.match(unavailableHtml, /Reconnect/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(StatePanel, {
      variant: 'empty',
      title: 'No items',
      message: 'Nothing recorded yet',
    })
  );
  assert.match(emptyHtml, /No items/);
  assert.match(emptyHtml, /Nothing recorded yet/);

  const successHtml = renderToStaticMarkup(
    React.createElement(StatePanel, {
      variant: 'success',
      title: 'Saved',
      message: 'Settings updated',
    })
  );
  assert.match(successHtml, /role="status"/);
  assert.match(successHtml, /Saved/);
  assert.match(successHtml, /Settings updated/);
});

test('T-12: Modal renders accessible dialog attributes and computes Tab focus-trap wrapping', async (t) => {
  const { mod, tmpOut } = await loadPhase7Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  const { Modal, computeNextTrapFocusIndex } = mod;

  // Focus-trap index wrapping logic
  assert.equal(computeNextTrapFocusIndex(0, 0, false), null);
  assert.equal(computeNextTrapFocusIndex(1, 0, false), 0);
  assert.equal(computeNextTrapFocusIndex(3, 2, false), 0, 'Tab on last element wraps to first');
  assert.equal(computeNextTrapFocusIndex(3, 0, true), 2, 'Shift+Tab on first element wraps to last');
  assert.equal(computeNextTrapFocusIndex(3, 1, false), null, 'Tab on middle element proceeds normally');
  assert.equal(computeNextTrapFocusIndex(3, 1, true), null, 'Shift+Tab on middle element proceeds normally');

  // Closed modal renders nothing
  const closedHtml = renderToStaticMarkup(
    React.createElement(
      Modal,
      { isOpen: false, onClose: () => {}, titleId: 'closed-title', title: 'Hidden' },
      React.createElement('p', null, 'Body')
    )
  );
  assert.equal(closedHtml, '');

  // Open modal renders role="dialog", aria-modal="true", aria-labelledby, and close aria-label
  const openHtml = renderToStaticMarkup(
    React.createElement(
      Modal,
      {
        isOpen: true,
        onClose: () => {},
        titleId: 'test-modal-title',
        title: 'Reset Your Password',
        closeLabel: 'Close reset dialog',
      },
      React.createElement('p', null, 'Enter your email')
    )
  );
  assert.match(openHtml, /role="dialog"/);
  assert.match(openHtml, /aria-modal="true"/);
  assert.match(openHtml, /aria-labelledby="test-modal-title"/);
  assert.match(openHtml, /id="test-modal-title"/);
  assert.match(openHtml, /aria-label="Close reset dialog"/);

  // Verify key modals & layout controls enforce ARIA attributes
  const certSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/CertificateModal.tsx'), 'utf8');
  assert.match(certSrc, /role="dialog"/);
  assert.match(certSrc, /aria-modal="true"/);
  assert.match(certSrc, /useDialogA11y/);

  const courseEditorSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/teacher/CourseEditorModal.tsx'), 'utf8');
  assert.match(courseEditorSrc, /role="dialog"/);
  assert.match(courseEditorSrc, /aria-modal="true"/);
  assert.match(courseEditorSrc, /useDialogA11y/);

  const quizSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/AdaptiveQuizModal.tsx'), 'utf8');
  assert.match(quizSrc, /role="dialog"/);
  assert.match(quizSrc, /aria-modal="true"/);
  assert.match(quizSrc, /useDialogA11y/);

  const navbarSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/common/Navbar.tsx'), 'utf8');
  assert.match(navbarSrc, /aria-label="Sign out"/);
  assert.match(navbarSrc, /resolveMediaUrl/);

  const loginSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/Login.tsx'), 'utf8');
  assert.match(loginSrc, /Forgot password\?/);
  assert.match(loginSrc, /authApi\.forgotPassword/);
  assert.match(loginSrc, /authApi\.resetPassword/);
});
