import React from 'react';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SecurityProvider } from './context/SecurityContext';
import { ThemeProvider } from './context/ThemeContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { LoginScreen } from './components/LoginScreen';
import { MobileNav } from './components/MobileNav';
import { PatientRightsPage } from './components/PatientRightsPage';
import { PrivacyRequests } from './components/PrivacyRequests';

// Code-split heavy clinical workspaces to guarantee sub-second initial load speed
const CasePaper = React.lazy(() => import('./components/CasePaper').then(m => ({ default: m.CasePaper })));
const OpdDesk = React.lazy(() => import('./components/OpdDesk').then(m => ({ default: m.OpdDesk })));
const PatientMaster = React.lazy(() => import('./components/PatientMaster').then(m => ({ default: m.PatientMaster })));
const RadarRepertoryDesk = React.lazy(() => import('./components/RadarRepertoryDesk').then(m => ({ default: m.RadarRepertoryDesk })));
const DailyOpdSheet = React.lazy(() => import('./components/DailyOpdSheet').then(m => ({ default: m.DailyOpdSheet })));
const ClientMasterData = React.lazy(() => import('./components/ClientMasterData').then(m => ({ default: m.ClientMasterData })));
const DoctorGatekeeper = React.lazy(() => import('./components/DoctorGatekeeper').then(m => ({ default: m.DoctorGatekeeper })));
const ScreenLockOverlay = React.lazy(() => import('./components/ScreenLockOverlay').then(m => ({ default: m.ScreenLockOverlay })));
const StaffAccessModal = React.lazy(() => import('./components/StaffAccessModal').then(m => ({ default: m.StaffAccessModal })));
const GoogleSheetsCrmModal = React.lazy(() => import('./components/GoogleSheetsCrmModal').then(m => ({ default: m.GoogleSheetsCrmModal })));
const WhatsAppDeskModal = React.lazy(() => import('./components/WhatsAppDeskModal').then(m => ({ default: m.WhatsAppDeskModal })));

const DeskLoadingFallback: React.FC = () => (
  <div className="flex flex-col items-center justify-center min-h-[50vh] gap-2.5">
    <div className="w-5 h-5 border-2 border-teal-700 dark:border-teal-400 border-t-transparent rounded-full animate-spin" />
    <span className="text-[11px] font-medium text-slate-400 tracking-wide">Loading workspace...</span>
  </div>
);

const MainLayout: React.FC = () => {
  const { 
    saveError, retrySave, reloadSavedRecords,
    activeTab, 
    setActiveTab, 
    isSheetModalOpen, 
    setIsSheetModalOpen,
    isWhatsAppOpen,
    setIsWhatsAppOpen,
    whatsAppTargetPatient
  } = useClinic();
  const { user, isReceptionist, isStaffModalOpen, setIsStaffModalOpen } = useAuth();

  // Auto-steer receptionist to OPD Triage & Queue upon session activation
  React.useEffect(() => {
    if (isReceptionist && (activeTab === 'sheet' || activeTab === 'casepaper' || activeTab === 'repertory' || activeTab === 'masterdata')) {
      setActiveTab('opd');
    }
  }, [isReceptionist]);

  // If session is fresh and user is not authenticated, show clinical login screen directly
  if (!user) {
    return <LoginScreen />;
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
      {!isReceptionist && <PrivacyRequests />}
      {saveError && (
        <div role="alert" className="px-4 py-3 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200 text-sm">
          <p>Records could not be saved: {saveError} Keep this page open to preserve your current edits.</p>
          <div className="flex flex-wrap gap-3 mt-2">
            <button type="button" onClick={retrySave} className="underline focus-visible:outline-2">Retry save</button>
            <button type="button" onClick={reloadSavedRecords} className="underline focus-visible:outline-2">Download edits and reload saved records</button>
          </div>
        </div>
      )}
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
        <ScreenLockOverlay />
        {isStaffModalOpen && (
          <StaffAccessModal isOpen={isStaffModalOpen} onClose={() => setIsStaffModalOpen(false)} />
        )}
        {isSheetModalOpen && (
          <GoogleSheetsCrmModal isOpen={isSheetModalOpen} onClose={() => setIsSheetModalOpen(false)} />
        )}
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

const ClinicWorkspace: React.FC = () => {
  const { user } = useAuth();
  return <ClinicProvider key={`${user?.id || 'guest'}:${user?.role || ''}:${user?.clinicCode || ''}`}><MainLayout /></ClinicProvider>;
};

export const App: React.FC = () => {
  if (window.location.pathname === '/patient-rights') return <PatientRightsPage />;
  return (
    <ThemeProvider>
      <AuthProvider>
        <SecurityProvider>
          <ClinicWorkspace />
        </SecurityProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;

