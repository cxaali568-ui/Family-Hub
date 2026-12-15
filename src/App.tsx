/**
 * FamilyHub - Modern, Mobile-First Family + Personal Management System
 * Real Firebase Backend & Multi-Family Architecture
 * @license Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { FamilyProvider, useFamily } from './context/FamilyContext';
import { PersonalProvider } from './context/PersonalContext';
import { NotificationProvider } from './context/NotificationContext';
import { CallProvider } from './context/CallContext';

import { AppShell } from './components/layout/AppShell';
import { CallOverlay } from './components/chat/CallOverlay';
import { AuthView } from './components/auth/AuthView';
import { OnboardingView } from './components/family/OnboardingView';
import { FamilyChatView } from './components/chat/FamilyChatView';
import { FamilyMembersView } from './components/family/FamilyMembersView';
import { ChildrenProfilesView } from './components/family/ChildrenProfilesView';
import { FamilyMoneyView } from './components/family/FamilyMoneyView';
import { FamilyExpensesView } from './components/expenses/FamilyExpensesView';
import { FamilyMedicalView } from './components/family/FamilyMedicalView';
import { FamilyPlannerView } from './components/planner/FamilyPlannerView';
import { FamilyBillsView } from './components/bills/FamilyBillsView';
import { FamilyNotesView } from './components/family/FamilyNotesView';
import { FamilyUrgentView } from './components/family/FamilyUrgentView';
import { FamilyAIView } from './components/family/FamilyAIView';
import { FamilyPhotosDocsView } from './components/family/FamilyPhotosDocsView';
import { PersonalSpaceView } from './components/personal/PersonalSpaceView';
import { SettingsView } from './components/settings/SettingsView';
import { AdminSupportDashboard } from './components/support/AdminSupportDashboard';
import { LoadingState } from './components/ui/LoadingState';

const MainContent: React.FC = () => {
  const { currentRoute } = useFamily();

  switch (currentRoute) {
    case 'chat':
      // PRIMARY USER EXPERIENCE REQUIREMENT: Chat is first and default!
      return <FamilyChatView />;
    case 'family':
      return <FamilyMembersView initialTab="members" />;
    case 'children':
      return <ChildrenProfilesView />;
    case 'medical':
      return <FamilyMedicalView />;
    case 'expenses':
    case 'money':
      return <FamilyExpensesView />;
    case 'bills':
      return <FamilyBillsView />;
    case 'notes':
      return <FamilyNotesView />;
    case 'planner':
    case 'plans':
      return <FamilyPlannerView />;
    case 'photos':
      return <FamilyPhotosDocsView mode="photos" />;
    case 'documents':
      return <FamilyPhotosDocsView mode="documents" />;
    case 'urgent':
      return <FamilyUrgentView />;
    case 'ai':
      return <FamilyAIView />;
    case 'personal':
      return <PersonalSpaceView />;
    case 'settings':
      return <SettingsView />;
    case 'support':
      return <AdminSupportDashboard onBackToApp={() => window.history.pushState(null, '', '/settings')} />;
    default:
      return <FamilyChatView />;
  }
};

const AuthenticatedFamilyRouter: React.FC = () => {
  const { loadingFamilies, hasNoFamily, currentFamily } = useFamily();
  const [forceOnboarding, setForceOnboarding] = useState(false);

  useEffect(() => {
    const handleOpen = () => setForceOnboarding(true);
    window.addEventListener('familyhub:open-onboarding', handleOpen);
    return () => window.removeEventListener('familyhub:open-onboarding', handleOpen);
  }, []);

  if (loadingFamilies) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <LoadingState message="Connecting to your Family Space..." />
      </div>
    );
  }

  // If user has zero active family memberships or requested to join/create another family
  if (hasNoFamily || forceOnboarding || !currentFamily) {
    return <OnboardingView onCancel={() => setForceOnboarding(false)} />;
  }

  return (
    <PersonalProvider>
      <NotificationProvider>
        <CallProvider>
          <AppShell onOpenOnboarding={() => setForceOnboarding(true)}>
            <MainContent />
          </AppShell>
          <CallOverlay />
        </CallProvider>
      </NotificationProvider>
    </PersonalProvider>
  );
};

const AppContent: React.FC = () => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <LoadingState message="Loading FamilyHub..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthView />;
  }

  return (
    <FamilyProvider>
      <AuthenticatedFamilyRouter />
    </FamilyProvider>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <ToastProvider>
          <AuthProvider>
            <AppContent />
          </AuthProvider>
        </ToastProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
