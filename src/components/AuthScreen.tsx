import { useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Lock, Scale } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AppRuntimeStatus, UserProfile } from '../shared/types';

interface AuthScreenProps {
  status: AppRuntimeStatus | null;
  initialConfirmToken?: string;
  initialResetToken?: string;
  onAuthenticated: (user: UserProfile, preferredCaseId?: string) => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({
  status,
  initialConfirmToken,
  initialResetToken,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialResetToken ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'lawyer' | 'student' | 'researcher'>('lawyer');
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [localLink, setLocalLink] = useState<{ label: string; url: string } | null>(null);

  const handleConfirmToken = async (token: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/confirm', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      setNotice(res.message);
      setLocalLink(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setLocalLink(null);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await apiRequest<{
          user?: UserProfile;
          token?: string;
          message: string;
          localConfirmUrl?: string;
          requiresEmailConfirmation?: boolean;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, fullName, role }),
        });
        if (res.token && res.user && !res.requiresEmailConfirmation) {
          setAuthToken(res.token);
          if (res.localConfirmUrl) {
            setNotice(res.message);
            setLocalLink({ label: 'Confirm email now', url: res.localConfirmUrl });
          }
          onAuthenticated(res.user);
        } else {
          setNotice(res.message);
          setMode('login');
        }
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string; localResetUrl?: string }>('/api/auth/forgot', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
        if (res.localResetUrl) {
          const parsed = new URL(res.localResetUrl);
          const tok = parsed.searchParams.get('reset') || '';
          setResetToken(tok);
          setLocalLink({ label: 'Open password reset form', url: res.localResetUrl });
        }
      } else if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, password }),
        });
        setNotice(res.message);
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete request.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string; caseId: string }>('/api/auth/demo', {
        method: 'POST',
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.caseId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open sample workspace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#F8F9F7]">
      {/* Left editorial chambers photograph */}
      <div className="relative hidden lg:flex lg:col-span-5 bg-[#132B21] overflow-hidden flex-col justify-between">
        <img
          src="/src/assets/images/caseleaf_chambers_hero_1798293244597.jpg"
          alt="Quiet Indian law chambers library in forest green timber and warm brass lighting"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E2018]/92 via-[#0E2018]/45 to-[#0E2018]/50" />

        <div className="relative z-10 p-10 flex items-center gap-3 text-white">
          <Scale className="w-5 h-5 text-[#D4B56A]" aria-hidden="true" />
          <span className="font-display text-2xl font-semibold tracking-tight">Caseleaf AI</span>
        </div>

        <div className="relative z-10 p-10 max-w-md space-y-4">
          <h1 className="font-display text-4xl font-semibold text-white leading-tight">
            Legal research grounded strictly in your record.
          </h1>
          <p className="text-[#E2EAE5] text-[15px] leading-relaxed">
            Built for Indian advocates, chambers, and law students. Every answer verifies its exact
            source quote, separates allegations from findings, and keeps each case strictly isolated.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#D4B56A]">
            <span>Verified citations</span>
            <span aria-hidden="true">·</span>
            <span>Scan review</span>
            <span aria-hidden="true">·</span>
            <span>English, Hindi & Hinglish</span>
          </div>
        </div>
      </div>

      {/* Right auth workspace form */}
      <div className="lg:col-span-7 flex flex-col justify-center items-center px-6 py-12 sm:px-12">
        <div className="w-full max-w-[440px]">
          {/* Mobile brand header */}
          <div className="flex lg:hidden items-center gap-2.5 mb-8 text-[#132B21]">
            <Scale className="w-5 h-5 text-[#96732C]" aria-hidden="true" />
            <span className="font-display text-2xl font-semibold tracking-tight">Caseleaf AI</span>
          </div>

          {initialConfirmToken && (
            <div className="mb-6 p-4 bg-white border border-[#E1E6E0] rounded-lg flex items-center justify-between gap-4">
              <div className="text-sm text-[#18221D]">
                Click to confirm your email address for Caseleaf AI.
              </div>
              <button
                type="button"
                onClick={() => handleConfirmToken(initialConfirmToken)}
                disabled={busy}
                className="px-3.5 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F] transition-colors whitespace-nowrap shrink-0"
              >
                Confirm email
              </button>
            </div>
          )}

          <div className="mb-7">
            <h2 className="font-display text-3xl font-semibold text-[#132B21] mb-2">
              {mode === 'login' && 'Sign in to your chambers'}
              {mode === 'register' && 'Create your research account'}
              {mode === 'forgot' && 'Reset your password'}
              {mode === 'reset' && 'Choose a new password'}
            </h2>
            <p className="text-sm text-[#526058]">
              {status?.mode === 'supabase'
                ? 'Protected with Supabase Auth and private case storage.'
                : 'Local workspace mode active. Accounts and cases stay strictly isolated per user.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-sm text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="mb-5 p-3.5 bg-[#F4F7F5] border border-[#C6D8CC] rounded-md text-sm text-[#132B21] space-y-2">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1B4D3E] mt-0.5 shrink-0" aria-hidden="true" />
                <span>{notice}</span>
              </div>
              {localLink && (
                <button
                  type="button"
                  onClick={() => {
                    const parsed = new URL(localLink.url);
                    const cTok = parsed.searchParams.get('confirm');
                    const rTok = parsed.searchParams.get('reset');
                    if (cTok) void handleConfirmToken(cTok);
                    if (rTok) {
                      setResetToken(rTok);
                      setMode('reset');
                    }
                  }}
                  className="text-xs font-medium text-[#1B4D3E] underline hover:text-[#143B2F]"
                >
                  {localLink.label}
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="full-name" className="block text-xs font-medium text-[#18221D] mb-1.5">
                    Full name
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Adv. Ananya Deshmukh"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#CFD7D0] rounded-md text-[#18221D] placeholder:text-[#8A9890] focus:border-[#1B4D3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#18221D] mb-1.5">
                    Workspace profile
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-[#EAEFEA] rounded-md">
                    {(['lawyer', 'student', 'researcher'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setRole(opt)}
                        className={`py-1.5 text-xs font-medium rounded capitalize transition-colors whitespace-nowrap ${
                          role === opt
                            ? 'bg-white text-[#132B21] shadow-xs'
                            : 'text-[#526058] hover:text-[#132B21]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#18221D] mb-1.5">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@chambers.in"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#CFD7D0] rounded-md text-[#18221D] placeholder:text-[#8A9890] focus:border-[#1B4D3E]"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="text-xs font-medium text-[#18221D]">
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                      }}
                      className="text-xs text-[#1B4D3E] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-[#CFD7D0] rounded-md text-[#18221D] placeholder:text-[#8A9890] focus:border-[#1B4D3E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#526058] hover:text-[#132B21]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 bg-[#1B4D3E] hover:bg-[#143B2F] disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors flex items-center justify-center gap-2"
            >
              <span>
                {busy
                  ? 'Please wait…'
                  : mode === 'login'
                  ? 'Sign in'
                  : mode === 'register'
                  ? 'Create account'
                  : mode === 'forgot'
                  ? 'Send reset link'
                  : 'Update password'}
              </span>
              {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </button>
          </form>

          {/* Toggle between login & register */}
          <div className="mt-5 text-center text-sm text-[#526058]">
            {mode === 'login' ? (
              <>
                New to Caseleaf AI?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className="font-medium text-[#1B4D3E] hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="font-medium text-[#1B4D3E] hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>

          <div className="my-7 flex items-center gap-3">
            <div className="flex-1 h-px bg-[#E1E6E0]" />
            <span className="text-xs text-[#6B7A71]">or explore immediately</span>
            <div className="flex-1 h-px bg-[#E1E6E0]" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleOpenDemo}
            className="w-full py-2.5 px-4 bg-white hover:bg-[#F2F4F0] border border-[#CFD7D0] text-[#132B21] text-sm font-medium rounded-md transition-colors"
          >
            Open fictional sample case
          </button>
          <p className="mt-3 text-[12px] text-[#6B7A71] flex items-start gap-1.5 leading-relaxed">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#96732C]" aria-hidden="true" />
            <span>
              Opens a private guest session with <em>Kaveri Textiles v. Orion Cold Chain</em>,
              containing contradictory notices, blank pricing, and a timestamped transcript.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
