import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { authApi, formatApiError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { 
  registerWithFirebase, 
  sendFirebaseVerificationEmail, 
  formatFirebaseError,
  isFirebaseThrottleError,
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  FIREBASE_THROTTLE_COOLDOWN_SECONDS,
} from '../services/firebaseAuth';
import { firebaseAuth } from '../config/firebase';
import { 
  BrainCircuit, ArrowRight, ShieldCheck, User as UserIcon, Mail, Lock, 
  AtSign, Eye, EyeOff, Loader2, CheckCircle2, RefreshCw, Send, LogIn, AlertTriangle 
} from 'lucide-react';
import { Card3D } from '../components/common/Card3D';

export const Register: React.FC = () => {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittingStep, setSubmittingStep] = useState<'idle' | 'creating_account' | 'sending_email' | 'verification_pending'>('idle');

  // Verification Screen States
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [emailDeliverySuccess, setEmailDeliverySuccess] = useState<boolean>(false);
  const [emailDeliveryError, setEmailDeliveryError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resendErr, setResendErr] = useState<string | null>(null);
  const [resending, setResending] = useState<boolean>(false);
  const [checkingVerification, setCheckingVerification] = useState<boolean>(false);
  const [checkVerificationMsg, setCheckVerificationMsg] = useState<string | null>(null);

  const isSubmittingRef = useRef(false);
  const isResendingRef = useRef(false);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const navigate = useNavigate();
  const { checkVerificationStatus } = useAuth();

  useEffect(() => {
    document.title = 'EduFlow | Create Account';
    return () => {
      if (cooldownTimerRef.current) {
        clearInterval(cooldownTimerRef.current);
      }
    };
  }, []);

  const validateInputs = (): string | null => {
    const trimmedFullName = fullName.trim();
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    if (!trimmedFullName) {
      return 'Full name is required.';
    }
    if (!trimmedUsername) {
      return 'Username is required.';
    }
    if (trimmedUsername.length < 3) {
      return 'Username must be at least 3 characters long.';
    }
    if (!trimmedEmail) {
      return 'Email address is required.';
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      return 'Invalid email: Please enter a valid email address.';
    }
    if (!password) {
      return 'Password is required.';
    }
    if (password.length < 6) {
      return 'Weak password: Password must be at least 6 characters long.';
    }
    return null;
  };

  const startCooldownTimer = (seconds: number = DEFAULT_RESEND_COOLDOWN_SECONDS) => {
    if (cooldownTimerRef.current) {
      clearInterval(cooldownTimerRef.current);
    }
    setResendCooldown(seconds);
    cooldownTimerRef.current = setInterval(() => {
      setResendCooldown(prev => {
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

  const handleResend = async () => {
    if (!registeredEmail || resendCooldown > 0 || resending || isResendingRef.current) return;
    isResendingRef.current = true;
    setResending(true);
    setResendMsg(null);
    setResendErr(null);
    try {
      if (firebaseAuth.currentUser) {
        try {
          await sendFirebaseVerificationEmail(firebaseAuth.currentUser);
          setResendMsg('Verification email requested successfully via Firebase Authentication. Please check your inbox and Spam/Junk folder.');
          setEmailDeliverySuccess(true);
          setEmailDeliveryError(null);
          startCooldownTimer(DEFAULT_RESEND_COOLDOWN_SECONDS);
          return;
        } catch (fbErr: any) {
          if (isFirebaseThrottleError(fbErr)) {
            startCooldownTimer(FIREBASE_THROTTLE_COOLDOWN_SECONDS);
            setResendErr(formatFirebaseError(fbErr));
            return;
          }
          console.warn('Firebase resend error, attempting backend fallback:', fbErr?.code || fbErr?.message);
          const res = await authApi.resendVerification(registeredEmail);
          setResendMsg(res.message || 'A fresh verification link has been dispatched to your email.');
          startCooldownTimer(res.cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS);
          return;
        }
      }
      const res = await authApi.resendVerification(registeredEmail);
      setResendMsg(res.message || 'A fresh verification link has been dispatched to your email.');
      startCooldownTimer(res.cooldown_seconds || DEFAULT_RESEND_COOLDOWN_SECONDS);
    } catch (err: any) {
      const friendly = formatFirebaseError(err, formatApiError(err, 'Failed to resend verification email. Please try again.'));
      setResendErr(friendly);
    } finally {
      setResending(false);
      isResendingRef.current = false;
    }
  };

  const handleCheckVerified = async () => {
    if (checkingVerification) return;
    setCheckingVerification(true);
    setCheckVerificationMsg(null);
    try {
      const isVerified = await checkVerificationStatus();
      if (isVerified) {
        navigate('/dashboard', { replace: true });
      } else {
        setCheckVerificationMsg("Email address is not verified yet. Please check your inbox (and Spam folder) and click the verification link before checking again.");
      }
    } catch (err: any) {
      setCheckVerificationMsg("Unable to refresh verification status. Please check your internet connection.");
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSubmittingRef.current) return;

    setError('');
    const validationError = validateInputs();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    isSubmittingRef.current = true;
    setEmailDeliveryError(null);
    setSubmittingStep('creating_account');

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedUsername = username.trim();
    const trimmedFullName = fullName.trim();

    const payload = {
      email: trimmedEmail,
      username: trimmedUsername,
      full_name: trimmedFullName,
      password: password,
      role: role.toLowerCase()
    };

    let fbUser: any = null;

    // STEP 1: Create Firebase User Account
    try {
      fbUser = await registerWithFirebase(trimmedEmail, password);
    } catch (fbErr: any) {
      console.warn('[FIREBASE REGISTRATION ERROR]', fbErr?.code || fbErr?.message);
      setError(formatFirebaseError(fbErr, 'Unable to initialize account verification. Please try again.'));
      setLoading(false);
      isSubmittingRef.current = false;
      setSubmittingStep('idle');
      return;
    }

    // STEP 2: Create EduFlow Backend PostgreSQL profile
    try {
      await authApi.register(payload);
    } catch (apiErr: any) {
      console.error('[BACKEND REGISTRATION ERROR]', apiErr?.response?.status || apiErr?.message);
      if (fbUser && typeof fbUser.delete === 'function') {
        await fbUser.delete().catch(() => {});
      }
      const friendlyMsg = formatApiError(apiErr, 'Unable to create your account in EduFlow.');
      setError(friendlyMsg);
      setLoading(false);
      isSubmittingRef.current = false;
      setSubmittingStep('idle');
      return;
    }

    // STEP 3: Dispatch Firebase Email Verification (single request)
    setSubmittingStep('sending_email');
    try {
      const targetUser = fbUser || firebaseAuth.currentUser;
      if (targetUser) {
        await sendFirebaseVerificationEmail(targetUser);
        setEmailDeliverySuccess(true);
        setEmailDeliveryError(null);
        startCooldownTimer(DEFAULT_RESEND_COOLDOWN_SECONDS);
      } else {
        setEmailDeliverySuccess(false);
        setEmailDeliveryError("Unable to locate active Firebase user session. Please use the resend button below to request a verification email.");
      }
    } catch (sendErr: any) {
      console.error('[FIREBASE EMAIL SEND ERROR]', sendErr?.code || sendErr?.message);
      const friendlySendMsg = formatFirebaseError(sendErr, 'Failed to send verification email.');
      setEmailDeliveryError(friendlySendMsg);
      setEmailDeliverySuccess(false);
      if (isFirebaseThrottleError(sendErr)) {
        startCooldownTimer(FIREBASE_THROTTLE_COOLDOWN_SECONDS);
      }
    }

    // STEP 4: Transition to Verification Pending Screen
    setRegisteredEmail(trimmedEmail);
    setSubmittingStep('verification_pending');
    setLoading(false);
    isSubmittingRef.current = false;
  };

  const getSubmitButtonLabel = () => {
    if (!loading) {
      return (
        <>
          <span>CREATE ACCOUNT</span>
          <ArrowRight className="w-4 h-4" />
        </>
      );
    }
    if (submittingStep === 'sending_email') {
      return (
        <>
          <Loader2 className="w-4 h-4 animate-spin text-white" />
          <span>Sending verification email…</span>
        </>
      );
    }
    return (
      <>
        <Loader2 className="w-4 h-4 animate-spin text-white" />
        <span>Creating account…</span>
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[#EFE3D0] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] flex flex-col lg:flex-row overflow-x-hidden font-sans transition-colors duration-200">
      
      {/* Left Side (Registration Form - 45%) */}
      <div className="lg:w-[45%] bg-white dark:bg-[#1C1F1D] flex items-center justify-center p-6 md:p-12 overflow-y-auto lg:border-r border-[#E2D5C1] dark:border-[#2C312E]">
        {registeredEmail ? (
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-2">
              <div className="flex items-center space-x-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] flex items-center justify-center text-white font-extrabold text-sm shadow-md shadow-[#253B35]/20 dark:shadow-[#E76F45]/20">
                  <BrainCircuit className="w-5 h-5 text-white" />
                </div>
                <span className="font-extrabold text-xl tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span></span>
              </div>
              <h1 className="text-2xl font-black text-[#1D2421] dark:text-[#F4EBDD] tracking-tight uppercase">
                Email Verification
              </h1>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-sans">
                A verification link is required to activate your EduFlow adaptive learning workspace.
              </p>
            </div>

            {/* Email Dispatch State 1: Verification Email Successfully Requested */}
            {emailDeliverySuccess && (
              <div className="p-5 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-3">
                <div className="flex items-center space-x-2 text-[#E76F45] dark:text-[#E6A65D] font-mono font-bold text-xs">
                  <Mail className="w-4 h-4" />
                  <span>VERIFICATION EMAIL REQUESTED SUCCESSFULLY</span>
                </div>
                <p className="text-xs text-[#1D2421] dark:text-[#F4EBDD]/85 leading-relaxed">
                  We've requested Firebase Authentication to deliver a verification link to <strong className="font-mono text-[#1D2421] dark:text-[#F4EBDD]">{registeredEmail}</strong>.
                </p>
                <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                  Please check your inbox as well as your <strong>Spam or Junk folder</strong>. Once you click the link in your email, click the check button below.
                </p>
              </div>
            )}

            {/* Email Dispatch State 2: Failed to Send Verification Email */}
            {!emailDeliverySuccess && emailDeliveryError && (
              <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
                <div className="flex items-center space-x-2 text-rose-600 dark:text-rose-400 font-mono font-bold text-xs">
                  <AlertTriangle className="w-4 h-4" />
                  <span>FAILED TO SEND VERIFICATION EMAIL</span>
                </div>
                <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                  {emailDeliveryError}
                </p>
                <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                  Your EduFlow account was created. You can retry sending the verification email now or return to sign in.
                </p>
              </div>
            )}

            {/* Check Verification Status Message */}
            {checkVerificationMsg && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-mono flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{checkVerificationMsg}</span>
              </div>
            )}

            {/* Resend Success & Error alerts */}
            {resendMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-mono flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>{resendMsg}</span>
              </div>
            )}

            {resendErr && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center space-x-2">
                <span>⚠️ {resendErr}</span>
              </div>
            )}

            {/* Interactive Verification Actions */}
            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={handleCheckVerified}
                disabled={checkingVerification}
                className="w-full py-3.5 px-4 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs shadow-lg shadow-[#253B35]/20 dark:shadow-[#E76F45]/20 transition-all flex items-center justify-center space-x-2"
              >
                {checkingVerification ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>I'VE VERIFIED MY EMAIL — CHECK AGAIN</span>
              </button>

              <button
                type="button"
                onClick={handleResend}
                disabled={resending || resendCooldown > 0}
                className="w-full py-3 px-4 rounded-xl bg-[#EFE3D0] hover:bg-[#E2D5C1] border border-[#E2D5C1] text-[#1D2421] dark:bg-[#242825] dark:hover:bg-[#2C312E]/60 dark:border-[#2C312E] dark:text-[#F4EBDD] font-mono font-bold text-xs transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
              >
                {resending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {resendCooldown > 0 ? `RESEND AVAILABLE IN ${resendCooldown}s` : 'RESEND VERIFICATION EMAIL'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full py-3 px-4 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 font-mono font-bold text-xs hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-all flex items-center justify-center space-x-2"
              >
                <LogIn className="w-4 h-4" />
                <span>RETURN TO SIGN IN</span>
              </button>

              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setRegisteredEmail(null);
                    setError('');
                  }}
                  className="text-[11px] font-mono text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] underline"
                >
                  Need to change your details or register again?
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-md space-y-6">
          
          <div className="space-y-2">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] flex items-center justify-center text-white font-extrabold text-sm shadow-md shadow-[#253B35]/20 dark:shadow-[#E76F45]/20">
                <BrainCircuit className="w-5 h-5 text-white" />
              </div>
              <span className="font-extrabold text-xl tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span></span>
            </div>

            <h1 className="text-3xl font-black text-[#1D2421] dark:text-[#F4EBDD] tracking-tight uppercase">CREATE ACCOUNT</h1>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] font-sans">Fill in your details below to activate your adaptive learning workspace.</p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-sans flex items-start space-x-2">
              <span className="font-bold flex-shrink-0">⚠️</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Full Name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  disabled={loading}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Username
              </label>
              <div className="relative">
                <AtSign className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  disabled={loading}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex_learner"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3.5" />
                <input
                  type="email"
                  required
                  disabled={loading}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@eduflow.ai"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#5C6660] absolute left-3.5 top-3.5" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  disabled={loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl pl-10 pr-11 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans disabled:opacity-60 transition-colors"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3 text-[#5C6660] hover:text-[#5C6660] dark:hover:text-[#F4EBDD] p-0.5 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]/85 mb-1.5 uppercase tracking-wider">
                Register As
              </label>
              <select
                value={role}
                disabled={loading}
                onChange={(e) => setRole(e.target.value as any)}
                className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl px-4 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-mono font-bold disabled:opacity-60 transition-colors cursor-pointer"
              >
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs tracking-wider transition-all active:scale-[0.99] flex items-center justify-center space-x-2 shadow-lg shadow-[#253B35]/20 dark:shadow-[#E76F45]/20 disabled:opacity-60 disabled:cursor-not-allowed interactive-btn hover-lift"
            >
              {getSubmitButtonLabel()}
            </button>
          </form>

          {/* Privacy & Security Badge */}
          <div className="p-4 bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-xl text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] space-y-1">
            <div className="flex items-center space-x-1.5 font-bold text-[#E76F45] dark:text-[#E6A65D]">
              <ShieldCheck className="w-4 h-4" />
              <span>SECURE • ON-DEVICE VISION PROCESSING</span>
            </div>
            <p className="font-sans text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Raw video feeds remain strictly on your local browser. No video pixels are ever stored or transmitted.</p>
          </div>

          <div className="text-center text-xs text-[#5C6660] dark:text-[#A39B8E] pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
            Already have an account?{' '}
            <Link to="/login" className="text-[#E76F45] dark:text-[#E6A65D] font-bold hover:underline">
              Sign in here
            </Link>
          </div>
        </div>
      )}
    </div>

      {/* Right Side (55% Warm Graphite Editorial Stage) */}
      <div className="lg:w-[55%] relative bg-[#121413] hidden lg:flex flex-col justify-between p-14 overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 22% 20%, rgba(231,111,69,0.22) 0%, transparent 50%), radial-gradient(circle at 80% 75%, rgba(217,164,65,0.16) 0%, transparent 55%), linear-gradient(155deg, #171A18 0%, #121413 100%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#121413] via-[#1C1F1D]/70 to-[#121413]/40" />

        <div className="relative z-10 flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-[#253B35] dark:bg-[#E76F45] shadow-md shadow-[#253B35]/30 dark:shadow-[#E76F45]/30 flex items-center justify-center">
            <BrainCircuit className="w-5 h-5 text-white" />
          </div>
          <span className="font-extrabold text-xl tracking-tight text-white font-sans">
            Edu<span className="text-[#E6A65D]">Flow</span>
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <Card3D
            perspective={1000}
            maxTiltX={6}
            maxTiltY={6}
            glareMaxOpacity={0.25}
          >
            <div className="p-6 rounded-2xl bg-[#1C1F1D]/90 backdrop-blur-xl card-3d-shadow-lg border border-[#2C312E] space-y-4">
              <div className="flex items-center justify-between border-b border-[#2C312E] pb-3" style={{ transform: 'translateZ(15px)' }}>
                <span className="px-2.5 py-1 rounded-full bg-[#242825] border border-[#2C312E] text-[#E6A65D] text-[10px] font-mono font-bold uppercase tracking-widest">
                  PRIVACY-BY-DESIGN
                </span>
                <span className="text-[10px] font-mono text-emerald-400 flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>CLIENT-SIDE MEDIA PIPE</span>
                </span>
              </div>
              <h2 className="text-2xl md:text-3xl font-extrabold text-white leading-tight tracking-tight" style={{ transform: 'translateZ(20px)' }}>
                Create Your Adaptive Workspace
              </h2>
              <p className="text-xs text-[#F4EBDD]/85 leading-relaxed font-sans" style={{ transform: 'translateZ(10px)' }}>
                Join learners benefiting from privacy-first vision telemetry and adaptive generative AI tutoring.
              </p>
            </div>
          </Card3D>
        </div>
      </div>

    </div>
  );
};
