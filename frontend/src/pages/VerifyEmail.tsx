import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { authApi, formatApiError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { 
  verifyFirebaseActionCode, 
  sendFirebaseVerificationEmail, 
  loginWithFirebase,
  formatFirebaseError,
  isFirebaseThrottleError,
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  FIREBASE_THROTTLE_COOLDOWN_SECONDS,
} from '../services/firebaseAuth';
import { firebaseAuth } from '../config/firebase';
import { BrainCircuit, CheckCircle2, AlertTriangle, RefreshCw, Send, ArrowRight, Mail, LogIn } from 'lucide-react';
import { Card3D } from '../components/common/Card3D';

export const VerifyEmail: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { checkVerificationStatus } = useAuth();

  const token = searchParams.get('token');
  const oobCode = searchParams.get('oobCode');
  const initialEmail = searchParams.get('email') || '';

  const [loading, setLoading] = useState<boolean>(Boolean(token || oobCode));
  const [success, setSuccess] = useState<boolean>(false);
  const [needsLoginSync, setNeedsLoginSync] = useState<boolean>(false);
  const [syncPassword, setSyncPassword] = useState<string>('');
  const [syncingAccount, setSyncingAccount] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string>(initialEmail);

  // Status checks and resends
  const [checking, setChecking] = useState<boolean>(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState<boolean>(false);
  const [cooldown, setCooldown] = useState<number>(0);
  const isResendingRef = useRef(false);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    document.title = 'EduFlow | Verify Email';
    return () => {
      if (cooldownTimerRef.current) {
        clearInterval(cooldownTimerRef.current);
      }
    };
  }, []);

  // Process incoming verification link (either Firebase oobCode or backend token)
  useEffect(() => {
    let isMounted = true;

    const processVerification = async () => {
      if (!token && !oobCode) return;

      setLoading(true);
      setError(null);

      // Branch 1: Firebase action code in URL
      if (oobCode) {
        try {
          await verifyFirebaseActionCode(oobCode);
          if (firebaseAuth.currentUser) {
            const idToken = await firebaseAuth.currentUser.getIdToken(true);
            const syncEmail = initialEmail || firebaseAuth.currentUser.email;
            if (syncEmail && idToken) {
              await authApi.verifyFirebaseEmail(syncEmail, idToken);
              if (isMounted) setSuccess(true);
            } else if (isMounted) {
              setNeedsLoginSync(true);
            }
          } else if (isMounted) {
            // Opened in a different browser / incognito session with no active Firebase session
            setNeedsLoginSync(true);
          }
        } catch (fbErr: any) {
          if (isMounted) {
            setError(
              formatFirebaseError(
                fbErr,
                formatApiError(fbErr, 'The verification link is invalid or expired. Please request a new link.')
              )
            );
          }
        } finally {
          if (isMounted) setLoading(false);
        }
        return;
      }

      // Branch 2: Backend one-time cryptographic token
      if (token) {
        try {
          await authApi.verifyEmail(token);
          if (isMounted) {
            setSuccess(true);
          }
        } catch (err: any) {
          if (isMounted) {
            setError(formatApiError(err, 'Unable to verify email. The link may be expired or invalid.'));
          }
        } finally {
          if (isMounted) setLoading(false);
        }
      }
    };

    processVerification();

    return () => {
      isMounted = false;
    };
  }, [token, oobCode, initialEmail]);

  const startCooldown = (sec: number = DEFAULT_RESEND_COOLDOWN_SECONDS) => {
    if (cooldownTimerRef.current) {
      clearInterval(cooldownTimerRef.current);
    }
    setCooldown(sec);
    cooldownTimerRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownTimerRef.current) {
            clearInterval(cooldownTimerRef.current);
            cooldownTimerRef.current = null;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleCrossBrowserSync = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = emailInput.trim().toLowerCase();
    if (!targetEmail || !syncPassword || syncingAccount) return;
    setSyncingAccount(true);
    setError(null);
    try {
      const fbUser = await loginWithFirebase(targetEmail, syncPassword);
      await fbUser.reload();
      if (!fbUser.emailVerified) {
        setError('Firebase reports this email is not verified yet. Please click the verification link in your email.');
        return;
      }
      const idToken = await fbUser.getIdToken(true);
      await authApi.verifyFirebaseEmail(fbUser.email || targetEmail, idToken);
      setNeedsLoginSync(false);
      setSuccess(true);
      setSyncPassword('');
    } catch (err: any) {
      setError(formatFirebaseError(err, formatApiError(err, 'Unable to complete account activation.')));
    } finally {
      setSyncingAccount(false);
    }
  };

  const handleCheckAgain = async () => {
    if (checking) return;
    setChecking(true);
    setCheckMessage(null);
    setError(null);

    try {
      const isVerified = await checkVerificationStatus();
      if (isVerified) {
        setSuccess(true);
      } else {
        setCheckMessage("Email address is not verified yet. Please check your inbox (and Spam folder) and click the verification link before checking again.");
      }
    } catch (e: any) {
      setCheckMessage("Unable to check verification status. Please check your connection.");
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = emailInput.trim();
    if (!trimmed && !firebaseAuth.currentUser) {
      setResendError('Please enter your account email address.');
      return;
    }
    if (cooldown > 0 || resending || isResendingRef.current) return;

    isResendingRef.current = true;
    setResending(true);
    setResendMessage(null);
    setResendError(null);

    try {
      // 1. Try Firebase Auth verification resend if user session exists
      if (firebaseAuth.currentUser) {
        await sendFirebaseVerificationEmail(firebaseAuth.currentUser);
        setResendMessage('Verification email requested successfully via Firebase Authentication. Please check your inbox and Spam folder.');
        startCooldown(DEFAULT_RESEND_COOLDOWN_SECONDS);
      } else if (trimmed) {
        // 2. Try backend rate-limited resend
        const res = await authApi.resendVerification(trimmed);
        setResendMessage(res.message || 'If an account exists with this email, a verification link has been sent.');
        startCooldown(res.cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS);
      }
    } catch (err: any) {
      if (isFirebaseThrottleError(err)) {
        startCooldown(FIREBASE_THROTTLE_COOLDOWN_SECONDS);
      }
      const msg = formatFirebaseError(err, formatApiError(err, 'Failed to resend verification email. Please try again.'));
      setResendError(msg);
    } finally {
      setResending(false);
      isResendingRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-[#EFE3D0] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] flex flex-col lg:flex-row overflow-x-hidden font-sans transition-colors duration-200">
      
      {/* Left Area (Interactive Card) */}
      <div className="lg:w-[45%] bg-white dark:bg-[#1C1F1D] flex items-center justify-center p-6 md:p-12 overflow-y-auto lg:border-r border-[#E2D5C1] dark:border-[#2C312E]">
        <div className="w-full max-w-md space-y-6">

          {/* EduFlow Brand Header */}
          <div className="space-y-2">
            <Link to="/" className="inline-flex items-center space-x-3 mb-2">
              <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] flex items-center justify-center text-white font-extrabold text-sm shadow-md shadow-[#253B35]/20 dark:shadow-[#E76F45]/20">
                <BrainCircuit className="w-5 h-5 text-white" />
              </div>
              <span className="font-extrabold text-xl tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">
                Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span>
              </span>
            </Link>

            <h1 className="text-2xl font-black text-[#1D2421] dark:text-[#F4EBDD] tracking-tight uppercase">
              Email Verification
            </h1>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-sans">
              Firebase Authentication single-use token authorization for your EduFlow workspace.
            </p>
          </div>

          {/* State 1: Verifying Token / Action Code */}
          {loading && (
            <div className="p-8 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#EFE3D0] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-center mx-auto">
                <RefreshCw className="w-6 h-6 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#1D2421] dark:text-[#F4EBDD]">Validating Verification Link</h3>
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1">
                  Connecting with authentication service…
                </p>
              </div>
            </div>
          )}

          {/* State 2: Verification Successful */}
          {!loading && success && (
            <div className="p-8 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 text-emerald-500 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Email Verified Successfully!</h3>
                <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85">
                  Your email address has been confirmed and your account is active. You can now access your adaptive learning dashboard.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate('/login', { replace: true })}
                className="w-full py-3 px-4 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs shadow-lg shadow-[#253B35]/20 dark:shadow-[#E76F45]/20 transition-all flex items-center justify-center space-x-2"
              >
                <span>PROCEED TO SIGN IN</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* State 2B: Cross-Browser / Incognito Sync Required */}
          {!loading && !success && needsLoginSync && (
            <form onSubmit={handleCrossBrowserSync} className="p-6 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Email Confirmed — Complete Activation</h3>
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                  You opened this verification link in a new browser or private session. Enter your email and password once to sync activation with EduFlow.
                </p>
              </div>
              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
                  {error}
                </div>
              )}
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Account email"
                className="w-full bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD]"
              />
              <input
                type="password"
                required
                value={syncPassword}
                onChange={(e) => setSyncPassword(e.target.value)}
                placeholder="Account password"
                className="w-full bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD]"
              />
              <button
                type="submit"
                disabled={syncingAccount}
                className="w-full py-3 px-4 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs flex items-center justify-center space-x-2"
              >
                <LogIn className="w-4 h-4" />
                <span>{syncingAccount ? 'ACTIVATING ACCOUNT…' : 'ACTIVATE & CONTINUE'}</span>
              </button>
            </form>
          )}

          {/* State 3: Pending Verification or Error State */}
          {!loading && !success && !needsLoginSync && (
            <div className="space-y-5">
              {error && (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-start space-x-3">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-bold">Verification Failed</strong>
                    <span>{error}</span>
                  </div>
                </div>
              )}

              {/* Check Status Feedback */}
              {checkMessage && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-start space-x-3">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                  <span>{checkMessage}</span>
                </div>
              )}

              {/* Informative message for pending verification */}
              {!token && !oobCode && (
                <div className="p-5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD]/85 space-y-2">
                  <div className="flex items-center space-x-2 text-[#E76F45] dark:text-[#E6A65D] font-mono font-bold">
                    <Mail className="w-4 h-4" />
                    <span>CHECK YOUR INBOX</span>
                  </div>
                  <p className="leading-relaxed">
                    A verification link was dispatched to your email address. Please click the link to activate your EduFlow account.
                  </p>
                  <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    Be sure to check your Spam or Junk folder if you do not see it in your inbox within a minute.
                  </p>
                </div>
              )}

              {/* Primary Action: Refresh / Check Again Button */}
              <button
                type="button"
                onClick={handleCheckAgain}
                disabled={checking}
                className="w-full py-3.5 px-4 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs shadow-md transition-all flex items-center justify-center space-x-2"
              >
                {checking ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>I'VE VERIFIED MY EMAIL — CHECK AGAIN</span>
              </button>

              {/* Resend Form */}
              <form onSubmit={handleResend} className="space-y-4 pt-2">
                <div>
                  <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                    Account Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3.5" />
                    <input
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="student@example.com"
                      className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans transition-colors"
                    />
                  </div>
                </div>

                {resendMessage && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-mono flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    <span>{resendMessage}</span>
                  </div>
                )}

                {resendError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                    <span>{resendError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={resending || cooldown > 0}
                  className="w-full py-3 px-4 rounded-xl bg-[#EFE3D0] hover:bg-[#E2D5C1] border border-[#E2D5C1] text-[#1D2421] dark:bg-[#242825] dark:hover:bg-[#2C312E]/60 dark:border-[#2C312E] dark:text-[#F4EBDD] font-mono font-bold text-xs transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {resending ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>
                    {cooldown > 0 ? `RESEND AVAILABLE IN ${cooldown}s` : 'RESEND VERIFICATION EMAIL'}
                  </span>
                </button>
              </form>

              <div className="pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E] flex flex-wrap items-center justify-between gap-2 text-xs">
                <Link
                  to="/login"
                  className="inline-flex items-center space-x-1.5 text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] font-mono transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Return to Sign In</span>
                </Link>
                <Link
                  to="/register"
                  className="text-[#E76F45] dark:text-[#E6A65D] hover:underline font-mono font-bold"
                >
                  Create New Account
                </Link>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Right Side (Visual Aesthetic 55%) */}
      <div className="hidden lg:flex lg:w-[55%] relative items-center justify-center p-12 overflow-hidden bg-[#EFE3D0] dark:bg-[#121413]">
        <div className="absolute inset-0 bg-[radial-gradient(#D5C5AE_1px,transparent_1px)] dark:bg-[radial-gradient(#2C312E_1px,transparent_1px)] [background-size:24px_24px] opacity-35"></div>

        <div className="relative z-10 w-full max-w-lg space-y-6">
          <Card3D className="bg-white/95 dark:bg-[#1C1F1D] backdrop-blur-xl border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl p-8 shadow-xl">
            <div className="flex items-center space-x-4 mb-6">
              <div className="w-12 h-12 rounded-xl bg-[#253B35] dark:bg-[#E76F45] flex items-center justify-center text-white shadow-sm">
                <Mail className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-[#1D2421] dark:text-[#F4EBDD]">Secure Identity Verification</h3>
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">Zero-Trust Account Onboarding</p>
              </div>
            </div>

            <div className="space-y-4 text-xs text-[#5C6660] dark:text-[#F4EBDD]/85">
              <div className="flex items-start space-x-3 p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD] block">Firebase Authentication Verification</strong>
                  Accounts are verified via Google Firebase's trusted authentication infrastructure.
                </div>
              </div>
              <div className="flex items-start space-x-3 p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD] block">Backend-Enforced Authentication</strong>
                  Unverified credentials cannot issue session tokens or access protected course materials.
                </div>
              </div>
              <div className="flex items-start space-x-3 p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E]">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD] block">Rate-Limited & Throttling Protected</strong>
                  Resend requests protect email privacy and defend against automated abuse.
                </div>
              </div>
            </div>
          </Card3D>
        </div>
      </div>

    </div>
  );
};
