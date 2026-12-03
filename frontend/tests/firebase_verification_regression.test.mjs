import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isAuthRefreshExcludedUrl } from '../src/services/authRefresh.ts';

const readSrc = (relPath) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '..', relPath), 'utf8');

test('authRefresh excludes verify-firebase and verify-email from 401 refresh interception', () => {
  assert.equal(isAuthRefreshExcludedUrl('/api/v1/auth/verify-firebase'), true);
  assert.equal(isAuthRefreshExcludedUrl('/api/v1/auth/verify-email'), true);
  assert.equal(isAuthRefreshExcludedUrl('/api/v1/courses'), false);
});

test('firebaseAuth.ts handles auth/email-already-in-use, auth/too-many-requests, and never retries throttles', () => {
  const src = readSrc('src/services/firebaseAuth.ts');
  assert.match(src, /case 'auth\/email-already-in-use':/);
  assert.match(src, /case 'auth\/too-many-requests':/);
  assert.match(src, /FIREBASE_THROTTLE_COOLDOWN_SECONDS\s*=\s*180/);
  assert.match(src, /DEFAULT_RESEND_COOLDOWN_SECONDS\s*=\s*60/);
  assert.match(src, /if\s*\(isFirebaseThrottleError\(err\)\)/);
  assert.match(src, /throw err;/);
});

test('Register.tsx guards duplicate submissions, duplicate resends, backend failure rollback, and email failure state', () => {
  const src = readSrc('src/pages/Register.tsx');
  // Duplicate submission guard
  assert.match(src, /if\s*\(loading\s*\|\|\s*isSubmittingRef\.current\)\s*return;/);
  // Duplicate resend click guard + cooldown
  assert.match(src, /if\s*\(!registeredEmail\s*\|\|\s*resendCooldown\s*>\s*0\s*\|\|\s*resending\s*\|\|\s*isResendingRef\.current\)\s*return;/);
  // Step 1 aborts before backend registration on any Firebase error
  assert.match(src, /fbUser\s*=\s*await\s*registerWithFirebase\(trimmedEmail,\s*password\);[\s\S]*?catch\s*\(fbErr:[\s\S]*?return;/);
  // Step 2 rolls back orphaned Firebase user if backend registration fails
  assert.match(src, /await\s*authApi\.register\(payload\);[\s\S]*?fbUser\.delete\(\)/);
  // Step 3 sets explicit failure state (never claims sent) and starts throttle cooldown on auth/too-many-requests
  assert.match(src, /setEmailDeliverySuccess\(false\);\s*[\s\S]*?setEmailDeliveryError\(friendlySendMsg\)/);
  assert.match(src, /if\s*\(isFirebaseThrottleError\(sendErr\)\)\s*\{\s*startCooldownTimer\(FIREBASE_THROTTLE_COOLDOWN_SECONDS\);/);
});

test('Login.tsx and VerifyEmail.tsx support cross-browser recovery without creating another account', () => {
  const loginSrc = readSrc('src/pages/Login.tsx');
  const verifySrc = readSrc('src/pages/VerifyEmail.tsx');
  const authCtxSrc = readSrc('src/context/AuthContext.tsx');

  // Login.tsx recovers already-verified Firebase account on 403 without re-registering
  assert.match(loginSrc, /await\s*loginWithFirebase\(input,\s*password\)/);
  assert.match(loginSrc, /fbUser\.getIdToken\(true\)/);
  assert.match(loginSrc, /authApi\.verifyFirebaseEmail\(fbUser\.email\s*\|\|\s*input,\s*idToken\)/);
  assert.match(loginSrc, /FIREBASE_THROTTLE_COOLDOWN_SECONDS/);

  // VerifyEmail.tsx requires backend sync or cross-browser password sync before showing verified state
  assert.match(verifySrc, /firebaseAuth\.currentUser\.getIdToken\(true\)/);
  assert.match(verifySrc, /setNeedsLoginSync\(true\)/);
  assert.match(verifySrc, /handleCrossBrowserSync/);
  assert.match(authCtxSrc, /getIdToken\(true\)/);
});
