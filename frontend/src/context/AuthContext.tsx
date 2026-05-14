import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  authApi,
  type AuthPayload,
  type GoogleAuthPayload,
  type FacebookAuthPayload,
  type DiscordAuthPayload,
} from '../lib/api';
import type { Profile } from '../types/database';

interface SessionUser {
  id: string;
  email: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<AuthPayload>;
  signInWithGoogle: (payload: GoogleAuthPayload) => Promise<AuthPayload>;
  signInWithFacebook: (payload: FacebookAuthPayload) => Promise<AuthPayload>;
  signInWithDiscord: (payload: DiscordAuthPayload) => Promise<AuthPayload>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const applySession = (session: AuthPayload) => {
    setUser(session.user);
    setProfile(session.profile);
  };

  const refreshProfile = async () => {
    const session = await authApi.me();
    applySession(session);
  };

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        const session = await authApi.me();
        if (active) {
          applySession(session);
        }
      } catch {
        if (active) {
          setUser(null);
          setProfile(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    bootstrap();

    return () => {
      active = false;
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const session = await authApi.login(email, password);
    applySession(session);
    return session;
  };

  const signInWithGoogle = async (payload: GoogleAuthPayload) => {
    const session = await authApi.googleAuth(payload);
    applySession(session);
    return session;
  };

  const signInWithFacebook = async (payload: FacebookAuthPayload) => {
    const session = await authApi.facebookAuth(payload);
    applySession(session);
    return session;
  };

  const signInWithDiscord = async (payload: DiscordAuthPayload) => {
    const session = await authApi.discordAuth(payload);
    applySession(session);
    return session;
  };

  const signOut = async () => {
    await authApi.logout();
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, profile, loading, signIn, signInWithGoogle, signInWithFacebook, signInWithDiscord, signOut, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
