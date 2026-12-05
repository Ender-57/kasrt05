import { initializeApp, getApp, getApps, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import { getAuth, type Auth } from 'firebase/auth';

export interface FirebaseAppletConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

// Optional eager glob: resolves /firebase-applet-config.json locally in AI Studio,
// and cleanly returns {} when the gitignored file is absent (e.g., on GitHub/Vercel).
const localConfigModules = import.meta.glob<{ default: FirebaseAppletConfig }>(
  '/firebase-applet-config.json',
  { eager: true }
);

let configParseError: string | null = null;

function unquoteTrim(value: string): string {
  let s = value.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function parseJsonEnvConfig(raw?: string): Partial<FirebaseAppletConfig> {
  if (!raw) return {};
  const cleaned = unquoteTrim(raw).replace(/,\s*([}\]])/g, '$1');
  if (!cleaned) return {};
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<FirebaseAppletConfig>;
    }
    configParseError = 'VITE_FIREBASE_CONFIG bukan objek JSON yang valid.';
    return {};
  } catch {
    configParseError = 'Format JSON pada VITE_FIREBASE_CONFIG tidak valid.';
    console.warn(configParseError);
    return {};
  }
}

function stripEmptyFields<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      const cleaned = unquoteTrim(value);
      if (cleaned !== '') {
        (result as Record<string, unknown>)[key] = cleaned;
      }
    } else if (value !== undefined && value !== null) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const fileConfig =
    localConfigModules['/firebase-applet-config.json']?.default ?? {};

  const envJsonConfig = parseJsonEnvConfig(import.meta.env.VITE_FIREBASE_CONFIG);

  const envFieldConfig = stripEmptyFields({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
    firestoreDatabaseId:
      import.meta.env.VITE_FIREBASE_DATABASE_ID ||
      import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
  });

  return {
    ...fileConfig,
    ...envJsonConfig,
    ...envFieldConfig,
  };
}

export const firebaseConfig: FirebaseAppletConfig = loadFirebaseConfig();

export const firebaseConfigError: string | null = configParseError;

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? getApps().length === 0
    ? initializeApp(firebaseConfig)
    : getApp()
  : null;

const dbId = firebaseConfig.firestoreDatabaseId?.trim();
export const hasFirestoreDatabaseId = Boolean(dbId);

export const db: Firestore | null = firebaseApp
  ? dbId
    ? getFirestore(firebaseApp, dbId)
    : getFirestore(firebaseApp)
  : null;

export const auth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null;

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (firebaseConfigError) {
    return { ok: false, error: firebaseConfigError };
  }
  if (!db) {
    return {
      ok: false,
      error:
        'Konfigurasi Firebase belum diisi di environment (VITE_FIREBASE_CONFIG / VITE_FIREBASE_*). Data saat ini hanya tersimpan lokal di browser.',
    };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: string })?.code || '';
    if (code === 'not-found' || msg.includes('NOT_FOUND')) {
      return {
        ok: false,
        error:
          'Database Firestore tidak ditemukan. Pastikan VITE_FIREBASE_DATABASE_ID diisi sesuai firestoreDatabaseId pada firebase-applet-config.json.',
      };
    }
    if (msg.includes('the client is offline')) {
      return {
        ok: false,
        error:
          'Tidak dapat terhubung ke server Firestore (offline atau konfigurasi projectId / databaseId tidak sesuai).',
      };
    }
    if (code === 'permission-denied' || msg.includes('Missing or insufficient permissions')) {
      return {
        ok: false,
        error: 'Akses Firestore ditolak oleh Security Rules (permission-denied).',
      };
    }
    return { ok: false, error: msg };
  }
}

if (!isFirebaseConfigured && typeof window !== 'undefined') {
  console.warn(
    'Firebase belum terkonfigurasi. Tambahkan variabel VITE_FIREBASE_* atau VITE_FIREBASE_CONFIG di environment Vercel untuk mengaktifkan sinkronisasi Firestore.'
  );
}
