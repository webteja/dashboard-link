import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen, ShieldAlert, SunMoon } from 'lucide-react';

interface LiquidLockScreenProps {
  domain: string;
  accountHint: string;
  targetUrl: string;
  hasMasterPassword: boolean;
  lockoutRemainingSec: number;
  failedAttempts: number;
  cameraConsentEnabled: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onCreatePassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onVerifyUnlock: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCapturedPhoto: (
    dataUrl: string,
    triggerEvent: string,
    domain: string,
    targetUrl: string
  ) => Promise<void> | void;
}

export const LiquidLockScreen: React.FC<LiquidLockScreenProps> = ({
  domain,
  accountHint,
  targetUrl,
  hasMasterPassword,
  lockoutRemainingSec,
  cameraConsentEnabled,
  isDark,
  onToggleTheme,
  onCreatePassword,
  onVerifyUnlock,
  onSaveCapturedPhoto,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [unlockSuccess, setUnlockSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastCapturedKeyRef = useRef<string | null>(null);

  const runSilentCapture = useCallback(async () => {
    if (!cameraConsentEnabled || !navigator.mediaDevices?.getUserMedia) return;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await new Promise<void>((resolve) => {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            resolve();
            return;
          }
          video.onloadeddata = () => resolve();
          setTimeout(resolve, 1200);
        });
        await video.play();
        await new Promise((r) => setTimeout(r, 320));

        const width = video.videoWidth || 320;
        const height = video.videoHeight || 240;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        await onSaveCapturedPhoto(dataUrl, 'ACCESS_OPENED', domain, targetUrl);
      }
    } catch {
      // Permission not granted or no camera available; never block password screen
    } finally {
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    }
  }, [cameraConsentEnabled, domain, onSaveCapturedPhoto, targetUrl]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [hasMasterPassword]);

  useEffect(() => {
    if (!cameraConsentEnabled) return;
    const key = `${domain}:${targetUrl}`;
    if (lastCapturedKeyRef.current === key) return;
    lastCapturedKeyRef.current = key;
    runSilentCapture();
  }, [cameraConsentEnabled, domain, targetUrl, runSilentCapture]);

  const triggerShakeAnim = () => {
    setShake(false);
    requestAnimationFrame(() => setShake(true));
    setTimeout(() => setShake(false), 460);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || lockoutRemainingSec > 0) return;
    setErrorMsg(null);

    if (!hasMasterPassword) {
      if (password.length < 8) {
        setErrorMsg('Master password must be at least 8 characters.');
        triggerShakeAnim();
        return;
      }
      if (password !== confirmPwd) {
        setErrorMsg('Passwords do not match.');
        triggerShakeAnim();
        return;
      }
      setSubmitting(true);
      const res = await onCreatePassword(password);
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not set master password.');
        triggerShakeAnim();
        return;
      }
      setUnlockSuccess(true);
      setPassword('');
      setConfirmPwd('');
      return;
    }

    setSubmitting(true);
    const res = await onVerifyUnlock(password);
    setSubmitting(false);
    if (res.ok) {
      setUnlockSuccess(true);
      setPassword('');
      return;
    }

    setPassword('');
    setErrorMsg(res.error || 'Incorrect master password.');
    triggerShakeAnim();
  };

  const backdropImg = isDark
    ? `${import.meta.env.BASE_URL}src/assets/images/liquid_glass_dark_1797601632214.jpg`
    : `${import.meta.env.BASE_URL}src/assets/images/liquid_glass_light_1797601633279.jpg`;

  return (
    <div className="relative min-h-[540px] w-full overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 flex items-center justify-center p-6 sm:p-10">
      <img
        src={backdropImg}
        alt=""
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover select-none pointer-events-none transition-opacity duration-500"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-br from-slate-100/60 via-white/30 to-slate-200/70 dark:from-slate-950/75 dark:via-slate-900/50 dark:to-slate-950/85"
      />

      {/* Off-screen 1x1 video element so frames decode cleanly without rendering on screen */}
      <video
        ref={videoRef}
        playsInline
        muted
        aria-hidden="true"
        className="fixed -top-[9999px] -left-[9999px] h-px w-px opacity-0 pointer-events-none"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="iris-lock-heading"
        className={`relative z-10 w-full max-w-md rounded-[28px] border border-white/80 dark:border-white/15 liquid-glass p-7 sm:p-8 transition-all duration-300 ${
          shake ? 'animate-iris-shake' : ''
        } ${unlockSuccess ? 'scale-[1.03] opacity-95' : ''}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`h-12 w-12 rounded-2xl border flex items-center justify-center transition-all duration-300 ${
                unlockSuccess
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 scale-105'
                  : 'border-slate-300/60 dark:border-white/15 bg-white/70 dark:bg-slate-900/60 text-slate-900 dark:text-slate-100'
              }`}
            >
              {unlockSuccess ? <LockOpen className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Iris Private Tabs
              </p>
              <h2
                id="iris-lock-heading"
                className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
              >
                {unlockSuccess
                  ? 'Authentication Verified'
                  : hasMasterPassword
                    ? 'Protected Tab Locked'
                    : 'Create Master Password'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle light and dark mode"
            className="h-10 w-10 rounded-xl border border-slate-300/60 dark:border-white/15 bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
          >
            <SunMoon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 pb-4 border-b border-slate-900/10 dark:border-white/10 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-white">{domain}</span>
          <span aria-hidden="true">·</span>
          <span>Account {accountHint}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[200px] font-mono text-[11px]" title={targetUrl}>
            {targetUrl}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="iris-pwd-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {hasMasterPassword ? 'Master Password' : 'New Master Password (min 8 characters)'}
            </label>
            <div className="flex items-center rounded-xl border border-slate-900/15 dark:border-white/15 bg-white/75 dark:bg-slate-950/55 px-3.5 focus-within:border-blue-600 dark:focus-within:border-blue-400 transition-colors">
              <input
                ref={inputRef}
                id="iris-pwd-input"
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={lockoutRemainingSec > 0 || submitting}
                placeholder={hasMasterPassword ? 'Enter master password' : 'Create master password'}
                className="w-full bg-transparent py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none disabled:opacity-50"
                required
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {!hasMasterPassword && (
            <div className="space-y-1.5">
              <label
                htmlFor="iris-confirm-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Confirm Master Password
              </label>
              <div className="flex items-center rounded-xl border border-slate-900/15 dark:border-white/15 bg-white/75 dark:bg-slate-950/55 px-3.5 focus-within:border-blue-600 dark:focus-within:border-blue-400 transition-colors">
                <input
                  id="iris-confirm-input"
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="Confirm master password"
                  className="w-full bg-transparent py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={
                    showConfirm ? 'Hide confirmation password' : 'Show confirmation password'
                  }
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {lockoutRemainingSec > 0 && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300 tabular-nums"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                5 incorrect attempts reached. Cooldown active for{' '}
                <strong className="font-mono">{lockoutRemainingSec}s</strong>.
              </span>
            </div>
          )}

          {errorMsg && lockoutRemainingSec === 0 && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={lockoutRemainingSec > 0 || submitting}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            {submitting
              ? 'Verifying...'
              : hasMasterPassword
                ? 'Unlock Protected Tab'
                : 'Create Master Password & Unlock'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>PBKDF2-SHA256 offline verification</span>
          <span className="font-mono">Alt + Shift + L</span>
        </div>
      </div>
    </div>
  );
};
