import React from 'react';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { CasePaper } from './components/CasePaper';
import { OpdDesk } from './components/OpdDesk';
import { PatientMaster } from './components/PatientMaster';
import { FunctionalMatrixView } from './components/FunctionalMatrixView';
import { CertificatesDesk } from './components/CertificatesDesk';
import { RadarRepertoryDesk } from './components/RadarRepertoryDesk';
import { DailyOpdSheet } from './components/DailyOpdSheet';

const MainLayout: React.FC = () => {
  const { activeTab } = useClinic();

  const renderActiveView = () => {
    switch (activeTab) {
      case 'sheet':
        return <DailyOpdSheet />;
      case 'casepaper':
        return <CasePaper />;
      case 'repertory':
        return <RadarRepertoryDesk />;
      case 'opd':
        return <OpdDesk />;
      case 'patients':
        return <PatientMaster />;
      case 'matrix':
        return <FunctionalMatrixView />;
      case 'certificates':
        return <CertificatesDesk />;
      default:
        return <DailyOpdSheet />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900 font-sans selection:bg-teal-500 selection:text-white">
      <Header />
      <div className="flex flex-1 overflow-hidden">
        <div className="no-print hidden md:block">
          <Sidebar />
        </div>
        <main className="flex-1 overflow-y-auto min-h-[calc(100vh-80px)]">
          {renderActiveView()}
        </main>
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ClinicProvider>
      <MainLayout />
    </ClinicProvider>
  );
};

export default App;
