import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authApi, formatApiError } from '../services/api';
import { 
  loginWithFirebase, 
  sendFirebaseVerificationEmail, 
  formatFirebaseError,
  isFirebaseThrottleError,
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  FIREBASE_THROTTLE_COOLDOWN_SECONDS,
} from '../services/firebaseAuth';
import { firebaseAuth } from '../config/firebase';
import { BrainCircuit, Lock, Mail, ArrowRight, ShieldCheck, Eye, EyeOff, Loader2, RefreshCw, Send, CheckCircle2, KeyRound } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Card3D } from '../components/common/Card3D';
import { Modal } from '../components/common/Modal';
import { StatePanel } from '../components/common/StatePanel';
import {
  BlurText,
  SpotlightCard,
  MagnetButton,
} from '../components/common/ReactBitsPrimitives';

export const Login: React.FC = () => {
  const [emailOrUsername, setEmailOrUsername] = useState('student@eduflow.ai');
  const [password, setPassword] = useState('student123');
  const [role, setRole] = useState<'student' | 'teacher' | 'admin'>('student');
  const [showPassword, setShowPassword] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [heroImgLoaded, setHeroImgLoaded] = useState<boolean>(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState<boolean>(false);
  const [checkingVerification, setCheckingVerification] = useState<boolean>(false);
  const isSubmittingRef = useRef(false);

  // Forgot password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [devResetToken, setDevResetToken] = useState<string | null>(null);
  const [devInstructions, setDevInstructions] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const { login, checkVerificationStatus } = useAuth();
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    document.title = 'EduFlow | Sign In';
    const handleOnline = () => {
      setHeroImgFailed(false);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const handleQuickFill = (selectedRole: 'student' | 'teacher' | 'admin') => {
    if (loading) return;
    setRole(selectedRole);
    setError('');
    if (selectedRole === 'student') {
      setEmailOrUsername('student@eduflow.ai');
      setPassword('student123');
    } else if (selectedRole === 'teacher') {
      setEmailOrUsername('teacher@eduflow.ai');
      setPassword('teacher123');
    } else {
      setEmailOrUsername('admin@eduflow.ai');
      setPassword('admin123');
    }
  };

  const getRoleDisplayName = (r: 'student' | 'teacher' | 'admin') => {
    switch (r) {
      case 'student': return 'Student';
      case 'teacher': return 'Teacher';
      case 'admin': return 'Admin';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSubmittingRef.current) return;

    setError('');
    const input = emailOrUsername.trim();

    // Client-side validation before API call
    if (!input) {
      setError('Email or username is required.');
      return;
    }
    if (!password) {
      setError('Password is required.');
      return;
    }

    setLoading(true);
    isSubmittingRef.current = true;
    setUnverifiedEmail(null);
    setResendStatus(null);

    try {
      const tokenData = await authApi.login(input, password);
      let me = tokenData.user;
      if (!me) {
        me = await authApi.getMe();
      }
      login(tokenData.access_token, me);
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      console.error('[LOGIN ERROR]', err);
      const detail = err.response?.data?.detail;
      const status = err.response?.status;
      if (status === 403 && typeof detail === 'string' && (detail.toLowerCase().includes('not verified') || detail.toLowerCase().includes('verify your email'))) {
        if (input.includes('@')) {
          try {
            const fbUser = await loginWithFirebase(input, password);
            await fbUser.reload();
            if (fbUser.emailVerified) {
              const idToken = await fbUser.getIdToken(true);
              await authApi.verifyFirebaseEmail(fbUser.email || input, idToken);
              const tokenData = await authApi.login(input, password);
              const me = tokenData.user || (await authApi.getMe());
              login(tokenData.access_token, me);
              navigate('/dashboard', { replace: true });
              return;
            }
          } catch {
            // Backend-only unverified accounts or unverified Firebase accounts fall through to verification prompt
          }
        }
        setUnverifiedEmail(input.includes('@') ? input : null);
        setError(detail);
      } else {
        const friendlyMsg = formatApiError(err, 'Unable to sign in. Please check your credentials and try again.');
        setError(friendlyMsg);
      }
    } finally {
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  const handleResendVerification = async () => {
    const targetEmail = unverifiedEmail || (emailOrUsername.includes('@') ? emailOrUsername.trim() : null);
    if (!targetEmail || resendCooldown > 0 || resending) return;
    setResending(true);
    setResendStatus(null);
    try {
      if (firebaseAuth.currentUser) {
        await sendFirebaseVerificationEmail(firebaseAuth.currentUser);
        setResendStatus('Verification email requested successfully via Firebase Authentication. Please check your inbox and Spam folder.');
        setResendCooldown(DEFAULT_RESEND_COOLDOWN_SECONDS);
      } else {
        const res = await authApi.resendVerification(targetEmail);
        setResendStatus(res.message || 'A fresh verification link has been sent to your email.');
        setResendCooldown(res.cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS);
      }
      const timer = setInterval(() => {
        setResendCooldown(prev => {
          if (prev <= 1) {
            clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (e: any) {
      if (isFirebaseThrottleError(e)) {
        setResendCooldown(FIREBASE_THROTTLE_COOLDOWN_SECONDS);
        const timer = setInterval(() => {
          setResendCooldown(prev => {
            if (prev <= 1) {
              clearInterval(timer);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      }
      setResendStatus(formatFirebaseError(e, formatApiError(e, 'Failed to resend verification link.')));
    } finally {
      setResending(false);
    }
  };

  const openForgotPasswordModal = () => {
    setForgotStep('request');
    setForgotEmail(emailOrUsername.includes('@') ? emailOrUsername.trim() : '');
    setForgotError(null);
    setForgotSuccess(null);
    setDevResetToken(null);
    setDevInstructions(null);
    setResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotOpen(true);
  };

  const handleRequestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = forgotEmail.trim();
    if (!targetEmail) {
      setForgotError('Please enter your account email address.');
      return;
    }
    setForgotLoading(true);
    setForgotError(null);
    setForgotSuccess(null);
    setDevResetToken(null);
    setDevInstructions(null);
    try {
      const res = await authApi.forgotPassword(targetEmail);
      const tokenFromBackend = res.reset_token || res.dev_reset_token || null;
      setForgotSuccess(res.message || 'If an account matches that email, password reset instructions have been issued.');
      if (tokenFromBackend) {
        setDevResetToken(tokenFromBackend);
        setResetToken(tokenFromBackend);
      }
      if (res.dev_instructions) {
        setDevInstructions(res.dev_instructions);
      }
    } catch (err: any) {
      setForgotError(formatApiError(err, 'Unable to process password reset request right now.'));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken.trim()) {
      setForgotError('Please enter your reset token.');
      return;
    }
    if (newPassword.length < 6) {
      setForgotError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setForgotError('Passwords do not match.');
      return;
    }
    setForgotLoading(true);
    setForgotError(null);
    setForgotSuccess(null);
    try {
      const res = await authApi.resetPassword(resetToken.trim(), newPassword);
      setForgotSuccess(res.message || 'Your password has been reset. You can now sign in.');
      setPassword('');
    } catch (err: any) {
      setForgotError(formatApiError(err, 'Unable to reset password. Check that your token is valid and not expired.'));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleCheckVerificationAgain = async () => {
    if (checkingVerification) return;
    setCheckingVerification(true);
    setError('');
    try {
      const verified = await checkVerificationStatus();
      if (verified) {
        // Automatically proceed with login
        const input = emailOrUsername.trim();
        const tokenData = await authApi.login(input, password);
        let me = tokenData.user || (await authApi.getMe());
        login(tokenData.access_token, me);
        navigate('/dashboard', { replace: true });
      } else {
        setError('Email address is still not verified. Please check your inbox (and Spam folder) and click the verification link before checking again.');
      }
    } catch (e: any) {
      setError('Unable to verify email status yet. Please check your inbox and click the verification link.');
    } finally {
      setCheckingVerification(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EFE3D0] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] flex flex-col lg:flex-row overflow-x-hidden font-sans transition-colors duration-200">
      
      {/* Left Side (Form Area - 45%) */}
      <div className="lg:w-[45%] bg-[#FAF6EE] dark:bg-[#1C1F1D] flex items-center justify-center p-6 md:p-12 overflow-y-auto lg:border-r border-[#E2D5C1] dark:border-[#2C312E]">
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md space-y-6"
        >
          
          <div className="space-y-2">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] flex items-center justify-center text-white font-extrabold text-sm shadow-md shadow-[#253B35]/20 dark:shadow-[#E76F45]/20">
                <BrainCircuit className="w-5 h-5 text-white" />
              </div>
              <span className="font-display font-extrabold text-xl tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span></span>
            </div>

            <BlurText
              as="h1"
              text="Sign In"
              className="font-display text-3xl font-black text-[#1D2421] dark:text-[#F4EBDD] tracking-tight"
            />
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-sans leading-relaxed">Welcome back to your adaptive learning workspace.</p>
          </div>

          {/* Quick-Fill Role Selector */}
          <div>
            <div className="text-[11px] font-mono font-bold text-[#5C6660] dark:text-[#A39B8E] mb-2 uppercase tracking-wider">
              Quick Role Select
            </div>
            <div role="tablist" aria-label="Select demo role" className="bg-[#EFE3D0] dark:bg-[#242825] p-1.5 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] grid grid-cols-3 gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={role === 'student'}
                onClick={() => handleQuickFill('student')}
                disabled={loading}
                className={`py-2 px-3 rounded-lg text-xs font-mono font-bold transition-all disabled:opacity-50 interactive-btn ${
                  role === 'student' 
                    ? 'bg-white dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] shadow-sm border border-[#E2D5C1] dark:border-[#E6A65D]/50' 
                    : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#E2D5C1]/50 dark:hover:bg-[#2C312E]/60'
                }`}
              >
                Student
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === 'teacher'}
                onClick={() => handleQuickFill('teacher')}
                disabled={loading}
                className={`py-2 px-3 rounded-lg text-xs font-mono font-bold transition-all disabled:opacity-50 interactive-btn ${
                  role === 'teacher' 
                    ? 'bg-white dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] shadow-sm border border-[#E2D5C1] dark:border-[#E6A65D]/50' 
                    : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#E2D5C1]/50 dark:hover:bg-[#2C312E]/60'
                }`}
              >
                Teacher
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === 'admin'}
                onClick={() => handleQuickFill('admin')}
                disabled={loading}
                className={`py-2 px-3 rounded-lg text-xs font-mono font-bold transition-all disabled:opacity-50 interactive-btn ${
                  role === 'admin' 
                    ? 'bg-white dark:bg-[#1C1F1D] text-[#E76F45] dark:text-[#E6A65D] shadow-sm border border-[#E2D5C1] dark:border-[#E6A65D]/50' 
                    : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#E2D5C1]/50 dark:hover:bg-[#2C312E]/60'
                }`}
              >
                Admin
              </button>
            </div>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                role="alert"
                className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-sans space-y-2"
              >
              <div className="flex items-start space-x-2">
                <span className="font-bold flex-shrink-0" aria-hidden="true">⚠️</span>
                <span>{error}</span>
              </div>
              {unverifiedEmail && (
                <div className="pt-2 border-t border-rose-500/20 space-y-2">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#F4EBDD]/85">
                      Already clicked the link?
                    </span>
                    <button
                      type="button"
                      onClick={handleCheckVerificationAgain}
                      disabled={checkingVerification}
                      className="px-2.5 py-1 rounded-lg bg-[#253B35]/15 hover:bg-[#253B35]/25 text-[#253B35] dark:bg-[#E6A65D]/20 dark:hover:bg-[#E6A65D]/30 dark:text-[#E6A65D] font-mono font-bold text-[11px] transition-colors flex items-center space-x-1.5 disabled:opacity-50"
                    >
                      {checkingVerification ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      <span>Check Again</span>
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#F4EBDD]/85">
                      Need a new verification link?
                    </span>
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={resending || resendCooldown > 0}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-700 dark:text-rose-300 font-mono font-bold text-[11px] transition-colors flex items-center space-x-1.5 disabled:opacity-50"
                    >
                      {resending ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Send className="w-3 h-3" />
                      )}
                      <span>
                        {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend Email'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {resendStatus && (
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-mono flex items-center space-x-2"
              >
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>{resendStatus}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-identifier" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Email Address or Username
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] absolute left-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="login-identifier"
                  type="text"
                  required
                  disabled={loading}
                  value={emailOrUsername}
                  onChange={(e) => setEmailOrUsername(e.target.value)}
                  placeholder="student@eduflow.ai or alex_learner"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 uppercase tracking-wider">
                  Password
                </label>
                <button
                  type="button"
                  onClick={openForgotPasswordModal}
                  className="text-[11px] font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] hover:underline focus:outline-none focus:ring-2 focus:ring-[#E76F45]/40 rounded px-1"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] absolute left-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  disabled={loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-11 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-2.5 p-1.5 rounded-lg text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] hover:bg-[#E2D5C1]/50 dark:hover:bg-[#2C312E] transition-colors focus:outline-none focus:ring-2 focus:ring-[#E76F45]/40"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <MagnetButton className="w-full" strength={0.12}>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs tracking-wider transition-all hover:opacity-95 active:scale-[0.99] flex items-center justify-center space-x-2 shadow-lg shadow-[#253B35]/20 dark:shadow-[#E76F45]/20 disabled:opacity-60 disabled:cursor-not-allowed interactive-btn hover-lift"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" aria-hidden="true" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In as {getRoleDisplayName(role)}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </MagnetButton>
          </form>

          {/* Privacy & Security Badge */}
          <SpotlightCard
            spotlightColor="rgba(231, 111, 69, 0.12)"
            className="p-4 bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl space-y-1.5"
          >
            <div className="flex items-center space-x-2 font-mono font-bold text-xs text-[#E76F45] dark:text-[#E6A65D]">
              <ShieldCheck className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" aria-hidden="true" />
              <span>Secure • On-Device Vision Processing</span>
            </div>
            <p className="font-sans text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
              Raw video feeds remain strictly on your local browser. No video pixels are ever stored or transmitted.
            </p>
          </SpotlightCard>

          <div className="text-center text-xs text-[#5C6660] dark:text-[#A39B8E] pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
            Don't have an account?{' '}
            <Link to="/register" className="text-[#E76F45] dark:text-[#E6A65D] font-bold hover:underline">
              Create one
            </Link>
          </div>

        </motion.div>
      </div>

      {/* Right Side (55% Warm Graphite Editorial Stage) */}
      <div className="lg:w-[55%] relative bg-[#121413] hidden lg:flex flex-col justify-between p-14 overflow-hidden">
        {/* Warm Editorial Vector & Architectural Mesh Backdrop (visible offline or while photo loads) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#181B19] via-[#121413] to-[#253B35]/40"
        >
          <svg
            viewBox="0 0 800 900"
            preserveAspectRatio="xMidYMid slice"
            className="w-full h-full opacity-55"
            fill="none"
          >
            <defs>
              <pattern id="ef-editorial-grid" width="48" height="48" patternUnits="userSpaceOnUse">
                <path d="M 48 0 L 0 0 0 48" stroke="#E2D5C1" strokeOpacity="0.06" strokeWidth="1" />
              </pattern>
              <radialGradient id="ef-aura-terracotta" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#E76F45" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#E76F45" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="ef-aura-saffron" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#D9A441" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#D9A441" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="800" height="900" fill="url(#ef-editorial-grid)" />
            <circle cx="560" cy="240" r="260" fill="url(#ef-aura-terracotta)" />
            <circle cx="240" cy="640" r="240" fill="url(#ef-aura-saffron)" />
            <circle cx="540" cy="280" r="190" stroke="#E6A65D" strokeOpacity="0.16" strokeWidth="1.2" strokeDasharray="6 6" />
            <circle cx="540" cy="280" r="130" stroke="#E76F45" strokeOpacity="0.22" strokeWidth="1.2" />
            <circle cx="540" cy="280" r="70" stroke="#F4EBDD" strokeOpacity="0.14" strokeWidth="1" />
            <path d="M120 340 Q 340 160 540 280 T 760 180" stroke="#E6A65D" strokeOpacity="0.22" strokeWidth="1.5" />
            <path d="M80 420 Q 310 260 540 340 T 780 300" stroke="#E76F45" strokeOpacity="0.18" strokeWidth="1.2" />
            <circle cx="540" cy="280" r="5" fill="#E6A65D" fillOpacity="0.7" />
            <circle cx="345" cy="242" r="4" fill="#E76F45" fillOpacity="0.75" />
            <circle cx="660" cy="222" r="3.5" fill="#F4EBDD" fillOpacity="0.55" />
          </svg>
        </div>

        {!heroImgFailed && (
          <img
            src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=1200&auto=format&fit=crop&q=80"
            alt="Students studying together with laptops"
            onLoad={() => setHeroImgLoaded(true)}
            onError={() => setHeroImgFailed(true)}
            className={`absolute inset-0 w-full h-full object-cover filter brightness-70 transition-opacity duration-500 ${
              heroImgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 22% 20%, rgba(231,111,69,0.20) 0%, transparent 50%), radial-gradient(circle at 80% 75%, rgba(217,164,65,0.16) 0%, transparent 55%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#121413] via-[#1C1F1D]/70 to-[#121413]/40" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] shadow-md shadow-[#253B35]/30 dark:shadow-[#E76F45]/30 flex items-center justify-center">
              <BrainCircuit className="w-5 h-5 text-white" />
            </div>
            <span className="font-display font-extrabold text-xl tracking-tight text-white">
              Edu<span className="text-[#E6A65D]">Flow</span>
            </span>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#1C1F1D]/80 border border-[#2C312E] text-[10px] font-mono font-bold uppercase tracking-widest text-[#E6A65D]">
            {heroImgFailed ? 'Offline Editorial Mode' : 'Adaptive Studio'}
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <Card3D
            perspective={1000}
            maxTiltX={6}
            maxTiltY={6}
            glareMaxOpacity={0.25}
          >
            <SpotlightCard
              spotlightColor="rgba(230, 166, 93, 0.14)"
              className="p-6 rounded-2xl bg-[#1C1F1D]/90 backdrop-blur-xl card-3d-shadow-lg border border-[#2C312E] space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#2C312E] pb-3" style={{ transform: 'translateZ(15px)' }}>
                <span className="px-2.5 py-1 rounded-full bg-[#242825] border border-[#2C312E] text-[#E6A65D] text-[10px] font-mono font-bold tracking-wider">
                  Vision Telemetry Engine
                </span>
                <span className="text-[10px] font-mono text-emerald-400 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>30 FPS LOCAL RAM</span>
                </span>
              </div>
              <div style={{ transform: 'translateZ(20px)' }}>
                <BlurText
                  as="h2"
                  text="Real-Time Adaptive Learning Workspace"
                  className="text-2xl md:text-3xl font-extrabold text-white leading-tight tracking-tight"
                />
              </div>
              <p className="text-xs text-[#F4EBDD]/85 leading-relaxed font-sans" style={{ transform: 'translateZ(10px)' }}>
                EduFlow measures facial landmark mesh vectors locally inside your browser to continuously optimize pedagogical delivery.
              </p>
            </SpotlightCard>
          </Card3D>
        </div>
      </div>

      {/* Forgot Password Modal */}
      <Modal
        isOpen={forgotOpen}
        onClose={() => setForgotOpen(false)}
        titleId="forgot-password-modal-title"
        title={forgotStep === 'request' ? 'Reset Your Password' : 'Enter Reset Token'}
        subtitle={
          forgotStep === 'request'
            ? 'Request a password reset token for your EduFlow account.'
            : 'Paste your reset token and choose a new password.'
        }
        closeLabel="Close password reset modal"
      >
        <div className="space-y-4">
          {forgotError && <StatePanel variant="error" title="Reset error" message={forgotError} />}
          {forgotSuccess && <StatePanel variant="success" title="Status" message={forgotSuccess} />}

          {(devResetToken || devInstructions) && (
            <div className="p-3.5 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] space-y-2 text-xs">
              <div className="font-mono font-bold uppercase tracking-wider text-[11px] text-[#253B35] dark:text-[#E6A65D] flex items-center space-x-1.5">
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Dev-Mode Reset Details</span>
              </div>
              {devInstructions && (
                <p className="text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">{devInstructions}</p>
              )}
              {devResetToken && (
                <div className="p-2 rounded-xl bg-white/80 dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] font-mono text-[11px] break-all select-all text-[#1D2421] dark:text-[#F4EBDD]">
                  {devResetToken}
                </div>
              )}
            </div>
          )}

          {forgotStep === 'request' ? (
            <form onSubmit={handleRequestPasswordReset} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                  Account Email
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  disabled={forgotLoading}
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="student@eduflow.ai"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setForgotError(null);
                    setForgotStep('reset');
                  }}
                  className="text-xs font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] hover:underline"
                >
                  {devResetToken ? 'Continue with reset token →' : 'Already have a reset token?'}
                </button>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="px-4 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs disabled:opacity-60 inline-flex items-center space-x-2"
                >
                  {forgotLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>Send Reset Request</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleConfirmPasswordReset} className="space-y-3.5">
              <div>
                <label htmlFor="reset-token-input" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                  Reset Token
                </label>
                <input
                  id="reset-token-input"
                  type="text"
                  required
                  disabled={forgotLoading}
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset token"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                />
              </div>
              <div>
                <label htmlFor="reset-new-password" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                  New Password
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  required
                  minLength={6}
                  disabled={forgotLoading}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                />
              </div>
              <div>
                <label htmlFor="reset-confirm-password" className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  required
                  minLength={6}
                  disabled={forgotLoading}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setForgotError(null);
                    setForgotStep('request');
                  }}
                  className="text-xs font-mono font-bold text-[#5C6660] dark:text-[#A39B8E] hover:underline"
                >
                  ← Back to email request
                </button>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="px-4 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs disabled:opacity-60 inline-flex items-center space-x-2"
                >
                  {forgotLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>Update Password</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default Login;
