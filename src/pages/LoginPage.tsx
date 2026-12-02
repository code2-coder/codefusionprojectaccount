import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../stores/AppContext';
import { Button, Card, Field, ModalDialog, inputClass } from '../components/UiPrimitives';
import type { UserSession } from '@shared/types';

export function LoginPage() {
  const { activeBusiness, customLogoDataUri, defaultLogoDataUri, setSessionDirect, reloadBootstrap, openCreateAccount, notify } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Recovery Modal
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recUsername, setRecUsername] = useState('');
  const [recQuestion, setRecQuestion] = useState<string | null>(null);
  const [recAnswer, setRecAnswer] = useState('');
  const [recKey, setRecKey] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recError, setRecError] = useState('');

  const logoSrc = customLogoDataUri || defaultLogoDataUri;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const session = await api.login<UserSession>(username, password);
      setSessionDirect(session);
      await reloadBootstrap();
      notify('success', 'Signed In', `Welcome back, ${session.fullName}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookupRecovery = async () => {
    setRecError('');
    try {
      const info = await api.getRecoveryQuestion(recUsername);
      setRecQuestion(info.question);
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Unable to find user.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    try {
      const res = await api.recoverPassword({
        username: recUsername,
        recoveryKey: recKey || undefined,
        recoveryAnswer: recAnswer || undefined,
        newPassword: recNewPassword,
      });
      setRecoverOpen(false);
      notify(
        'success',
        'Password Reset Successful',
        res.newRecoveryKey ? `New recovery key generated: ${res.newRecoveryKey}` : 'You can now sign in with your new password.'
      );
      setUsername(recUsername);
      setPassword('');
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Recovery failed.');
    }
  };

  return (
    <main className="min-h-screen bg-[#FFFFFF] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">
        <Card className="p-7">
          <div className="flex flex-col items-center text-center mb-6">
            {logoSrc && (
              <img
                src={logoSrc}
                alt="Code Fusion Projects"
                className="w-32 h-32 object-contain mb-3"
              />
            )}
            <h1 className="text-lg font-bold text-[#111111] m-0">
              {activeBusiness?.name || 'Code Fusion Projects'}
            </h1>
          </div>

          {errorMsg && (
            <div role="alert" className="mb-4 p-3 rounded border border-[#991B1B] bg-[#FEF2F2] text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            <Field label="Username" htmlFor="login-username" required>
              <input
                id="login-username"
                name="username"
                className={inputClass}
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </Field>

            <Field label="Password" htmlFor="login-password" required>
              <div className="relative flex items-center">
                <input
                  id="login-password"
                  name="password"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="current-password"
                  className={`${inputClass} pr-10`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-pressed={showPwd}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2 p-1.5 text-[#6B7280] hover:text-[#111111] cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </Field>

            <Button type="submit" size="lg" disabled={submitting} className="w-full mt-1">
              <Lock className="w-4 h-4" aria-hidden="true" />
              {submitting ? 'Signing In...' : 'Sign In'}
            </Button>
          </form>

          <div className="mt-5 pt-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={openCreateAccount}
              className="text-[#111111] font-medium underline hover:no-underline cursor-pointer bg-transparent border-0 p-0"
            >
              Create Business Account
            </button>
            <button
              type="button"
              onClick={() => {
                setRecUsername(username);
                setRecQuestion(null);
                setRecError('');
                setRecoverOpen(true);
              }}
              className="text-[#111111] font-medium underline hover:no-underline cursor-pointer bg-transparent border-0 p-0"
            >
              Forgot Password?
            </button>
          </div>
        </Card>
      </div>

      <ModalDialog
        open={recoverOpen}
        onClose={() => setRecoverOpen(false)}
        title="Offline Password Recovery"
        size="sm"
      >
        <form onSubmit={handleResetPassword} className="flex flex-col gap-3">
          {recError && (
            <div role="alert" className="p-2.5 rounded border border-[#991B1B] bg-[#FEF2F2] text-xs text-[#991B1B]">
              {recError}
            </div>
          )}
          <Field label="Username" htmlFor="rec-username" required>
            <div className="flex gap-2">
              <input
                id="rec-username"
                className={inputClass}
                value={recUsername}
                onChange={(e) => setRecUsername(e.target.value)}
                required
              />
              <Button variant="secondary" size="sm" onClick={handleLookupRecovery}>
                Verify
              </Button>
            </div>
          </Field>

          {recQuestion && (
            <Field label={`Security Question: ${recQuestion}`} htmlFor="rec-answer">
              <input
                id="rec-answer"
                className={inputClass}
                value={recAnswer}
                onChange={(e) => setRecAnswer(e.target.value)}
                placeholder="Enter security answer"
              />
            </Field>
          )}

          <Field label="Or Recovery Key (CFP-XXXX-XXXX-XXXX)" htmlFor="rec-key">
            <input
              id="rec-key"
              className={inputClass}
              value={recKey}
              onChange={(e) => setRecKey(e.target.value)}
              placeholder="CFP-...."
            />
          </Field>

          <Field label="New Password" htmlFor="rec-new-pwd" required>
            <input
              id="rec-new-pwd"
              type="password"
              autoComplete="new-password"
              minLength={6}
              className={inputClass}
              value={recNewPassword}
              onChange={(e) => setRecNewPassword(e.target.value)}
              required
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRecoverOpen(false)}>Cancel</Button>
            <Button type="submit">
              <KeyRound className="w-4 h-4" aria-hidden="true" /> Reset Password
            </Button>
          </div>
        </form>
      </ModalDialog>
    </main>
  );
}
