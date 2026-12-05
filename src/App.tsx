import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { DuesTable } from './components/DuesTable';
import { Cashbook } from './components/Cashbook';
import { ResidentsDirectory } from './components/ResidentsDirectory';
import { MonthlyReport } from './components/MonthlyReport';
import { SettingsView } from './components/SettingsView';
import { OfficersView } from './components/OfficersView';
import { ReceiptModal } from './components/ReceiptModal';
import { GoogleSyncModal } from './components/GoogleSyncModal';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AlertTriangle, X, Clock } from 'lucide-react';
import { useOfficerSession } from './hooks/useOfficerSession';
import {
  Resident,
  CashTransaction,
  RTProfile,
  MonthKey,
  GoogleSyncState,
  DebtItem,
  IncidentalDuesProgram,
} from './types';
import {
  INITIAL_RESIDENTS,
  INITIAL_TRANSACTIONS,
  INITIAL_RT_PROFILE,
  INITIAL_DEBTS,
} from './data/initialData';
import { initAuth, googleSignIn } from './services/auth';
import { SyncResult } from './services/googleSheets';
import {
  seedInitialDataIfEmpty,
  subscribeToProfile,
  subscribeToResidents,
  subscribeToTransactions,
  subscribeToDebts,
  subscribeToSyncState,
  subscribeToIncidentalDues,
  saveIncidentalDuesProgram,
  deleteIncidentalDuesProgram,
  saveProfile,
  saveTransaction,
  deleteTransaction,
  saveSyncState,
  resetDatabaseToInitial,
  restoreDatabaseFromBackup,
  saveResidentsBatch,
  saveDebtsBatch,
  subscribeToDbErrors,
} from './services/db';

export default function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState<'dues' | 'residents' | 'cashbook' | 'report' | 'officers' | 'settings'>('dues');
  const [activeDuesTab, setActiveDuesTab] = useState<'MONTHLY' | 'INCIDENTAL'>('MONTHLY');
  const [activeBookTab, setActiveBookTab] = useState<'cash' | 'debts' | 'salaries'>('cash');

  // Role: Viewer (Warga) vs Admin (Pengurus RT) with persistent session & 30-min auto-logout
  const {
    isAdmin,
    isSecretary,
    loginAs,
    logout: handleExitAdmin,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
  } = useOfficerSession();
  const [isAdminAuthModalOpen, setIsAdminAuthModalOpen] = useState(false);
  const [dbErrorMessage, setDbErrorMessage] = useState<string | null>(null);

  // Core Data States (synchronized in real-time with Firestore)
  const [residents, setResidents] = useState<Resident[]>(INITIAL_RESIDENTS);
  const [transactions, setTransactions] = useState<CashTransaction[]>(INITIAL_TRANSACTIONS);
  const [debts, setDebts] = useState<DebtItem[]>(INITIAL_DEBTS);
  const [incidentalPrograms, setIncidentalPrograms] = useState<IncidentalDuesProgram[]>([]);
  const [profile, setProfile] = useState<RTProfile>(INITIAL_RT_PROFILE);
  const [syncState, setSyncState] = useState<GoogleSyncState>({
    spreadsheetId: null,
    spreadsheetUrl: null,
    lastSyncedAt: null,
    syncInProgress: false,
  });

  // Google User / Auth
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isGoogleSyncModalOpen, setIsGoogleSyncModalOpen] = useState(false);

  // Digital Receipt Modal State
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<{
    resident: Resident | null;
    months: MonthKey[];
    amount: number;
    method: string;
    receiptNo: string;
    date: string;
    adminFee?: number;
    year?: string;
  }>({
    resident: null,
    months: [],
    amount: 0,
    method: 'Tunai',
    receiptNo: '',
    date: '',
  });

  // Setup Firestore real-time subscriptions and seeding on mount
  useEffect(() => {
    let active = true;

    // Immediately attach real-time subscriptions (reads instant local cache first)
    const unsubProfile = subscribeToProfile((updatedProfile) => {
      if (active) setProfile(updatedProfile);
    });

    const unsubResidents = subscribeToResidents((updatedResidents) => {
      if (active) setResidents(updatedResidents);
    });

    const unsubTransactions = subscribeToTransactions((updatedTransactions) => {
      if (active) setTransactions(updatedTransactions);
    });

    const unsubDebts = subscribeToDebts((updatedDebts) => {
      if (active) setDebts(updatedDebts);
    });

    const unsubSyncState = subscribeToSyncState((updatedSyncState) => {
      if (active) setSyncState(updatedSyncState);
    });

    const unsubIncidental = subscribeToIncidentalDues((updatedIncidental) => {
      if (active) setIncidentalPrograms(updatedIncidental);
    });

    const unsubDbErrors = subscribeToDbErrors((errorMsg) => {
      if (active) setDbErrorMessage(errorMsg);
    });

    // Seed initial data asynchronously in background if first boot
    seedInitialDataIfEmpty().catch((err) => {
      console.warn('Background seed note:', err);
    });

    return () => {
      active = false;
      if (unsubProfile) unsubProfile();
      if (unsubResidents) unsubResidents();
      if (unsubTransactions) unsubTransactions();
      if (unsubDebts) unsubDebts();
      if (unsubSyncState) unsubSyncState();
      if (unsubIncidental) unsubIncidental();
      if (unsubDbErrors) unsubDbErrors();
    };
  }, []);

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setUserEmail(user.email);
        loginAs('admin'); // Automatically grant admin if signed in with Google
      },
      () => {
        setUserEmail(null);
      }
    );
    return () => unsubscribe();
  }, [loginAs]);

  // Google Sign In handler
  const handleGoogleSignIn = async () => {
    try {
      const res = await googleSignIn();
      if (res) {
        setUserEmail(res.user.email);
        loginAs('admin');
      }
    } catch (err: unknown) {
      console.error('Google Sign In failed:', err);
    }
  };

  // Helper to sync whole residents array cleanly (handles add, edit, and delete)
  const handleUpdateResidents = async (newResidents: Resident[]) => {
    try {
      await saveResidentsBatch(newResidents);
    } catch (err: unknown) {
      console.warn('Error updating residents:', err);
    }
  };

  // Helper to sync whole debts array cleanly (handles add, edit, and delete)
  const handleUpdateDebts = async (newDebts: DebtItem[]) => {
    try {
      await saveDebtsBatch(newDebts);
    } catch (err: unknown) {
      console.warn('Error updating debts:', err);
    }
  };

  const handleSaveIncidentalProgram = async (program: IncidentalDuesProgram) => {
    try {
      await saveIncidentalDuesProgram(program);
    } catch (err: unknown) {
      console.warn('Error saving incidental dues program:', err);
    }
  };

  const handleDeleteIncidentalProgram = async (id: string) => {
    try {
      await deleteIncidentalDuesProgram(id);
    } catch (err: unknown) {
      console.warn('Error deleting incidental dues program:', err);
    }
  };

  // Profile Update (writes to Firestore)
  const handleUpdateProfile = async (newProfile: RTProfile) => {
    try {
      await saveProfile(newProfile);
    } catch (err: unknown) {
      console.warn('Error updating profile:', err);
    }
  };

  // Add transaction helper (writes to Firestore)
  const handleAddTransaction = async (newTx: Omit<CashTransaction, 'id'>) => {
    try {
      const uniqueSuffix = Math.random().toString(36).slice(2, 6);
      const tx: CashTransaction = {
        ...newTx,
        id: `tx-${Date.now()}-${uniqueSuffix}`,
      };
      await saveTransaction(tx);
    } catch (err: unknown) {
      console.warn('Error adding transaction:', err);
    }
  };

  const handleUpdateTransaction = async (updatedTx: CashTransaction) => {
    try {
      // 1. Save the updated transaction in Firestore
      await saveTransaction(updatedTx);

      // 2. If the transaction has a receiptNumber, check and sync dates in regular and incidental dues
      if (updatedTx.receiptNumber) {
        const targetReceiptNo = updatedTx.receiptNumber;
        let residentsUpdated = false;

        // Scan and update Regular Monthly Dues paidAt date across 2026 & paymentsByYear
        const newResidents = residents.map((res) => {
          let resChanged = false;
          const updatedPayments = { ...res.payments };

          Object.keys(updatedPayments).forEach((m) => {
            const monthKey = m as MonthKey;
            const pay = updatedPayments[monthKey];
            if (pay && pay.receiptNo === targetReceiptNo) {
              if (pay.paidAt !== updatedTx.date) {
                updatedPayments[monthKey] = {
                  ...pay,
                  paidAt: updatedTx.date,
                };
                resChanged = true;
              }
            }
          });

          let updatedPaymentsByYear = res.paymentsByYear ? { ...res.paymentsByYear } : undefined;
          if (updatedPaymentsByYear) {
            Object.keys(updatedPaymentsByYear).forEach((yr) => {
              const yearMap = { ...(updatedPaymentsByYear![yr] || {}) };
              let yrChanged = false;
              Object.keys(yearMap).forEach((m) => {
                const monthKey = m as MonthKey;
                const pay = yearMap[monthKey];
                if (pay && pay.receiptNo === targetReceiptNo && pay.paidAt !== updatedTx.date) {
                  yearMap[monthKey] = {
                    ...pay,
                    paidAt: updatedTx.date,
                  };
                  yrChanged = true;
                }
              });
              if (yrChanged) {
                updatedPaymentsByYear![yr] = yearMap;
                resChanged = true;
              }
            });
          }

          if (resChanged) {
            residentsUpdated = true;
            return {
              ...res,
              payments: updatedPayments,
              ...(updatedPaymentsByYear ? { paymentsByYear: updatedPaymentsByYear } : {}),
            };
          }
          return res;
        });

        if (residentsUpdated) {
          await handleUpdateResidents(newResidents);
        }

        // Scan and update Incidental Dues Programs paidAt date
        for (const prog of incidentalPrograms) {
          let progChanged = false;
          const updatedPayments = { ...prog.payments };

          Object.keys(updatedPayments).forEach((resId) => {
            const pay = updatedPayments[resId];
            if (pay && pay.receiptNo === targetReceiptNo) {
              if (pay.paidAt !== updatedTx.date) {
                updatedPayments[resId] = {
                  ...pay,
                  paidAt: updatedTx.date,
                };
                progChanged = true;
              }
            }
          });

          if (progChanged) {
            const updatedProg = {
              ...prog,
              payments: updatedPayments,
            };
            await handleSaveIncidentalProgram(updatedProg);
          }
        }
      }
    } catch (err: unknown) {
      console.warn('Error updating transaction:', err);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    try {
      await deleteTransaction(id);
    } catch (err: unknown) {
      console.warn('Error deleting transaction:', err);
    }
  };

  // Open Receipt
  const handleViewReceipt = (
    resident: Resident,
    months: MonthKey[],
    amount: number,
    method: string,
    receiptNo: string,
    date: string,
    adminFee?: number,
    year?: string
  ) => {
    setActiveReceipt({
      resident,
      months,
      amount,
      method,
      receiptNo,
      date,
      adminFee,
      year,
    });
    setIsReceiptModalOpen(true);
  };

  // Reset Data to Initial (writes to Firestore)
  const handleResetData = async () => {
    try {
      await resetDatabaseToInitial();
    } catch (err) {
      console.warn('Error resetting database:', err);
    }
  };

  // Bulk Restore from Backup File (writes to Firestore)
  const handleRestoreData = async (
    restoredResidents: Resident[],
    restoredTransactions: CashTransaction[],
    restoredProfile: RTProfile
  ) => {
    try {
      await restoreDatabaseFromBackup(restoredResidents, restoredTransactions, restoredProfile);
    } catch (err) {
      console.warn('Error restoring backup:', err);
    }
  };

  // Update Sync Success (writes to Firestore)
  const handleSyncSuccess = async (result: SyncResult) => {
    try {
      await saveSyncState({
        spreadsheetId: result.spreadsheetId,
        spreadsheetUrl: result.spreadsheetUrl,
        lastSyncedAt: result.createdAt,
        syncInProgress: false,
      });
    } catch (err) {
      console.warn('Error updating Google sync state:', err);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100/60 text-slate-800 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      {/* Navbar with Role Mode indicator & Google Auth */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDuesTab={activeDuesTab}
        onSelectDuesTab={(duesTab) => {
          setActiveDuesTab(duesTab);
          setActiveTab('dues');
        }}
        activeBookTab={activeBookTab}
        onSelectBookTab={(bookTab) => {
          setActiveBookTab(bookTab);
          setActiveTab('cashbook');
        }}
        activeDebtsCount={debts.filter((d) => d.status === 'BELUM_LUNAS').length}
        salariesCount={transactions.filter((tx) => tx.category === 'Gaji & Honor').length}
        isAdmin={isAdmin}
        isSecretary={isSecretary}
        onRequestAdmin={() => setIsAdminAuthModalOpen(true)}
        onExitAdmin={handleExitAdmin}
        profile={profile}
        userEmail={userEmail}
        onGoogleSignIn={handleGoogleSignIn}
        onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
        syncState={syncState}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6">
        {activeTab === 'dues' && (
          <DuesTable
            residents={residents}
            transactions={transactions}
            isAdmin={isAdmin}
            profile={profile}
            activeDuesTab={activeDuesTab}
            onUpdateResidents={handleUpdateResidents}
            onAddTransaction={handleAddTransaction}
            onViewReceipt={handleViewReceipt}
            incidentalPrograms={incidentalPrograms}
            onSaveIncidentalProgram={handleSaveIncidentalProgram}
            onDeleteIncidentalProgram={handleDeleteIncidentalProgram}
          />
        )}

        {activeTab === 'cashbook' && (
          <Cashbook
            transactions={transactions}
            debts={debts}
            isAdmin={isAdmin}
            profile={profile}
            activeBookTab={activeBookTab}
            onAddTransaction={handleAddTransaction}
            onUpdateTransaction={handleUpdateTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onUpdateDebts={handleUpdateDebts}
          />
        )}

        {activeTab === 'residents' && (
          <ResidentsDirectory
            residents={residents}
            isAdmin={isAdmin || isSecretary}
            isSecretary={isSecretary}
            canEditDues={isAdmin}
            profile={profile}
            onUpdateResidents={handleUpdateResidents}
            onNavigateToDues={() => setActiveTab('dues')}
          />
        )}

        {activeTab === 'report' && (
          <MonthlyReport
            residents={residents}
            transactions={transactions}
            debts={debts}
            profile={profile}
          />
        )}

        {activeTab === 'officers' && (
          <OfficersView
            profile={profile}
            isAdmin={isAdmin}
            onOpenSettings={() => setActiveTab('settings')}
            onUpdateProfile={handleUpdateProfile}
            onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
          />
        )}

        {activeTab === 'settings' && isAdmin && (
          <SettingsView
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            residents={residents}
            transactions={transactions}
            onResetData={handleResetData}
            onRestoreData={handleRestoreData}
            onOpenGoogleSync={() => setIsGoogleSyncModalOpen(true)}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-6 text-center text-xs text-slate-500 print:hidden mt-auto">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            <strong>{profile.name}</strong>
          </div>
          <div className="flex items-center gap-4 text-slate-400">
            <span>Sistem Transparansi Keuangan Lingkungan Warga</span>
            {isAdmin && syncState.spreadsheetUrl && (
              <a
                href={syncState.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-600 hover:underline font-medium"
              >
                Buka Google Sheets
              </a>
            )}
          </div>
        </div>
      </footer>

      {/* Digital Receipt Modal */}
      <ReceiptModal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        resident={activeReceipt.resident}
        monthsPaid={activeReceipt.months}
        totalAmount={activeReceipt.amount}
        paymentMethod={activeReceipt.method}
        receiptNumber={activeReceipt.receiptNo}
        paymentDate={activeReceipt.date}
        profile={profile}
        adminFee={activeReceipt.adminFee}
        duesYear={activeReceipt.year}
      />

      {/* Google Sheets & Drive Sync Confirmation Modal */}
      <GoogleSyncModal
        isOpen={isGoogleSyncModalOpen}
        onClose={() => setIsGoogleSyncModalOpen(false)}
        profile={profile}
        residents={residents}
        transactions={transactions}
        existingSpreadsheetId={syncState.spreadsheetId}
        onSyncSuccess={handleSyncSuccess}
        currentUserEmail={userEmail}
      />

      {/* Admin Authentication Modal */}
      <AdminAuthModal
        isOpen={isAdminAuthModalOpen}
        onClose={() => setIsAdminAuthModalOpen(false)}
        onSuccess={(role) => {
          loginAs(role);
        }}
        profile={profile}
        onGoogleSignIn={handleGoogleSignIn}
      />

      {/* Session Expired Toast Notification (30 Min Inactivity Auto-Logout) */}
      {sessionExpiredNotice && (
        <div className="fixed top-5 right-5 z-50 animate-in fade-in slide-in-from-top-4 duration-300 max-w-md">
          <div className="p-4 rounded-2xl bg-amber-950 text-amber-100 border border-amber-700/80 shadow-2xl flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="font-bold text-amber-200 text-sm">Sesi Login Pengurus Berakhir</p>
              <p className="text-xs text-amber-300/90 leading-relaxed">
                Anda telah otomatis keluar (logout) karena tidak ada aktivitas selama 30 menit. Silakan login kembali untuk mengelola data RT.
              </p>
            </div>
            <button
              onClick={clearSessionExpiredNotice}
              className="p-1 text-amber-400 hover:text-white rounded-lg cursor-pointer hover:bg-amber-900/50 transition-colors"
              title="Tutup pemberitahuan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Database Error Toast Notification */}
      {dbErrorMessage && (
        <div className="fixed bottom-24 lg:bottom-6 right-4 sm:right-6 z-50 animate-bounce-in max-w-md">
          <div className="p-4 rounded-2xl bg-rose-900 text-white border border-rose-700 shadow-2xl flex items-start gap-3 text-xs">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="font-bold text-rose-100">Gagal Menyimpan ke Firebase</p>
              <p className="text-rose-200 leading-relaxed">{dbErrorMessage}</p>
            </div>
            <button
              onClick={() => setDbErrorMessage(null)}
              className="p-1 text-rose-300 hover:text-white rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
