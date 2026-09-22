import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { UserRole, AuthUser } from '../types';

interface AuthContextType {
  user: AuthUser;
  role: UserRole;
  isDoctor: boolean;
  isReceptionist: boolean;
  isLoginModalOpen: boolean;
  setIsLoginModalOpen: (open: boolean) => void;
  loginWithGoogle: (details?: { name?: string; email?: string; avatar?: string }) => void;
  loginWithKey: (key: string) => { success: boolean; message: string };
  loginAsReceptionist: (name?: string) => void;
  logout: () => void;
  switchRole: (role: UserRole) => void;
}

// Default initial user (Doctor with Master Access)
const DEFAULT_DOCTOR_USER: AuthUser = {
  id: 'doc-001',
  name: 'Dr. A. K. Kulkarni',
  role: 'doctor',
  email: 'dr.kulkarni.homoeo@gmail.com',
  avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80',
  loginMethod: 'google',
  loginTime: '08:00 AM',
};

const DEFAULT_RECEPTIONIST_USER: AuthUser = {
  id: 'rec-001',
  name: 'Pooja (Front Desk)',
  role: 'receptionist',
  email: 'reception.sanjeevani@gmail.com',
  avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80',
  loginMethod: 'receptionist',
  loginTime: '08:30 AM',
};

const VALID_DOCTOR_KEYS = [
  'DR-2026',
  'DOCTOR77',
  'KULKARNI100',
  'SANJEEVANI2026',
  'HOMOEO99'
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser>(() => {
    const saved = localStorage.getItem('homoeo_auth_user');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved user', e);
      }
    }
    return DEFAULT_DOCTOR_USER;
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem('homoeo_auth_user', JSON.stringify(user));
  }, [user]);

  const loginWithGoogle = (details?: { name?: string; email?: string; avatar?: string }) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    
    const newUser: AuthUser = {
      id: `doc-google-${Date.now()}`,
      name: details?.name || 'Dr. A. K. Kulkarni',
      role: 'doctor',
      email: details?.email || 'dr.kulkarni.homoeo@gmail.com',
      avatar: details?.avatar || 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80',
      loginMethod: 'google',
      loginTime: timeStr,
    };
    setUser(newUser);
    setIsLoginModalOpen(false);
  };

  const loginWithKey = (key: string): { success: boolean; message: string } => {
    const cleanKey = key.trim().toUpperCase();
    if (VALID_DOCTOR_KEYS.includes(cleanKey)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      
      const newUser: AuthUser = {
        id: `doc-key-${Date.now()}`,
        name: 'Dr. A. K. Kulkarni',
        role: 'doctor',
        email: 'dr.kulkarni.key@clinic.internal',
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
    
    const newUser: AuthUser = {
      id: `rec-${Date.now()}`,
      name: name || 'Pooja (Front Desk)',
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
    // Reset to receptionist role so confidential clinical data remains secured
    loginAsReceptionist();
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
        role: user.role,
        isDoctor: user.role === 'doctor',
        isReceptionist: user.role === 'receptionist',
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
