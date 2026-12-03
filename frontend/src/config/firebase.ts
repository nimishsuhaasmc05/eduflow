import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

/**
 * Public browser configuration read strictly from Vite environment variables.
 * Never invent or use placeholder dummy keys.
 */
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || "eduflow-d3196";
const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`;
const storageBucket = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`;
const apiKey = import.meta.env.VITE_FIREBASE_API_KEY || "";
const appId = import.meta.env.VITE_FIREBASE_APP_ID || "";
const messagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "";
const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "";

const firebaseConfig = {
  apiKey,
  authDomain,
  projectId,
  storageBucket,
  messagingSenderId,
  appId,
  ...(measurementId ? { measurementId } : {})
};

// Check for missing mandatory Firebase configuration
export const getMissingFirebaseFields = (): string[] => {
  const missing: string[] = [];
  if (!apiKey || apiKey.includes('Placeholder') || apiKey.trim() === '') {
    missing.push('VITE_FIREBASE_API_KEY');
  }
  if (!appId || appId.includes('Placeholder') || appId.trim() === '') {
    missing.push('VITE_FIREBASE_APP_ID');
  }
  if (!projectId || projectId.trim() === '') {
    missing.push('VITE_FIREBASE_PROJECT_ID');
  }
  return missing;
};

export const isFirebaseConfigured = (): boolean => {
  return getMissingFirebaseFields().length === 0;
};

export const assertFirebaseConfigured = (): void => {
  const missing = getMissingFirebaseFields();
  if (missing.length > 0) {
    throw new Error(
      `Firebase configuration is missing in frontend/.env:\n` +
      missing.map(f => `  - ${f}`).join('\n') +
      `\nPlease populate your Firebase Web App credentials from Firebase Console (Project: ${projectId}).`
    );
  }
};

// Initialize Firebase App exactly once for browser client auth
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const firebaseAuth = getAuth(app);

// Initialize Firebase Analytics only in non-loopback production environments when online
let analytics: any = null;
if (
  typeof window !== 'undefined' &&
  Boolean(measurementId) &&
  import.meta.env.PROD &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1' &&
  navigator.onLine !== false
) {
  import('firebase/analytics').then(({ getAnalytics, isSupported }) => {
    isSupported().then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    }).catch(() => {
      // Analytics unsupported in current environment
    });
  }).catch(() => {
    // Analytics module loading omitted
  });
}

export { app, analytics, firebaseConfig };
