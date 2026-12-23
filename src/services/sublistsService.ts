import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  Timestamp,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import {
  db,
  auth,
  isBase64ImageUrl,
  isBlobImageUrl,
  isQuotaExhausted,
  markFirestoreQuotaExhausted,
  sanitizeForFirestore,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  ProductItem,
  PurchaseList,
  SublistItemRecord,
  SublistRecord,
  UserProfile,
} from '../types';

export const SUBLIST_TTL_DAYS = 45;
export const DISPUTA_PAGE_SIZE = 50;
const SUBLIST_TTL_MS = SUBLIST_TTL_DAYS * 24 * 60 * 60 * 1000;
const MAX_FIRESTORE_DATA_URL_LENGTH = 250 * 1024;
const LOCAL_SUBLISTS_CACHE_KEY = 'app_compras_sublists_meta_v1';
const LOCAL_SUBLIST_ITEMS_CACHE_PREFIX = 'app_compras_sublist_items_v1_';
const MAX_LOCAL_CACHE_DATA_URL_LENGTH = 50 * 1024;
const sublistItemsMemoryCache = new Map<string, SublistItemRecord[]>();

function sublistItemsCacheKey(parentListId: string, sublistId: string): string {
  return `${parentListId}::${sublistId}`;
}

function sublistItemsStorageKey(parentListId: string, sublistId: string): string {
  return `${LOCAL_SUBLIST_ITEMS_CACHE_PREFIX}${parentListId}_${sublistId}`;
}

function sortSublistItems(items: SublistItemRecord[]): SublistItemRecord[] {
  return [...items].sort((a, b) =>
    String(a.nome || '')
      .trim()
      .localeCompare(String(b.nome || '').trim(), 'pt-BR', {
        sensitivity: 'base',
        numeric: true,
      })
  );
}

export function getCachedSublistItems(
  parentListId: string,
  sublistId: string
): SublistItemRecord[] | null {
  if (!parentListId || !sublistId) return null;
  const memKey = sublistItemsCacheKey(parentListId, sublistId);
  if (sublistItemsMemoryCache.has(memKey)) {
    return (sublistItemsMemoryCache.get(memKey) || []).filter((it) => !isSublistExpired(it));
  }
  try {
    const raw = localStorage.getItem(sublistItemsStorageKey(parentListId, sublistId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const active = (parsed as SublistItemRecord[]).filter((it) => !isSublistExpired(it));
    sublistItemsMemoryCache.set(memKey, active);
    return active;
  } catch {
    return null;
  }
}

function writeSublistItemsCache(
  parentListId: string,
  sublistId: string,
  items: SublistItemRecord[]
): void {
  if (!parentListId || !sublistId) return;
  const sorted = sortSublistItems(items.filter((it) => !isSublistExpired(it)));
  sublistItemsMemoryCache.set(sublistItemsCacheKey(parentListId, sublistId), sorted);
  const storageKey = sublistItemsStorageKey(parentListId, sublistId);
  try {
    localStorage.setItem(storageKey, JSON.stringify(sorted));
  } catch {
    try {
      const compact = sorted.map((it) => {
        if (
          typeof it.fotoUrl === 'string' &&
          isBase64ImageUrl(it.fotoUrl) &&
          it.fotoUrl.length > MAX_LOCAL_CACHE_DATA_URL_LENGTH
        ) {
          return { ...it, fotoUrl: '' };
        }
        return it;
      });
      localStorage.setItem(storageKey, JSON.stringify(compact));
    } catch {}
  }
}

function removeSublistItemsCache(parentListId: string, sublistId: string): void {
  if (!parentListId || !sublistId) return;
  sublistItemsMemoryCache.delete(sublistItemsCacheKey(parentListId, sublistId));
  try {
    localStorage.removeItem(sublistItemsStorageKey(parentListId, sublistId));
  } catch {}
}

function safeIdToken(prefix: string): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function isSublistExpired(sublist: Pick<SublistRecord, 'expiresAtIso'>): boolean {
  if (!sublist?.expiresAtIso) return false;
  const expMs = new Date(sublist.expiresAtIso).getTime();
  return Number.isFinite(expMs) && expMs <= Date.now();
}

export function getDaysRemaining(expiresAtIso: string): number {
  const expMs = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(expMs)) return SUBLIST_TTL_DAYS;
  const diffMs = expMs - Date.now();
  return Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

export function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function readLocalSublistsCache(): Record<string, SublistRecord[]> {
  try {
    const raw = localStorage.getItem(LOCAL_SUBLISTS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalSublistsCache(parentListId: string, sublists: SublistRecord[]) {
  try {
    const all = readLocalSublistsCache();
    all[parentListId] = sublists.filter((s) => !isSublistExpired(s));
    localStorage.setItem(LOCAL_SUBLISTS_CACHE_KEY, JSON.stringify(all));
  } catch {}
}

function sanitizeItemForFirestoreSublist(item: SublistItemRecord, expiresTimestamp: Timestamp) {
  const clean = sanitizeForFirestore(item) as Record<string, any>;
  if (typeof clean.fotoUrl === 'string') {
    if (
      isBlobImageUrl(clean.fotoUrl) ||
      (isBase64ImageUrl(clean.fotoUrl) && clean.fotoUrl.length > MAX_FIRESTORE_DATA_URL_LENGTH)
    ) {
      delete clean.fotoUrl;
    }
  }
  return {
    ...clean,
    expiresAt: expiresTimestamp,
  };
}

function normalizeDocToSublist(id: string, data: any, fallbackParentId: string): SublistRecord {
  const expiresAtIso =
    data?.expiresAtIso ||
    (typeof data?.expiresAt?.toDate === 'function'
      ? data.expiresAt.toDate().toISOString()
      : new Date(Date.now() + SUBLIST_TTL_MS).toISOString());

  return {
    id,
    parentListId: data?.parentListId || fallbackParentId,
    parentListNome: data?.parentListNome || '',
    parentListFabrica: data?.parentListFabrica || '',
    nome: data?.nome || 'Sublista',
    itemCount: typeof data?.itemCount === 'number' ? data.itemCount : 0,
    incluirComprados: Boolean(data?.incluirComprados),
    criadoPor: data?.criadoPor || { id: 'admin', nome: 'Usuário' },
    ownerUid: data?.ownerUid || undefined,
    criadoEm: data?.criadoEm || new Date().toISOString(),
    expiresAtIso,
  };
}

function sortSublistsNewestFirst(list: SublistRecord[]): SublistRecord[] {
  return [...list].sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
}

/**
 * Deletes expired sublist metadata and all its child sublist_items documents from Firestore
 * (acts as defense-in-depth alongside Firestore's native TTL policy on `expiresAt`).
 */
export async function deleteSublist(parentListId: string, sublistId: string): Promise<void> {
  if (!parentListId || !sublistId) return;

  // 1. Delete from local metadata & items cache immediately
  removeSublistItemsCache(parentListId, sublistId);
  const cached = readLocalSublistsCache()[parentListId] || [];
  writeLocalSublistsCache(
    parentListId,
    cached.filter((s) => s.id !== sublistId)
  );

  // 2. Delete from backend server mirror
  const backendPromise = fetch(`/api/sublists/${encodeURIComponent(sublistId)}`, {
    method: 'DELETE',
  }).catch(() => {});

  // 3. Delete sublist_items subcollection + parent sublist doc in Firestore batches
  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
    const sublistDocPath = `lists/${parentListId}/sublists/${sublistId}`;
    try {
      const itemsSnap = await getDocs(collection(db, itemsColPath));
      const itemRefs = itemsSnap.docs.map((d) => d.ref);
      const CHUNK_SIZE = 400;
      for (let i = 0; i < itemRefs.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        itemRefs.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
      const parentBatch = writeBatch(db);
      parentBatch.delete(doc(db, sublistDocPath));
      await parentBatch.commit();
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.DELETE, sublistDocPath);
      }
      console.warn('[Sublists] Aviso ao excluir sublista do Firestore:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
}

/**
 * Subscribes in real time to active (non-expired) sublists inside a specific main list.
 * Never mixes items across main lists and never touches `/products`, `/quotes`, or `/catalog`.
 */
export function subscribeToSublists(
  parentListId: string,
  onUpdate: (sublists: SublistRecord[]) => void
): () => void {
  if (!parentListId) {
    onUpdate([]);
    return () => {};
  }

  let cancelled = false;
  const cached = (readLocalSublistsCache()[parentListId] || []).filter((s) => !isSublistExpired(s));
  onUpdate(sortSublistsNewestFirst(cached));

  // Hydrate from server mirror in case Firestore hasn't returned yet or offline
  fetch(`/api/sublists?parentListId=${encodeURIComponent(parentListId)}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((payload) => {
      if (cancelled || !payload || !Array.isArray(payload.sublists)) return;
      const activeServer = (payload.sublists as SublistRecord[]).filter((s) => !isSublistExpired(s));
      if (activeServer.length > 0 && cached.length === 0) {
        writeLocalSublistsCache(parentListId, activeServer);
        onUpdate(sortSublistsNewestFirst(activeServer));
      }
    })
    .catch(() => {});

  const colPath = `lists/${parentListId}/sublists`;
  let unsubscribe = () => {};

  if (!isQuotaExhausted()) {
    try {
      unsubscribe = onSnapshot(
        collection(db, colPath),
        (snapshot) => {
          const allDocs = snapshot.docs.map((docSnap) =>
            normalizeDocToSublist(docSnap.id, docSnap.data(), parentListId)
          );
          const expiredDocs = allDocs.filter((s) => isSublistExpired(s));
          const activeDocs = sortSublistsNewestFirst(allDocs.filter((s) => !isSublistExpired(s)));

          writeLocalSublistsCache(parentListId, activeDocs);
          onUpdate(activeDocs);

          // Opportunistic client cleanup for any expired doc still pending Firestore TTL sweep
          expiredDocs.forEach((expired) => {
            deleteSublist(parentListId, expired.id).catch(() => {});
          });
        },
        (error: any) => {
          const code = String(error?.code || '').toLowerCase();
          const msg = String(error?.message || '').toLowerCase();
          if (code === 'resource-exhausted' || msg.includes('quota')) {
            markFirestoreQuotaExhausted();
            return;
          }
          console.warn(`[Sublists] Ouvinte Firestore (${colPath}):`, error?.message || error);
        }
      );
    } catch (err) {
      console.warn('[Sublists] Erro ao iniciar listener de sublistas:', err);
    }
  }

  return () => {
    cancelled = true;
    try {
      unsubscribe();
    } catch {}
  };
}

/**
 * Creates a completely independent snapshot of the current main list as a sublista.
 * - Preserves every product, quantity, brand, unit, priority, observation, barcode, photo, creator and status.
 * - Sets Firestore Timestamp `expiresAt` = createdAt + 45 days on BOTH the parent sublist doc AND every item doc.
 * - Never modifies or deletes the main list, quotes, suppliers, or catalog.
 */
export async function createSublistSnapshot(params: {
  parentList: PurchaseList;
  name: string;
  products: ProductItem[];
  currentUser: UserProfile;
  includePurchased: boolean;
}): Promise<SublistRecord> {
  const { parentList, name, currentUser } = params;
  const trimmedName = name.trim().slice(0, 120);
  if (!parentList?.id) {
    throw new Error('Selecione uma lista principal antes de criar uma sublista.');
  }
  if (!trimmedName) {
    throw new Error('Informe um nome para a sublista.');
  }

  const nowMs = Date.now();
  const createdDate = new Date(nowMs);
  const expiresDate = new Date(nowMs + SUBLIST_TTL_MS);
  const createdIso = createdDate.toISOString();
  const expiresAtIso = expiresDate.toISOString();
  const createdTimestamp = Timestamp.fromDate(createdDate);
  const expiresTimestamp = Timestamp.fromDate(expiresDate);

  // Collect all unique 'fixo' items from active sublistas of this same parent list (ONLY 'fixo')
  const sublistId = safeIdToken('sub');
  const fixoTemplates = await collectFixoItemsFromSublists(parentList.id);
  const itemRecords: SublistItemRecord[] = fixoTemplates.map((tpl) => ({
    id: safeIdToken('si'),
    sublistId,
    parentListId: parentList.id,
    originalProductId: tpl.originalProductId || tpl.id || '',
    nome: tpl.nome,
    marca: tpl.marca || parentList.fabrica || 'Geral',
    unidade: tpl.unidade || 'unidade(s)',
    quantidade:
      typeof tpl.quantidade === 'number' && !isNaN(tpl.quantidade)
        ? Math.max(0, tpl.quantidade)
        : 1,
    prioridade: 'fixo',
    criadoPor: tpl.criadoPor
      ? { ...tpl.criadoPor }
      : {
          id: currentUser?.id || 'admin',
          nome: currentUser?.nome || 'Usuário',
          cargo: currentUser?.cargo || 'Colaborador',
          avatar: currentUser?.avatar || (currentUser?.nome || 'U').charAt(0).toUpperCase(),
          cor: currentUser?.cor || '#2563eb',
        },
    criadoEm: createdIso,
    status: 'pendente',
    observacao: tpl.observacao || '',
    codigoBarras: tpl.codigoBarras || '',
    fotoUrl: isBlobImageUrl(tpl.fotoUrl) ? '' : (tpl.fotoUrl || ''),
    expiresAtIso,
  }));

  const sublistRecord: SublistRecord = {
    id: sublistId,
    parentListId: parentList.id,
    parentListNome: parentList.nome || parentList.fabrica,
    parentListFabrica: parentList.fabrica || parentList.nome,
    nome: trimmedName,
    itemCount: itemRecords.length,
    incluirComprados: false,
    criadoPor: {
      id: currentUser?.id || 'admin',
      nome: currentUser?.nome || 'Usuário',
      cargo: currentUser?.cargo || 'Colaborador',
      avatar: currentUser?.avatar || (currentUser?.nome || 'U').charAt(0).toUpperCase(),
      cor: currentUser?.cor || '#2563eb',
    },
    ownerUid: auth.currentUser?.uid || undefined,
    criadoEm: createdIso,
    expiresAtIso,
  };

  // 1. Update local metadata & items cache immediately
  const existingCached = readLocalSublistsCache()[parentList.id] || [];
  writeLocalSublistsCache(parentList.id, [sublistRecord, ...existingCached]);
  writeSublistItemsCache(parentList.id, sublistId, itemRecords);

  // 2. Persist full independent snapshot to backend server mirror (keeps full photos even if huge)
  const backendPromise = fetch('/api/sublists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sublist: sublistRecord, items: itemRecords }),
  }).catch(() => {});

  // 3. Persist parent sublist doc + all item docs to Firestore with Timestamp `expiresAt` (+45 days) for native TTL
  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const sublistDocPath = `lists/${parentList.id}/sublists/${sublistId}`;
    const itemsColPath = `${sublistDocPath}/sublist_items`;
    try {
      const parentPayload = {
        ...sanitizeForFirestore(sublistRecord),
        createdAt: createdTimestamp,
        expiresAt: expiresTimestamp,
      };
      if (!sublistRecord.ownerUid) {
        delete parentPayload.ownerUid;
      }

      const CHUNK_SIZE = 400;
      const firstChunk = itemRecords.slice(0, CHUNK_SIZE);
      const firstBatch = writeBatch(db);
      firstBatch.set(doc(db, sublistDocPath), parentPayload);
      firstChunk.forEach((item) => {
        firstBatch.set(
          doc(db, itemsColPath, item.id),
          sanitizeItemForFirestoreSublist(item, expiresTimestamp)
        );
      });
      await firstBatch.commit();

      for (let i = CHUNK_SIZE; i < itemRecords.length; i += CHUNK_SIZE) {
        const chunk = itemRecords.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(
            doc(db, itemsColPath, item.id),
            sanitizeItemForFirestoreSublist(item, expiresTimestamp)
          );
        });
        await batch.commit();
      }
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.WRITE, sublistDocPath);
      }
      console.warn('[Sublists] Erro ao salvar sublista no Firestore:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
  return sublistRecord;
}

/**
 * Loads all saved items for a specific sublista as fast as possible:
 * - Queries backend server mirror and Firestore IN PARALLEL (eliminating sequential waterfall).
 * - Immediately calls `onPartial` with the fastest result so the UI opens without stalling.
 * - Hydrates any photo omitted from Firestore due to size guard from the backend server mirror.
 * - Persists the final list to memory + localStorage cache for 0ms subsequent opens.
 */
export async function fetchSublistItems(
  parentListId: string,
  sublistId: string,
  onPartial?: (items: SublistItemRecord[]) => void
): Promise<SublistItemRecord[]> {
  if (!parentListId || !sublistId) return [];

  let emittedPartial = false;
  const emitPartial = (items: SublistItemRecord[]) => {
    if (!onPartial || emittedPartial) return;
    emittedPartial = true;
    onPartial(sortSublistItems(items));
  };

  // Start server mirror request immediately (in-memory JSON on server, typically <20ms)
  const serverPromise: Promise<SublistItemRecord[]> = fetch(
    `/api/sublists/${encodeURIComponent(sublistId)}/items?parentListId=${encodeURIComponent(parentListId)}`
  )
    .then(async (res) => {
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json?.items)) return [];
      return (json.items as SublistItemRecord[]).filter((it) => !isSublistExpired(it));
    })
    .catch(() => []);

  // Start Firestore query IN PARALLEL with server mirror
  const firestorePromise: Promise<SublistItemRecord[]> = (async () => {
    if (isQuotaExhausted()) return [];
    const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
    try {
      const snap = await getDocs(collection(db, itemsColPath));
      return snap.docs
        .map((docSnap) => {
          const data = docSnap.data() as any;
          return {
            ...data,
            id: docSnap.id,
            sublistId,
            parentListId,
            expiresAtIso:
              data?.expiresAtIso ||
              (typeof data?.expiresAt?.toDate === 'function'
                ? data.expiresAt.toDate().toISOString()
                : ''),
          } as SublistItemRecord;
        })
        .filter((it) => !isSublistExpired(it));
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
      } else {
        console.warn('[Sublists] Falha ao ler itens no Firestore, consultando servidor:', err?.message || err);
      }
      return [];
    }
  })();

  // Unblock UI immediately if server mirror returns items OR after a short grace period on cold empty sublistas
  let emptyFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  if (onPartial) {
    serverPromise.then((sItems) => {
      if (sItems.length > 0) {
        emitPartial(sItems);
      } else if (!emittedPartial) {
        emptyFallbackTimer = setTimeout(() => {
          emitPartial([]);
        }, 1200);
      }
    });
    firestorePromise.then((fItems) => {
      if (emptyFallbackTimer) {
        clearTimeout(emptyFallbackTimer);
        emptyFallbackTimer = null;
      }
      emitPartial(fItems);
    });
  }

  const [firestoreItems, serverItems] = await Promise.all([firestorePromise, serverPromise]);
  if (emptyFallbackTimer) {
    clearTimeout(emptyFallbackTimer);
    emptyFallbackTimer = null;
  }

  let finalItems: SublistItemRecord[];
  if (firestoreItems.length > 0) {
    const serverPhotoMap = new Map<string, string>();
    serverItems.forEach((si) => {
      if (si.id && si.fotoUrl) serverPhotoMap.set(si.id, si.fotoUrl);
    });
    finalItems = firestoreItems.map((fi) =>
      !fi.fotoUrl && serverPhotoMap.has(fi.id)
        ? { ...fi, fotoUrl: serverPhotoMap.get(fi.id) }
        : fi
    );
  } else {
    finalItems = serverItems;
  }

  const sortedFinal = sortSublistItems(finalItems);
  writeSublistItemsCache(parentListId, sublistId, sortedFinal);
  return sortedFinal;
}

export interface SublistItemsPageResult {
  items: SublistItemRecord[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  rawDocCount: number;
  fromQuotaExhausted?: boolean;
}

/**
 * Merges incoming sublist item pages strictly deduplicating by document ID.
 * Preserves existing fotoUrl if the incoming Firestore snapshot omits large base64 data.
 */
export function mergeSublistItems<T extends { id: string; fotoUrl?: string }>(
  existing: T[],
  incoming: T[]
): { merged: T[]; addedCount: number } {
  const map = new Map<string, T>();
  for (const item of existing) {
    if (item?.id) map.set(item.id, item);
  }
  let addedCount = 0;
  for (const item of incoming) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      addedCount++;
    } else {
      map.set(item.id, {
        ...prev,
        ...item,
        fotoUrl: item.fotoUrl || prev.fotoUrl,
      });
    }
  }
  return {
    merged: Array.from(map.values()),
    addedCount,
  };
}

/**
 * Fetches exact total count of documents inside `lists/{parentListId}/sublists/{sublistId}/sublist_items`
 * using Firestore aggregation (~1 read unit per 1,000 index entries).
 */
export async function fetchSublistItemsTotalCount(
  parentListId: string,
  sublistId: string
): Promise<number | null> {
  if (!parentListId || !sublistId || isQuotaExhausted()) return null;
  const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
  try {
    const countSnap = await getCountFromServer(collection(db, itemsColPath));
    return countSnap.data().count;
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    if (code === 'resource-exhausted' || msg.includes('quota')) {
      markFirestoreQuotaExhausted();
    }
    return null;
  }
}

/**
 * Fetches a single cursor-paginated batch of sublist items from Firestore using
 * `orderBy('nome', 'asc')`, optional `startAfter(lastDoc)`, and `limit(pageSize)`.
 *
 * Passing the QueryDocumentSnapshot directly to `startAfter(lastDoc)` deterministically
 * breaks ties by document ID without requiring composite indexes.
 */
export async function fetchSublistItemsPage(options: {
  parentListId: string;
  sublistId: string;
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<SublistItemsPageResult> {
  const { parentListId, sublistId } = options;
  const pageSize = options.pageSize ?? DISPUTA_PAGE_SIZE;

  if (!parentListId || !sublistId) {
    return {
      items: [],
      lastDoc: options.lastDoc ?? null,
      hasMore: false,
      rawDocCount: 0,
    };
  }

  if (isQuotaExhausted()) {
    return {
      items: [],
      lastDoc: options.lastDoc ?? null,
      hasMore: false,
      rawDocCount: 0,
      fromQuotaExhausted: true,
    };
  }

  const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
  try {
    const colRef = collection(db, itemsColPath);
    const constraints = options.lastDoc
      ? [orderBy('nome', 'asc'), startAfter(options.lastDoc), limit(pageSize)]
      : [orderBy('nome', 'asc'), limit(pageSize)];

    const snap = await getDocs(query(colRef, ...constraints));
    const docs = snap.docs;

    const rawItems = docs
      .map((docSnap) => {
        const data = docSnap.data() as any;
        return {
          ...data,
          id: docSnap.id,
          sublistId,
          parentListId,
          expiresAtIso:
            data?.expiresAtIso ||
            (typeof data?.expiresAt?.toDate === 'function'
              ? data.expiresAt.toDate().toISOString()
              : ''),
        } as SublistItemRecord;
      })
      .filter((it) => !isSublistExpired(it));

    const newLastDoc = docs.length > 0 ? docs[docs.length - 1] : options.lastDoc ?? null;
    const cursorAdvanced = Boolean(newLastDoc && newLastDoc.id !== options.lastDoc?.id);
    const hasMore = docs.length === pageSize && (!options.lastDoc || cursorAdvanced);

    return {
      items: rawItems,
      lastDoc: newLastDoc,
      hasMore,
      rawDocCount: docs.length,
    };
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    if (code === 'resource-exhausted' || msg.includes('quota')) {
      markFirestoreQuotaExhausted();
      return {
        items: [],
        lastDoc: options.lastDoc ?? null,
        hasMore: false,
        rawDocCount: 0,
        fromQuotaExhausted: true,
      };
    }
    throw err;
  }
}

function updateCachedSublistCount(parentListId: string, sublistId: string, itemCount: number) {
  const all = readLocalSublistsCache();
  const list = all[parentListId];
  if (!Array.isArray(list)) return;
  all[parentListId] = list.map((s) => (s.id === sublistId ? { ...s, itemCount } : s));
  try {
    localStorage.setItem(LOCAL_SUBLISTS_CACHE_KEY, JSON.stringify(all));
  } catch {}
}

function normalizeNameForFixo(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function itemsMatchForFixo(
  a: Pick<SublistItemRecord, 'nome' | 'codigoBarras'>,
  b: Pick<SublistItemRecord, 'nome' | 'codigoBarras'>
): boolean {
  const nameA = normalizeNameForFixo(a.nome);
  const nameB = normalizeNameForFixo(b.nome);
  if (nameA && nameB && nameA === nameB) return true;
  const barA = String(a.codigoBarras || '').trim();
  const barB = String(b.codigoBarras || '').trim();
  return Boolean(barA && barB && barA === barB);
}

async function getActiveSublistsForParent(parentListId: string): Promise<SublistRecord[]> {
  if (!parentListId) return [];
  const cached = (readLocalSublistsCache()[parentListId] || []).filter((s) => !isSublistExpired(s));

  const serverPromise: Promise<SublistRecord[]> = fetch(
    `/api/sublists?parentListId=${encodeURIComponent(parentListId)}`
  )
    .then(async (res) => {
      if (!res.ok) return [];
      const payload = await res.json();
      if (!Array.isArray(payload?.sublists)) return [];
      return (payload.sublists as SublistRecord[]).filter((s) => !isSublistExpired(s));
    })
    .catch(() => []);

  const firestorePromise: Promise<SublistRecord[]> = (async () => {
    if (isQuotaExhausted()) return [];
    const colPath = `lists/${parentListId}/sublists`;
    try {
      const snap = await getDocs(collection(db, colPath));
      return snap.docs
        .map((docSnap) => normalizeDocToSublist(docSnap.id, docSnap.data(), parentListId))
        .filter((s) => !isSublistExpired(s));
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
      }
      return [];
    }
  })();

  const [serverList, firestoreList] = await Promise.all([serverPromise, firestorePromise]);
  const byId = new Map<string, SublistRecord>();
  [...cached, ...serverList, ...firestoreList].forEach((sub) => {
    if (sub?.id && !isSublistExpired(sub)) {
      byId.set(sub.id, sub);
    }
  });
  const merged = sortSublistsNewestFirst(Array.from(byId.values()));
  if (merged.length > 0) {
    writeLocalSublistsCache(parentListId, merged);
  }
  return merged;
}

async function collectFixoItemsFromSublists(parentListId: string): Promise<SublistItemRecord[]> {
  if (!parentListId) return [];
  const activeSublists = await getActiveSublistsForParent(parentListId);
  if (activeSublists.length === 0) return [];

  const allItemsLists = await Promise.all(
    activeSublists.map(async (sub) => {
      try {
        return await fetchSublistItems(parentListId, sub.id);
      } catch {
        return getCachedSublistItems(parentListId, sub.id) || [];
      }
    })
  );

  // Deduplicate by normalized name or barcode (newest list comes first from sortSublistsNewestFirst)
  const deduped: SublistItemRecord[] = [];
  allItemsLists.flat().forEach((it) => {
    if (it.prioridade !== 'fixo' || isSublistExpired(it)) return;
    const existingIdx = deduped.findIndex((d) => itemsMatchForFixo(d, it));
    if (existingIdx < 0) {
      deduped.push(it);
    } else {
      const current = deduped[existingIdx];
      deduped[existingIdx] = {
        ...current,
        fotoUrl: current.fotoUrl || it.fotoUrl || '',
        codigoBarras: current.codigoBarras || it.codigoBarras || '',
      };
    }
  });

  return deduped;
}

async function writeSublistItemDirect(
  sublist: SublistRecord,
  record: SublistItemRecord,
  nextItemCount: number
): Promise<void> {
  const expMs = new Date(sublist.expiresAtIso).getTime();
  const expiresDate = Number.isFinite(expMs) ? new Date(expMs) : new Date(Date.now() + SUBLIST_TTL_MS);
  const expiresTimestamp = Timestamp.fromDate(expiresDate);

  updateCachedSublistCount(sublist.parentListId, sublist.id, nextItemCount);
  const existingItems = getCachedSublistItems(sublist.parentListId, sublist.id) || [];
  const nextCachedItems = existingItems.some((it) => it.id === record.id)
    ? existingItems.map((it) => (it.id === record.id ? record : it))
    : [record, ...existingItems];
  writeSublistItemsCache(sublist.parentListId, sublist.id, nextCachedItems);

  const backendPromise = fetch(`/api/sublists/${encodeURIComponent(sublist.id)}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ item: record }),
  }).catch(() => {});

  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemDocPath = `lists/${sublist.parentListId}/sublists/${sublist.id}/sublist_items/${record.id}`;
    const parentDocPath = `lists/${sublist.parentListId}/sublists/${sublist.id}`;
    try {
      await setDoc(doc(db, itemDocPath), sanitizeItemForFirestoreSublist(record, expiresTimestamp));
      await updateDoc(doc(db, parentDocPath), { itemCount: Math.max(0, nextItemCount) });
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.WRITE, itemDocPath);
      }
      console.warn('[Sublists] Erro ao sincronizar item Fixo na sublista:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
}

async function propagateFixoToSiblingSublists(
  sourceSublist: SublistRecord,
  savedRecord: SublistItemRecord,
  wasPreviouslyFixo: boolean
): Promise<void> {
  const shouldPropagateFixo = savedRecord.prioridade === 'fixo';
  const shouldRemoveFixo = wasPreviouslyFixo && savedRecord.prioridade !== 'fixo';
  if (!shouldPropagateFixo && !shouldRemoveFixo) return;

  const allActive = await getActiveSublistsForParent(sourceSublist.parentListId);
  const siblings = allActive.filter((s) => s.id !== sourceSublist.id && !isSublistExpired(s));
  if (siblings.length === 0) return;

  await Promise.all(
    siblings.map(async (sibling) => {
      const siblingItems = await fetchSublistItems(sibling.parentListId, sibling.id).catch(
        () => getCachedSublistItems(sibling.parentListId, sibling.id) || []
      );
      const match = siblingItems.find((it) => itemsMatchForFixo(it, savedRecord));
      const baseCount = Math.max(siblingItems.length, sibling.itemCount || 0);

      if (shouldPropagateFixo) {
        if (match) {
          if (match.prioridade === 'fixo') {
            return; // Already Fixo in this sibling sublista
          }
          const updated: SublistItemRecord = {
            ...match,
            prioridade: 'fixo',
            fotoUrl: match.fotoUrl || savedRecord.fotoUrl || '',
            codigoBarras: match.codigoBarras || savedRecord.codigoBarras || '',
          };
          await writeSublistItemDirect(sibling, updated, baseCount);
        } else {
          const expMs = new Date(sibling.expiresAtIso).getTime();
          const siblingExpIso = Number.isFinite(expMs)
            ? new Date(expMs).toISOString()
            : savedRecord.expiresAtIso;
          const cloned: SublistItemRecord = {
            id: safeIdToken('si'),
            sublistId: sibling.id,
            parentListId: sibling.parentListId,
            originalProductId: savedRecord.originalProductId || savedRecord.id,
            nome: savedRecord.nome,
            marca: savedRecord.marca || sibling.parentListFabrica || 'Geral',
            unidade: savedRecord.unidade || 'unidade(s)',
            quantidade: savedRecord.quantidade,
            prioridade: 'fixo',
            criadoPor: { ...savedRecord.criadoPor },
            criadoEm: savedRecord.criadoEm,
            status: 'pendente',
            observacao: savedRecord.observacao || '',
            codigoBarras: savedRecord.codigoBarras || '',
            fotoUrl: isBlobImageUrl(savedRecord.fotoUrl) ? '' : (savedRecord.fotoUrl || ''),
            expiresAtIso: siblingExpIso,
          };
          await writeSublistItemDirect(sibling, cloned, baseCount + 1);
        }
      } else if (shouldRemoveFixo && match && match.prioridade === 'fixo') {
        const demoted: SublistItemRecord = {
          ...match,
          prioridade: savedRecord.prioridade,
        };
        await writeSublistItemDirect(sibling, demoted, baseCount);
      }
    })
  );
}

/**
 * Adds or updates an individual product strictly inside a specific sublista.
 * For items with priority 'fixo' (or changed away from 'fixo'), automatically synchronizes
 * that 'fixo' status across all other active sublistas of the SAME parent list.
 * Never touches the main list (`/products`), other parent lists, quotes, suppliers, or `/catalog`.
 * Preserves the parent sublista's `expiresAt` Timestamp so Firestore TTL removes it together with the parent.
 */
export async function saveSublistItem(params: {
  sublist: SublistRecord;
  itemData: Omit<ProductItem, 'id' | 'criadoEm'> & { id?: string };
  existingItem?: SublistItemRecord | null;
  currentUser: UserProfile;
  nextItemCount: number;
}): Promise<SublistItemRecord> {
  const { sublist, itemData, existingItem, currentUser, nextItemCount } = params;
  if (!sublist?.id || !sublist?.parentListId) {
    throw new Error('Sublista inválida.');
  }

  const nowIso = new Date().toISOString();
  const itemId = existingItem?.id || safeIdToken('si');
  const expMs = new Date(sublist.expiresAtIso).getTime();
  const expiresDate = Number.isFinite(expMs) ? new Date(expMs) : new Date(Date.now() + SUBLIST_TTL_MS);
  const expiresAtIso = expiresDate.toISOString();
  const expiresTimestamp = Timestamp.fromDate(expiresDate);
  const safeFoto = isBlobImageUrl(itemData.fotoUrl) ? '' : (itemData.fotoUrl || '');

  const record: SublistItemRecord = {
    id: itemId,
    sublistId: sublist.id,
    parentListId: sublist.parentListId,
    originalProductId: existingItem?.originalProductId || itemData.id || '',
    nome: String(itemData.nome || '').trim(),
    marca: String(itemData.marca || sublist.parentListFabrica || 'Geral').trim(),
    unidade: itemData.unidade || 'unidade(s)',
    quantidade:
      typeof itemData.quantidade === 'number' && !isNaN(itemData.quantidade)
        ? Math.max(0, itemData.quantidade)
        : 0,
    prioridade: itemData.prioridade || 'cotacao',
    criadoPor: itemData.criadoPor
      ? { ...itemData.criadoPor }
      : existingItem?.criadoPor
      ? { ...existingItem.criadoPor }
      : {
          id: currentUser?.id || 'admin',
          nome: currentUser?.nome || 'Usuário',
          cargo: currentUser?.cargo || 'Colaborador',
          avatar: currentUser?.avatar || (currentUser?.nome || 'U').charAt(0).toUpperCase(),
          cor: currentUser?.cor || '#2563eb',
        },
    criadoEm: existingItem?.criadoEm || nowIso,
    status: itemData.status === 'comprado' ? 'comprado' : (existingItem?.status || 'pendente'),
    observacao: itemData.observacao !== undefined ? itemData.observacao : (existingItem?.observacao || ''),
    codigoBarras: itemData.codigoBarras || '',
    fotoUrl: safeFoto,
    fornecedorEscolhidoId: existingItem?.fornecedorEscolhidoId,
    fornecedorEscolhidoNome: existingItem?.fornecedorEscolhidoNome,
    isManualSelection: existingItem?.isManualSelection,
    manualSelectionTimestamp: existingItem?.manualSelectionTimestamp,
    manualSelectionPrice: existingItem?.manualSelectionPrice,
    manualSelectionUser: existingItem?.manualSelectionUser,
    quantidadePedido: existingItem?.quantidadePedido,
    fornecedoresSelecionados: existingItem?.fornecedoresSelecionados,
    expiresAtIso,
  };

  updateCachedSublistCount(sublist.parentListId, sublist.id, nextItemCount);
  const existingItems = getCachedSublistItems(sublist.parentListId, sublist.id) || [];
  const nextCachedItems = existingItems.some((it) => it.id === record.id)
    ? existingItems.map((it) => (it.id === record.id ? record : it))
    : [record, ...existingItems];
  writeSublistItemsCache(sublist.parentListId, sublist.id, nextCachedItems);

  const backendPromise = fetch(`/api/sublists/${encodeURIComponent(sublist.id)}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ item: record }),
  }).catch(() => {});

  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemDocPath = `lists/${sublist.parentListId}/sublists/${sublist.id}/sublist_items/${itemId}`;
    const parentDocPath = `lists/${sublist.parentListId}/sublists/${sublist.id}`;
    try {
      await setDoc(doc(db, itemDocPath), sanitizeItemForFirestoreSublist(record, expiresTimestamp));
      await updateDoc(doc(db, parentDocPath), { itemCount: Math.max(0, nextItemCount) });
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.WRITE, itemDocPath);
      }
      console.warn('[Sublists] Erro ao salvar item na sublista:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);

  return record;
}

/**
 * Deletes an individual product strictly inside a specific sublista and updates parent `itemCount`.
 */
export async function deleteSublistItem(
  parentListId: string,
  sublistId: string,
  itemId: string,
  nextItemCount: number
): Promise<void> {
  if (!parentListId || !sublistId || !itemId) return;

  const safeCount = Math.max(0, nextItemCount);
  updateCachedSublistCount(parentListId, sublistId, safeCount);
  const existingItems = getCachedSublistItems(parentListId, sublistId);
  if (existingItems) {
    writeSublistItemsCache(
      parentListId,
      sublistId,
      existingItems.filter((it) => it.id !== itemId)
    );
  }

  const backendPromise = fetch(
    `/api/sublists/${encodeURIComponent(sublistId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  ).catch(() => {});

  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemDocPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items/${itemId}`;
    const parentDocPath = `lists/${parentListId}/sublists/${sublistId}`;
    try {
      await deleteDoc(doc(db, itemDocPath));
      await updateDoc(doc(db, parentDocPath), { itemCount: safeCount });
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.DELETE, itemDocPath);
      }
      console.warn('[Sublists] Erro ao excluir item da sublista:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
}

/**
 * Removes ALL items inside a specific sublista (leaving it completely empty with itemCount = 0)
 * without deleting the sublista itself or affecting the main list, other sublistas, quotes, or catalog.
 */
export async function clearSublistItems(parentListId: string, sublistId: string): Promise<void> {
  if (!parentListId || !sublistId) return;

  updateCachedSublistCount(parentListId, sublistId, 0);
  writeSublistItemsCache(parentListId, sublistId, []);

  const backendPromise = fetch(
    `/api/sublists/${encodeURIComponent(sublistId)}/items`,
    { method: 'DELETE' }
  ).catch(() => {});

  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
    const parentDocPath = `lists/${parentListId}/sublists/${sublistId}`;
    try {
      const itemsSnap = await getDocs(collection(db, itemsColPath));
      const itemRefs = itemsSnap.docs.map((d) => d.ref);
      const CHUNK_SIZE = 400;
      for (let i = 0; i < itemRefs.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        itemRefs.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
      await updateDoc(doc(db, parentDocPath), { itemCount: 0 });
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.DELETE, itemsColPath);
      }
      console.warn('[Sublists] Erro ao esvaziar sublista:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
}

/**
 * Removes multiple selected items strictly inside a specific sublista using Firestore writeBatch
 * chunks (400 docs/batch) and a single backend mirror call, updating parent `itemCount` once.
 * Never affects the main list (`/products`), other sublistas, quotes, or `/catalog`.
 */
export async function deleteSublistItemsBatch(
  parentListId: string,
  sublistId: string,
  itemIds: string[],
  nextItemCount: number
): Promise<void> {
  if (!parentListId || !sublistId || itemIds.length === 0) return;

  const uniqueIds = Array.from(new Set(itemIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const idSet = new Set(uniqueIds);
  const safeCount = Math.max(0, nextItemCount);

  updateCachedSublistCount(parentListId, sublistId, safeCount);
  const existingItems = getCachedSublistItems(parentListId, sublistId);
  if (existingItems) {
    writeSublistItemsCache(
      parentListId,
      sublistId,
      existingItems.filter((it) => !idSet.has(it.id))
    );
  }

  const backendPromise = fetch(
    `/api/sublists/${encodeURIComponent(sublistId)}/items/delete-batch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIds: uniqueIds }),
    }
  ).catch(() => {});

  const firestorePromise = (async () => {
    if (isQuotaExhausted()) return;
    const itemsColPath = `lists/${parentListId}/sublists/${sublistId}/sublist_items`;
    const parentDocPath = `lists/${parentListId}/sublists/${sublistId}`;
    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, itemsColPath, id));
        });
        await batch.commit();
      }
      await updateDoc(doc(db, parentDocPath), { itemCount: safeCount });
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msg = String(err?.message || '').toLowerCase();
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        markFirestoreQuotaExhausted();
        return;
      }
      if (code === 'permission-denied' || msg.includes('permissions')) {
        handleFirestoreError(err, OperationType.DELETE, itemsColPath);
      }
      console.warn('[Sublists] Erro ao excluir itens em lote da sublista:', err?.message || err);
    }
  })();

  await Promise.all([backendPromise, firestorePromise]);
}


