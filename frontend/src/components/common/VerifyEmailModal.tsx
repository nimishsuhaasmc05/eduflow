import React, { useState, useRef } from 'react';
import { Mail, CheckCircle2, AlertTriangle, RefreshCw, Send } from 'lucide-react';
import { authApi, formatApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import {
  sendFirebaseVerificationEmail,
  formatFirebaseError,
  isFirebaseThrottleError,
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  FIREBASE_THROTTLE_COOLDOWN_SECONDS,
} from '../../services/firebaseAuth';
import { firebaseAuth } from '../../config/firebase';
import { useDialogA11y } from './Modal';

interface VerifyEmailModalProps {
  email: string;
  onVerified: () => void;
  onLogout: () => void;
}

export const VerifyEmailModal: React.FC<VerifyEmailModalProps> = ({ email, onVerified, onLogout }) => {
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState<number>(0);

  const { checkVerificationStatus } = useAuth();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    isOpen: true,
    onClose: () => {},
    containerRef: dialogRef,
  });

  const startCooldown = (sec: number = 60) => {
    setCooldown(sec);
    const timer = setInterval(() => {
      setCooldown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setMessage(null);
    setError(null);

    try {
      if (firebaseAuth.currentUser) {
        await sendFirebaseVerificationEmail(firebaseAuth.currentUser);
        setMessage("Verification email requested successfully via Firebase Authentication. Please check your inbox and Spam/Junk folder.");
        startCooldown(DEFAULT_RESEND_COOLDOWN_SECONDS);
      } else {
        const res = await authApi.resendVerification(email);
        setMessage(res.message || "A fresh verification link has been sent to your email address.");
        startCooldown(res.cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS);
      }
    } catch (err: any) {
      if (isFirebaseThrottleError(err)) {
        startCooldown(FIREBASE_THROTTLE_COOLDOWN_SECONDS);
      }
      const msg = formatFirebaseError(err, formatApiError(err, "Failed to resend verification email. Please try again."));
      setError(msg);
    } finally {
      setResending(false);
    }
  };

  const handleCheckVerified = async () => {
    if (checking) return;
    setChecking(true);
    setMessage(null);
    setError(null);
    try {
      const verified = await checkVerificationStatus();
      if (verified) {
        onVerified();
      } else {
        setError("Your email address is not verified yet. Please check your inbox (and Spam folder) and click the verification link before checking again.");
      }
    } catch (err: any) {
      setError("Unable to check verification status. Please check your network connection.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#121413]/80 backdrop-blur-md flex items-center justify-center p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="verify-email-modal-title"
        tabIndex={-1}
        className="bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl font-sans outline-none"
      >
        
        {/* Header Badge */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-lg bg-[#D9A441]/15 border border-[#D9A441]/40 flex items-center justify-center text-[#D9A441]">
              <Mail className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <span className="font-mono text-[10px] font-bold text-[#D9A441] dark:text-[#E6A65D] uppercase tracking-wider">
                EMAIL VERIFICATION REQUIRED
              </span>
              <h2 id="verify-email-modal-title" className="text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] leading-tight">
                Verify Your Email
              </h2>
            </div>
          </div>
        </div>

        <p className="text-xs text-[#2D3632] dark:text-[#E5DCCD] leading-relaxed">
          We've sent a verification link to <strong className="text-[#1D2421] dark:text-[#F4EBDD] font-mono">{email}</strong>. Please verify your email before accessing learning tools and protected courses.
        </p>

        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-mono">
            ✓ {message}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-mono">
            ⚠️ {error}
          </div>
        )}

        {/* Action Triggers */}
        <div className="space-y-2 pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
          <button
            type="button"
            onClick={handleCheckVerified}
            disabled={checking}
            className="w-full py-2.5 rounded-lg bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-mono font-extrabold text-xs tracking-wider transition-colors flex items-center justify-center space-x-2"
          >
            {checking ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>I'VE VERIFIED MY EMAIL — CHECK AGAIN</span>
          </button>

          <button
            type="button"
            onClick={handleResend}
            disabled={resending || cooldown > 0}
            className="w-full py-2.5 rounded-lg bg-white dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#E5DCCD] font-mono font-bold text-xs hover:border-[#E76F45] dark:hover:border-[#E6A65D] transition-colors flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {resending ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>
              {cooldown > 0 ? `RESEND AVAILABLE IN ${cooldown}s` : 'RESEND VERIFICATION EMAIL'}
            </span>
          </button>
        </div>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={onLogout}
            className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] hover:text-rose-500 underline"
          >
            Sign out and return to Login
          </button>
        </div>

      </div>
    </div>
  );
};
