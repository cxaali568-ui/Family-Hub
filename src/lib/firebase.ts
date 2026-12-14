import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import { initializeFirestore, Firestore, doc, getDoc, getDocFromServer } from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';

// Safely load optional fallback config if present in local workspace without breaking builds if absent
const fallbackModules = typeof (import.meta as any).glob === 'function'
  ? ((import.meta as any).glob('/*firebase-applet-config.json', { eager: true }) as Record<string, any>)
  : {};
const appletConfig: Record<string, any> = Object.values(fallbackModules)[0]?.default || Object.values(fallbackModules)[0] || {};

// Safely resolve config value: prioritize VITE_FIREBASE_* environment variables, falling back to local config
const resolveConfig = (envVal: string | undefined, defaultVal?: string): string => {
  return envVal && envVal !== '1' && envVal.trim() !== '' ? envVal : (defaultVal || '');
};

const firebaseConfig = {
  apiKey: resolveConfig(import.meta.env.VITE_FIREBASE_API_KEY, appletConfig.apiKey),
  authDomain: resolveConfig(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, appletConfig.authDomain),
  projectId: resolveConfig(import.meta.env.VITE_FIREBASE_PROJECT_ID, appletConfig.projectId),
  storageBucket: resolveConfig(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, appletConfig.storageBucket),
  messagingSenderId: resolveConfig(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID, appletConfig.messagingSenderId),
  appId: resolveConfig(import.meta.env.VITE_FIREBASE_APP_ID, appletConfig.appId),
};

let app: FirebaseApp;
if (!getApps().length) {
  app = initializeApp({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    messagingSenderId: firebaseConfig.messagingSenderId,
    appId: firebaseConfig.appId,
  });
} else {
  app = getApp();
}

export const auth: Auth = getAuth(app);

// Use standard Firestore with provisioned databaseId (from env or appletConfig) and auto-detect long polling
const rawDatabaseId = resolveConfig(
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
  appletConfig.firestoreDatabaseId
).trim();

// In Google Cloud Firestore, the primary database is named '(default)' (with parentheses).
// In the Firebase JS SDK, connecting to the primary database is specified by passing undefined.
// Passing the unparenthesized string 'default' triggers: "Database 'default' not found".
const isDefaultDatabase =
  !rawDatabaseId ||
  rawDatabaseId === 'default' ||
  rawDatabaseId === '(default)' ||
  rawDatabaseId === '""' ||
  rawDatabaseId === "''";

const databaseId = isDefaultDatabase ? undefined : rawDatabaseId;

export const db: Firestore = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
  },
  databaseId
);

export const storage: FirebaseStorage = getStorage(app);
// Cap storage retries to 6 seconds so failed/unreachable storage calls fail fast instead of hanging for 10 minutes
try {
  (storage as any).maxUploadRetryTime = 6000;
  (storage as any).maxOperationRetryTime = 6000;
} catch {
  // safe fallback
}

// Set local browser persistence
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn("Could not set Auth persistence:", err);
});

/**
 * Waits until Firebase Auth finishes restoring its persistent session (so auth.currentUser / request.auth is ready).
 */
export async function waitForAuthReady(timeoutMs = 5000): Promise<FirebaseUser | null> {
  if (auth.currentUser) return auth.currentUser;

  try {
    if (typeof (auth as any).authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
      if (auth.currentUser) return auth.currentUser;
    }
  } catch {
    // Fallback to listener below
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (u: FirebaseUser | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        unsub();
      } catch {}
      resolve(u);
    };

    const timer = setTimeout(() => finish(auth.currentUser), Math.min(timeoutMs, 1500));
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      finish(fbUser);
    });
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Test connection helper
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error: any) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

/**
 * Recursively cleans an object for Firestore writes, stripping any properties with `undefined` values.
 * Firestore strictly rejects `undefined` with "Unsupported field value: undefined".
 * Preserves Dates, Timestamps, Firestore FieldValues (such as serverTimestamp() and deleteField()),
 * primitives, and arrays.
 */
export function cleanFirestoreData<T>(obj: T): T {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    return obj;
  }

  // Preserve Dates, Firestore FieldValues, and Timestamps
  if (
    obj instanceof Date ||
    typeof (obj as any).toMillis === 'function' ||
    (obj as any)._methodName ||
    typeof (obj as any).isEqual === 'function'
  ) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj
      .filter((item) => item !== undefined)
      .map((item) => cleanFirestoreData(item)) as unknown as T;
  }

  const result: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      result[key] = cleanFirestoreData(val);
    }
  }
  return result as T;
}


