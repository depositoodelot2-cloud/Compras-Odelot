import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  getDocsFromServer,
  getDoc,
  enableIndexedDbPersistence,
  getDocFromServer,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  writeBatch,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from 'firebase/storage';

export {
  doc,
  getDoc,
  collection,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
};
export type { QueryDocumentSnapshot, DocumentData };
import firebaseConfig from '../firebase-applet-config.json';
import { PurchaseList, ProductItem, Supplier, SupplierQuote, UserProfile, CatalogProduct } from './types';
import { blobToCompactDataUrl } from './utils/imageUtils';

// Inicialização segura do Firebase
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// Firebase Auth
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function loginWithGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function loginWithEmail(email: string, password: string): Promise<FirebaseUser> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  nome: string,
  cargo: string = 'Colaborador',
  role: 'admin' | 'comprador' | 'estoquista' = 'comprador'
): Promise<{ user: FirebaseUser; profile: UserProfile }> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const user = cred.user;

  try {
    await updateProfile(user, { displayName: nome.trim() });
  } catch {}

  const profile: UserProfile = {
    id: user.uid,
    nome: nome.trim(),
    email: user.email || email.trim(),
    cargo: cargo || 'Colaborador',
    role: role || 'comprador',
    avatar: (nome.trim().charAt(0) || 'U').toUpperCase(),
    cor: '#2563eb',
    ativo: true,
  };

  // Salva no Firestore se a cota permitir
  if (!isFirestoreQuotaExhausted) {
    try {
      await setDoc(doc(db, 'users', user.uid), profile, { merge: true });
    } catch (e: any) {
      if (e?.code === 'resource-exhausted' || (e?.message && e.message.toLowerCase().includes('quota'))) {
        markFirestoreQuotaExhausted();
      } else {
        console.warn('Erro ao gravar perfil no Firestore:', e);
      }
    }
  }

  // Salva no servidor backend local
  try {
    await fetch('/api/auth/register-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
  } catch {}

  return { user, profile };
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutFirebase(): Promise<void> {
  await signOut(auth);
}

export { onAuthStateChanged };
export type { FirebaseUser };

// Firestore Database Instance - Conecta ao banco provisionado no projeto com long-polling estável
const rawDatabaseId = (firebaseConfig as any).firestoreDatabaseId;
export const firestoreDbId =
  rawDatabaseId && rawDatabaseId !== '(default)'
    ? rawDatabaseId
    : undefined;

export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
  },
  firestoreDbId
);

export const storage = getStorage(app);

export function isBase64ImageUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith('data:');
}

export function isBlobImageUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith('blob:');
}

export function isFirebaseStorageUrl(url?: string | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.includes('firebasestorage.googleapis.com') ||
    trimmed.includes('storage.googleapis.com') ||
    trimmed.startsWith('gs://')
  );
}

export function extractStoragePathFromUrl(urlOrPath?: string | null): string | null {
  if (typeof urlOrPath !== 'string') return null;
  const trimmed = urlOrPath.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('produtos/') || trimmed.startsWith('catalogo/')) {
    return trimmed;
  }
  const objectMatch = trimmed.match(/\/o\/([^?]+)/);
  if (objectMatch && objectMatch[1]) {
    try {
      return decodeURIComponent(objectMatch[1]);
    } catch {
      return objectMatch[1];
    }
  }
  if (trimmed.startsWith('gs://')) {
    const slashIdx = trimmed.indexOf('/', 5);
    if (slashIdx > 0) return trimmed.slice(slashIdx + 1);
  }
  return null;
}

let storageBucketUnavailableUntil = 0;

function getStorageServerResponse(err: any): string {
  return String(err?.serverResponse || err?.customData?.serverResponse || '');
}

export function isStorageBucketUnavailableError(err: any): boolean {
  const code = String(err?.code || err?.originalCode || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  const serverResp = getStorageServerResponse(err).toLowerCase();

  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    code === 'storage/invalid-default-bucket'
  ) {
    return true;
  }

  if (
    serverResp.includes('"code": 404') ||
    serverResp.includes('"code":404') ||
    serverResp.includes('not found') ||
    msg.includes('bucket') ||
    msg.includes('404')
  ) {
    return true;
  }

  if (code === 'storage/unknown') {
    return true;
  }

  return false;
}

export function isStoragePermissionError(err: any): boolean {
  const code = String(err?.code || err?.originalCode || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    code === 'permission-denied' ||
    msg.includes('unauthorized') ||
    msg.includes('403')
  );
}

export function translateStorageError(err: any): string {
  const code = String(err?.code || err?.originalCode || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  const bucket = (firebaseConfig as any).storageBucket || '';

  if (isStorageBucketUnavailableError(err)) {
    return `O bucket do Firebase Storage (${bucket || 'não configurado'}) não está ativado ou não foi encontrado no projeto Firebase. Ative o Storage no Firebase Console para armazenar fotos na nuvem.`;
  }
  if (isStoragePermissionError(err)) {
    return 'Sem permissão para enviar ou acessar fotos no Firebase Storage. Entre com uma conta Firebase autorizada (Google ou E-mail/Senha) e confirme se as regras (storage.rules) estão publicadas.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Cota de armazenamento do Firebase Storage excedida.';
  }
  if (code === 'storage/canceled') {
    return 'O envio da foto foi cancelado.';
  }
  if (code === 'storage/retry-limit-exceeded' || msg.includes('network')) {
    return 'Falha de conexão ao enviar a foto para o Storage. Verifique sua internet e tente novamente.';
  }
  if (code === 'storage/invalid-checksum') {
    return 'Erro de integridade durante o envio da foto. Tente novamente.';
  }
  return err?.message || 'Erro ao enviar a foto para o Firebase Storage. Tente novamente.';
}

function normalizeStoragePathForBlob(storagePath: string, blob: Blob): string {
  if (blob.type === 'image/jpeg' && storagePath.endsWith('.webp')) {
    return `${storagePath.slice(0, -5)}.jpg`;
  }
  return storagePath;
}

export async function uploadImageBlobToStorage(storagePath: string, blob: Blob): Promise<string> {
  if (blob.size > 2 * 1024 * 1024) {
    throw new Error('A imagem excede o limite máximo de 2 MB permitido pelo Storage.');
  }
  const finalPath = normalizeStoragePathForBlob(storagePath, blob);
  try {
    const storageRef = ref(storage, finalPath);
    await uploadBytes(storageRef, blob, {
      contentType: blob.type || 'image/webp',
      cacheControl: 'public,max-age=31536000',
    });
    storageBucketUnavailableUntil = 0;
    return await getDownloadURL(storageRef);
  } catch (err: any) {
    if (isStorageBucketUnavailableError(err)) {
      storageBucketUnavailableUntil = Date.now() + 5 * 60 * 1000;
    }
    const friendly = new Error(translateStorageError(err)) as any;
    friendly.code = err?.code;
    friendly.originalCode = err?.code;
    friendly.serverResponse = getStorageServerResponse(err);
    throw friendly;
  }
}

export interface UploadImageResult {
  url: string;
  usedFallback: boolean;
  reason?: 'bucket-missing' | 'auth' | 'other';
}

/**
 * Tenta enviar a imagem para o Firebase Storage. Se o bucket ainda não estiver
 * ativado (404 / storage/unknown) ou sem permissão publicada, salva uma versão
 * compacta otimizada para que o usuário não perca a foto ao salvar o produto.
 */
export async function uploadImageWithFallback(
  storagePath: string,
  blob: Blob
): Promise<UploadImageResult> {
  if (blob.size > 2 * 1024 * 1024) {
    throw new Error('A imagem excede o limite máximo de 2 MB permitido.');
  }

  const skipRemoteTry = Date.now() < storageBucketUnavailableUntil;
  if (!skipRemoteTry) {
    try {
      const uploadResult = await raceWithTimeout(uploadImageBlobToStorage(storagePath, blob), 8000);
      if (uploadResult !== 'timeout') {
        return { url: uploadResult, usedFallback: false };
      }
      console.warn('[Storage] Tempo limite ao enviar para Firebase Storage; aplicando fallback local.');
    } catch (err: any) {
      if (isStorageBucketUnavailableError(err)) {
        storageBucketUnavailableUntil = Date.now() + 5 * 60 * 1000;
        console.warn('[Storage] Bucket indisponível (404/storage/unknown). Salvando imagem compacta via fallback.');
        const dataUrl = await blobToCompactDataUrl(blob);
        return { url: dataUrl, usedFallback: true, reason: 'bucket-missing' };
      }
      if (isStoragePermissionError(err)) {
        console.warn('[Storage] Permissão pendente no Firebase Storage. Salvando imagem compacta via fallback.');
        const dataUrl = await blobToCompactDataUrl(blob);
        return { url: dataUrl, usedFallback: true, reason: 'auth' };
      }
      console.warn('[Storage] Falha ao enviar para Firebase Storage; salvando imagem compacta via fallback:', err?.message || err);
      const dataUrl = await blobToCompactDataUrl(blob);
      return { url: dataUrl, usedFallback: true, reason: 'other' };
    }
  }

  const dataUrl = await blobToCompactDataUrl(blob);
  return { url: dataUrl, usedFallback: true, reason: skipRemoteTry ? 'bucket-missing' : 'other' };
}

export async function deleteImageFromStorage(urlOrPath?: string | null): Promise<void> {
  const storagePath = extractStoragePathFromUrl(urlOrPath);
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    if (code !== 'storage/object-not-found') {
      console.warn(`[Storage] Falha ao remover arquivo antigo (${storagePath}):`, err?.message || err);
    }
  }
}

// Estado de controle de cota do Firestore para proteção temporária em tempo de execução
let isFirestoreQuotaExhausted = false;

export function markFirestoreQuotaExhausted() {
  if (isFirestoreQuotaExhausted) return;
  isFirestoreQuotaExhausted = true;
  console.info('[Firestore] Cota gratuita temporariamente excedida no banco nomeado. O aplicativo mantém sincronização com o servidor local backend.');
}

export function resetFirestoreQuotaExhausted() {
  isFirestoreQuotaExhausted = false;
  try {
    sessionStorage.removeItem('firestore_quota_exhausted_until');
  } catch {}
}

export function isQuotaExhausted(): boolean {
  return isFirestoreQuotaExhausted;
}

// Test connection to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    resetFirestoreQuotaExhausted();
    console.info(`Conexão com Firebase Firestore [${firestoreDbId || 'default'}] estabelecida com sucesso!`);
  } catch (error: any) {
    if (error?.code === 'resource-exhausted' || (error?.message && error.message.toLowerCase().includes('quota'))) {
      markFirestoreQuotaExhausted();
    } else if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Firebase operando em modo offline.");
    }
  }
}
testConnection();

// Initial data arrays - empty for production launch
export const INITIAL_USERS: UserProfile[] = [];
export const INITIAL_LISTS: PurchaseList[] = [];
export const INITIAL_SUPPLIERS: Supplier[] = [];
export const INITIAL_PRODUCTS: ProductItem[] = [];
export const INITIAL_QUOTES: SupplierQuote[] = [];
export const INITIAL_CATALOG: CatalogProduct[] = [];

// Local storage keys
const STORAGE_KEYS = {
  LISTS: 'app_compras_lists',
  PRODUCTS: 'app_compras_products',
  SUPPLIERS: 'app_compras_suppliers',
  QUOTES: 'app_compras_quotes',
  USERS: 'app_compras_users',
  ACTIVE_USER: 'app_compras_active_user',
  CATALOG: 'app_compras_catalog',
  PRINCIPAL_LIST: 'app_compras_principal_list_id',
  ACTIVE_LIST: 'app_compras_active_list_id',
  CURRENT_TAB: 'app_compras_current_tab',
  QUOTES_SUBTAB: 'app_compras_quotes_subtab',
  ORDER_QUANTITIES: 'app_compras_order_quantities',
  MANUAL_WINNERS: 'app_compras_manual_winners',
  DISPUTE_SELECTIONS: 'app_compras_dispute_selections',
};

// Espelho em memória para garantir integridade e ordem das listas mesmo se o LocalStorage atingir a cota de 5MB
const inMemoryCollections: Record<string, any[]> = {};

// Rastreamento de escritas/exclusões locais pendentes de confirmação no Firestore (evita perda em onSnapshot ou cota esgotada)
interface PendingWriteEntry {
  item: any;
  syncedToFirestore: boolean;
  failedFirestore?: boolean;
  timestamp: number;
}
const pendingLocalWrites: Record<string, Map<string, PendingWriteEntry>> = {};
const pendingLocalDeletes: Record<string, Set<string>> = {};

const PENDING_WRITES_STORAGE_KEY = 'app_compras_pending_writes_v1';
const PENDING_DELETES_STORAGE_KEY = 'app_compras_pending_deletes_v1';

function hydratePendingQueues() {
  if (typeof window === 'undefined') return;
  try {
    const rawWrites = localStorage.getItem(PENDING_WRITES_STORAGE_KEY);
    if (rawWrites) {
      const parsed = JSON.parse(rawWrites) as Record<string, Record<string, PendingWriteEntry>>;
      Object.entries(parsed).forEach(([col, entries]) => {
        if (!pendingLocalWrites[col]) pendingLocalWrites[col] = new Map();
        Object.entries(entries || {}).forEach(([id, entry]) => {
          if (entry && entry.item && entry.item.id) {
            pendingLocalWrites[col].set(id, entry);
          }
        });
      });
    }
  } catch {}
  try {
    const rawDeletes = localStorage.getItem(PENDING_DELETES_STORAGE_KEY);
    if (rawDeletes) {
      const parsed = JSON.parse(rawDeletes) as Record<string, string[]>;
      Object.entries(parsed).forEach(([col, ids]) => {
        if (Array.isArray(ids) && ids.length > 0) {
          pendingLocalDeletes[col] = new Set(ids);
        }
      });
    }
  } catch {}
}
hydratePendingQueues();

function persistPendingQueues() {
  if (typeof window === 'undefined') return;
  try {
    const serializedWrites: Record<string, Record<string, PendingWriteEntry>> = {};
    Object.entries(pendingLocalWrites).forEach(([col, map]) => {
      if (map.size > 0) {
        serializedWrites[col] = {};
        map.forEach((entry, id) => {
          serializedWrites[col][id] = {
            ...entry,
            item: sanitizeItemForLocalStorage(entry.item, false),
          };
        });
      }
    });
    localStorage.setItem(PENDING_WRITES_STORAGE_KEY, JSON.stringify(serializedWrites));
  } catch {}
  try {
    const serializedDeletes: Record<string, string[]> = {};
    Object.entries(pendingLocalDeletes).forEach(([col, set]) => {
      if (set.size > 0) {
        serializedDeletes[col] = Array.from(set);
      }
    });
    localStorage.setItem(PENDING_DELETES_STORAGE_KEY, JSON.stringify(serializedDeletes));
  } catch {}
}

function trackPendingWrite(collectionName: string, item: any) {
  if (!item || !item.id) return;
  if (!pendingLocalWrites[collectionName]) {
    pendingLocalWrites[collectionName] = new Map();
  }
  pendingLocalWrites[collectionName].set(item.id, {
    item,
    syncedToFirestore: false,
    timestamp: Date.now(),
  });
  if (pendingLocalDeletes[collectionName]) {
    pendingLocalDeletes[collectionName].delete(item.id);
  }
  persistPendingQueues();
}

function markPendingWriteSynced(collectionName: string, id: string, failed = false) {
  const map = pendingLocalWrites[collectionName];
  if (!map) return;
  const entry = map.get(id);
  if (entry) {
    entry.syncedToFirestore = !failed;
    entry.failedFirestore = failed;
    persistPendingQueues();
  }
}

function trackPendingDelete(collectionName: string, id: string) {
  if (!id) return;
  if (!pendingLocalDeletes[collectionName]) {
    pendingLocalDeletes[collectionName] = new Set();
  }
  pendingLocalDeletes[collectionName].add(id);
  if (pendingLocalWrites[collectionName]) {
    pendingLocalWrites[collectionName].delete(id);
  }
  persistPendingQueues();
}

function mergePendingWithRemote<T extends { id: string }>(
  collectionName: string,
  remoteItems: T[],
  hasPendingSnapshotWrites: boolean
): T[] {
  const deleteSet = pendingLocalDeletes[collectionName];
  const writeMap = pendingLocalWrites[collectionName];
  let queuesChanged = false;

  const remoteIdSet = new Set(remoteItems.map((i) => i.id));
  if (deleteSet && deleteSet.size > 0 && !hasPendingSnapshotWrites) {
    Array.from(deleteSet).forEach((deletedId) => {
      if (!remoteIdSet.has(deletedId)) {
        deleteSet.delete(deletedId);
        queuesChanged = true;
      }
    });
  }

  let filteredRemote = deleteSet && deleteSet.size > 0
    ? remoteItems.filter((item) => !deleteSet.has(item.id))
    : remoteItems;

  if (writeMap && writeMap.size > 0) {
    const mergedMap = new Map<string, T>(filteredRemote.map((item) => [item.id, item]));
    const now = Date.now();
    Array.from(writeMap.entries()).forEach(([id, entry]) => {
      const remoteItem = mergedMap.get(id) as any;
      if (
        entry.syncedToFirestore &&
        !entry.failedFirestore &&
        !hasPendingSnapshotWrites &&
        remoteItem
      ) {
        // Confirmação recebida do servidor Firestore: remove da fila de proteção após pequena janela
        if (now - entry.timestamp > 1500) {
          writeMap.delete(id);
          queuesChanged = true;
        }
        // Mantém a versão local caso tenha foto recém-enviada que ainda está propagando
        if (entry.item && (now - entry.timestamp <= 1500 || (!remoteItem.fotoUrl && entry.item.fotoUrl))) {
          mergedMap.set(id, { ...remoteItem, ...entry.item } as T);
        }
      } else {
        // Escrita ainda em trânsito ou em fallback local/backend: preserva sobre o snapshot
        mergedMap.set(id, (remoteItem ? { ...remoteItem, ...entry.item } : entry.item) as T);
      }
    });
    filteredRemote = Array.from(mergedMap.values());
  }

  if (queuesChanged) {
    persistPendingQueues();
  }
  return filteredRemote;
}

/**
 * Applies pending local writes/deletes onto a paginated slice of Firestore items.
 * When `includeUnloadedWrites` is true (e.g. page 1 or full search), newly created
 * local items not yet returned by Firestore are also merged in.
 */
export function applyPendingMutationsToPage<T extends { id: string }>(
  collectionName: string,
  items: T[],
  includeUnloadedWrites: boolean = false
): T[] {
  const deleteSet = pendingLocalDeletes[collectionName];
  const writeMap = pendingLocalWrites[collectionName];

  let result =
    deleteSet && deleteSet.size > 0
      ? items.filter((item) => !deleteSet.has(item.id))
      : [...items];

  if (writeMap && writeMap.size > 0) {
    const idxById = new Map<string, number>();
    result.forEach((item, idx) => idxById.set(item.id, idx));

    writeMap.forEach((entry, id) => {
      if (deleteSet?.has(id)) return;
      const existingIdx = idxById.get(id);
      if (existingIdx !== undefined) {
        result[existingIdx] = { ...result[existingIdx], ...entry.item } as T;
      } else if (includeUnloadedWrites && entry.item) {
        idxById.set(id, result.length);
        result.push(entry.item as T);
      }
    });
  }

  return result;
}

export function getPendingDeletesForCollection(collectionName: string): Set<string> {
  return new Set(pendingLocalDeletes[collectionName] || []);
}

export function getPendingWritesCount(collectionName: string): number {
  return pendingLocalWrites[collectionName]?.size || 0;
}

function raceWithTimeout<T>(promise: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return Promise.race([
    promise,
    new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), ms)),
  ]);
}

export function updateMemoryCache<T>(key: string, val: T[]): void {
  if (Array.isArray(val)) {
    inMemoryCollections[key] = val;
  }
}

// Helper to strip base64/blob URLs so they are NEVER written to localStorage
function sanitizeItemForLocalStorage(item: any, stripAllPhotos = false): any {
  if (!item || typeof item !== 'object') return item;
  if (
    typeof item.fotoUrl === 'string' &&
    (stripAllPhotos || isBase64ImageUrl(item.fotoUrl) || isBlobImageUrl(item.fotoUrl))
  ) {
    return { ...item, fotoUrl: '' };
  }
  return item;
}

function sanitizeValueForLocalStorage<T>(val: T, stripAllPhotos = false): T {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeItemForLocalStorage(item, stripAllPhotos)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    return sanitizeItemForLocalStorage(val, stripAllPhotos) as T;
  }
  return val;
}

// Local storage helper with robust QuotaExceededError prevention and never persisting base64
export function getLocal<T>(key: string, defaultVal: T): T {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : defaultVal;
  } catch {
    return defaultVal;
  }
}

export function setLocal<T>(key: string, val: T): void {
  if (Array.isArray(val)) {
    inMemoryCollections[key] = val;
  }
  const safeVal = sanitizeValueForLocalStorage(val, false);
  try {
    localStorage.setItem(key, JSON.stringify(safeVal));
  } catch (e: any) {
    // Check if error is QuotaExceededError
    const isQuotaError =
      e?.name === 'QuotaExceededError' ||
      e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      (e?.message && e.message.toLowerCase().includes('quota'));

    if (isQuotaError) {
      console.warn(`[LocalStorage] Cota excedida ao gravar '${key}'. Aplicando higienização de cache local...`);
      try {
        if (Array.isArray(safeVal)) {
          const ultraLightVal = sanitizeValueForLocalStorage(safeVal, true);
          localStorage.setItem(key, JSON.stringify(ultraLightVal));
          return;
        }

        // Strategy 2: Remove old non-critical keys to free space
        const nonCriticalKeys = [
          'app_compras_quotes',
          'app_compras_clean_version',
          'loglevel',
          'firebase:previous_websocket_failure',
        ];
        nonCriticalKeys.forEach((k) => {
          if (k !== key) {
            try {
              localStorage.removeItem(k);
            } catch {}
          }
        });

        // Try writing again
        localStorage.setItem(key, JSON.stringify(safeVal));
      } catch (recoveryErr) {
        // Safe failover: in-memory cache and Firestore handle all persistence without crashing
        console.warn(`[LocalStorage] Não foi possível gravar em cache local '${key}'. O cache em memória e o Firestore continuarão persistindo os dados.`);
      }
    } else {
      console.warn('Local storage write warning:', e?.message || e);
    }
  }
}

const DATA_VERSION_KEY = 'app_compras_clean_version';
const CURRENT_DATA_VERSION = '2026_10_15_v1';

// Inicializar armazenamento local com dados iniciais se vazio sem apagar a sessão do usuário
export function initializeStorage() {
  if (typeof window !== 'undefined') {
    // Remove any leftover base64/blob image strings cached in localStorage on boot
    try {
      const productCache = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
      if (productCache && (productCache.includes('data:') || productCache.includes('blob:'))) {
        const parsed = JSON.parse(productCache);
        if (Array.isArray(parsed)) {
          const sanitized = parsed.map((item) => sanitizeItemForLocalStorage(item, false));
          localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(sanitized));
        }
      }
    } catch {}

    try {
      const catalogCache = localStorage.getItem(STORAGE_KEYS.CATALOG);
      if (catalogCache && (catalogCache.includes('data:') || catalogCache.includes('blob:'))) {
        const parsed = JSON.parse(catalogCache);
        if (Array.isArray(parsed)) {
          const sanitized = parsed.map((item) => sanitizeItemForLocalStorage(item, false));
          localStorage.setItem(STORAGE_KEYS.CATALOG, JSON.stringify(sanitized));
        }
      }
    } catch {}
  }

  if (!localStorage.getItem(STORAGE_KEYS.LISTS)) {
    setLocal(STORAGE_KEYS.LISTS, []);
  }
  if (!localStorage.getItem(STORAGE_KEYS.PRODUCTS)) {
    setLocal(STORAGE_KEYS.PRODUCTS, []);
  }
  if (!localStorage.getItem(STORAGE_KEYS.SUPPLIERS)) {
    setLocal(STORAGE_KEYS.SUPPLIERS, []);
  }
  if (!localStorage.getItem(STORAGE_KEYS.QUOTES)) {
    setLocal(STORAGE_KEYS.QUOTES, []);
  }
  if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
    setLocal(STORAGE_KEYS.USERS, []);
  }
  if (!localStorage.getItem(STORAGE_KEYS.CATALOG)) {
    setLocal(STORAGE_KEYS.CATALOG, []);
  }
}

export interface ProductStats {
  total: number;
  pendentes: number;
  comprados: number;
  porLista: Record<string, { total: number; pendentes: number; comprados: number }>;
}

export function calculateProductStats(products: ProductItem[]): ProductStats {
  const stats: ProductStats = {
    total: products.length,
    pendentes: 0,
    comprados: 0,
    porLista: {},
  };

  products.forEach((p) => {
    const isComprado = p.status === 'comprado';
    if (isComprado) {
      stats.comprados++;
    } else {
      stats.pendentes++;
    }

    const listaId = p.listaId || 'sem_lista';
    if (!stats.porLista[listaId]) {
      stats.porLista[listaId] = { total: 0, pendentes: 0, comprados: 0 };
    }
    stats.porLista[listaId].total++;
    if (isComprado) {
      stats.porLista[listaId].comprados++;
    } else {
      stats.porLista[listaId].pendentes++;
    }
  });

  return stats;
}

/**
 * Ouvinte em Tempo Real (onSnapshot) do Firestore para Produtos e Cálculo de Totais.
 * Sincroniza ativamente qualquer alteração (adição, edição, compra, exclusão) instantaneamente
 * em todas as telas e celulares sem precisar reiniciar o aplicativo.
 */
export function subscribeToProducts(
  onUpdate: (products: ProductItem[], stats: ProductStats) => void
): () => void {
  // 1. Notifica inicialmente com o cache em memória ou local para carregamento instantâneo
  const baseCachedProducts =
    inMemoryCollections[STORAGE_KEYS.PRODUCTS]?.length > 0
      ? inMemoryCollections[STORAGE_KEYS.PRODUCTS]
      : getLocal<ProductItem[]>(STORAGE_KEYS.PRODUCTS, []);
  const cachedProducts = mergePendingWithRemote<ProductItem>(
    'products',
    baseCachedProducts || [],
    false
  );
  if (cachedProducts && cachedProducts.length > 0) {
    inMemoryCollections[STORAGE_KEYS.PRODUCTS] = cachedProducts;
    onUpdate(cachedProducts, calculateProductStats(cachedProducts));
  }

  let unsubscribeFirestore = () => {};

  // 2. Conecta o ouvinte onSnapshot diretamente à coleção 'products' do Firestore
  try {
    const colRef = collection(db, 'products');
    unsubscribeFirestore = onSnapshot(
      colRef,
      (snapshot) => {
        // Mapeia os documentos reais do snapshot do Firestore preservando escolhas manuais ativas
        const manualWinnersMap = getLocal<
          Record<
            string,
            {
              supplierId: string;
              supplierName?: string;
              price?: number;
              isManualSelection: boolean;
              timestamp?: string;
              user?: { id: string; nome: string };
              allocations?: any[];
            }
          >
        >(STORAGE_KEYS.MANUAL_WINNERS, {});

        const currentMemoryProducts = (inMemoryCollections[STORAGE_KEYS.PRODUCTS] || []) as ProductItem[];
        const memPhotoById = new Map<string, string>();
        currentMemoryProducts.forEach((p) => {
          if (p && p.id && p.fotoUrl && isBase64ImageUrl(p.fotoUrl)) {
            memPhotoById.set(p.id, p.fotoUrl);
          }
        });

        const rawRemoteProducts = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as ProductItem;
          const manual = manualWinnersMap[docSnap.id];
          const preservedFoto =
            !data.fotoUrl && memPhotoById.has(docSnap.id)
              ? memPhotoById.get(docSnap.id)
              : data.fotoUrl;
          const baseProduct = preservedFoto !== data.fotoUrl ? { ...data, fotoUrl: preservedFoto } : data;
          if (manual && manual.isManualSelection) {
            const allocations =
              Array.isArray(manual.allocations) && manual.allocations.length > 0
                ? manual.allocations
                : Array.isArray(baseProduct.fornecedoresSelecionados) && baseProduct.fornecedoresSelecionados.length > 0
                ? baseProduct.fornecedoresSelecionados
                : [
                    {
                      supplierId: manual.supplierId,
                      supplierName: manual.supplierName || baseProduct.fornecedorEscolhidoNome || '',
                      price: manual.price ?? baseProduct.manualSelectionPrice,
                      quantidadeCompra: baseProduct.quantidadePedido,
                      escolhidoEm: manual.timestamp || baseProduct.manualSelectionTimestamp,
                      escolhidoPor: manual.user || baseProduct.manualSelectionUser,
                    },
                  ];
            return {
              ...baseProduct,
              id: docSnap.id,
              fornecedorEscolhidoId: manual.supplierId,
              fornecedorEscolhidoNome: manual.supplierName || baseProduct.fornecedorEscolhidoNome || '',
              isManualSelection: true,
              manualSelectionPrice: manual.price ?? baseProduct.manualSelectionPrice,
              manualSelectionTimestamp: manual.timestamp || baseProduct.manualSelectionTimestamp,
              manualSelectionUser: manual.user || baseProduct.manualSelectionUser,
              fornecedoresSelecionados: allocations,
            };
          }
          if (manual && manual.isManualSelection === false) {
            return {
              ...baseProduct,
              id: docSnap.id,
              fornecedorEscolhidoId: '',
              fornecedorEscolhidoNome: '',
              isManualSelection: false,
              fornecedoresSelecionados: [],
            };
          }
          return {
            ...baseProduct,
            id: docSnap.id,
          };
        }) as ProductItem[];

        // Protege produtos recém-salvos ou excluídos localmente que ainda não foram refletidos pelo servidor
        const liveProducts = mergePendingWithRemote<ProductItem>(
          'products',
          rawRemoteProducts,
          snapshot.metadata.hasPendingWrites
        );

        // Preserva a ordem atual em memória para evitar saltos na lista durante edições (ex: escolha na Disputa)
        const existingOrderSource =
          inMemoryCollections[STORAGE_KEYS.PRODUCTS]?.length > 0
            ? inMemoryCollections[STORAGE_KEYS.PRODUCTS]
            : getLocal<ProductItem[]>(STORAGE_KEYS.PRODUCTS, []);
        let orderedLiveProducts = liveProducts;
        if (existingOrderSource.length > 0 && liveProducts.length > 0) {
          const orderIndex = new Map<string, number>(
            existingOrderSource.map((p: ProductItem, i: number) => [p.id, i])
          );
          orderedLiveProducts = [...liveProducts].sort((a, b) => {
            const idxA = orderIndex.get(a.id);
            const idxB = orderIndex.get(b.id);
            if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
            if (idxA !== undefined) return 1;
            if (idxB !== undefined) return -1;
            return 0;
          });
        }

        // Atualiza o cache local e em memória fielmente preservando escritas pendentes
        setLocal(STORAGE_KEYS.PRODUCTS, orderedLiveProducts);

        // Calcula os totais em tempo real diretamente dos dados sincronizados
        const stats = calculateProductStats(orderedLiveProducts);

        // Notifica a aplicação e recalcula todas as contagens instantaneamente
        onUpdate(orderedLiveProducts, stats);
      },
      (error: any) => {
        console.warn('[Firestore] Ouvinte onSnapshot de produtos:', error?.message || error);
      }
    );
  } catch (err) {
    console.warn('[Firestore] Erro ao iniciar listener onSnapshot de produtos:', err);
  }

  // Ouvinte entre abas do mesmo navegador para sincronização imediata
  const handleStorageChange = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.PRODUCTS && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        if (Array.isArray(parsed)) {
          onUpdate(parsed, calculateProductStats(parsed));
        }
      } catch {}
    }
  };
  window.addEventListener('storage', handleStorageChange);

  // Também escuta eventos customizados disparados na mesma janela
  const handleCustomSync = (e: any) => {
    if (e.detail && Array.isArray(e.detail)) {
      onUpdate(e.detail, calculateProductStats(e.detail));
    }
  };
  window.addEventListener(`sync_${STORAGE_KEYS.PRODUCTS}`, handleCustomSync);

  return () => {
    try {
      unsubscribeFirestore();
    } catch {}
    window.removeEventListener('storage', handleStorageChange);
    window.removeEventListener(`sync_${STORAGE_KEYS.PRODUCTS}`, handleCustomSync);
  };
}

// Sincronização em tempo real com Firestore para qualquer coleção
export function subscribeToCollection<T extends { id: string }>(
  collectionName: string,
  storageKey: string,
  initialData: T[],
  onUpdate: (data: T[]) => void
) {
  // Inicialmente notifica com os dados locais para carregamento instantâneo
  const baseLocalData = getLocal<T[]>(storageKey, initialData);
  const localData = mergePendingWithRemote<T>(collectionName, baseLocalData, false);
  if (localData.length > 0) {
    inMemoryCollections[storageKey] = localData;
  }
  onUpdate(localData);

  let unsubscribeFirestore = () => {};

  try {
    const colRef = collection(db, collectionName);
    unsubscribeFirestore = onSnapshot(
      colRef,
      (snapshot) => {
        const currentMemoryItems = (inMemoryCollections[storageKey] || []) as any[];
        const memPhotoById = new Map<string, string>();
        if (collectionName === 'catalog' || collectionName === 'products') {
          currentMemoryItems.forEach((it) => {
            if (it && it.id && it.fotoUrl && isBase64ImageUrl(it.fotoUrl)) {
              memPhotoById.set(it.id, it.fotoUrl);
            }
          });
        }

        const rawRemoteData = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as any;
          if ((collectionName === 'catalog' || collectionName === 'products') && !data.fotoUrl && memPhotoById.has(docSnap.id)) {
            return {
              id: docSnap.id,
              ...data,
              fotoUrl: memPhotoById.get(docSnap.id),
            };
          }
          return {
            id: docSnap.id,
            ...data,
          };
        }) as T[];

        const remoteData = mergePendingWithRemote<T>(
          collectionName,
          rawRemoteData,
          snapshot.metadata.hasPendingWrites
        );

        let mergedData = remoteData;
        if (collectionName === 'users') {
          const currentLocal = getLocal<T[]>(storageKey, initialData);
          const map = new Map<string, T>(remoteData.map((item) => [item.id, item]));
          currentLocal.forEach((item) => {
            if (!map.has(item.id) && !pendingLocalDeletes[collectionName]?.has(item.id)) {
              map.set(item.id, item);
            }
          });
          mergedData = Array.from(map.values());
        }

        // Atualiza o cache local como espelho fiel
        setLocal(storageKey, mergedData);
        // Notifica a UI em tempo real
        onUpdate(mergedData);
      },
      (error: any) => {
        console.warn(`Firestore sync [${collectionName}]:`, error?.message || error);
      }
    );
  } catch (err) {
    console.warn(`Erro ao iniciar listener do Firestore [${collectionName}]:`, err);
  }

  // Ouvinte de eventos no storage local para sincronizar abas do navegador
  const handleStorageChange = (e: StorageEvent) => {
    if (e.key === storageKey && e.newValue) {
      try {
        onUpdate(JSON.parse(e.newValue));
      } catch {}
    }
  };
  window.addEventListener('storage', handleStorageChange);

  // Também escuta eventos customizados disparados na mesma janela
  const handleCustomSync = (e: any) => {
    if (e.detail) {
      onUpdate(e.detail);
    }
  };
  window.addEventListener(`sync_${storageKey}`, handleCustomSync);

  return () => {
    try {
      unsubscribeFirestore();
    } catch {}
    window.removeEventListener('storage', handleStorageChange);
    window.removeEventListener(`sync_${storageKey}`, handleCustomSync);
  };
}

// Higieniza dados para o Firestore eliminando valores undefined que causam erro no SDK
export function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) return null as any;
  if (data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data.map(sanitizeForFirestore) as any;
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) {
      clean[key] = null;
    } else if (value !== null && typeof value === 'object') {
      clean[key] = sanitizeForFirestore(value);
    } else {
      clean[key] = value;
    }
  }
  return clean as T;
}

// Higieniza payload antes de gravar no Firestore: garante que base64/blob nunca sejam gravados no Firestore
export function preparePayloadForFirestore<T>(data: T): T {
  const clean = sanitizeForFirestore(data) as any;
  if (clean && typeof clean === 'object' && !Array.isArray(clean)) {
    if (typeof clean.fotoUrl === 'string' && (isBase64ImageUrl(clean.fotoUrl) || isBlobImageUrl(clean.fotoUrl))) {
      delete clean.fotoUrl;
    }
  }
  return clean as T;
}

// Operações de escrita que gravam imediatamente no cache local/memória, backend e Firestore
export async function saveDocument<T extends { id: string }>(
  collectionName: string,
  storageKey: string,
  item: T
) {
  // 1. Marca como escrita pendente e atualiza localmente de forma imediata
  trackPendingWrite(collectionName, item);
  const memList = inMemoryCollections[storageKey] as T[] | undefined;
  const localList = getLocal<T[]>(storageKey, []);
  const currentList = memList && memList.length > 0 ? memList : localList;
  const index = currentList.findIndex((i) => i.id === item.id);
  let updatedList: T[];
  if (index >= 0) {
    updatedList = [...currentList];
    updatedList[index] = item;
  } else {
    updatedList = [item, ...currentList];
  }
  setLocal(storageKey, updatedList);

  setTimeout(() => {
    window.dispatchEvent(new CustomEvent(`sync_${storageKey}`, { detail: updatedList }));
  }, 0);

  // 2. Persiste no servidor backend imediatamente em paralelo
  const cleanBackendItem = sanitizeForFirestore(item) as any;
  if (cleanBackendItem && typeof cleanBackendItem.fotoUrl === 'string' && isBlobImageUrl(cleanBackendItem.fotoUrl)) {
    delete cleanBackendItem.fotoUrl;
  }
  const backendSyncPromise = fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collectionName, item: cleanBackendItem }),
  }).catch(() => {});

  // 3. Persiste no Firestore em tempo real (com timeout para nunca travar a UI se a rede/fila estiver lenta)
  const firestoreWritePromise = (async () => {
    if (isFirestoreQuotaExhausted) {
      markPendingWriteSynced(collectionName, item.id, true);
      return;
    }
    try {
      const docRef = doc(db, collectionName, item.id);
      const cleanFirestoreItem = preparePayloadForFirestore(item);
      await setDoc(docRef, cleanFirestoreItem, { merge: true });
      markPendingWriteSynced(collectionName, item.id, false);
    } catch (err: any) {
      markPendingWriteSynced(collectionName, item.id, true);
      if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
        markFirestoreQuotaExhausted();
      } else if (err?.code === 'permission-denied' || (err?.message && err.message.toLowerCase().includes('permissions'))) {
        console.warn(`Firestore [${collectionName}]: Permissão pendente nas Regras de Segurança do Firebase.`);
      } else {
        console.warn(`Erro ao gravar no Firestore (${collectionName}/${item.id}):`, err?.message || err);
      }
    }
  })();

  await Promise.all([
    raceWithTimeout(backendSyncPromise, 2000),
    raceWithTimeout(firestoreWritePromise, 2500),
  ]);
}

export async function removeDocument<T extends { id: string }>(
  collectionName: string,
  storageKey: string,
  id: string
) {
  // 1. Registra exclusão pendente e atualiza localmente imediatamente
  trackPendingDelete(collectionName, id);
  const memList = inMemoryCollections[storageKey] as T[] | undefined;
  const currentList = memList && memList.length > 0 ? memList : getLocal<T[]>(storageKey, []);
  const updatedList = currentList.filter((i) => i.id !== id);
  setLocal(storageKey, updatedList);

  setTimeout(() => {
    window.dispatchEvent(new CustomEvent(`sync_${storageKey}`, { detail: updatedList }));
  }, 0);

  // 2. Remove no servidor backend imediatamente em paralelo
  const backendDeletePromise = fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collectionName, id, action: 'delete' }),
  }).catch(() => {});

  // 3. Remove no Firestore se a cota não estiver esgotada
  const firestoreDeletePromise = (async () => {
    if (isFirestoreQuotaExhausted) return;
    try {
      await deleteDoc(doc(db, collectionName, id));
    } catch (err: any) {
      if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
        markFirestoreQuotaExhausted();
      } else if (err?.code === 'permission-denied' || (err?.message && err.message.toLowerCase().includes('permissions'))) {
        console.warn(`Firestore [${collectionName}]: Permissão pendente nas Regras de Segurança do Firebase.`);
      } else {
        console.warn(`Falha na remoção do Firestore (${collectionName}/${id}):`, err?.message || err);
      }
    }
  })();

  await Promise.all([
    raceWithTimeout(backendDeletePromise, 2000),
    raceWithTimeout(firestoreDeletePromise, 2500),
  ]);
}

// Operação em lote para gravar múltiplos documentos de uma vez (Firestore writeBatch + LocalStorage + backend)
export async function saveDocumentsBatch<T extends { id: string }>(
  collectionName: string,
  storageKey: string,
  items: T[]
) {
  if (!items || items.length === 0) return;

  // 1. Marca pendentes e atualiza localmente de forma atômica
  items.forEach((item) => trackPendingWrite(collectionName, item));
  const memList = inMemoryCollections[storageKey] as T[] | undefined;
  const currentList = memList && memList.length > 0 ? memList : getLocal<T[]>(storageKey, []);
  const map = new Map<string, T>(currentList.map((i) => [i.id, i]));
  items.forEach((item) => {
    map.set(item.id, item);
  });
  const updatedList = Array.from(map.values());
  setLocal(storageKey, updatedList);

  setTimeout(() => {
    window.dispatchEvent(new CustomEvent(`sync_${storageKey}`, { detail: updatedList }));
  }, 0);

  // 2. Sincroniza em lote no servidor backend imediatamente
  const cleanFirestoreItems = items.map((item) => preparePayloadForFirestore(item));
  const cleanBackendItems = items.map((item) => {
    const c = sanitizeForFirestore(item) as any;
    if (c && typeof c.fotoUrl === 'string' && isBlobImageUrl(c.fotoUrl)) {
      delete c.fotoUrl;
    }
    return c;
  });

  const backendPromise = fetch('/api/sync-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collectionName, items: cleanBackendItems }),
  }).catch(() => {});

  // 3. Grava no Firestore em lotes de até 400 documentos (sem nunca gravar base64)
  const firestorePromise = (async () => {
    if (isFirestoreQuotaExhausted) {
      items.forEach((it) => markPendingWriteSynced(collectionName, it.id, true));
      return;
    }
    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < cleanFirestoreItems.length; i += CHUNK_SIZE) {
        const chunk = cleanFirestoreItems.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((cleanItem) => {
          const docRef = doc(db, collectionName, cleanItem.id);
          batch.set(docRef, cleanItem, { merge: true });
        });
        await batch.commit();
      }
      items.forEach((it) => markPendingWriteSynced(collectionName, it.id, false));
    } catch (err: any) {
      items.forEach((it) => markPendingWriteSynced(collectionName, it.id, true));
      if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
        markFirestoreQuotaExhausted();
      } else {
        console.warn(`Erro ao gravar lote no Firestore (${collectionName}):`, err?.message || err);
      }
    }
  })();

  await Promise.all([
    raceWithTimeout(backendPromise, 2000),
    raceWithTimeout(firestorePromise, 3000),
  ]);
}

// Operação em lote para remover múltiplos documentos de uma vez
export async function removeDocumentsBatch<T extends { id: string }>(
  collectionName: string,
  storageKey: string,
  ids: string[]
) {
  if (!ids || ids.length === 0) return;

  const idSet = new Set(ids);
  ids.forEach((id) => trackPendingDelete(collectionName, id));

  // 1. Atualiza localmente imediatamente
  const memList = inMemoryCollections[storageKey] as T[] | undefined;
  const currentList = memList && memList.length > 0 ? memList : getLocal<T[]>(storageKey, []);
  const updatedList = currentList.filter((i) => !idSet.has(i.id));
  setLocal(storageKey, updatedList);

  setTimeout(() => {
    window.dispatchEvent(new CustomEvent(`sync_${storageKey}`, { detail: updatedList }));
  }, 0);

  // 2. Remove em lote no servidor backend imediatamente
  const backendPromise = fetch('/api/sync-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collectionName, action: 'delete', ids }),
  }).catch(() => {});

  // 3. Remove no Firestore em lotes de até 400 documentos
  const firestorePromise = (async () => {
    if (isFirestoreQuotaExhausted) return;
    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, collectionName, id));
        });
        await batch.commit();
      }
    } catch (err: any) {
      if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
        markFirestoreQuotaExhausted();
      } else {
        console.warn(`Erro ao remover lote no Firestore (${collectionName}):`, err?.message || err);
      }
    }
  })();

  await Promise.all([
    raceWithTimeout(backendPromise, 2000),
    raceWithTimeout(firestorePromise, 3000),
  ]);
}

// Envia apenas alterações locais pendentes ao Firestore (usado no login/reconexão sem reescrever o banco inteiro)
export async function flushPendingWritesToFirestore(): Promise<number> {
  if (isFirestoreQuotaExhausted) return 0;
  let flushed = 0;
  try {
    for (const [collectionName, writeMap] of Object.entries(pendingLocalWrites)) {
      const pendingItems = Array.from(writeMap.values())
        .filter((e) => !e.syncedToFirestore || e.failedFirestore)
        .map((e) => e.item);
      if (pendingItems.length === 0) continue;

      const CHUNK_SIZE = 400;
      for (let i = 0; i < pendingItems.length; i += CHUNK_SIZE) {
        const chunk = pendingItems.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(doc(db, collectionName, item.id), preparePayloadForFirestore(item), { merge: true });
        });
        await batch.commit();
        chunk.forEach((item) => {
          markPendingWriteSynced(collectionName, item.id, false);
          flushed++;
        });
      }
    }
  } catch (err: any) {
    if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
      markFirestoreQuotaExhausted();
    }
  }
  return flushed;
}

// Sincroniza todos os dados locais existentes diretamente para o Firestore em lotes (writeBatch)
export async function syncAllLocalToFirestore(): Promise<{
  success: boolean;
  count: number;
  error?: string;
  isPermissionError?: boolean;
}> {
  if (isFirestoreQuotaExhausted) {
    return {
      success: false,
      count: 0,
      error: 'A cota diária gratuita do Firestore foi atingida. Seus dados continuam salvos e seguros no servidor local e navegador.',
    };
  }
  let count = 0;
  try {
    const collectionsToSync: Array<{ name: string; key: string }> = [
      { name: 'lists', key: STORAGE_KEYS.LISTS },
      { name: 'products', key: STORAGE_KEYS.PRODUCTS },
      { name: 'suppliers', key: STORAGE_KEYS.SUPPLIERS },
      { name: 'quotes', key: STORAGE_KEYS.QUOTES },
      { name: 'users', key: STORAGE_KEYS.USERS },
      { name: 'catalog', key: STORAGE_KEYS.CATALOG },
    ];

    for (const { name, key } of collectionsToSync) {
      const memItems = inMemoryCollections[key];
      const items = (memItems && memItems.length > 0 ? memItems : getLocal<any[]>(key, [])).filter(
        (item) => item && item.id
      );
      const CHUNK_SIZE = 400;
      for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        const chunk = items.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(doc(db, name, item.id), preparePayloadForFirestore(item), { merge: true });
        });
        await batch.commit();
        count += chunk.length;
      }
    }
    return { success: true, count };
  } catch (err: any) {
    if (err?.code === 'resource-exhausted' || (err?.message && err.message.toLowerCase().includes('quota'))) {
      markFirestoreQuotaExhausted();
    }
    const isPermissionError =
      err?.code === 'permission-denied' ||
      (typeof err?.message === 'string' &&
        err.message.toLowerCase().includes('permissions'));

    if (isPermissionError) {
      console.warn(
        'Firestore: Permissões insuficientes no Firebase. É necessário publicar as Regras de Segurança no console.'
      );
      return {
        success: false,
        count,
        error:
          'Permissões insuficientes no Firestore. As Regras de Segurança no Firebase Console precisam liberar leitura/escrita.',
        isPermissionError: true,
      };
    }

    console.warn('Erro ao sincronizar com Firestore:', err?.message || err);
    return { success: false, count, error: err?.message || String(err) };
  }
}

export async function fetchServerData() {
  try {
    const res = await fetch('/api/data');
    if (res.ok) {
      return await res.json();
    }
  } catch {}
  return null;
}

export async function clearProductsAndQuotesCache() {
  delete inMemoryCollections[STORAGE_KEYS.PRODUCTS];
  delete inMemoryCollections[STORAGE_KEYS.QUOTES];
  delete pendingLocalWrites['products'];
  delete pendingLocalWrites['quotes'];
  delete pendingLocalDeletes['products'];
  delete pendingLocalDeletes['quotes'];
  persistPendingQueues();
  setLocal(STORAGE_KEYS.PRODUCTS, []);
  setLocal(STORAGE_KEYS.QUOTES, []);
  window.dispatchEvent(new CustomEvent(`sync_${STORAGE_KEYS.PRODUCTS}`, { detail: [] }));
  window.dispatchEvent(new CustomEvent(`sync_${STORAGE_KEYS.QUOTES}`, { detail: [] }));
  try {
    await fetch('/api/clear-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'products' }),
    });
  } catch {}
}

export async function clearFullCache() {
  Object.keys(pendingLocalWrites).forEach((k) => delete pendingLocalWrites[k]);
  Object.keys(pendingLocalDeletes).forEach((k) => delete pendingLocalDeletes[k]);
  Object.keys(inMemoryCollections).forEach((k) => delete inMemoryCollections[k]);
  localStorage.clear();
  initializeStorage();
  try {
    await fetch('/api/clear-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'all' }),
    });
  } catch {}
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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function serializeFirestoreValue(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return String(value);
    }
  }
  if (typeof value.latitude === 'number' && typeof value.longitude === 'number') {
    return { latitude: value.latitude, longitude: value.longitude };
  }
  if (typeof value.path === 'string' && value.firestore) {
    return value.path;
  }
  if (value instanceof Uint8Array) {
    return Array.from(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      out[k] = serializeFirestoreValue(v);
    }
  }
  return out;
}

export interface FirestoreBackupPayload {
  exportedAt: string;
  source: 'firestore';
  projectId: string;
  firestoreDatabaseId: string;
  counts: {
    catalog: number;
  };
  totalDocuments: number;
  collections: {
    catalog: Array<Record<string, any> & { id: string }>;
  };
}

/**
 * Lê exclusivamente a coleção 'catalog' no Firestore (somente leitura, sem gravar ou modificar dados)
 * e retorna todos os documentos, campos e IDs dos produtos cadastrados na aba Catálogo.
 */
export async function exportFirestoreBackup(): Promise<FirestoreBackupPayload> {
  if (isFirestoreQuotaExhausted) {
    throw new Error(
      'A cota diária gratuita do Firestore foi excedida. A leitura será restabelecida após a virada do ciclo (meia-noite no horário do Pacífico).'
    );
  }

  const colName = 'catalog';
  let catalogDocs: Array<Record<string, any> & { id: string }> = [];

  try {
    const snap = await getDocsFromServer(collection(db, colName));
    catalogDocs = snap.docs
      .map((docSnap) => {
        const serialized = serializeFirestoreValue(docSnap.data()) || {};
        return {
          ...serialized,
          id: docSnap.id,
        };
      })
      .sort((a: any, b: any) =>
        String(a?.nome || '')
          .trim()
          .localeCompare(String(b?.nome || '').trim(), 'pt-BR', {
            sensitivity: 'base',
            numeric: true,
          })
      );
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    if (code === 'resource-exhausted' || msg.includes('quota')) {
      markFirestoreQuotaExhausted();
      throw new Error(
        'Cota diária do Firestore excedida ao ler os produtos do Catálogo para backup. Tente novamente mais tarde.'
      );
    }
    if (code === 'permission-denied' || msg.includes('insufficient permissions')) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
    throw new Error(
      `Não foi possível ler o Catálogo no Firestore: ${err?.message || 'Verifique sua conexão com a internet.'}`
    );
  }

  return {
    exportedAt: new Date().toISOString(),
    source: 'firestore',
    projectId: (firebaseConfig as any).projectId || '',
    firestoreDatabaseId: firestoreDbId || '(default)',
    counts: {
      catalog: catalogDocs.length,
    },
    totalDocuments: catalogDocs.length,
    collections: {
      catalog: catalogDocs,
    },
  };
}

export { STORAGE_KEYS };
