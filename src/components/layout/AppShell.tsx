import React, { useState, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { usePersonal } from '../../context/PersonalContext';
import { useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useBackButtonClose, useClickOutside } from '../../hooks/useOverlayDismiss';
import { Avatar } from '../ui/Avatar';
import { NotificationDrawer } from '../notifications/NotificationDrawer';
import { OfflineBanner } from '../ui/OfflineBanner';
import { PWAInstallPrompt } from '../ui/PWAInstallPrompt';
import {
  MessageSquare,
  Users,
  GraduationCap,
  DollarSign,
  CreditCard,
  HeartPulse,
  Calendar,
  Image as ImageIcon,
  FileText,
  StickyNote,
  AlertTriangle,
  Bell,
  Lock,
  Settings,
  Menu,
  X,
  ChevronDown,
  Plus,
  Home,
  LogOut,
  Check,
  Sparkles,
  Share2,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { FamilyNavRoute } from '../../types';
import { UserProfileModal } from '../profile/UserProfileModal';
import { Chat3D, Family3D, Expenses3D, PersonalSpace3D } from '../ui/Icons3D';

interface AppShellProps {
  children: React.ReactNode;
  onOpenOnboarding?: () => void;
}

const SWIPEABLE_ROUTES: FamilyNavRoute[] = [
  'chat',
  'family',
  'children',
  'medical',
  'expenses',
  'bills',
  'notes',
  'planner',
  'photos',
  'documents',
  'urgent',
  'ai',
  'personal',
  'settings',
];

export const AppShell: React.FC<AppShellProps> = ({ children, onOpenOnboarding }) => {
  const { user, logout } = useAuth();
  const {
    currentFamily,
    userFamilies,
    switchFamily,
    currentRoute,
    setCurrentRoute,
    urgentItems,
    familyPermissions,
    mobileMenuOpen,
    setMobileMenuOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useFamily();
  const { unreadCount, setIsOpen: setNotificationOpen } = useNotifications();
  const { t } = useLanguage();

  const [familyDropdownOpen, setFamilyDropdownOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [copiedQuickShare, setCopiedQuickShare] = useState(false);
  const [swipeFeedback, setSwipeFeedback] = useState<string | null>(null);
  const desktopDropdownRef = useRef<HTMLDivElement>(null);
  const mobileDropdownRef = useRef<HTMLDivElement>(null);
  const mainContainerRef = useRef<HTMLElement>(null);
  const swipeStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    blocked: boolean;
  } | null>(null);
  const swipeFeedbackTimerRef = useRef<any>(null);

  useBackButtonClose(
    mobileMenuOpen && !familyDropdownOpen && !profileModalOpen,
    () => setMobileMenuOpen(false),
    'mobile-nav'
  );
  useBackButtonClose(familyDropdownOpen, () => setFamilyDropdownOpen(false), 'family-switcher');
  useBackButtonClose(profileModalOpen, () => setProfileModalOpen(false), 'user-profile');
  useClickOutside(
    [desktopDropdownRef, mobileDropdownRef],
    familyDropdownOpen,
    () => setFamilyDropdownOpen(false)
  );

  const handleQuickShareApp = async () => {
    const url = typeof window !== 'undefined' ? window.location.origin : 'https://familyhub.app';
    const text = `Join our family on FamilyHub: ${url}${currentFamily?.inviteCode ? ` (Code: ${currentFamily.inviteCode})` : ''}`;

    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: currentFamily?.name ? `${currentFamily.name} — FamilyHub` : 'FamilyHub',
          text,
          url,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuickShare(true);
      setTimeout(() => setCopiedQuickShare(false), 2000);
    } catch {}
  };

  // Exact navigation order specified in Step 10:
  // 1. Chat (MUST remain FIRST)
  // 2. Members
  // 3. Children
  // 4. Medical & Care
  // 5. Expenses
  // 6. Bills
  // 7. Notes
  // 8. Planner
  // 9. Photos
  // 10. Documents
  // 11. Urgent
  // 12. Notifications
  // 13. My Personal
  // 14. Settings
  const navItems: {
    id: FamilyNavRoute;
    label: string;
    icon: React.ReactNode;
    badge?: number | string;
    isPersonal?: boolean;
    isUrgent?: boolean;
  }[] = [
    { id: 'chat', label: t.nav.chat, icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'family', label: t.nav.family, icon: <Users className="w-4 h-4" /> },
    { id: 'children', label: t.nav.children || 'Children', icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'medical', label: t.nav.medical, icon: <HeartPulse className="w-4 h-4" /> },
    { id: 'expenses', label: t.nav.expenses || t.nav.money, icon: <DollarSign className="w-4 h-4" /> },
    { id: 'bills', label: t.nav.bills || 'Bills', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'notes', label: t.nav.notes, icon: <StickyNote className="w-4 h-4" /> },
    { id: 'planner', label: t.nav.planner || t.nav.plans || 'Planner', icon: <Calendar className="w-4 h-4" /> },
    { id: 'photos', label: t.nav.photos, icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'documents', label: t.nav.documents, icon: <FileText className="w-4 h-4" /> },
    {
      id: 'urgent',
      label: t.nav.urgent,
      icon: <AlertTriangle className="w-4 h-4 text-rose-500" />,
      badge: urgentItems.length > 0 ? urgentItems.length : undefined,
      isUrgent: true,
    },
    {
      id: 'notifications',
      label: t.nav.notifications,
      icon: <Bell className="w-4 h-4" />,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    {
      id: 'ai',
      label: t.ai?.title || 'AI Board',
      icon: <Sparkles className="w-4 h-4 text-indigo-500" />,
    },
    {
      id: 'personal',
      label: t.nav.myPersonal,
      icon: <Lock className="w-4 h-4" />,
      isPersonal: true,
    },
    { id: 'settings', label: t.nav.settings, icon: <Settings className="w-4 h-4" /> },
  ];

  const handleNavClick = (id: FamilyNavRoute) => {
    if (id === 'notifications') {
      setNotificationOpen(true);
    } else {
      setCurrentRoute(id);
    }
    setMobileMenuOpen(false);
  };

  const isInsideHorizontalScroll = (target: EventTarget | null): boolean => {
    let el = target as HTMLElement | null;
    while (el && el !== mainContainerRef.current && el !== document.body) {
      if (el.dataset?.noSwipe === 'true') return true;
      const tag = el.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el.isContentEditable
      ) {
        return true;
      }
      if (el.scrollWidth > el.clientWidth + 8) {
        const overflowX = window.getComputedStyle(el).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll') return true;
      }
      el = el.parentElement;
    }
    return false;
  };

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (
      e.touches.length !== 1 ||
      mobileMenuOpen ||
      profileModalOpen ||
      familyDropdownOpen ||
      document.querySelector('[role="dialog"]')
    ) {
      swipeStartRef.current = null;
      return;
    }

    const touch = e.touches[0];
    swipeStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
      blocked: isInsideHorizontalScroll(e.target),
    };
  };

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.blocked || e.changedTouches.length !== 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.time;

    if (dt >= 650 || Math.abs(dx) < 72 || Math.abs(dx) <= Math.abs(dy) * 1.75) {
      return;
    }

    if (currentRoute === 'chat' && document.body.dataset.chatThreadOpen === 'true') {
      if (dx > 0) {
        window.dispatchEvent(new CustomEvent('familyhub:chat-swipe-back'));
      }
      return;
    }

    const normalizedCurrent: FamilyNavRoute =
      currentRoute === 'money' ? 'expenses' : currentRoute;
    const idx = SWIPEABLE_ROUTES.indexOf(normalizedCurrent);
    if (idx === -1) return;

    const nextIdx = dx < 0 ? idx + 1 : idx - 1;
    if (nextIdx < 0 || nextIdx >= SWIPEABLE_ROUTES.length) return;

    const nextRoute = SWIPEABLE_ROUTES[nextIdx];
    setCurrentRoute(nextRoute);
    if (mainContainerRef.current) {
      mainContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }

    const label =
      navItems.find((n) => n.id === nextRoute)?.label || nextRoute;
    setSwipeFeedback(label);
    if (swipeFeedbackTimerRef.current) clearTimeout(swipeFeedbackTimerRef.current);
    swipeFeedbackTimerRef.current = setTimeout(() => {
      setSwipeFeedback(null);
    }, 900);
  };

  return (
    <div className="flex flex-col h-dvh w-screen overflow-hidden bg-slate-100 dark:bg-slate-950 font-sans">
      {/* Network Connection Status */}
      <OfflineBanner />

      <div className="flex flex-1 overflow-hidden relative">
        {/* ---------------- Desktop / Tablet Sidebar (Collapsible to Left) ---------------- */}
        {!sidebarCollapsed && (
          <aside className="hidden lg:flex flex-col w-60 xl:w-68 bg-white dark:bg-slate-900 border-r border-slate-200/90 dark:border-slate-800/90 shrink-0 z-20 transition-all">
            {/* Single App Identity Header at top of Menu */}
            <div ref={desktopDropdownRef} className="relative px-3.5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <Avatar
                    src={currentFamily?.photo || currentFamily?.avatar}
                    name={currentFamily?.name || 'Khan House'}
                    size="md"
                    className="ring-2 ring-amber-500/30 shrink-0 shadow-xs"
                  />
                  <div className="overflow-hidden">
                    <h1 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-slate-100 leading-snug truncate">
                      {currentFamily?.name || 'Khan House'}
                    </h1>
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold truncate flex items-center gap-1">
                      <span>FamilyHub Space</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setFamilyDropdownOpen(!familyDropdownOpen)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    title="Switch or Join Family Space"
                    aria-label="Switch Family Space"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${familyDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFamilyDropdownOpen(false);
                      setSidebarCollapsed(true);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    title="Move menu to left edge (Distraction-free mode)"
                    aria-label="Collapse sidebar menu"
                  >
                    <PanelLeftClose className="w-4 h-4" />
                  </button>
                </div>
              </div>

            {/* Family Switcher Dropdown (Hidden by default so users never click by mistake) */}
            {familyDropdownOpen && (
              <div className="absolute top-16 left-3 right-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl p-2 z-30 space-y-1 animate-in fade-in zoom-in-95 duration-150">
                <p className="text-[10px] font-bold text-slate-400 px-2 py-1 uppercase tracking-wider">
                  Your Spaces ({userFamilies.length})
                </p>
                {userFamilies.map(f => (
                  <button
                    key={f.family.id}
                    onClick={() => {
                      switchFamily(f.family.id);
                      setFamilyDropdownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between p-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                      f.family.id === currentFamily?.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/80 font-bold text-indigo-700 dark:text-indigo-300'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Avatar src={f.family.photo || f.family.avatar} name={f.family.name || 'Khan House'} size="xs" />
                      <span className="truncate">{f.family.name || 'Khan House'}</span>
                    </div>
                    {f.family.id === currentFamily?.id && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </button>
                ))}

                <div className="pt-1.5 mt-1.5 border-t border-slate-100 dark:border-slate-700">
                  <button
                    onClick={() => {
                      setFamilyDropdownOpen(false);
                      if (onOpenOnboarding) {
                        onOpenOnboarding();
                      } else {
                        setCurrentRoute('family');
                      }
                    }}
                    className="w-full flex items-center gap-2 p-2 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Join or Create Family</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Navigation List in exact order */}
          <nav className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1 touch-scroll">
            {navItems.map(item => {
              const isActive =
                currentRoute === item.id ||
                (item.id === 'expenses' && currentRoute === 'money') ||
                (item.id === 'money' && currentRoute === 'expenses');
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer select-none ${
                    item.isPersonal
                      ? isActive
                        ? 'bg-slate-900 text-white dark:bg-indigo-600 dark:text-white shadow-sm'
                        : 'bg-indigo-50/70 hover:bg-indigo-100/70 text-indigo-950 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/50 dark:border-indigo-800/40'
                      : isActive
                      ? 'bg-indigo-600 text-white shadow-xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={isActive ? 'text-white' : item.isPersonal ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </div>

                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-full ${
                        item.isUrgent
                          ? 'bg-rose-500 text-white animate-pulse'
                          : isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Minimal Desktop Footer with PWA */}
          <div className="p-3 border-t border-slate-100 dark:border-slate-800/80">
            <PWAInstallPrompt variant="menu-item" />
          </div>
        </aside>
        )}

        {/* ---------------- Top Bar (Mobile/Tablet, or Desktop when Sidebar Collapsed) ---------------- */}
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          {currentRoute !== 'chat' && (
            <header className={`${sidebarCollapsed ? '' : 'lg:hidden '}flex items-center justify-between px-3.5 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 z-20 shrink-0`}>
              {/* Left: Menu Trigger & Single App Identity */}
              <div className="flex items-center gap-2.5 overflow-hidden">
                <button
                  onClick={() => setMobileMenuOpen(true)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  aria-label="Open Navigation Menu"
                >
                  <Menu className="w-5 h-5" />
                </button>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(false)}
                    className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 transition-colors cursor-pointer shrink-0"
                    title="Dock sidebar menu"
                  >
                    <PanelLeftOpen className="w-4 h-4" />
                    <span>Show Menu</span>
                  </button>
                )}
                <div className="flex items-center gap-2 overflow-hidden">
                  <Avatar
                    src={currentFamily?.photo || currentFamily?.avatar}
                    name={currentFamily?.name || 'Khan House'}
                    size="sm"
                    className="ring-2 ring-amber-500/20 shrink-0"
                  />
                  <div className="overflow-hidden">
                    <h1 className="text-xs font-extrabold text-slate-900 dark:text-slate-100 leading-tight truncate max-w-[140px]">
                      {currentFamily?.name || 'Khan House'}
                    </h1>
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold truncate">
                      Family Space
                    </p>
                  </div>
                </div>
              </div>

              {/* Right: Share + PWA + Notifications */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleQuickShareApp}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title={copiedQuickShare ? 'Link copied!' : 'Share FamilyHub App'}
                  aria-label="Share App Link"
                >
                  {copiedQuickShare ? (
                    <Check className="w-5 h-5 text-emerald-500" />
                  ) : (
                    <Share2 className="w-5 h-5" />
                  )}
                </button>
                <PWAInstallPrompt variant="button" className="text-[11px] py-1 px-2" />
                <button
                  onClick={() => setNotificationOpen(true)}
                  className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </button>
              </div>
            </header>
          )}

          {/* ---------------- Main Content View ---------------- */}
          {/* Enables native fluid scrolling & left/right horizontal swipe navigation */}
          <main
            ref={mainContainerRef}
            onTouchStart={handleMainTouchStart}
            onTouchEnd={handleMainTouchEnd}
            className={`flex-1 relative min-h-0 touch-pan-y ${currentRoute === 'chat' ? 'overflow-hidden' : 'overflow-y-auto touch-scroll overscroll-contain'}`}
          >
            <div className={`w-full min-h-full ${currentRoute === 'chat' ? 'h-full' : 'pb-24 lg:pb-10'}`}>
              {children}
            </div>
            {swipeFeedback && (
              <div className="pointer-events-none fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-slate-900/85 dark:bg-slate-800/95 text-white text-xs font-bold shadow-lg backdrop-blur-md animate-in fade-in zoom-in-95 duration-150">
                {swipeFeedback}
              </div>
            )}
          </main>

          {/* ---------------- Mobile Bottom Navigation ---------------- */}
          {/* Hidden inside Chat section so Chat stays 100% WhatsApp full-screen */}
          {currentRoute !== 'chat' && (
            <nav className="lg:hidden flex items-center justify-around bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-2 py-1.5 pb-safe z-20 shrink-0 shadow-lg shadow-slate-900/5">
            <button
              onClick={() => setCurrentRoute('chat')}
              className="flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-2xl text-[10px] font-bold transition-all active:scale-95 cursor-pointer text-slate-500 hover:text-slate-700 dark:text-slate-400"
            >
              <Chat3D className="w-5 h-5 mb-0.5" />
              <span>{t.nav.chat}</span>
            </button>

            <button
              onClick={() => setCurrentRoute('family')}
              className={`flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-2xl text-[10px] font-bold transition-all active:scale-95 cursor-pointer ${
                currentRoute === 'family'
                  ? 'text-emerald-600 dark:text-emerald-400 font-extrabold bg-emerald-50/70 dark:bg-emerald-950/50 shadow-inner'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              <Family3D className="w-5 h-5 mb-0.5" />
              <span>{t.nav.family}</span>
            </button>

            <button
              onClick={() => setCurrentRoute('expenses')}
              className={`flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-2xl text-[10px] font-bold transition-all active:scale-95 cursor-pointer ${
                currentRoute === 'expenses' || currentRoute === 'money'
                  ? 'text-emerald-600 dark:text-emerald-400 font-extrabold bg-emerald-50/70 dark:bg-emerald-950/50 shadow-inner'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              <Expenses3D className="w-5 h-5 mb-0.5" />
              <span>{t.nav.expenses || t.nav.money}</span>
            </button>

            <button
              onClick={() => setCurrentRoute('personal')}
              className={`flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-2xl text-[10px] font-bold transition-all active:scale-95 cursor-pointer ${
                currentRoute === 'personal'
                  ? 'text-indigo-600 dark:text-indigo-400 font-extrabold bg-indigo-50/70 dark:bg-indigo-950/50 shadow-inner'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <PersonalSpace3D className="w-5 h-5 mb-0.5" />
              <span>Private</span>
            </button>

            <button
              onClick={() => setMobileMenuOpen(true)}
              className="flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-2xl text-[10px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 transition-all active:scale-95 cursor-pointer"
            >
              <Menu className="w-5 h-5 mb-0.5" />
              <span>More</span>
            </button>
          </nav>
          )}
        </div>
      </div>

      {/* ---------------- Slide-In Left Drawer Menu (Mobile, Tablet, or Collapsed Sidebar) ---------------- */}
      {mobileMenuOpen && (
        <div className={`fixed inset-0 z-50 ${sidebarCollapsed ? 'flex' : 'lg:hidden flex'}`}>
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />

          <div className="relative w-4/5 max-w-xs bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-200">
            {/* Single App Identity at the very top of Menu */}
            <div ref={mobileDropdownRef} className="relative p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
              <div className="flex items-center gap-3 overflow-hidden">
                <Avatar
                  src={currentFamily?.photo || currentFamily?.avatar}
                  name={currentFamily?.name || 'Khan House'}
                  size="md"
                  className="ring-2 ring-amber-500/30 shrink-0 shadow-xs"
                />
                <div className="overflow-hidden">
                  <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-sm truncate">
                    {currentFamily?.name || 'Khan House'}
                  </h3>
                  <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold truncate">
                    FamilyHub Space
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarCollapsed(false);
                      setMobileMenuOpen(false);
                    }}
                    className="hidden lg:flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                    title="Dock sidebar on left"
                    aria-label="Dock sidebar on left"
                  >
                    <PanelLeftOpen className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFamilyDropdownOpen(!familyDropdownOpen)}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Switch or Join Family Space"
                  aria-label="Switch Family Space"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${familyDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                <button
                  onClick={() => {
                    setFamilyDropdownOpen(false);
                    setMobileMenuOpen(false);
                  }}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Hidden by default; opens only when ChevronDown is tapped */}
              {familyDropdownOpen && (
                <div className="absolute top-[70px] left-3 right-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl p-2 z-30 space-y-1 animate-in fade-in zoom-in-95 duration-150">
                  <p className="text-[10px] font-bold text-slate-400 px-2 py-1 uppercase tracking-wider">
                    Your Spaces ({userFamilies.length})
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {userFamilies.map((f) => {
                      const isSelected = f.family.id === currentFamily?.id;
                      return (
                        <button
                          key={f.family.id}
                          type="button"
                          onClick={() => {
                            switchFamily(f.family.id);
                            setFamilyDropdownOpen(false);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between p-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <Avatar
                              src={f.family.photo || f.family.avatar}
                              name={f.family.name}
                              size="xs"
                            />
                            <span className="truncate">{f.family.name}</span>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        setFamilyDropdownOpen(false);
                        setMobileMenuOpen(false);
                        if (onOpenOnboarding) {
                          onOpenOnboarding();
                        } else {
                          setCurrentRoute('family');
                        }
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Join or Create Family</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Navigation List */}
            <nav className="flex-1 overflow-y-auto p-3 space-y-1 touch-scroll">
              {navItems.map(item => {
                const isActive =
                  currentRoute === item.id ||
                  (item.id === 'expenses' && currentRoute === 'money') ||
                  (item.id === 'money' && currentRoute === 'expenses');
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : item.isPersonal
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {item.icon}
                      <span>{item.label}</span>
                    </div>
                    {item.badge && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 bg-rose-500 text-white rounded-full">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Share App + PWA Install in Mobile Menu */}
            <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleQuickShareApp();
                }}
                className="w-full flex items-center justify-center gap-2 p-2.5 rounded-xl text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share App Link</span>
              </button>
              <PWAInstallPrompt variant="menu-item" />
            </div>
          </div>
        </div>
      )}

      {/* Notifications Drawer */}
      <NotificationDrawer />

      {/* User Personal Profile & Avatar Modal */}
      <UserProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
      />
    </div>
  );
};
