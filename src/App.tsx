import React from 'react';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SecurityProvider } from './context/SecurityContext';
import { ThemeProvider } from './context/ThemeContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { CasePaper } from './components/CasePaper';
import { OpdDesk } from './components/OpdDesk';
import { PatientMaster } from './components/PatientMaster';
import { RadarRepertoryDesk } from './components/RadarRepertoryDesk';
import { DailyOpdSheet } from './components/DailyOpdSheet';
import { ClientMasterData } from './components/ClientMasterData';
import { DoctorGatekeeper } from './components/DoctorGatekeeper';
import { LoginScreen } from './components/LoginScreen';
import { ScreenLockOverlay } from './components/ScreenLockOverlay';
import { StaffAccessModal } from './components/StaffAccessModal';
import { LandingPage } from './components/LandingPage';
import { MobileNav } from './components/MobileNav';

const MainLayout: React.FC = () => {
  const { activeTab, setActiveTab } = useClinic();
  const { user, isReceptionist, isStaffModalOpen, setIsStaffModalOpen } = useAuth();

  const [showLoginModal, setShowLoginModal] = React.useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.has('login') || params.has('desk') || params.has('code') || params.has('frontdesk');
    }
    return false;
  });

  const [forcedDeskMode, setForcedDeskMode] = React.useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('desk') === 'reception' || params.get('desk') === 'frontdesk' || params.get('role') === 'receptionist';
    }
    return false;
  });

  // Auto-steer receptionist to OPD Triage & Queue upon session activation
  React.useEffect(() => {
    if (isReceptionist && (activeTab === 'sheet' || activeTab === 'casepaper' || activeTab === 'repertory' || activeTab === 'masterdata')) {
      setActiveTab('opd');
    }
  }, [isReceptionist]);

  // If session is fresh and user is not authenticated, show world-class landing page or login portal
  if (!user) {
    if (!showLoginModal) {
      return (
        <LandingPage
          onEnterClinic={() => {
            setForcedDeskMode(false);
            setShowLoginModal(true);
          }}
          onOpenReception={() => {
            setForcedDeskMode(true);
            setShowLoginModal(true);
          }}
        />
      );
    }
    return (
      <LoginScreen
        onBackToLanding={() => setShowLoginModal(false)}
        forcedDeskMode={forcedDeskMode}
      />
    );
  }

  const renderActiveView = () => {
    // If user is receptionist and tries to access doctor-only clinical modules
    if (isReceptionist && (activeTab === 'sheet' || activeTab === 'casepaper' || activeTab === 'repertory' || activeTab === 'masterdata')) {
      return <DoctorGatekeeper moduleIcon={activeTab} />;
    }

    switch (activeTab) {
      case 'sheet':
        return <DailyOpdSheet />;
      case 'casepaper':
        return <CasePaper />;
      case 'masterdata':
        return <ClientMasterData />;
      case 'repertory':
        return <RadarRepertoryDesk />;
      case 'opd':
        return <OpdDesk />;
      case 'patients':
        return <PatientMaster />;
      default:
        return isReceptionist ? <OpdDesk /> : <DailyOpdSheet />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans selection:bg-teal-800 dark:selection:bg-teal-700 selection:text-white transition-colors duration-150">
      <Header />
      <div className="flex flex-1 overflow-hidden">
        <div className="no-print hidden md:block">
          <Sidebar />
        </div>
        <main className="flex-1 overflow-y-auto min-h-[calc(100vh-65px)] pb-24 md:pb-8 bg-slate-50 dark:bg-slate-950">
          {renderActiveView()}
        </main>
      </div>
      <MobileNav />
      <ScreenLockOverlay />
      <StaffAccessModal isOpen={isStaffModalOpen} onClose={() => setIsStaffModalOpen(false)} />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SecurityProvider>
          <ClinicProvider>
            <MainLayout />
          </ClinicProvider>
        </SecurityProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;

