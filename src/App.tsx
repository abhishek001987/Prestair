/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect, useState } from 'react';
import { setAuthToken } from './lib/api';
import { signOutFirebase } from './lib/firebase';
import { stopRealtimeSync } from './lib/firestoreStore';
import type { AuthSessionUser } from './types/cms';
import { ErrorBoundary, ToastProvider } from './components/ui/ToastAndPrimitives';
import { PortalAuthView } from './components/PortalAuthView';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { StaffPortalLayout } from './components/staff/StaffPortalLayout';

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const handleSignOut = () => {
    setAuthToken(null);
    stopRealtimeSync();
    void signOutFirebase();
    setSessionUser(null);
  };

  return (
    <ErrorBoundary>
      <ToastProvider>
        {!sessionUser ? (
          <PortalAuthView
            darkMode={darkMode}
            onToggleDark={() => setDarkMode((d) => !d)}
            onAuthenticated={(user) => setSessionUser(user)}
          />
        ) : sessionUser.portal === 'customer' ? (
          <CustomerPortal
            user={sessionUser}
            darkMode={darkMode}
            onToggleDark={() => setDarkMode((d) => !d)}
            onSignOut={handleSignOut}
          />
        ) : (
          <StaffPortalLayout
            user={sessionUser}
            darkMode={darkMode}
            onToggleDark={() => setDarkMode((d) => !d)}
            onSignOut={handleSignOut}
          />
        )}
      </ToastProvider>
    </ErrorBoundary>
  );
}
