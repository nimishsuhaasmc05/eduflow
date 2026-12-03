import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { User } from '../types';
import { authApi, getStoredToken as getApiStoredToken, setStoredToken } from '../services/api';
import { firebaseAuth } from '../config/firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { logoutFirebase, waitForFirebaseAuth } from '../services/firebaseAuth';

export const getStoredToken = (): string => {
  return getApiStoredToken() || '';
};

interface AuthContextType {
  user: User | null;
  firebaseUser: FirebaseUser | null;
  isEmailVerified: boolean;
  loading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  updateUser: (updated: Partial<User>) => void;
  setIsEmailVerified: (verified: boolean) => void;
  checkVerificationStatus: () => Promise<boolean>;
  getStoredToken: () => string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    // Firebase Auth Observer
    const unsubscribe = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        setIsEmailVerified(fbUser.emailVerified);
        const currentUser = userRef.current;
        // If Firebase confirms verified but local backend user is still not verified, sync to backend
        if (fbUser.emailVerified && currentUser && !currentUser.is_verified) {
          try {
            const idToken = await fbUser.getIdToken(true);
            await authApi.verifyFirebaseEmail(fbUser.email || currentUser.email, idToken);
            const fresh = await authApi.getMe();
            setUser(fresh);
          } catch (e) {
            console.warn("Background Firebase verification sync note:", e);
          }
        }
      }
    });

    const fetchMe = async () => {
      const token = getStoredToken();
      if (token) {
        try {
          const userData = await authApi.getMe();
          setUser(userData);
          if (typeof userData.is_verified === 'boolean') {
            setIsEmailVerified(userData.is_verified);
          }
        } catch (e) {
          console.warn("Failed to validate PostgreSQL session token:", e);
          authApi.logout();
          setUser(null);
        }
      } else {
        setUser(null);
      }
      setLoading(false);
    };

    fetchMe();

    const handleAuthExpired = () => {
      authApi.logout();
      setUser(null);
      setLoading(false);
    };

    window.addEventListener('eduflow:auth-expired', handleAuthExpired);

    return () => {
      unsubscribe();
      window.removeEventListener('eduflow:auth-expired', handleAuthExpired);
    };
  }, []);

  const login = (token: string, userData: User) => {
    if (token) {
      setStoredToken(token);
    }
    setUser(userData);
    setLoading(false);
    setIsEmailVerified(userData.is_verified ?? true);
  };

  const logout = async () => {
    const backendLogout = authApi.logout();
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (e) {
      console.warn("Storage clear error on logout:", e);
    }
    setUser(null);
    setFirebaseUser(null);
    setIsEmailVerified(true);
    logoutFirebase().catch(() => {});
    await backendLogout;
  };

  const updateUser = (updated: Partial<User>) => {
    if (user) {
      setUser({ ...user, ...updated });
    }
  };

  /**
   * Refreshes Firebase user status by calling reload() to bypass local cache,
   * synchronizes verified status with PostgreSQL, and updates application context.
   */
  const checkVerificationStatus = async (): Promise<boolean> => {
    await waitForFirebaseAuth();
    const currentFbUser = firebaseAuth.currentUser;
    if (currentFbUser) {
      await currentFbUser.reload();
      const verified = currentFbUser.emailVerified;
      setIsEmailVerified(verified);

      if (verified) {
        try {
          const idToken = await currentFbUser.getIdToken(true);
          const syncRes = await authApi.verifyFirebaseEmail(currentFbUser.email || userRef.current?.email || '', idToken);
          if (syncRes?.access_token) {
            setStoredToken(syncRes.access_token);
          }
          if (syncRes?.user) {
            setUser(syncRes.user);
            return Boolean(syncRes.user.is_verified);
          }
          const freshUser = await authApi.getMe();
          setUser(freshUser);
          return Boolean(freshUser?.is_verified);
        } catch (e) {
          console.warn("Failed to sync Firebase verification status to backend:", e);
          return false;
        }
      }
      return false;
    }

    // Fallback: If no Firebase session is active, check PostgreSQL backend directly
    try {
      const freshUser = await authApi.getMe();
      if (freshUser) {
        setUser(freshUser);
        const verified = freshUser.is_verified ?? true;
        setIsEmailVerified(verified);
        return verified;
      }
    } catch (e) {
      console.warn("Failed to check backend verification:", e);
    }

    return false;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        isEmailVerified,
        loading,
        login,
        logout,
        updateUser,
        setIsEmailVerified,
        checkVerificationStatus,
        getStoredToken
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
