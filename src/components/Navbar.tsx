import React, { useState, useRef, useEffect } from 'react';
import { RTLogo } from './RTLogo';
import {
  Eye,
  FileSpreadsheet,
  LogOut,
  Sliders,
  Wallet,
  Users,
  BarChart3,
  Lock,
  CreditCard,
  Contact,
  Clock,
  ChevronDown,
  ChevronUp,
  Check,
  CalendarDays,
  Sparkles,
} from 'lucide-react';
import { RTProfile, GoogleSyncState } from '../types';
import { getCleanRtRwTitle, getCurrentYearJakarta } from '../utils/formatters';
import { logoutGoogle } from '../services/auth';

interface NavbarProps {
  activeTab: 'dues' | 'residents' | 'cashbook' | 'report' | 'officers' | 'settings';
  setActiveTab: (tab: 'dues' | 'residents' | 'cashbook' | 'report' | 'officers' | 'settings') => void;
  activeDuesTab: 'MONTHLY' | 'INCIDENTAL';
  onSelectDuesTab: (duesTab: 'MONTHLY' | 'INCIDENTAL') => void;
  activeBookTab: 'cash' | 'debts' | 'salaries';
  onSelectBookTab: (bookTab: 'cash' | 'debts' | 'salaries') => void;
  activeDebtsCount?: number;
  salariesCount?: number;
  isAdmin: boolean;
  isSecretary: boolean;
  onRequestAdmin: () => void;
  onExitAdmin: () => void;
  profile: RTProfile;
  userEmail: string | null;
  onGoogleSignIn: () => void;
  onOpenGoogleSync: () => void;
  syncState: GoogleSyncState;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  activeDuesTab,
  onSelectDuesTab,
  activeBookTab,
  onSelectBookTab,
  activeDebtsCount = 0,
  salariesCount = 0,
  isAdmin,
  isSecretary,
  onRequestAdmin,
  onExitAdmin,
  profile,
  userEmail,
  onGoogleSignIn,
  onOpenGoogleSync,
  syncState,
}) => {
  const [isDuesDropdownOpen, setIsDuesDropdownOpen] = useState(false);
  const [isMobileDuesOpen, setIsMobileDuesOpen] = useState(false);
  const [isCashbookDropdownOpen, setIsCashbookDropdownOpen] = useState(false);
  const [isMobileCashbookOpen, setIsMobileCashbookOpen] = useState(false);
  const duesDesktopRef = useRef<HTMLDivElement>(null);
  const duesMobileRef = useRef<HTMLDivElement>(null);
  const cashbookDesktopRef = useRef<HTMLDivElement>(null);
  const cashbookMobileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (duesDesktopRef.current && !duesDesktopRef.current.contains(e.target as Node)) {
        setIsDuesDropdownOpen(false);
      }
      if (duesMobileRef.current && !duesMobileRef.current.contains(e.target as Node)) {
        setIsMobileDuesOpen(false);
      }
      if (cashbookDesktopRef.current && !cashbookDesktopRef.current.contains(e.target as Node)) {
        setIsCashbookDropdownOpen(false);
      }
      if (cashbookMobileRef.current && !cashbookMobileRef.current.contains(e.target as Node)) {
        setIsMobileCashbookOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDuesDropdownOpen(false);
        setIsMobileDuesOpen(false);
        setIsCashbookDropdownOpen(false);
        setIsMobileCashbookOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSelectDuesOption = (tab: 'MONTHLY' | 'INCIDENTAL') => {
    onSelectDuesTab(tab);
    setIsDuesDropdownOpen(false);
    setIsMobileDuesOpen(false);
  };

  const handleSelectBookOption = (bookTab: 'cash' | 'debts' | 'salaries') => {
    onSelectBookTab(bookTab);
    setIsCashbookDropdownOpen(false);
    setIsMobileCashbookOpen(false);
  };

  const handleSelectMainTab = (tab: 'residents' | 'report' | 'officers' | 'settings') => {
    setActiveTab(tab);
    setIsDuesDropdownOpen(false);
    setIsMobileDuesOpen(false);
    setIsCashbookDropdownOpen(false);
    setIsMobileCashbookOpen(false);
  };
  const handleLogout = async () => {
    await logoutGoogle();
    onExitAdmin();
  };

  return (
    <>
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-2xs">
      {/* Top Banner indicating Role Mode */}
      <div
        className={`px-3 sm:px-4 py-2 sm:py-2.5 min-h-[38px] text-xs font-medium transition-colors flex items-center ${
          isAdmin || isSecretary ? 'bg-emerald-800 text-white' : 'bg-slate-800 text-slate-200'
        }`}
      >
        <div className="w-full max-w-7xl mx-auto flex items-center justify-between gap-2.5 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2 min-w-0">
            {isAdmin || isSecretary ? (
              <span className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-300 animate-pulse shrink-0"></span>
                <span className="font-medium text-xs sm:text-sm tracking-wide leading-normal">
                  <span className="hidden sm:inline">Selamat Datang </span>
                  Pengurus RT {profile.rtNumber} {isSecretary ? '(Sekretaris) ' : ''}/ RW {profile.rwNumber} Desa {profile.subdistrict}
                </span>
                <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-mono bg-emerald-950/70 text-emerald-200 border border-emerald-500/40 px-2 py-0.5 rounded-full">
                  <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
                  
                </span>
              </span>
            ) : (
              <span className="flex items-center gap-2 text-slate-300 min-w-0">
                <Eye className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-medium text-xs sm:text-sm tracking-wide leading-normal">
                  <span className="hidden sm:inline">Selamat Datang </span>
                  Warga RT {profile.rtNumber} / RW {profile.rwNumber} Desa {profile.subdistrict}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin || isSecretary ? (
              <button
                onClick={onExitAdmin}
                className="inline-flex items-center gap-1.5 text-xs bg-emerald-900 hover:bg-emerald-950 px-3 py-1 rounded-lg cursor-pointer transition-colors font-medium border border-emerald-600/40 shadow-2xs"
                title="Kembali ke Mode Warga biasa"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-300" />
                <span className="whitespace-nowrap">Lihat Sebagai Warga</span>
              </button>
            ) : (
              <button
                onClick={onRequestAdmin}
                className="inline-flex items-center gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1 rounded-lg border border-emerald-500/50 cursor-pointer transition-colors font-medium shadow-2xs"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="whitespace-nowrap">Login Pengurus RT</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Navbar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6">
        <div className="flex items-center justify-between h-16 gap-2 lg:gap-4">
          {/* Logo & RT Title */}
          <div className="flex items-center gap-2.5 shrink-0">
            <RTLogo className="w-10 h-10 border border-slate-200 shadow-2xs shrink-0" />
            <div className="shrink-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-slate-900 text-sm sm:text-base leading-tight whitespace-nowrap">
                  {getCleanRtRwTitle(profile)}
                </h1>
                <span className="px-1.5 py-0.2 text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-md whitespace-nowrap">
                  {getCurrentYearJakarta()}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-tight whitespace-nowrap">
                Desa {profile.subdistrict} • {profile.city}
              </p>
            </div>
          </div>

          {/* Navigation Tabs (Overflow visible so dropdown renders cleanly) */}
          <nav className="hidden lg:flex items-center gap-1 xl:gap-1.5 overflow-visible py-1 px-1">
            {/* Iuran Warga Dropdown */}
            <div className="relative" ref={duesDesktopRef}>
              <button
                type="button"
                onClick={() => {
                  setIsDuesDropdownOpen((prev) => !prev);
                  setIsCashbookDropdownOpen(false);
                }}
                aria-expanded={isDuesDropdownOpen}
                aria-haspopup="menu"
                className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'dues'
                    ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                    : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
                }`}
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Iuran Warga</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    isDuesDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isDuesDropdownOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200/90 p-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectDuesOption('MONTHLY')}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      activeTab === 'dues' && activeDuesTab === 'MONTHLY'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg shrink-0 ${
                          activeTab === 'dues' && activeDuesTab === 'MONTHLY'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <CalendarDays className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight">
                          Iuran Bulanan (Rutin)
                        </div>
                        <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                          Iuran kas rutin bulanan warga
                        </div>
                      </div>
                    </div>
                    {activeTab === 'dues' && activeDuesTab === 'MONTHLY' && (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectDuesOption('INCIDENTAL')}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                      activeTab === 'dues' && activeDuesTab === 'INCIDENTAL'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg shrink-0 ${
                          activeTab === 'dues' && activeDuesTab === 'INCIDENTAL'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight">
                          Iuran Insidentil (Khusus)
                        </div>
                        <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                          Sumbangan &amp; iuran kegiatan khusus
                        </div>
                      </div>
                    </div>
                    {activeTab === 'dues' && activeDuesTab === 'INCIDENTAL' && (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Buku Kas Dropdown */}
            <div className="relative" ref={cashbookDesktopRef}>
              <button
                type="button"
                onClick={() => {
                  setIsCashbookDropdownOpen((prev) => !prev);
                  setIsDuesDropdownOpen(false);
                }}
                aria-expanded={isCashbookDropdownOpen}
                aria-haspopup="menu"
                className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'cashbook'
                    ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                    : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
                }`}
              >
                <Wallet className="w-4 h-4 shrink-0" />
                <span>Buku Kas</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    isCashbookDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isCashbookDropdownOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200/90 p-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectBookOption('cash')}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      activeTab === 'cashbook' && activeBookTab === 'cash'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg shrink-0 ${
                          activeTab === 'cashbook' && activeBookTab === 'cash'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <Wallet className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight">
                          Buku Kas Operasional RT
                        </div>
                        <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                          Mutasi kas masuk &amp; keluar RT
                        </div>
                      </div>
                    </div>
                    {activeTab === 'cashbook' && activeBookTab === 'cash' && (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectBookOption('debts')}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                      activeTab === 'cashbook' && activeBookTab === 'debts'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg shrink-0 flex items-center justify-center w-7 h-7 ${
                          activeTab === 'cashbook' && activeBookTab === 'debts'
                            ? 'bg-amber-500 text-white'
                            : 'bg-amber-50 text-amber-600'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-current"></span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight">
                          Pengelolaan Utang &amp; Piutang ({activeDebtsCount} Aktif)
                        </div>
                        <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                          Pinjaman, kasbon &amp; kewajiban RT
                        </div>
                      </div>
                    </div>
                    {activeTab === 'cashbook' && activeBookTab === 'debts' && (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectBookOption('salaries')}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                      activeTab === 'cashbook' && activeBookTab === 'salaries'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg shrink-0 flex items-center justify-center w-7 h-7 ${
                          activeTab === 'cashbook' && activeBookTab === 'salaries'
                            ? 'bg-blue-600 text-white'
                            : 'bg-blue-50 text-blue-600'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-current"></span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight">
                          Pengelolaan Gaji ({salariesCount} Catatan)
                        </div>
                        <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                          Pembayaran gaji &amp; honor petugas
                        </div>
                      </div>
                    </div>
                    {activeTab === 'cashbook' && activeBookTab === 'salaries' && (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={() => handleSelectMainTab('residents')}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'residents'
                  ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                  : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Data Warga</span>
            </button>

            <button
              onClick={() => handleSelectMainTab('report')}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'report'
                  ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                  : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Laporan</span>
            </button>

            <button
              onClick={() => handleSelectMainTab('officers')}
              className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'officers'
                  ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                  : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
              }`}
            >
              <Contact className="w-4 h-4 shrink-0" />
              <span>Pengurus RT</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => handleSelectMainTab('settings')}
                className={`flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded-xl text-xs xl:text-sm transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'settings'
                    ? 'bg-emerald-800 text-white font-bold shadow-2xs border border-emerald-900'
                    : 'bg-emerald-100/70 text-emerald-950 hover:bg-emerald-200/80 font-semibold border border-emerald-200/60'
                }`}
                title="Pengaturan RT"
              >
                <Sliders className="w-4 h-4 shrink-0" />
                <span>Pengaturan</span>
              </button>
            )}
          </nav>

          {/* Right Actions: Google Workspace integration & Auth */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Google Drive / Sheets Sync Button */}
            {isAdmin && (
              <button
                onClick={onOpenGoogleSync}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 hover:border-slate-400 rounded-xl shadow-2xs transition-all cursor-pointer whitespace-nowrap"
                title="Sinkronkan data kas ke Google Sheets & Drive"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Google Sheets</span>
                {syncState.spreadsheetId && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Tersinkronkan"></span>
                )}
              </button>
            )}

            {/* Google User Profile (when signed in) */}
            {userEmail && (
              <div className="flex items-center gap-1.5 pl-1">
                <div
                  className="hidden md:block px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 max-w-[120px] xl:max-w-[150px] truncate"
                  title={userEmail}
                >
                  {userEmail}
                </div>
                <button
                  onClick={handleLogout}
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                  title="Keluar Google"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>

      {/* Fixed Mobile Bottom Navigation Bar for iOS & Android */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-lg px-2 py-1.5 flex items-center justify-around pb-safe mobile-bottom-nav">
        <div className="relative" ref={duesMobileRef}>
          <button
            type="button"
            onClick={() => {
              setIsMobileDuesOpen((prev) => !prev);
              setIsMobileCashbookOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'dues' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="flex items-center gap-0.5">
              <CreditCard className={`w-5 h-5 ${activeTab === 'dues' ? 'text-emerald-600' : 'text-slate-400'}`} />
              <ChevronUp className={`w-3 h-3 transition-transform ${isMobileDuesOpen ? 'rotate-180' : ''}`} />
            </div>
            <span className="text-[10px] leading-tight">Iuran</span>
          </button>

          {isMobileDuesOpen && (
            <div className="absolute bottom-full left-0 mb-2.5 w-60 max-w-[calc(100vw-1.5rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-1.5 z-50">
              <button
                type="button"
                onClick={() => handleSelectDuesOption('MONTHLY')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  activeTab === 'dues' && activeDuesTab === 'MONTHLY'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarDays className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-extrabold truncate">Iuran Bulanan (Rutin)</span>
                </div>
                {activeTab === 'dues' && activeDuesTab === 'MONTHLY' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleSelectDuesOption('INCIDENTAL')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                  activeTab === 'dues' && activeDuesTab === 'INCIDENTAL'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-extrabold truncate">Iuran Insidentil (Khusus)</span>
                </div>
                {activeTab === 'dues' && activeDuesTab === 'INCIDENTAL' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
            </div>
          )}
        </div>

        <div className="relative" ref={cashbookMobileRef}>
          <button
            type="button"
            onClick={() => {
              setIsMobileCashbookOpen((prev) => !prev);
              setIsMobileDuesOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'cashbook' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="flex items-center gap-0.5">
              <Wallet className={`w-5 h-5 ${activeTab === 'cashbook' ? 'text-emerald-600' : 'text-slate-400'}`} />
              <ChevronUp className={`w-3 h-3 transition-transform ${isMobileCashbookOpen ? 'rotate-180' : ''}`} />
            </div>
            <span className="text-[10px] leading-tight">Buku Kas</span>
          </button>

          {isMobileCashbookOpen && (
            <div className="absolute bottom-full -left-6 mb-2.5 w-64 max-w-[calc(100vw-1.5rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-1.5 z-50">
              <button
                type="button"
                onClick={() => handleSelectBookOption('cash')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  activeTab === 'cashbook' && activeBookTab === 'cash'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-extrabold truncate">Buku Kas Operasional RT</span>
                </div>
                {activeTab === 'cashbook' && activeBookTab === 'cash' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleSelectBookOption('debts')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                  activeTab === 'cashbook' && activeBookTab === 'debts'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0"></span>
                  <span className="text-xs font-extrabold truncate">Utang &amp; Piutang ({activeDebtsCount})</span>
                </div>
                {activeTab === 'cashbook' && activeBookTab === 'debts' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleSelectBookOption('salaries')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer mt-1 ${
                  activeTab === 'cashbook' && activeBookTab === 'salaries'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0"></span>
                  <span className="text-xs font-extrabold truncate">Pengelolaan Gaji ({salariesCount})</span>
                </div>
                {activeTab === 'cashbook' && activeBookTab === 'salaries' && (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
            </div>
          )}
        </div>

        <button
          onClick={() => handleSelectMainTab('residents')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
            activeTab === 'residents' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className={`w-5 h-5 ${activeTab === 'residents' ? 'text-emerald-600' : 'text-slate-400'}`} />
          <span className="text-[10px] leading-tight">Warga</span>
        </button>

        <button
          onClick={() => handleSelectMainTab('report')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
            activeTab === 'report' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <BarChart3 className={`w-5 h-5 ${activeTab === 'report' ? 'text-emerald-600' : 'text-slate-400'}`} />
          <span className="text-[10px] leading-tight">Laporan</span>
        </button>

        <button
          onClick={() => handleSelectMainTab('officers')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
            activeTab === 'officers' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Contact className={`w-5 h-5 ${activeTab === 'officers' ? 'text-emerald-600' : 'text-slate-400'}`} />
          <span className="text-[10px] leading-tight">Pengurus</span>
        </button>

        {isAdmin && (
          <button
            onClick={() => handleSelectMainTab('settings')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'settings' ? 'text-emerald-700 font-bold scale-105' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sliders className={`w-5 h-5 ${activeTab === 'settings' ? 'text-emerald-600' : 'text-slate-400'}`} />
            <span className="text-[10px] leading-tight">Pengaturan</span>
          </button>
        )}
      </div>
    </>
  );
};
