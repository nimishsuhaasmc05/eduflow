import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (relPath) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '..', relPath), 'utf8');

test('AIVideoCreatorModal constrains height to viewport, keeps header fixed, and scrolls body without nested scrollbars', () => {
  const src = readSrc('src/components/teacher/AIVideoCreatorModal.tsx');

  // Portal to document.body so ancestor transforms never trap fixed positioning
  assert.match(src, /import \{ createPortal \} from 'react-dom';/);
  assert.match(src, /createPortal\(modalContent,\s*document\.body\)/);

  // Backdrop uses overflow-hidden (no nested scrollbar competing with modal body) and viewport margins
  assert.match(
    src,
    /fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black\/80 backdrop-blur-md overflow-hidden/
  );

  // Dialog panel uses dynamic viewport max-height with flex-col and overflow-hidden
  assert.match(
    src,
    /max-w-5xl w-full max-h-\[calc\(100dvh-1\.5rem\)\] sm:max-h-\[calc\(100dvh-2\.5rem\)\] flex flex-col shadow-2xl overflow-hidden/
  );

  // Header stays fixed (shrink-0) and wraps cleanly on smaller screens
  assert.match(src, /\{\/\* Header \*\/\}\s*<div className="shrink-0/);
  assert.match(src, /flex items-center flex-wrap gap-2/);

  // Body is independently vertically scrollable with min-h-0 and no horizontal overflow
  assert.match(
    src,
    /\{\/\* Content Body \*\/\}\s*<div className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto overflow-x-hidden overscroll-contain space-y-5">/
  );

  // All key form fields and submit action remain present
  assert.match(src, /Lesson Title & Topic \*/);
  assert.match(src, /Learning Objectives \(One per line\)/);
  assert.match(src, /Student Difficulty/);
  assert.match(src, /Target Video Duration/);
  assert.match(src, /Target Course Destination/);
  assert.match(src, /Generate Educational Video/);
});

test('AIVideoCreatorModal integrates useDialogA11y for body scroll lock, Escape dismissal, and Tab trapping', () => {
  const modalSrc = readSrc('src/components/teacher/AIVideoCreatorModal.tsx');
  const a11ySrc = readSrc('src/components/common/Modal.tsx');

  // AIVideoCreatorModal wires useDialogA11y with isOpen, onClose, and dialogRef
  assert.match(
    modalSrc,
    /useDialogA11y\(\{\s*isOpen,\s*onClose,\s*containerRef:\s*dialogRef,?\s*\}\)/
  );
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);

  // useDialogA11y locks document.body.style.overflow = 'hidden' and restores prevOverflow on cleanup
  assert.match(a11ySrc, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(a11ySrc, /document\.body\.style\.overflow = prevOverflow/);

  // useDialogA11y supports Escape-to-close and Tab focus wrapping
  assert.match(a11ySrc, /e\.key === 'Escape'[\s\S]*?onCloseRef\.current\(\)/);
  assert.match(a11ySrc, /e\.key === 'Tab'[\s\S]*?computeNextTrapFocusIndex/);
});

test('CourseEditorModal constrains height to viewport, pins header/tabs/footer, and scrolls body cleanly', () => {
  const src = readSrc('src/components/teacher/CourseEditorModal.tsx');

  assert.match(src, /import \{ createPortal \} from 'react-dom';/);
  assert.match(src, /createPortal\(modalContent,\s*document\.body\)/);
  assert.match(
    src,
    /fixed inset-0 z-50 bg-\[#07111F\]\/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden font-sans/
  );
  assert.match(
    src,
    /max-w-4xl max-h-\[calc\(100dvh-1\.5rem\)\] sm:max-h-\[calc\(100dvh-2rem\)\] flex flex-col shadow-2xl overflow-hidden/
  );
  assert.match(src, /\{\/\* Modal Header \*\/\}\s*<div className="shrink-0/);
  assert.match(src, /\{\/\* Tab Navigation \*\/\}\s*<div className="shrink-0/);
  assert.match(
    src,
    /\{\/\* Modal Body \*\/\}\s*<div className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden overscroll-contain flex-1 min-h-0 space-y-6">/
  );
  assert.match(src, /\{\/\* Modal Footer \*\/\}\s*<div className="shrink-0/);
});
