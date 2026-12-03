import { initializeApp, getApp, getApps, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getFirestore, type Firestore } from 'firebase/firestore';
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

function parseJsonEnvConfig(raw?: string): Partial<FirebaseAppletConfig> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<FirebaseAppletConfig>) : {};
  } catch {
    console.warn('VITE_FIREBASE_CONFIG tidak valid (bukan JSON).');
    return {};
  }
}

function stripEmptyFields<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed !== '') {
        (result as Record<string, unknown>)[key] = trimmed;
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

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? getApps().length === 0
    ? initializeApp(firebaseConfig)
    : getApp()
  : null;

const dbId = firebaseConfig.firestoreDatabaseId?.trim();

export const db: Firestore | null = firebaseApp
  ? dbId
    ? getFirestore(firebaseApp, dbId)
    : getFirestore(firebaseApp)
  : null;

export const auth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null;

if (!isFirebaseConfigured && typeof window !== 'undefined') {
  console.warn(
    'Firebase belum terkonfigurasi. Tambahkan variabel VITE_FIREBASE_* di environment Vercel untuk mengaktifkan sinkronisasi Firestore; aplikasi berjalan menggunakan cache lokal.'
  );
}
