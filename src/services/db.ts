import {
  doc,
  setDoc,
  getDoc,
  collection,
  getDocs,
  onSnapshot,
  writeBatch,
  deleteDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, testFirestoreConnection } from './firebaseClient';
import {
  Resident,
  CashTransaction,
  RTProfile,
  DebtItem,
  GoogleSyncState,
  IncidentalDuesProgram,
} from '../types';
import {
  INITIAL_RESIDENTS,
  INITIAL_TRANSACTIONS,
  INITIAL_RT_PROFILE,
  INITIAL_DEBTS,
} from '../data/initialData';
import { resolveAdminPin, resolveSecretaryPin, isSha256 } from '../utils/crypto';

export { db };

const PROFILE_DOC_ID = 'rt05_profile';
const SYNC_STATE_DOC_ID = 'rt05_sync';

// Local storage keys for resilient offline-first persistence
const STORAGE_KEYS = {
  PROFILE: 'rt05_local_profile',
  SYNC_STATE: 'rt05_local_sync_state',
  RESIDENTS: 'rt05_local_residents',
  TRANSACTIONS: 'rt05_local_transactions',
  DEBTS: 'rt05_local_debts',
  INCIDENTAL: 'rt05_local_incidental',
};

function getLocalData<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw) as T;
  } catch {
    return defaultValue;
  }
}

function setLocalData<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Could not cache to localStorage:', err);
  }
}

// Reactive listeners to sync state across the app immediately
const profileListeners = new Set<(profile: RTProfile) => void>();
const residentsListeners = new Set<(residents: Resident[]) => void>();
const transactionsListeners = new Set<(transactions: CashTransaction[]) => void>();
const debtsListeners = new Set<(debts: DebtItem[]) => void>();
const syncStateListeners = new Set<(syncState: GoogleSyncState) => void>();
const incidentalListeners = new Set<(programs: IncidentalDuesProgram[]) => void>();

const dbErrorListeners = new Set<(message: string | null) => void>();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let lastFirestoreResidentsMap: Map<string, Resident> | null = null;
let lastFirestoreDebtsMap: Map<string, DebtItem> | null = null;

function notifyDbError(message: string | null) {
  dbErrorListeners.forEach((fn) => fn(message));
}

export const subscribeToDbErrors = (onError: (message: string | null) => void) => {
  dbErrorListeners.add(onError);
  return () => {
    dbErrorListeners.delete(onError);
  };
};

function formatFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string })?.code || '';
  if (code === 'not-found' || raw.includes('NOT_FOUND')) {
    return 'Database Firestore tidak ditemukan. Pastikan VITE_FIREBASE_DATABASE_ID sesuai dengan firestoreDatabaseId.';
  }
  if (code === 'permission-denied' || raw.includes('Missing or insufficient permissions')) {
    return 'Akses tulis ke Firestore ditolak (permission-denied). Periksa Firestore Rules Anda.';
  }
  if (code === 'resource-exhausted' || raw.includes('Quota exceeded')) {
    return 'Kuota harian Firestore telah habis (Quota exceeded). Data sementara tersimpan di browser.';
  }
  if (raw.includes('exceeds the maximum allowed size') || raw.includes('1048576')) {
    return 'Ukuran data/lampiran melebihi batas 1MB Firestore. Gunakan lampiran gambar berukuran lebih kecil (<650KB) atau Google Drive.';
  }
  if (raw.includes('the client is offline')) {
    return 'Perangkat offline atau gagal menjangkau server Firestore.';
  }
  return `Gagal sinkronisasi ke Firestore: ${raw}`;
}

function reportFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  notifyDbError(formatFriendlyFirestoreError(error));
}

function notifyProfile(profile: RTProfile) {
  profileListeners.forEach((fn) => fn(profile));
}

function notifyResidents(residents: Resident[]) {
  residentsListeners.forEach((fn) => fn(residents));
}

function notifyTransactions(txs: CashTransaction[]) {
  transactionsListeners.forEach((fn) => fn(txs));
}

function notifyDebts(debts: DebtItem[]) {
  debtsListeners.forEach((fn) => fn(debts));
}

function notifySyncState(syncState: GoogleSyncState) {
  syncStateListeners.forEach((fn) => fn(syncState));
}

function notifyIncidental(programs: IncidentalDuesProgram[]) {
  incidentalListeners.forEach((fn) => fn(programs));
}

/**
 * Helper to recursively remove undefined fields and non-finite numbers before saving to Firestore.
 */
export function sanitizeData<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return null as unknown as T;
  }
  if (typeof obj === 'number' && !Number.isFinite(obj)) {
    return 0 as unknown as T;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeData) as unknown as T;
  }
  if (typeof obj === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = sanitizeData(value);
      }
    }
    return cleaned as T;
  }
  return obj;
}

/**
 * Initializes local storage cache with initial data if empty or outdated
 */
function initLocalStorageIfEmpty() {
  if (typeof window === 'undefined') return;

  if (localStorage.getItem(STORAGE_KEYS.PROFILE) === null) {
    setLocalData(STORAGE_KEYS.PROFILE, INITIAL_RT_PROFILE);
    notifyProfile(INITIAL_RT_PROFILE);
  }
  if (localStorage.getItem(STORAGE_KEYS.SYNC_STATE) === null) {
    setLocalData(STORAGE_KEYS.SYNC_STATE, {
      spreadsheetId: null,
      spreadsheetUrl: null,
      lastSyncedAt: null,
      syncInProgress: false,
    });
  }
  if (localStorage.getItem(STORAGE_KEYS.RESIDENTS) === null) {
    setLocalData(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
    notifyResidents(INITIAL_RESIDENTS);
  }
  if (localStorage.getItem(STORAGE_KEYS.TRANSACTIONS) === null) {
    setLocalData(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
    notifyTransactions(INITIAL_TRANSACTIONS);
  }
  if (localStorage.getItem(STORAGE_KEYS.DEBTS) === null) {
    setLocalData(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
    notifyDebts(INITIAL_DEBTS);
  }
  if (localStorage.getItem(STORAGE_KEYS.INCIDENTAL) === null) {
    setLocalData(STORAGE_KEYS.INCIDENTAL, []);
  }
}

/**
 * Seeds Firestore collections if profile does not exist yet (first boot only)
 */
export const seedInitialDataIfEmpty = async () => {
  initLocalStorageIfEmpty();
  const conn = await testFirestoreConnection();
  if (!conn.ok) {
    if (conn.error) notifyDbError(conn.error);
    return;
  }
  const firestore = db;
  if (!firestore) return;

  try {
    const profileRef = doc(firestore, 'profile', PROFILE_DOC_ID);
    const profileSnap = await getDoc(profileRef);

    if (!profileSnap.exists()) {
      await setDoc(profileRef, sanitizeData(INITIAL_RT_PROFILE));
    } else {
      const currentProfileData = profileSnap.data() as Partial<RTProfile>;
      const currentPin = currentProfileData?.adminPin
        ? resolveAdminPin(currentProfileData.adminPin)
        : INITIAL_RT_PROFILE.adminPin;
      const currentSecPin = currentProfileData?.secretaryPin
        ? resolveSecretaryPin(currentProfileData.secretaryPin)
        : (INITIAL_RT_PROFILE.secretaryPin || '654321');

      const mergedProfile: RTProfile = {
        ...INITIAL_RT_PROFILE,
        ...currentProfileData,
        adminPin: currentPin,
        secretaryPin: currentSecPin,
        officers:
          currentProfileData?.officers && currentProfileData.officers.length > 0
            ? currentProfileData.officers
            : INITIAL_RT_PROFILE.officers,
        programKerjaList:
          currentProfileData?.programKerjaList && currentProfileData.programKerjaList.length > 0
            ? currentProfileData.programKerjaList
            : INITIAL_RT_PROFILE.programKerjaList,
      };

      await setDoc(profileRef, sanitizeData(mergedProfile), { merge: true });
    }

    // Check & seed Residents if collection in Firestore is empty
    const resSnap = await getDocs(collection(firestore, 'residents'));
    if (resSnap.empty) {
      const batch = writeBatch(firestore);
      INITIAL_RESIDENTS.forEach((r) => {
        batch.set(doc(firestore, 'residents', r.id), sanitizeData(r));
      });
      await batch.commit();
    }

    // Check & seed Transactions if collection in Firestore is empty
    const txSnap = await getDocs(collection(firestore, 'transactions'));
    if (txSnap.empty) {
      const batch = writeBatch(firestore);
      INITIAL_TRANSACTIONS.forEach((t) => {
        batch.set(doc(firestore, 'transactions', t.id), sanitizeData(t));
      });
      await batch.commit();
    }

    // Check & seed Debts if collection in Firestore is empty
    const debtSnap = await getDocs(collection(firestore, 'debts'));
    if (debtSnap.empty && INITIAL_DEBTS.length > 0) {
      const batch = writeBatch(firestore);
      INITIAL_DEBTS.forEach((d) => {
        batch.set(doc(firestore, 'debts', d.id), sanitizeData(d));
      });
      await batch.commit();
    }
  } catch (err: unknown) {
    reportFirestoreError(err, OperationType.WRITE, 'seed');
  }
};

/**
 * Real-time subscribers with immediate local cache return + Firestore sync
 */
export const subscribeToProfile = (onUpdate: (profile: RTProfile) => void) => {
  // 1. Immediately provide local data
  const cached = getLocalData<RTProfile>(STORAGE_KEYS.PROFILE, INITIAL_RT_PROFILE);
  onUpdate(cached);

  profileListeners.add(onUpdate);
  if (!db) {
    return () => {
      profileListeners.delete(onUpdate);
    };
  }

  // 2. Attach Firestore listener with error handler
  const ref = doc(db, 'profile', PROFILE_DOC_ID);
  const unsub = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as RTProfile;
        if (data.adminPin && (isSha256(data.adminPin) || data.adminPin.length > 10)) {
          const plainPin = resolveAdminPin(data.adminPin);
          data.adminPin = plainPin;
          updateDoc(ref, { adminPin: plainPin }).catch(() => {});
        }
        if (data.secretaryPin && (isSha256(data.secretaryPin) || data.secretaryPin.length > 10)) {
          const plainSecPin = resolveSecretaryPin(data.secretaryPin);
          data.secretaryPin = plainSecPin;
          updateDoc(ref, { secretaryPin: plainSecPin }).catch(() => {});
        }
        setLocalData(STORAGE_KEYS.PROFILE, data);
        notifyProfile(data);
      }
    },
    (error) => {
      console.warn('Profile subscription notice:', error.message);
    }
  );

  return () => {
    profileListeners.delete(onUpdate);
    unsub();
  };
};

export const subscribeToSyncState = (onUpdate: (syncState: GoogleSyncState) => void) => {
  const cached = getLocalData<GoogleSyncState>(STORAGE_KEYS.SYNC_STATE, {
    spreadsheetId: null,
    spreadsheetUrl: null,
    lastSyncedAt: null,
    syncInProgress: false,
  });
  onUpdate(cached);

  syncStateListeners.add(onUpdate);
  if (!db) {
    return () => {
      syncStateListeners.delete(onUpdate);
    };
  }

  const ref = doc(db, 'syncState', SYNC_STATE_DOC_ID);
  const unsub = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as GoogleSyncState;
        setLocalData(STORAGE_KEYS.SYNC_STATE, data);
        notifySyncState(data);
      }
    },
    (error) => {
      console.warn('Sync state subscription notice:', error.message);
    }
  );

  return () => {
    syncStateListeners.delete(onUpdate);
    unsub();
  };
};

export const subscribeToResidents = (onUpdate: (residents: Resident[]) => void) => {
  const cached = getLocalData<Resident[]>(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
  const initialList = cached.length > 0 ? cached : INITIAL_RESIDENTS;
  initialList.sort((a, b) => a.houseNo.localeCompare(b.houseNo, undefined, { numeric: true }));
  onUpdate(initialList);

  residentsListeners.add(onUpdate);
  if (!db) {
    return () => {
      residentsListeners.delete(onUpdate);
    };
  }

  const ref = collection(db, 'residents');
  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!snap.empty) {
        const list: Resident[] = [];
        snap.forEach((d) => {
          list.push(d.data() as Resident);
        });
        list.sort((a, b) => a.houseNo.localeCompare(b.houseNo, undefined, { numeric: true }));
        lastFirestoreResidentsMap = new Map(list.map((r) => [r.id, r]));
        setLocalData(STORAGE_KEYS.RESIDENTS, list);
        notifyResidents(list);
      } else {
        const fallback = getLocalData<Resident[]>(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
        const activeList = fallback.length > 0 ? fallback : INITIAL_RESIDENTS;
        setLocalData(STORAGE_KEYS.RESIDENTS, activeList);
        notifyResidents(activeList);
        saveResidentsBatch(activeList).catch(() => {});
      }
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, 'residents');
    }
  );

  return () => {
    residentsListeners.delete(onUpdate);
    unsub();
  };
};

export const subscribeToTransactions = (onUpdate: (transactions: CashTransaction[]) => void) => {
  const cached = getLocalData<CashTransaction[]>(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
  const initialList = cached.length > 0 ? cached : INITIAL_TRANSACTIONS;
  initialList.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  onUpdate(initialList);

  transactionsListeners.add(onUpdate);
  if (!db) {
    return () => {
      transactionsListeners.delete(onUpdate);
    };
  }

  const ref = collection(db, 'transactions');
  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!snap.empty) {
        const list: CashTransaction[] = [];
        snap.forEach((d) => {
          list.push(d.data() as CashTransaction);
        });
        list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
        setLocalData(STORAGE_KEYS.TRANSACTIONS, list);
        notifyTransactions(list);
      } else {
        const fallback = getLocalData<CashTransaction[]>(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
        const activeList = fallback.length > 0 ? fallback : INITIAL_TRANSACTIONS;
        setLocalData(STORAGE_KEYS.TRANSACTIONS, activeList);
        notifyTransactions(activeList);
        if (db) {
          const batch = writeBatch(db);
          activeList.forEach((t) => batch.set(doc(db!, 'transactions', t.id), sanitizeData(t)));
          batch.commit().catch(() => {});
        }
      }
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, 'transactions');
    }
  );

  return () => {
    transactionsListeners.delete(onUpdate);
    unsub();
  };
};

export const subscribeToDebts = (onUpdate: (debts: DebtItem[]) => void) => {
  const cached = getLocalData<DebtItem[]>(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
  const initialList = cached.length > 0 ? cached : INITIAL_DEBTS;
  initialList.sort((a, b) => b.date.localeCompare(a.date));
  onUpdate(initialList);

  debtsListeners.add(onUpdate);
  if (!db) {
    return () => {
      debtsListeners.delete(onUpdate);
    };
  }

  const ref = collection(db, 'debts');
  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!snap.empty) {
        const list: DebtItem[] = [];
        snap.forEach((d) => {
          list.push(d.data() as DebtItem);
        });
        list.sort((a, b) => b.date.localeCompare(a.date));
        lastFirestoreDebtsMap = new Map(list.map((d) => [d.id, d]));
        setLocalData(STORAGE_KEYS.DEBTS, list);
        notifyDebts(list);
      } else {
        const fallback = getLocalData<DebtItem[]>(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
        const activeList = fallback.length > 0 ? fallback : INITIAL_DEBTS;
        setLocalData(STORAGE_KEYS.DEBTS, activeList);
        notifyDebts(activeList);
        saveDebtsBatch(activeList).catch(() => {});
      }
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, 'debts');
    }
  );

  return () => {
    debtsListeners.delete(onUpdate);
    unsub();
  };
};

export const subscribeToIncidentalDues = (onUpdate: (programs: IncidentalDuesProgram[]) => void) => {
  const cached = getLocalData<IncidentalDuesProgram[]>(STORAGE_KEYS.INCIDENTAL, []);
  cached.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  onUpdate(cached);

  incidentalListeners.add(onUpdate);
  if (!db) {
    return () => {
      incidentalListeners.delete(onUpdate);
    };
  }

  const ref = collection(db, 'incidentalDues');
  const unsub = onSnapshot(
    ref,
    (snap) => {
      const list: IncidentalDuesProgram[] = [];
      snap.forEach((d) => {
        list.push(d.data() as IncidentalDuesProgram);
      });
      list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
      setLocalData(STORAGE_KEYS.INCIDENTAL, list);
      notifyIncidental(list);
    },
    (error) => {
      console.warn('Incidental dues subscription notice:', error.message);
    }
  );

  return () => {
    incidentalListeners.delete(onUpdate);
    unsub();
  };
};

/**
 * Mutator functions: Update local storage and dispatch to listeners immediately,
 * then sync to Firestore in background.
 */
export const saveProfile = async (profile: RTProfile) => {
  const cleanProfile: RTProfile = {
    ...profile,
    adminPin: resolveAdminPin(profile.adminPin),
    secretaryPin: resolveSecretaryPin(profile.secretaryPin),
  };

  setLocalData(STORAGE_KEYS.PROFILE, cleanProfile);
  notifyProfile(cleanProfile);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Perubahan profil hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'profile', PROFILE_DOC_ID);
    await setDoc(ref, sanitizeData(cleanProfile));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `profile/${PROFILE_DOC_ID}`);
  }
};

export const saveSyncState = async (syncState: GoogleSyncState) => {
  setLocalData(STORAGE_KEYS.SYNC_STATE, syncState);
  notifySyncState(syncState);
  if (!db) return;

  try {
    const ref = doc(db, 'syncState', SYNC_STATE_DOC_ID);
    await setDoc(ref, sanitizeData(syncState));
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `syncState/${SYNC_STATE_DOC_ID}`);
  }
};

export const saveResident = async (resident: Resident) => {
  const current = getLocalData<Resident[]>(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
  const idx = current.findIndex((r) => r.id === resident.id);
  const updated = [...current];
  if (idx >= 0) {
    updated[idx] = resident;
  } else {
    updated.push(resident);
  }
  updated.sort((a, b) => a.houseNo.localeCompare(b.houseNo, undefined, { numeric: true }));

  setLocalData(STORAGE_KEYS.RESIDENTS, updated);
  notifyResidents(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Data warga baru hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'residents', resident.id);
    await setDoc(ref, sanitizeData(resident));
    if (lastFirestoreResidentsMap) {
      lastFirestoreResidentsMap.set(resident.id, resident);
    }
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `residents/${resident.id}`);
  }
};

export const deleteResident = async (id: string) => {
  const current = getLocalData<Resident[]>(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
  const updated = current.filter((r) => r.id !== id);

  setLocalData(STORAGE_KEYS.RESIDENTS, updated);
  notifyResidents(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Penghapusan hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'residents', id);
    await deleteDoc(ref);
    if (lastFirestoreResidentsMap) {
      lastFirestoreResidentsMap.delete(id);
    }
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.DELETE, `residents/${id}`);
  }
};

export const saveResidentsBatch = async (newResidents: Resident[]) => {
  const sorted = [...newResidents].sort((a, b) =>
    a.houseNo.localeCompare(b.houseNo, undefined, { numeric: true })
  );

  const cachedResidents = getLocalData<Resident[]>(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);

  // 1. Immediately update local storage and notify UI subscribers for instant response
  setLocalData(STORAGE_KEYS.RESIDENTS, sorted);
  notifyResidents(sorted);

  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Data warga hanya tersimpan di browser ini.');
    return;
  }

  // 2. Diff against last confirmed Firestore state (or cached fallback if snapshot hasn't arrived yet)
  const newMap = new Map(sorted.map((r) => [r.id, r]));
  const baselineMap =
    lastFirestoreResidentsMap ?? new Map(cachedResidents.map((r) => [r.id, r]));

  const deletedIds = Array.from(baselineMap.keys()).filter((id) => !newMap.has(id));
  const changedResidents = sorted.filter((r) => {
    const old = baselineMap.get(r.id);
    if (!old) return true;
    return JSON.stringify(old) !== JSON.stringify(r);
  });

  // If no changes, return early
  if (deletedIds.length === 0 && changedResidents.length === 0) {
    return;
  }

  // 3. Batch sync only diffs to Firestore
  try {
    const ops: Array<{ type: 'set' | 'delete'; id: string; data?: Resident }> = [];
    deletedIds.forEach((id) => ops.push({ type: 'delete', id }));
    changedResidents.forEach((r) => ops.push({ type: 'set', id: r.id, data: r }));

    const BATCH_SIZE = 400;
    for (let i = 0; i < ops.length; i += BATCH_SIZE) {
      const chunk = ops.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((op) => {
        const ref = doc(db!, 'residents', op.id);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else if (op.data) {
          batch.set(ref, sanitizeData(op.data));
        }
      });
      await batch.commit();
    }
    lastFirestoreResidentsMap = new Map(sorted.map((r) => [r.id, r]));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, 'residents');
  }
};

export const saveTransaction = async (tx: CashTransaction) => {
  const current = getLocalData<CashTransaction[]>(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
  const idx = current.findIndex((t) => t.id === tx.id);
  const updated = [...current];
  if (idx >= 0) {
    updated[idx] = tx;
  } else {
    updated.unshift(tx);
  }
  updated.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  setLocalData(STORAGE_KEYS.TRANSACTIONS, updated);
  notifyTransactions(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Transaksi baru hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'transactions', tx.id);
    await setDoc(ref, sanitizeData(tx));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `transactions/${tx.id}`);
  }
};

export const deleteTransaction = async (id: string) => {
  const current = getLocalData<CashTransaction[]>(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
  const updated = current.filter((t) => t.id !== id);

  setLocalData(STORAGE_KEYS.TRANSACTIONS, updated);
  notifyTransactions(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Penghapusan transaksi hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'transactions', id);
    await deleteDoc(ref);
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.DELETE, `transactions/${id}`);
  }
};

export const saveDebt = async (debt: DebtItem) => {
  const current = getLocalData<DebtItem[]>(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
  const idx = current.findIndex((d) => d.id === debt.id);
  const updated = [...current];
  if (idx >= 0) {
    updated[idx] = debt;
  } else {
    updated.unshift(debt);
  }
  updated.sort((a, b) => b.date.localeCompare(a.date));

  setLocalData(STORAGE_KEYS.DEBTS, updated);
  notifyDebts(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Data hutang/piutang hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'debts', debt.id);
    await setDoc(ref, sanitizeData(debt));
    if (lastFirestoreDebtsMap) {
      lastFirestoreDebtsMap.set(debt.id, debt);
    }
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `debts/${debt.id}`);
  }
};

export const deleteDebt = async (id: string) => {
  const current = getLocalData<DebtItem[]>(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
  const updated = current.filter((d) => d.id !== id);

  setLocalData(STORAGE_KEYS.DEBTS, updated);
  notifyDebts(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Penghapusan hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'debts', id);
    await deleteDoc(ref);
    if (lastFirestoreDebtsMap) {
      lastFirestoreDebtsMap.delete(id);
    }
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.DELETE, `debts/${id}`);
  }
};

export const saveDebtsBatch = async (debts: DebtItem[]) => {
  const sorted = [...debts].sort((a, b) => b.date.localeCompare(a.date));
  const cachedDebts = getLocalData<DebtItem[]>(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);

  // 1. Immediately update local storage and notify UI subscribers for instant response
  setLocalData(STORAGE_KEYS.DEBTS, sorted);
  notifyDebts(sorted);

  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Data hutang/piutang hanya tersimpan di browser ini.');
    return;
  }

  // 2. Diff against last confirmed Firestore state (or cached fallback)
  const newMap = new Map(sorted.map((d) => [d.id, d]));
  const baselineMap =
    lastFirestoreDebtsMap ?? new Map(cachedDebts.map((d) => [d.id, d]));

  const deletedIds = Array.from(baselineMap.keys()).filter((id) => !newMap.has(id));
  const changedDebts = sorted.filter((d) => {
    const old = baselineMap.get(d.id);
    if (!old) return true;
    return JSON.stringify(old) !== JSON.stringify(d);
  });

  // If no changes, return early
  if (deletedIds.length === 0 && changedDebts.length === 0) {
    return;
  }

  // 3. Batch sync only diffs to Firestore
  try {
    const ops: Array<{ type: 'set' | 'delete'; id: string; data?: DebtItem }> = [];
    deletedIds.forEach((id) => ops.push({ type: 'delete', id }));
    changedDebts.forEach((d) => ops.push({ type: 'set', id: d.id, data: d }));

    const BATCH_SIZE = 400;
    for (let i = 0; i < ops.length; i += BATCH_SIZE) {
      const chunk = ops.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((op) => {
        const ref = doc(db!, 'debts', op.id);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else if (op.data) {
          batch.set(ref, sanitizeData(op.data));
        }
      });
      await batch.commit();
    }
    lastFirestoreDebtsMap = new Map(sorted.map((d) => [d.id, d]));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, 'debts');
  }
};

export const saveIncidentalDuesProgram = async (program: IncidentalDuesProgram) => {
  const current = getLocalData<IncidentalDuesProgram[]>(STORAGE_KEYS.INCIDENTAL, []);
  const idx = current.findIndex((p) => p.id === program.id);
  const updated = [...current];
  if (idx >= 0) {
    updated[idx] = program;
  } else {
    updated.unshift(program);
  }
  updated.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  setLocalData(STORAGE_KEYS.INCIDENTAL, updated);
  notifyIncidental(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Program insidental hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'incidentalDues', program.id);
    await setDoc(ref, sanitizeData(program));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, `incidentalDues/${program.id}`);
  }
};

export const deleteIncidentalDuesProgram = async (id: string) => {
  const current = getLocalData<IncidentalDuesProgram[]>(STORAGE_KEYS.INCIDENTAL, []);
  const updated = current.filter((p) => p.id !== id);

  setLocalData(STORAGE_KEYS.INCIDENTAL, updated);
  notifyIncidental(updated);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Penghapusan hanya tersimpan di browser ini.');
    return;
  }

  try {
    const ref = doc(db, 'incidentalDues', id);
    await deleteDoc(ref);
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.DELETE, `incidentalDues/${id}`);
  }
};

/**
 * Complete Database Reset / Overwrite
 */
export const resetDatabaseToInitial = async () => {
  setLocalData(STORAGE_KEYS.PROFILE, INITIAL_RT_PROFILE);
  setLocalData(STORAGE_KEYS.SYNC_STATE, {
    spreadsheetId: null,
    spreadsheetUrl: null,
    lastSyncedAt: null,
    syncInProgress: false,
  });
  setLocalData(STORAGE_KEYS.RESIDENTS, INITIAL_RESIDENTS);
  setLocalData(STORAGE_KEYS.TRANSACTIONS, INITIAL_TRANSACTIONS);
  setLocalData(STORAGE_KEYS.DEBTS, INITIAL_DEBTS);
  setLocalData(STORAGE_KEYS.INCIDENTAL, []);

  notifyProfile(INITIAL_RT_PROFILE);
  notifyResidents(INITIAL_RESIDENTS);
  notifyTransactions(INITIAL_TRANSACTIONS);
  notifyDebts(INITIAL_DEBTS);
  notifyIncidental([]);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Reset hanya berlaku lokal di browser ini.');
    return;
  }

  try {
    const batch = writeBatch(db);
    const profileRef = doc(db, 'profile', PROFILE_DOC_ID);
    batch.set(profileRef, INITIAL_RT_PROFILE);

    const syncRef = doc(db, 'syncState', SYNC_STATE_DOC_ID);
    batch.set(syncRef, {
      spreadsheetId: null,
      spreadsheetUrl: null,
      lastSyncedAt: null,
      syncInProgress: false,
    });

    const resSnap = await getDocs(collection(db, 'residents'));
    resSnap.forEach((d) => batch.delete(d.ref));

    const txSnap = await getDocs(collection(db, 'transactions'));
    txSnap.forEach((d) => batch.delete(d.ref));

    const debtSnap = await getDocs(collection(db, 'debts'));
    debtSnap.forEach((d) => batch.delete(d.ref));

    INITIAL_RESIDENTS.forEach((r) => {
      const ref = doc(db!, 'residents', r.id);
      batch.set(ref, r);
    });

    INITIAL_TRANSACTIONS.forEach((t) => {
      const ref = doc(db!, 'transactions', t.id);
      batch.set(ref, t);
    });

    INITIAL_DEBTS.forEach((d) => {
      const ref = doc(db!, 'debts', d.id);
      batch.set(ref, d);
    });

    await batch.commit();
    lastFirestoreResidentsMap = new Map(INITIAL_RESIDENTS.map((r) => [r.id, r]));
    lastFirestoreDebtsMap = new Map(INITIAL_DEBTS.map((d) => [d.id, d]));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, 'reset');
  }
};

/**
 * Bulk restore from JSON backup file
 */
export const restoreDatabaseFromBackup = async (
  restoredResidents: Resident[],
  restoredTransactions: CashTransaction[],
  restoredProfile: RTProfile
) => {
  setLocalData(STORAGE_KEYS.PROFILE, restoredProfile);
  setLocalData(STORAGE_KEYS.RESIDENTS, restoredResidents);
  setLocalData(STORAGE_KEYS.TRANSACTIONS, restoredTransactions);

  notifyProfile(restoredProfile);
  notifyResidents(restoredResidents);
  notifyTransactions(restoredTransactions);
  if (!db) {
    notifyDbError('Konfigurasi Firebase belum tersedia. Restore hanya berlaku lokal di browser ini.');
    return;
  }

  try {
    const batch = writeBatch(db);

    const resSnap = await getDocs(collection(db, 'residents'));
    resSnap.forEach((d) => batch.delete(d.ref));

    const txSnap = await getDocs(collection(db, 'transactions'));
    txSnap.forEach((d) => batch.delete(d.ref));

    const profileRef = doc(db, 'profile', PROFILE_DOC_ID);
    batch.set(profileRef, restoredProfile);

    restoredResidents.forEach((r) => {
      const ref = doc(db!, 'residents', r.id);
      batch.set(ref, r);
    });

    restoredTransactions.forEach((t) => {
      const ref = doc(db!, 'transactions', t.id);
      batch.set(ref, t);
    });

    await batch.commit();
    lastFirestoreResidentsMap = new Map(restoredResidents.map((r) => [r.id, r]));
    notifyDbError(null);
  } catch (err) {
    reportFirestoreError(err, OperationType.WRITE, 'restore');
  }
};
