import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  sendEmailVerification, 
  signOut,
  applyActionCode,
  User as FirebaseUser,
  ActionCodeSettings
} from 'firebase/auth';
import { firebaseAuth, assertFirebaseConfigured } from '../config/firebase';

/**
 * Builds valid ActionCodeSettings for Firebase email verification.
 * The redirect URL points to the EduFlow email verification page.
 */
export const getActionCodeSettings = (email?: string): ActionCodeSettings => {
  const origin = window.location.origin;
  const url = email 
    ? `${origin}/verify-email?email=${encodeURIComponent(email)}`
    : `${origin}/verify-email`;
  return {
    url,
    handleCodeInApp: true
  };
};

/**
 * Waits for Firebase Auth to finish restoring session from persistent storage.
 */
export const waitForFirebaseAuth = async (): Promise<void> => {
  if (typeof firebaseAuth.authStateReady === 'function') {
    try {
      await firebaseAuth.authStateReady();
    } catch {
      // Ignore if already ready
    }
  }
};

/**
 * Creates a new Firebase Authentication user.
 * Note: Does not swallow errors. Returns the created Firebase User.
 */
export const registerWithFirebase = async (email: string, password: string): Promise<FirebaseUser> => {
  assertFirebaseConfigured();
  const userCredential = await createUserWithEmailAndPassword(firebaseAuth, email, password);
  return userCredential.user;
};

export const DEFAULT_RESEND_COOLDOWN_SECONDS = 60;
export const FIREBASE_THROTTLE_COOLDOWN_SECONDS = 180;

export const isFirebaseThrottleError = (err: any): boolean => {
  return err?.code === 'auth/too-many-requests' || err?.code === 'auth/quota-exceeded';
};

/**
 * Sends or resends the Firebase email verification link to the user.
 * Awaits the Firebase send operation and returns void on success, or throws an error on failure.
 * Never retries throttling errors; only falls back to default ActionCodeSettings on continue-URI config rejection.
 */
export const sendFirebaseVerificationEmail = async (user?: FirebaseUser | null): Promise<void> => {
  assertFirebaseConfigured();
  await waitForFirebaseAuth();

  const targetUser = user || firebaseAuth.currentUser;
  if (!targetUser) {
    throw new Error("No active Firebase session found. Please enter your email or sign in to request a verification link.");
  }

  const settings = getActionCodeSettings(targetUser.email || undefined);
  try {
    await sendEmailVerification(targetUser, settings);
  } catch (err: any) {
    if (isFirebaseThrottleError(err)) {
      console.warn("[FIREBASE AUTH] Verification email throttled:", err?.code);
      throw err;
    }
    // Only retry without custom ActionCodeSettings if the continue-URI domain is not authorized
    if (err?.code === 'auth/unauthorized-continue-uri' || err?.code === 'auth/invalid-continue-uri') {
      console.warn("[FIREBASE AUTH] Custom continue-URI rejected; retrying with default Firebase action URL:", err?.code);
      await sendEmailVerification(targetUser);
    } else {
      console.warn("[FIREBASE AUTH] Verification email error:", err?.code || err?.message);
      throw err;
    }
  }
};

/**
 * Backward compatibility alias for sendFirebaseVerificationEmail.
 */
export const sendVerificationEmailLink = async (): Promise<void> => {
  return sendFirebaseVerificationEmail(firebaseAuth.currentUser);
};

/**
 * Signs into Firebase with email and password.
 */
export const loginWithFirebase = async (email: string, password: string): Promise<FirebaseUser> => {
  assertFirebaseConfigured();
  const userCredential = await signInWithEmailAndPassword(firebaseAuth, email, password);
  return userCredential.user;
};

/**
 * Reloads the current Firebase user to bypass stale cache and checks updated verification status.
 */
export const checkFirebaseEmailVerified = async (): Promise<boolean> => {
  await waitForFirebaseAuth();
  const currentUser = firebaseAuth.currentUser;
  if (!currentUser) return false;
  await currentUser.reload();
  return currentUser.emailVerified;
};

/**
 * Validates and applies an out-of-band verification action code from a Firebase email link.
 */
export const verifyFirebaseActionCode = async (oobCode: string): Promise<void> => {
  await applyActionCode(firebaseAuth, oobCode);
  if (firebaseAuth.currentUser) {
    await firebaseAuth.currentUser.reload();
  }
};

/**
 * Signs out of Firebase Authentication.
 */
export const logoutFirebase = async (): Promise<void> => {
  await signOut(firebaseAuth);
};

/**
 * Maps raw Firebase error codes to user-friendly, descriptive messages.
 */
export const formatFirebaseError = (err: any, defaultFallback: string = "Firebase operation failed"): string => {
  if (!err) return defaultFallback;
  const code = err.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists. Please sign in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/user-not-found':
      return 'No account found with this email address.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please verify your credentials.';
    case 'auth/operation-not-allowed':
      return 'Firebase Email/Password provider is not enabled. In Firebase Console, go to Build -> Authentication -> Sign-in method and enable Email/Password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Requests from this client have been temporarily throttled by Firebase. Please try again in a few minutes.';
    case 'auth/network-request-failed':
      return 'Network error connecting to Firebase Authentication. Please check your internet connection.';
    case 'auth/api-key-not-valid':
    case 'auth/invalid-api-key':
      return 'Firebase configuration error: The configured Web API key is invalid or placeholder. Please configure VITE_FIREBASE_API_KEY in frontend/.env.';
    case 'auth/unauthorized-domain':
      return 'Firebase configuration error: This domain is not listed in Firebase Console -> Authentication -> Settings -> Authorized domains.';
    case 'auth/quota-exceeded':
      return 'Firebase daily email delivery quota exceeded. Please upgrade your Firebase plan or wait until quota resets.';
    case 'auth/invalid-action-code':
      return 'This verification link is invalid, expired, or has already been used.';
    case 'auth/expired-action-code':
      return 'This verification link has expired. Please request a new verification email.';
    default:
      return err.message || defaultFallback;
  }
};
