import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { config } from '@/lib/config';
import { supabase } from '@/lib/supabase';

const LOCAL_MODE_KEY = 'spin3d.session.local.v1';

export type AppSession =
  | { mode: 'cloud'; userId: string; email: string | null }
  | { mode: 'local' };

interface AuthContextValue {
  isLoading: boolean;
  session: AppSession | null;
  cloudAvailable: boolean;
  signIn(email: string, password: string): Promise<void>;
  /** Resolves to `true` when the project requires email confirmation before sign-in. */
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  continueOnDevice(): Promise<void>;
  signOut(): Promise<void>;
  /** Permanently deletes the cloud account and all its projects and files (server-side). */
  deleteAccount(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function fromSupabase(session: Session | null): AppSession | null {
  if (!session?.user) return null;
  return { mode: 'cloud', userId: session.user.id, email: session.user.email ?? null };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoading, setLoading] = useState(true);
  const [cloud, setCloud] = useState<AppSession | null>(null);
  const [localMode, setLocalMode] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [local, current] = await Promise.all([
        AsyncStorage.getItem(LOCAL_MODE_KEY),
        supabase ? supabase.auth.getSession().then((r) => r.data.session) : Promise.resolve(null),
      ]);
      if (!mounted) return;
      setLocalMode(local === '1');
      setCloud(fromSupabase(current));
      setLoading(false);
    })().catch(() => mounted && setLoading(false));

    const sub = supabase?.auth.onAuthStateChange((_event, s) => setCloud(fromSupabase(s)));
    return () => {
      mounted = false;
      sub?.data.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Cloud accounts are not configured for this build.');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Cloud accounts are not configured for this build.');
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const continueOnDevice = useCallback(async () => {
    await AsyncStorage.setItem(LOCAL_MODE_KEY, '1');
    setLocalMode(true);
  }, []);

  const signOut = useCallback(async () => {
    if (cloud && supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    await AsyncStorage.removeItem(LOCAL_MODE_KEY);
    setLocalMode(false);
    setCloud(null);
  }, [cloud]);

  const deleteAccount = useCallback(async () => {
    if (!cloud || !supabase) throw new Error('No cloud account is signed in.');
    const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
    if (error) {
      let message = 'Your account could not be deleted. Check your connection and try again.';
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = (await ctx.json().catch(() => null)) as { error?: { message?: string } } | null;
        if (body?.error?.message) message = body.error.message;
      } else if (error.name === 'FunctionsRelayError' || error.name === 'FunctionsFetchError') {
        message = 'The account service is not reachable. Check your connection and try again.';
      }
      throw new Error(message);
    }
    if (!(data as { deleted?: boolean } | null)?.deleted) throw new Error('Your account could not be deleted. Please try again.');
    // The user no longer exists on the server; clear the local session only.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    await AsyncStorage.removeItem(LOCAL_MODE_KEY);
    setLocalMode(false);
    setCloud(null);
  }, [cloud]);

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      // A signed-in cloud account always wins over on-device mode.
      session: cloud ?? (localMode ? { mode: 'local' } : null),
      cloudAvailable: config.isCloudConfigured,
      signIn,
      signUp,
      continueOnDevice,
      signOut,
      deleteAccount,
    }),
    [isLoading, cloud, localMode, signIn, signUp, continueOnDevice, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
