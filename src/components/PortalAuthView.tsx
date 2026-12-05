import React, { useState } from 'react';
import {
  Building2,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
  User,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import {
  completeCustomerPasswordSetup,
  isFirestoreCloudActive,
  signInCustomerWithGoogle,
  signInStaffWithGoogle,
} from '../lib/firestoreStore';
import type { AuthSessionUser } from '../types/cms';
import { useToast } from './ui/ToastAndPrimitives';

interface PortalAuthViewProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: (user: AuthSessionUser) => void;
}

type AuthMode = 'login' | 'signup' | 'staff';

export function PortalAuthView({ darkMode, onToggleDark, onAuthenticated }: PortalAuthViewProps) {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Customer Login state (empty — zero prefilled mock accounts)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Staff Login state (empty — zero prefilled mock accounts)
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  // Customer Sign Up state
  const [regName, setRegName] = useState('');
  const [regContact, setRegContact] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regOutlet, setRegOutlet] = useState('');
  const [regAddress, setRegAddress] = useState('');

  // Mandatory First-Time Google Sign-In "Create Password" screen
  const [pendingGoogleUser, setPendingGoogleUser] = useState<AuthSessionUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupCompany, setSetupCompany] = useState('');

  const handleCustomerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: AuthSessionUser }>(
        '/api/auth/customer/login',
        { method: 'POST', body: JSON.stringify({ email, password }) }
      );
      setAuthToken(data.token);
      if (data.user.needsPasswordSetup) {
        setPendingGoogleUser(data.user);
        setSetupCompany(data.user.name);
      } else {
        pushToast(`Signed in as ${data.user.name}`, 'success');
        onAuthenticated(data.user);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed. Try Sign in with Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomerRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: AuthSessionUser }>(
        '/api/auth/customer/register',
        {
          method: 'POST',
          body: JSON.stringify({
            name: regName,
            contactPerson: regContact,
            phone: regPhone,
            email: regEmail,
            password: regPassword,
            outletName: regOutlet,
            outletAddress: regAddress,
          }),
        }
      );
      setAuthToken(data.token);
      pushToast('Account ready. Welcome to Prestair Portal.', 'success');
      onAuthenticated(data.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomerGoogleSignIn = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const user = await signInCustomerWithGoogle();
      if (user.needsPasswordSetup) {
        setPendingGoogleUser(user);
        setSetupCompany(user.name);
        pushToast('Gmail verified. Create your password to continue.', 'info');
      } else {
        pushToast(`Welcome back, ${user.name}`, 'success');
        onAuthenticated(user);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google sign-in popup was closed or blocked. Please allow popups and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStaffGoogleSignIn = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const user = await signInStaffWithGoogle();
      pushToast(`Signed in as ${user.name} (${user.role})`, 'success');
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Staff Google sign-in failed. Ensure your Gmail is registered in Staff Management.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePasswordSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (newPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      if (isFirestoreCloudActive()) {
        const updatedUser = await completeCustomerPasswordSetup({
          password: newPassword,
          phone: setupPhone,
          companyName: setupCompany,
        });
        pushToast('Password saved to cloud. Your devices are ready.', 'success');
        setPendingGoogleUser(null);
        onAuthenticated(updatedUser);
      } else {
        const data = await apiRequest<{ token: string; user: AuthSessionUser }>(
          '/api/auth/customer/create-password',
          {
            method: 'POST',
            body: JSON.stringify({
              password: newPassword,
              phone: setupPhone,
              companyName: setupCompany,
            }),
          }
        );
        setAuthToken(data.token);
        pushToast('Password saved. All your devices are ready.', 'success');
        setPendingGoogleUser(null);
        onAuthenticated(data.user);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save password.');
    } finally {
      setLoading(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: AuthSessionUser }>(
        '/api/auth/staff/login',
        { method: 'POST', body: JSON.stringify({ email: staffEmail, password: staffPassword }) }
      );
      setAuthToken(data.token);
      pushToast(`Signed in as ${data.user.name}`, 'success');
      onAuthenticated(data.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Staff sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  // First-Time Gmail -> Mandatory Create Password Screen
  if (pendingGoogleUser) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl btn-3d-primary flex items-center justify-center font-display font-bold text-sm">
              PS
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              Prestair System LLP
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="btn-3d-secondary rounded-xl p-2.5 min-h-[42px] min-w-[42px] flex items-center justify-center"
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-700" />}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md milk-card rounded-2xl p-6 sm:p-8 space-y-5">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Create Password
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                First visit for{' '}
                <span className="font-semibold text-blue-700 dark:text-blue-400">
                  {pendingGoogleUser.email}
                </span>
              </p>
            </div>
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleCompletePasswordSetup} className="space-y-3.5">
              <div>
                <label htmlFor="setup-company" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Company / Party Name
                </label>
                <input
                  id="setup-company"
                  type="text"
                  required
                  value={setupCompany}
                  onChange={(e) => setSetupCompany(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="setup-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Mobile Number
                </label>
                <input
                  id="setup-phone"
                  type="tel"
                  required
                  placeholder="10-digit mobile"
                  value={setupPhone}
                  onChange={(e) => setSetupPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="setup-pw" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  New Password
                </label>
                <input
                  id="setup-pw"
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="setup-pw-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Password
                </label>
                <input
                  id="setup-pw-confirm"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="btn-3d-primary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[46px]"
              >
                {loading ? 'Saving...' : 'Save Password & Open Portal'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Clean Minimal Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
        <a
          href="#top"
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          Prestair System LLP
        </a>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-2 min-h-[40px] whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-700" />}
            <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Single Unified Login / Sign Up Dashboard */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-lg space-y-5">
          <div className="text-center space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Complaint Management System
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Prestair System LLP · +91-98110-01001
            </p>
          </div>

          {/* Unified Glossy Milky Auth Card */}
          <section className="milk-card rounded-2xl p-5 sm:p-7 space-y-5">
            {/* 3-Mode Glossy Tab Switcher: Login | Sign Up | Staff */}
            <div
              role="tablist"
              aria-label="Account access mode"
              className="grid grid-cols-3 gap-1.5 p-1.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                }}
                className={`rounded-lg py-2.5 px-2 text-xs sm:text-sm font-semibold min-h-[44px] flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  mode === 'login'
                    ? 'btn-3d-primary'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Wrench className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                Customer Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => {
                  setMode('signup');
                  setErrorMsg('');
                }}
                className={`rounded-lg py-2.5 px-2 text-xs sm:text-sm font-semibold min-h-[44px] flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  mode === 'signup'
                    ? 'btn-3d-success'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                Sign Up
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'staff'}
                onClick={() => {
                  setMode('staff');
                  setErrorMsg('');
                }}
                className={`rounded-lg py-2.5 px-2 text-xs sm:text-sm font-semibold min-h-[44px] flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  mode === 'staff'
                    ? 'btn-3d-primary'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                Staff Portal
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            {/* TAB 1: CUSTOMER SIGN IN */}
            {mode === 'login' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleCustomerGoogleSignIn}
                  disabled={loading}
                  className="btn-3d-primary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[48px] flex items-center justify-center gap-2.5"
                >
                  <KeyRound className="h-4 w-4" />
                  {loading ? 'Connecting...' : 'Sign in with Google (Gmail)'}
                </button>

                <div className="relative py-0.5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">or sign in with email</span>
                  </div>
                </div>

                <form onSubmit={handleCustomerLogin} className="space-y-3.5">
                  <div>
                    <label htmlFor="cust-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="cust-email"
                        type="email"
                        required
                        placeholder="you@gmail.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[46px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="cust-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="cust-password"
                        type="password"
                        required
                        placeholder="Enter password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[46px]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-3d-secondary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[46px]"
                  >
                    {loading ? 'Signing in...' : 'Sign In to Customer Portal'}
                  </button>
                </form>
              </div>
            )}

            {/* TAB 2: CUSTOMER SIGN UP */}
            {mode === 'signup' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleCustomerGoogleSignIn}
                  disabled={loading}
                  className="btn-3d-success w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[46px] flex items-center justify-center gap-2.5"
                >
                  <KeyRound className="h-4 w-4" />
                  Continue with Google (Gmail)
                </button>

                <div className="relative py-0.5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">or register with details</span>
                  </div>
                </div>

                <form onSubmit={handleCustomerRegister} className="space-y-3.5">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Company / Party Name *
                      </label>
                      <div className="relative">
                        <Building2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reg-name"
                          type="text"
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm min-h-[44px]"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="reg-contact" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Contact Person *
                      </label>
                      <div className="relative">
                        <User className="h-4 w-4 text-emerald-600 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reg-contact"
                          type="text"
                          required
                          value={regContact}
                          onChange={(e) => setRegContact(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Mobile Number *
                      </label>
                      <div className="relative">
                        <Phone className="h-4 w-4 text-emerald-600 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reg-phone"
                          type="tel"
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm min-h-[44px]"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Gmail / Email *
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-outlet" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Outlet Name
                      </label>
                      <input
                        id="reg-outlet"
                        type="text"
                        value={regOutlet}
                        onChange={(e) => setRegOutlet(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Create Password *
                      </label>
                      <input
                        id="reg-pass"
                        type="password"
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-address" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Outlet Address
                    </label>
                    <input
                      id="reg-address"
                      type="text"
                      value={regAddress}
                      onChange={(e) => setRegAddress(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-3d-secondary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[46px]"
                  >
                    {loading ? 'Creating Account...' : 'Create Customer Account'}
                  </button>
                </form>
              </div>
            )}

            {/* TAB 3: STAFF LOGIN (Real-Time Firestore Cloud Google Sign-In) */}
            {mode === 'staff' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleStaffGoogleSignIn}
                  disabled={loading}
                  className="btn-3d-primary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[48px] flex items-center justify-center gap-2.5"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {loading ? 'Connecting to Cloud...' : 'Sign in with Google (Staff / Admin)'}
                </button>

                <div className="relative py-0.5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">or staff credentials</span>
                  </div>
                </div>

                <form onSubmit={handleStaffLogin} className="space-y-3.5">
                  <div>
                    <label htmlFor="staff-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Staff Email
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staff-email"
                        type="email"
                        required
                        placeholder="staff@prestairsystem.com"
                        value={staffEmail}
                        onChange={(e) => setStaffEmail(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[46px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="staff-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staff-password"
                        type="password"
                        required
                        placeholder="Enter password"
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[46px]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-3d-secondary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[46px]"
                  >
                    {loading ? 'Signing in...' : 'Sign In to Staff Portal'}
                  </button>
                </form>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
