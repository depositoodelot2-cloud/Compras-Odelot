import {
  db,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  applyPendingMutationsToPage,
  isQuotaExhausted,
  markFirestoreQuotaExhausted,
  type QueryDocumentSnapshot,
  type DocumentData,
} from '../firebase';
import { CatalogProduct } from '../types';

export const CATALOG_PAGE_SIZE = 50;
const CATALOG_REMAINING_BATCH_SIZE = 200;

export interface CatalogPageResult {
  items: CatalogProduct[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  rawDocCount?: number;
  fromQuotaExhausted?: boolean;
}

/**
 * Normalizes and sorts catalog items identically to the existing app behavior (pt-BR).
 */
export function sortCatalogItems(items: CatalogProduct[]): CatalogProduct[] {
  return [...items].sort((a, b) =>
    (a.nome || '').trim().localeCompare((b.nome || '').trim(), 'pt-BR', {
      sensitivity: 'base',
      numeric: true,
    })
  );
}

/**
 * Filters catalog items across name, default brand, suggested factory, and barcode.
 */
export function filterCatalogItems(
  items: CatalogProduct[],
  searchTerm: string
): CatalogProduct[] {
  const q = searchTerm.toLowerCase().trim();
  if (!q) return items;
  return items.filter(
    (c) =>
      (c.nome || '').toLowerCase().includes(q) ||
      (c.marcaPadrao || '').toLowerCase().includes(q) ||
      (c.fabricaSugerida || '').toLowerCase().includes(q) ||
      (c.codigoBarras ? c.codigoBarras.toLowerCase().includes(q) : false)
  );
}

/**
 * Hydrates missing photo URLs from the local server snapshot map (for legacy base64 photos
 * that aren't stored directly inside Firestore documents).
 */
export function hydrateCatalogPhotos(
  items: CatalogProduct[],
  photoMap?: Map<string, string> | null
): CatalogProduct[] {
  if (!photoMap || photoMap.size === 0) return items;
  let changed = false;
  const next = items.map((item) => {
    if (!item.fotoUrl && photoMap.has(item.id)) {
      changed = true;
      return { ...item, fotoUrl: photoMap.get(item.id) };
    }
    return item;
  });
  return changed ? next : items;
}

/**
 * Merges incoming catalog page items into existing loaded items without duplicates.
 * Preserves any in-memory fotoUrl (such as local base64 images) if incoming lacks one.
 */
export function mergeCatalogItems(
  existing: CatalogProduct[],
  incoming: CatalogProduct[]
): { merged: CatalogProduct[]; addedCount: number } {
  const map = new Map<string, CatalogProduct>();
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
 * Fetches exact total count of documents in the `catalog` collection using Firestore aggregation
 * (~1 read unit per 1,000 index entries instead of downloading all documents).
 */
export async function fetchCatalogTotalCount(): Promise<number | null> {
  if (isQuotaExhausted()) return null;
  try {
    const colRef = collection(db, 'catalog');
    const countSnap = await getCountFromServer(colRef);
    return countSnap.data().count;
  } catch (err: any) {
    if (
      err?.code === 'resource-exhausted' ||
      (err?.message && err.message.toLowerCase().includes('quota'))
    ) {
      markFirestoreQuotaExhausted();
    }
    return null;
  }
}

/**
 * Fetches a single page of catalog documents using `orderBy('nome', 'asc')`,
 * `limit(pageSize)`, and optional `startAfter(lastDoc)` cursor.
 *
 * Passing the QueryDocumentSnapshot directly to `startAfter(lastDoc)` ensures
 * Firestore deterministically breaks ties by document ID without composite indexes.
 */
export async function fetchCatalogPage(options: {
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
  photoMap?: Map<string, string> | null;
}): Promise<CatalogPageResult> {
  const pageSize = options.pageSize ?? CATALOG_PAGE_SIZE;
  const isInitialPage = !options.lastDoc;

  if (isQuotaExhausted()) {
    return {
      items: [],
      lastDoc: options.lastDoc ?? null,
      hasMore: false,
      fromQuotaExhausted: true,
    };
  }

  try {
    const colRef = collection(db, 'catalog');
    const constraints = options.lastDoc
      ? [orderBy('nome', 'asc'), startAfter(options.lastDoc), limit(pageSize)]
      : [orderBy('nome', 'asc'), limit(pageSize)];

    const snap = await getDocs(query(colRef, ...constraints));
    const docs = snap.docs;

    const rawItems = docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() as Omit<CatalogProduct, 'id'>),
    })) as CatalogProduct[];

    const hydrated = hydrateCatalogPhotos(rawItems, options.photoMap);
    const mergedWithPending = applyPendingMutationsToPage<CatalogProduct>(
      'catalog',
      hydrated,
      isInitialPage
    );

    const newLastDoc = docs.length > 0 ? docs[docs.length - 1] : options.lastDoc ?? null;
    const hasMore = docs.length === pageSize;

    return {
      items: mergedWithPending,
      lastDoc: newLastDoc,
      hasMore,
      rawDocCount: docs.length,
    };
  } catch (err: any) {
    if (
      err?.code === 'resource-exhausted' ||
      (err?.message && err.message.toLowerCase().includes('quota'))
    ) {
      markFirestoreQuotaExhausted();
      return {
        items: [],
        lastDoc: options.lastDoc ?? null,
        hasMore: false,
        fromQuotaExhausted: true,
      };
    }
    throw err;
  }
}

/**
 * Fetches ONLY the remaining unloaded catalog pages starting strictly after `startAfterDoc`
 * so search/filters/migration cover the entire Firestore collection without re-reading
 * documents that are already loaded in memory.
 */
export async function fetchRemainingCatalogPages(options: {
  startAfterDoc: QueryDocumentSnapshot<DocumentData> | null;
  batchSize?: number;
  photoMap?: Map<string, string> | null;
}): Promise<CatalogPageResult> {
  const batchSize = options.batchSize ?? CATALOG_REMAINING_BATCH_SIZE;
  let cursor = options.startAfterDoc;
  let collected: CatalogProduct[] = [];
  let hasMore = true;
  let safetyIterations = 0;
  const maxIterations = 50; // Supports up to 10,000 catalog items safely

  while (hasMore && safetyIterations < maxIterations) {
    safetyIterations++;
    const page = await fetchCatalogPage({
      lastDoc: cursor,
      pageSize: batchSize,
      photoMap: options.photoMap,
    });

    if (page.fromQuotaExhausted) {
      return {
        items: collected,
        lastDoc: page.lastDoc,
        hasMore: false,
        fromQuotaExhausted: true,
      };
    }

    if (page.items.length > 0) {
      const { merged } = mergeCatalogItems(collected, page.items);
      collected = merged;
    }

    const cursorAdvanced = Boolean(page.lastDoc && page.lastDoc.id !== cursor?.id);
    cursor = page.lastDoc;
    hasMore = page.hasMore && cursorAdvanced && (page.rawDocCount ?? page.items.length) > 0;
  }

  return {
    items: collected,
    lastDoc: cursor,
    hasMore: false,
  };
}
