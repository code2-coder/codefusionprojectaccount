import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../stores/AppContext';
import { Button, Card, Field, inputClass } from '../components/UiPrimitives';

export function PinLockModal() {
  const { isLocked, unlockApp, session, logout, customLogoDataUri, defaultLogoDataUri } = useApp();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);

  if (!isLocked || !session) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setChecking(true);
    try {
      await api.verifyPin(pin);
      setPin('');
      unlockApp();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Invalid PIN or password.');
    } finally {
      setChecking(false);
    }
  };

  const logoSrc = customLogoDataUri || defaultLogoDataUri;

  return (
    <div className="fixed inset-0 z-50 bg-[#FFFFFF]/95 backdrop-blur-xs flex items-center justify-center p-6">
      <Card className="w-full max-w-sm p-6 flex flex-col gap-4">
        <div className="flex flex-col items-center text-center">
          {logoSrc && <img src={logoSrc} alt="Code Fusion Projects" className="w-16 h-16 object-contain mb-2" />}
          <h1 className="text-base font-bold text-[#111111] m-0">Session Locked</h1>
          <p className="text-xs text-[#6B7280] mt-1 mb-0">
            Signed in as <strong>{session.fullName}</strong> ({session.roleDisplayName})
          </p>
        </div>

        {err && (
          <div role="alert" className="p-2.5 rounded border border-[#991B1B] bg-[#FEF2F2] text-xs text-[#991B1B]">
            {err}
          </div>
        )}

        <form onSubmit={handleUnlock} className="flex flex-col gap-3">
          <Field label={session.hasPin ? 'Enter PIN (or Password)' : 'Enter Account Password'} htmlFor="pin-unlock-input" required>
            <input
              id="pin-unlock-input"
              type="password"
              autoFocus
              className={inputClass}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />
          </Field>
          <Button type="submit" disabled={checking} className="w-full">
            <Lock className="w-4 h-4" aria-hidden="true" />
            {checking ? 'Verifying...' : 'Unlock Workspace'}
          </Button>
          <Button variant="secondary" onClick={logout} className="w-full">
            Switch User / Sign Out
          </Button>
        </form>
      </Card>
    </div>
  );
}
