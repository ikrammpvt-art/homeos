import React from 'react';
import { SyncBanner } from './components/SyncBanner';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { HelpDeskProvider, useHelpDesk } from './context/HelpDeskContext';
import { SecurityProvider } from './context/SecurityContext';
import { ThemeProvider } from './context/ThemeContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { LoginScreen } from './components/LoginScreen';
import { ClinicSetupScreen } from './components/ClinicSetupScreen';
import { ActivationScreen } from './components/ActivationScreen';
import { SuspendedScreen } from './components/SuspendedScreen';
import { MobileNav } from './components/MobileNav';

// Code-split heavy clinical workspaces to guarantee sub-second initial load speed
const CasePaper = React.lazy(() => import('./components/CasePaper').then(m => ({ default: m.CasePaper })));
const OpdDesk = React.lazy(() => import('./components/OpdDesk').then(m => ({ default: m.OpdDesk })));
const PatientMaster = React.lazy(() => import('./components/PatientMaster').then(m => ({ default: m.PatientMaster })));
const RadarRepertoryDesk = React.lazy(() => import('./components/RadarRepertoryDesk').then(m => ({ default: m.RadarRepertoryDesk })));
const DailyOpdSheet = React.lazy(() => import('./components/DailyOpdSheet').then(m => ({ default: m.DailyOpdSheet })));
const ClientMasterData = React.lazy(() => import('./components/ClientMasterData').then(m => ({ default: m.ClientMasterData })));
const DoctorGatekeeper = React.lazy(() => import('./components/DoctorGatekeeper').then(m => ({ default: m.DoctorGatekeeper })));
const AdminPanel = React.lazy(() => import('./components/AdminPanel').then(m => ({ default: m.AdminPanel })));
const AdminCodeGate = React.lazy(() => import('./components/AdminCodeGate').then(m => ({ default: m.AdminCodeGate })));
const StaffAccessModal = React.lazy(() => import('./components/StaffAccessModal').then(m => ({ default: m.StaffAccessModal })));
const GoogleSheetsCrmModal = React.lazy(() => import('./components/GoogleSheetsCrmModal').then(m => ({ default: m.GoogleSheetsCrmModal })));
const HelpDeskModal = React.lazy(() => import('./components/HelpDeskModal').then(m => ({ default: m.HelpDeskModal })));
const WhatsAppDeskModal = React.lazy(() => import('./components/WhatsAppDeskModal').then(m => ({ default: m.WhatsAppDeskModal })));

const DeskLoadingFallback: React.FC = () => (
  <div className="flex flex-col items-center justify-center min-h-[50vh] gap-2.5">
    <div className="w-5 h-5 border-2 border-teal-700 dark:border-teal-400 border-t-transparent rounded-full animate-spin" />
    <span className="text-[11px] font-medium text-slate-400 tracking-wide">Loading workspace...</span>
  </div>
);

const MainLayout: React.FC = () => {
  const { 
    activeTab, 
    setActiveTab, 
    isSheetModalOpen, 
    setIsSheetModalOpen,
    isWhatsAppOpen,
    setIsWhatsAppOpen,
    whatsAppTargetPatient
  } = useClinic();
  const helpDesk = useHelpDesk();
  const { user, isLoading, isSuspended, needsActivation, needsClinicSetup, isReceptionist, isStaffModalOpen, setIsStaffModalOpen, isAdminPanelOpen } = useAuth();

  // Auto-steer receptionist to OPD Triage & Queue upon session activation
  React.useEffect(() => {
    if (isReceptionist && (activeTab === 'sheet' || activeTab === 'casepaper' || activeTab === 'repertory' || activeTab === 'masterdata')) {
      setActiveTab('opd');
    }
  }, [isReceptionist]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400" role="status">
        Checking your sign-in
      </div>
    );
  }

  // Signed in but not let in yet: the one-time PIN. Then clinic setup. Not signed in: the sign-in screen.
  if (isSuspended) {
    return <SuspendedScreen />;
  }
  if (needsActivation) {
    return <ActivationScreen />;
  }
  if (needsClinicSetup) {
    return <ClinicSetupScreen />;
  }
  if (!user) {
    return <LoginScreen />;
  }

  // A platform admin with no clinic of their own only sees the admin panel.
  if (user.isPlatformAdmin && (!user.clinicCode || isAdminPanelOpen)) {
    return (
      <React.Suspense fallback={<DeskLoadingFallback />}>
        <AdminCodeGate>
          <AdminPanel canClose={Boolean(user.clinicCode)} />
        </AdminCodeGate>
      </React.Suspense>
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
      <SyncBanner />
      <div className="flex flex-1 overflow-hidden">
        <div className="no-print hidden md:block">
          <Sidebar />
        </div>
        <main className="flex-1 overflow-y-auto min-h-[calc(100vh-65px)] pb-24 md:pb-8 bg-slate-50 dark:bg-slate-950">
          <React.Suspense fallback={<DeskLoadingFallback />}>
            {renderActiveView()}
          </React.Suspense>
        </main>
      </div>
      <MobileNav />
      <React.Suspense fallback={null}>
        {isStaffModalOpen && (
          <StaffAccessModal isOpen={isStaffModalOpen} onClose={() => setIsStaffModalOpen(false)} />
        )}
        {isSheetModalOpen && (
          <GoogleSheetsCrmModal isOpen={isSheetModalOpen} onClose={() => setIsSheetModalOpen(false)} />
        )}
        {helpDesk.isOpen && helpDesk.available && <HelpDeskModal />}
        {isWhatsAppOpen && (
          <WhatsAppDeskModal
            isOpen={isWhatsAppOpen}
            onClose={() => setIsWhatsAppOpen(false)}
            targetPatient={whatsAppTargetPatient}
          />
        )}
      </React.Suspense>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SecurityProvider>
          <ClinicProvider>
            <HelpDeskProvider>
              <MainLayout />
            </HelpDeskProvider>
          </ClinicProvider>
        </SecurityProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;

