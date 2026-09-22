import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { UserRole, AuthUser } from '../types';

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  role: UserRole | null;
  isDoctor: boolean;
  isReceptionist: boolean;
  isLoginModalOpen: boolean;
  setIsLoginModalOpen: (open: boolean) => void;
  loginWithGoogle: (details?: { name?: string; email?: string; avatar?: string }) => void;
  loginWithKey: (key: string, doctorName?: string) => { success: boolean; message: string };
  loginAsReceptionist: (name?: string) => void;
  logout: () => void;
  switchRole: (role: UserRole) => void;
}

const VALID_DOCTOR_KEYS = [
  'DR-2026',
  'DOCTOR77',
  'KULKARNI100',
  'SANJEEVANI2026',
  'HOMOEO99'
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const saved = localStorage.getItem('homoeo_auth_user');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved user', e);
      }
    }
    // FRESH SESSION: Starts as null so the user sees the fresh login screen!
    return null;
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  useEffect(() => {
    if (user) {
      localStorage.setItem('homoeo_auth_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('homoeo_auth_user');
    }
  }, [user]);

  const loginWithGoogle = (details?: { name?: string; email?: string; avatar?: string }) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    
    const email = details?.email?.trim() || 'dr.kulkarni.homoeo@gmail.com';
    let name = details?.name?.trim();
    if (!name) {
      // derive nice name from email
      const prefix = email.split('@')[0];
      name = 'Dr. ' + prefix.replace(/[._]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }
    
    const avatar = details?.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

    const newUser: AuthUser = {
      id: `doc-google-${Date.now()}`,
      name,
      role: 'doctor',
      email,
      avatar,
      loginMethod: 'google',
      loginTime: timeStr,
    };
    setUser(newUser);
    setIsLoginModalOpen(false);
  };

  const loginWithKey = (key: string, doctorName?: string): { success: boolean; message: string } => {
    const cleanKey = key.trim().toUpperCase();
    if (VALID_DOCTOR_KEYS.includes(cleanKey)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const name = doctorName?.trim() || 'Dr. A. K. Kulkarni';

      const newUser: AuthUser = {
        id: `doc-key-${Date.now()}`,
        name,
        role: 'doctor',
        email: `${cleanKey.toLowerCase()}@clinic.internal`,
        avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80',
        loginMethod: 'key',
        loginTime: timeStr,
      };
      setUser(newUser);
      setIsLoginModalOpen(false);
      return { success: true, message: 'Doctor authenticated successfully via Master Key.' };
    }
    return { success: false, message: 'Invalid Doctor Security Key. Please use DR-2026 or DOCTOR77.' };
  };

  const loginAsReceptionist = (name?: string) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    const staffName = name?.trim() || 'Pooja (Front Desk)';

    const newUser: AuthUser = {
      id: `rec-${Date.now()}`,
      name: staffName,
      role: 'receptionist',
      email: 'reception.sanjeevani@gmail.com',
      avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80',
      loginMethod: 'receptionist',
      loginTime: timeStr,
    };
    setUser(newUser);
    setIsLoginModalOpen(false);
  };

  const logout = () => {
    // Clear session so user goes back to fresh login screen
    localStorage.removeItem('homoeo_auth_user');
    setUser(null);
  };

  const switchRole = (newRole: UserRole) => {
    if (newRole === 'doctor') {
      setIsLoginModalOpen(true);
    } else {
      loginAsReceptionist();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        role: user ? user.role : null,
        isDoctor: user?.role === 'doctor',
        isReceptionist: user?.role === 'receptionist',
        isLoginModalOpen,
        setIsLoginModalOpen,
        loginWithGoogle,
        loginWithKey,
        loginAsReceptionist,
        logout,
        switchRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
