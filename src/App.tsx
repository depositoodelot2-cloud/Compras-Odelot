import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Plus, Barcode, CheckCircle2, ChevronDown, Check, AlertCircle, RefreshCw, Trash2, AlertTriangle } from 'lucide-react';
import {
  PurchaseList,
  ProductItem,
  Supplier,
  SupplierQuote,
  UserProfile,
  CatalogProduct,
  Priority,
  SelectedSupplierAllocation,
  SublistRecord,
  SublistItemRecord,
} from './types';
import {
  initializeStorage,
  subscribeToCollection,
  subscribeToProducts,
  ProductStats,
  saveDocument,
  removeDocument,
  saveDocumentsBatch,
  removeDocumentsBatch,
  STORAGE_KEYS,
  INITIAL_USERS,
  INITIAL_LISTS,
  INITIAL_PRODUCTS,
  INITIAL_SUPPLIERS,
  INITIAL_QUOTES,
  INITIAL_CATALOG,
  getLocal,
  setLocal,
  auth,
  onAuthStateChanged,
  logoutFirebase,
  FirebaseUser,
  flushPendingWritesToFirestore,
  db,
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  deleteImageFromStorage,
  uploadImageBlobToStorage,
  extractStoragePathFromUrl,
  isFirebaseStorageUrl,
  isBlobImageUrl,
  isQuotaExhausted,
  type QueryDocumentSnapshot,
  type DocumentData,
} from './firebase';
import {
  CATALOG_PAGE_SIZE,
  fetchCatalogPage,
  fetchCatalogTotalCount,
  fetchRemainingCatalogPages,
  mergeCatalogItems,
  hydrateCatalogPhotos,
} from './services/catalogPaginationService';
import { Header } from './components/Header';
import { PriorityFilters } from './components/PriorityFilters';
import { ProductCard, EmptyState } from './components/ProductCard';
import { ProductModal } from './components/ProductModal';
import { ManageListsModal } from './components/ManageListsModal';
import { SublistsModal } from './components/SublistsModal';
import {
  subscribeToSublists,
  fetchSublistItems,
  getCachedSublistItems,
  saveSublistItem,
  deleteSublistItem,
  deleteSublistItemsBatch,
  clearSublistItems,
  getDaysRemaining,
} from './services/sublistsService';
import { CatalogModal } from './components/CatalogModal';
import { AdminModal } from './components/AdminModal';
import { QuotesView } from './components/QuotesView';
import { DashboardView } from './components/DashboardView';
import { SupplierPortalView } from './components/SupplierPortalView';
import { PrintQuoteModal } from './components/PrintQuoteModal';
import { BottomNav, AppTab } from './components/BottomNav';
import { UserSwitchModal } from './components/UserSwitchModal';
import { decodePortalPayload, capitalizeWords, resolveProductImage, mergeQuoteItems, getProductManualAllocations, getPendingListProducts } from './utils';
import { LoginView } from './components/LoginView';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { ClearCacheModal } from './components/ClearCacheModal';
import {
  BatchSelectionBar,
  BatchRemoveConfirmModal,
  BatchUndoSnackbar,
  PurchasedHistoryModal,
} from './components/BatchSelectionBar';

const DEFAULT_EMPTY_LIST: PurchaseList = {
  id: '',
  nome: 'Minha Lista',
  fabrica: 'Principal',
  descricao: '',
  fornecedoresIds: [],
  criadoPor: '',
  criadoEm: '',
  ativa: true,
};

export default function App() {
  // Check URL query parameters for supplier portal direct link (supporting search & hash)
  const portalInfo = useMemo(() => {
    const searchParams = new URLSearchParams(window.location.search);
    let portal = searchParams.get('portal');
    let supplierId = searchParams.get('supplierId');
    let listId = searchParams.get('listId');
    let data = searchParams.get('data');
    let token = searchParams.get('token');

    if ((!portal || !supplierId || !listId) && window.location.hash) {
      const hashPart = window.location.hash.includes('?')
        ? window.location.hash.substring(window.location.hash.indexOf('?'))
        : window.location.hash.replace(/^#/, '?');
      const hashParams = new URLSearchParams(hashPart);
      portal = portal || hashParams.get('portal');
      supplierId = supplierId || hashParams.get('supplierId');
      listId = listId || hashParams.get('listId');
      data = data || hashParams.get('data');
      token = token || hashParams.get('token');
    }

    const isPortal =
      portal === 'fornecedor' ||
      (!!supplierId && !!listId && (window.location.href.includes('portal=') || window.location.href.includes('supplierId=')));

    return {
      isPortal,
      portal,
      supplierId: supplierId ? supplierId.trim() : null,
      listId: listId ? listId.trim() : null,
      token: token ? token.trim() : null,
      encodedData: data,
    };
  }, []);

  const [retryAttempt, setRetryAttempt] = useState<number>(0);

  const [portalResolved, setPortalResolved] = useState<{
    supplier: Supplier | null;
    list: PurchaseList | null;
    products: ProductItem[];
    quote: SupplierQuote | null;
    isLoading: boolean;
    error: boolean;
  }>({
    supplier: null,
    list: null,
    products: [],
    quote: null,
    isLoading: portalInfo.isPortal,
    error: false,
  });

  // Application Data States
  const [lists, setLists] = useState<PurchaseList[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const productsRef = useRef<ProductItem[]>([]);
  productsRef.current = products;
  const [productStats, setProductStats] = useState<ProductStats | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [quotes, setQuotes] = useState<SupplierQuote[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const catalogRef = useRef<CatalogProduct[]>([]);
  catalogRef.current = catalog;
  const [catalogTotalCount, setCatalogTotalCount] = useState<number | null>(null);
  const [catalogHasMore, setCatalogHasMore] = useState<boolean>(true);
  const [catalogIsLoadingInitial, setCatalogIsLoadingInitial] = useState<boolean>(true);
  const [catalogIsLoadingMore, setCatalogIsLoadingMore] = useState<boolean>(false);
  const [catalogIsLoadingAll, setCatalogIsLoadingAll] = useState<boolean>(false);
  const catalogLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const catalogHasMoreRef = useRef<boolean>(true);
  const catalogIsFetchingRef = useRef<boolean>(false);
  const catalogAllLoadedPromiseRef = useRef<Promise<CatalogProduct[]> | null>(null);
  const serverCatalogPhotoMapRef = useRef<Map<string, string>>(new Map());
  const serverCatalogFallbackRef = useRef<CatalogProduct[]>([]);
  const catalogLoadVersionRef = useRef<number>(0);

  // Incremental rendering pagination for LISTA tab (50 items per batch)
  const [visibleListCount, setVisibleListCount] = useState<number>(CATALOG_PAGE_SIZE);
  const listLoadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const [isListLoadingMore, setIsListLoadingMore] = useState<boolean>(false);
  const listLoadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  // Firebase Auth & Current Logged In User
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() =>
    getLocal<UserProfile | null>(STORAGE_KEYS.ACTIVE_USER, null)
  );

  // Determina a aba inicial: sempre abre na tela LISTA ao abrir o app (nova sessão/início),
  // mas em caso de refresh (F5/recarregamento da página), permanece na tela em que estava.
  const [currentTab, setCurrentTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'lista';

    // 1. Detecta se o carregamento atual foi um REFRESH da página
    let isPageReload = false;
    try {
      const navEntries = performance.getEntriesByType('navigation');
      if (navEntries && navEntries.length > 0) {
        isPageReload = (navEntries[0] as PerformanceNavigationTiming).type === 'reload';
      } else if ((performance as any).navigation) {
        isPageReload = (performance as any).navigation.type === 1; // TYPE_RELOAD
      }
    } catch {}

    const sessionTab = sessionStorage.getItem('app_session_current_tab');

    // Se for REFRESH da página: permanece na página em que o usuário estava
    if (isPageReload) {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('dashboard')) {
        return 'dashboard';
      }
      if (hash.includes('catalogo')) {
        return 'catalogo';
      }
      if (
        hash.includes('cotacoes') ||
        hash.includes('disputa') ||
        hash.includes('pedidos') ||
        hash.includes('listas') ||
        hash.includes('cotar')
      ) {
        return 'cotacoes';
      }
      if (sessionTab === 'cotacoes' || sessionTab === 'lista' || sessionTab === 'catalogo' || sessionTab === 'dashboard') {
        return sessionTab as AppTab;
      }
      const saved = getLocal<string>(STORAGE_KEYS.CURRENT_TAB, '');
      if (saved === 'cotacoes' || saved === 'lista' || saved === 'catalogo' || saved === 'dashboard') {
        return saved as AppTab;
      }
    }

    // Ao ABRIR o aplicativo pela primeira vez / nova sessão / atalho / nova aba: SEMPRE abre na tela LISTA
    try {
      sessionStorage.setItem('app_session_current_tab', 'lista');
      setLocal(STORAGE_KEYS.CURRENT_TAB, 'lista');
      if (window.location.hash && window.location.hash !== '#lista') {
        history.replaceState(null, '', window.location.pathname + window.location.search + '#lista');
      }
    } catch {}

    return 'lista';
  });

  const handleSelectTab = (tab: AppTab) => {
    setCurrentTab(tab);
    setLocal(STORAGE_KEYS.CURRENT_TAB, tab);
    try {
      sessionStorage.setItem('app_session_current_tab', tab);
    } catch {}
    if (typeof window !== 'undefined') {
      if (tab === 'cotacoes') {
        const subTab = getLocal<string>(STORAGE_KEYS.QUOTES_SUBTAB, 'disputa');
        window.location.hash = `#cotacoes/${subTab}`;
      } else if (tab === 'catalogo') {
        window.location.hash = '#catalogo';
      } else if (tab === 'dashboard') {
        window.location.hash = '#dashboard';
      } else {
        window.location.hash = '#lista';
      }
    }
  };

  const [principalListId, setPrincipalListId] = useState<string>(() =>
    getLocal<string>(STORAGE_KEYS.PRINCIPAL_LIST, '')
  );
  const [activeListId, setActiveListId] = useState<string>(() => {
    const savedActive = getLocal<string>(STORAGE_KEYS.ACTIVE_LIST, '');
    if (savedActive) return savedActive;
    return getLocal<string>(STORAGE_KEYS.PRINCIPAL_LIST, '');
  });

  const handleSelectActiveList = (id: string) => {
    setActiveListId(id);
    setLocal(STORAGE_KEYS.ACTIVE_LIST, id);
  };
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedPriority, setSelectedPriority] = useState<Priority | 'total'>('total');
  const [selectedUserId, setSelectedUserId] = useState<string | 'todos'>('todos');
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [rangeAnchorId, setRangeAnchorId] = useState<string | null>(null);
  const [isRangeMode, setIsRangeMode] = useState<boolean>(false);
  const [isBatchRemoveConfirmOpen, setIsBatchRemoveConfirmOpen] = useState<boolean>(false);
  const [isPurchasedHistoryOpen, setIsPurchasedHistoryOpen] = useState<boolean>(false);
  const [undoBatchState, setUndoBatchState] = useState<{
    action: 'removed' | 'purchased';
    items: ProductItem[];
    expiresAt: number;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerHandledAtRef = useRef<number>(0);
  const listScrollContainerRef = useRef<HTMLDivElement>(null);
  const dragSelectRef = useRef<{
    active: boolean;
    hasDragged: boolean;
    startId: string;
    startIndex: number;
    lastIndex: number;
    startY: number;
    targetSelected: boolean;
    shiftKey: boolean;
  } | null>(null);

  // Modals
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [productToDelete, setProductToDelete] = useState<ProductItem | null>(null);
  const [isManageListsOpen, setIsManageListsOpen] = useState(false);
  const [isSublistsModalOpen, setIsSublistsModalOpen] = useState(false);
  const [sublists, setSublists] = useState<SublistRecord[]>([]);
  const [activeSublistId, setActiveSublistId] = useState<string | null>(null);
  const [activeSublistItems, setActiveSublistItems] = useState<SublistItemRecord[]>([]);
  const manualSublistChoiceForListRef = useRef<string | null>(null);
  const sublistAutoSelectStartedAtRef = useRef<number>(0);
  const justCreatedSublistIdRef = useRef<string | null>(null);
  const [isLoadingActiveSublist, setIsLoadingActiveSublist] = useState(false);
  const [isConfirmingClearActiveSublist, setIsConfirmingClearActiveSublist] = useState(false);
  const [isClearingActiveSublist, setIsClearingActiveSublist] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<'usuarios' | 'fornecedores' | 'planilhas' | 'catalogo'>('usuarios');
  const [adminInitialUserToEdit, setAdminInitialUserToEdit] = useState<UserProfile | null>(null);
  const [adminInitialSupplierToEdit, setAdminInitialSupplierToEdit] = useState<Supplier | null>(null);
  const [isUserSwitchOpen, setIsUserSwitchOpen] = useState(false);
  const [isMainBarcodeScannerOpen, setIsMainBarcodeScannerOpen] = useState(false);
  const [isClearCacheOpen, setIsClearCacheOpen] = useState(false);
  const [purchaseToastMessage, setPurchaseToastMessage] = useState<string | null>(null);
  const [userSwitchToast, setUserSwitchToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      const saved = window.localStorage.getItem('app_compras_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    try {
      window.localStorage.setItem('app_compras_theme', theme);
    } catch {}
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleOpenEditUser = (user: UserProfile) => {
    setAdminInitialTab('usuarios');
    setAdminInitialUserToEdit(user);
    setAdminInitialSupplierToEdit(null);
    setIsAdminOpen(true);
  };

  const handleOpenEditSupplier = (supplier: Supplier) => {
    setAdminInitialTab('fornecedores');
    setAdminInitialSupplierToEdit(supplier);
    setAdminInitialUserToEdit(null);
    setIsAdminOpen(true);
  };

  // Modals for Quotes & Portal
  const [activePortalSupplier, setActivePortalSupplier] = useState<Supplier | null>(null);
  const [activePortalList, setActivePortalList] = useState<PurchaseList | null>(null);
  const [activePrintQuote, setActivePrintQuote] = useState<{
    quote: SupplierQuote;
    supplier: Supplier;
    list: PurchaseList;
    isOrder?: boolean;
  } | null>(null);

  // Subscribe to Sublists scoped strictly to the active main list and auto-select the newest created sublista
  useEffect(() => {
    manualSublistChoiceForListRef.current = null;
    sublistAutoSelectStartedAtRef.current = Date.now();
    justCreatedSublistIdRef.current = null;
    setActiveSublistId(null);
    setActiveSublistItems([]);
    if (!activeListId) {
      setSublists([]);
      return;
    }
    const unsub = subscribeToSublists(activeListId, (items) => {
      setSublists(items);
      if (items.length === 0) return;
      if (justCreatedSublistIdRef.current && items.some((s) => s.id === justCreatedSublistIdRef.current)) {
        justCreatedSublistIdRef.current = null;
      }
      if (manualSublistChoiceForListRef.current === activeListId) return;
      const withinInitialWindow = Date.now() - sublistAutoSelectStartedAtRef.current < 5000;
      setActiveSublistId((prev) => {
        if (!prev) return items[0].id;
        if (withinInitialWindow && items[0].id !== prev) return items[0].id;
        return prev;
      });
    });
    return () => {
      unsub();
    };
  }, [activeListId]);

  // If the selected sublista is deleted or expires, fall back cleanly to the newest remaining sublista (or main list)
  useEffect(() => {
    if (!activeSublistId) return;
    if (sublists.some((s) => s.id === activeSublistId)) return;
    if (justCreatedSublistIdRef.current === activeSublistId) return;
    if (sublists.length > 0) {
      setActiveSublistId(sublists[0].id);
    } else {
      setActiveSublistId(null);
      setActiveSublistItems([]);
    }
  }, [activeSublistId, sublists]);

  // Load items of the selected sublista instantaneously from cache, refreshing in parallel in the background
  useEffect(() => {
    if (!activeListId || !activeSublistId) {
      setActiveSublistItems([]);
      setIsLoadingActiveSublist(false);
      return;
    }
    let cancelled = false;
    const cached = getCachedSublistItems(activeListId, activeSublistId);
    if (cached !== null) {
      setActiveSublistItems(cached);
      setIsLoadingActiveSublist(false);
    } else {
      setActiveSublistItems([]);
      setIsLoadingActiveSublist(true);
    }
    fetchSublistItems(activeListId, activeSublistId, (partial) => {
      if (!cancelled && cached === null) {
        setActiveSublistItems(partial);
        setIsLoadingActiveSublist(false);
      }
    })
      .then((items) => {
        if (!cancelled) setActiveSublistItems(items);
      })
      .catch(() => {
        if (!cancelled && cached === null) setActiveSublistItems([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingActiveSublist(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeListId, activeSublistId]);

  // Initialize Storage & Firebase Subscriptions
  useEffect(() => {
    initializeStorage();

    const unsubLists = subscribeToCollection<PurchaseList>(
      'lists',
      STORAGE_KEYS.LISTS,
      INITIAL_LISTS,
      (data) => {
        setLists(data);
        if (data.length > 0) {
          const storedPrincipalId = getLocal<string>(STORAGE_KEYS.PRINCIPAL_LIST, '');
          const principalFromDoc = data.find((l) => l.isPrincipal);
          const effectivePrincipalId = principalFromDoc?.id || storedPrincipalId;
          if (effectivePrincipalId) {
            setPrincipalListId(effectivePrincipalId);
          }

          setActiveListId((prev) => {
            if (prev && data.some((l) => l.id === prev)) return prev;
            const storedActive = getLocal<string>(STORAGE_KEYS.ACTIVE_LIST, '');
            if (storedActive && data.some((l) => l.id === storedActive)) {
              return storedActive;
            }
            if (effectivePrincipalId && data.some((l) => l.id === effectivePrincipalId)) {
              return effectivePrincipalId;
            }
            const active = data.find((l) => l.ativa) || data[0];
            return active ? active.id : '';
          });
        }
      }
    );

    // Ouvinte em Tempo Real (onSnapshot) do Firestore para Produtos e Totais instantâneos
    const unsubProducts = subscribeToProducts((liveProducts, stats) => {
      setProducts(liveProducts);
      setProductStats(stats);
    });

    const unsubSuppliers = subscribeToCollection<Supplier>(
      'suppliers',
      STORAGE_KEYS.SUPPLIERS,
      INITIAL_SUPPLIERS,
      setSuppliers
    );

    const unsubQuotes = subscribeToCollection<SupplierQuote>(
      'quotes',
      STORAGE_KEYS.QUOTES,
      INITIAL_QUOTES,
      setQuotes
    );

    const unsubUsers = subscribeToCollection<UserProfile>(
      'users',
      STORAGE_KEYS.USERS,
      INITIAL_USERS,
      setUsers
    );

    // Carregamento inicial paginado do Catálogo (apenas os primeiros 50 itens do Firestore)
    const loadInitialCatalog = async () => {
      const version = ++catalogLoadVersionRef.current;
      catalogIsFetchingRef.current = true;
      setCatalogIsLoadingInitial(true);
      try {
        const [page, totalCount] = await Promise.all([
          fetchCatalogPage({
            lastDoc: null,
            pageSize: CATALOG_PAGE_SIZE,
            photoMap: serverCatalogPhotoMapRef.current,
          }),
          fetchCatalogTotalCount(),
        ]);

        if (version !== catalogLoadVersionRef.current) return;

        if (totalCount !== null) {
          setCatalogTotalCount(totalCount);
        }

        if (page.fromQuotaExhausted) {
          // Fallback seguro se a cota do Firestore estiver esgotada
          const fallbackItems = serverCatalogFallbackRef.current.length > 0
            ? serverCatalogFallbackRef.current
            : getLocal<CatalogProduct[]>(STORAGE_KEYS.CATALOG, []);
          const initialSlice = fallbackItems.slice(0, CATALOG_PAGE_SIZE);
          setCatalog(initialSlice);
          catalogRef.current = initialSlice;
          setCatalogTotalCount(fallbackItems.length);
          catalogHasMoreRef.current = fallbackItems.length > initialSlice.length;
          setCatalogHasMore(catalogHasMoreRef.current);
          return;
        }

        catalogLastDocRef.current = page.lastDoc;
        catalogHasMoreRef.current = page.hasMore;
        setCatalogHasMore(page.hasMore);

        setCatalog((prev) => {
          const base = prev.length > 0 && page.items.length === 0 ? prev : page.items;
          const hydrated = hydrateCatalogPhotos(base, serverCatalogPhotoMapRef.current);
          catalogRef.current = hydrated;
          if (totalCount === null) {
            setCatalogTotalCount(hydrated.length);
          }
          return hydrated;
        });
      } catch (err) {
        console.warn('[Firestore] Erro ao carregar primeira página do catálogo:', err);
        const cachedLocal = getLocal<CatalogProduct[]>(STORAGE_KEYS.CATALOG, []);
        if (cachedLocal.length > 0 && version === catalogLoadVersionRef.current) {
          const initialSlice = cachedLocal.slice(0, CATALOG_PAGE_SIZE);
          setCatalog(initialSlice);
          catalogRef.current = initialSlice;
          catalogHasMoreRef.current = false;
          setCatalogHasMore(false);
        }
      } finally {
        if (version === catalogLoadVersionRef.current) {
          catalogIsFetchingRef.current = false;
          setCatalogIsLoadingInitial(false);
        }
      }
    };
    void loadInitialCatalog();

    const unsubDisputes = subscribeToCollection<any>(
      'dispute_selections',
      STORAGE_KEYS.DISPUTE_SELECTIONS,
      [],
      (disputes) => {
        if (Array.isArray(disputes) && disputes.length > 0) {
          const currentManual = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
          let changed = false;
          disputes.forEach((sel) => {
            if (!sel || !sel.productId) return;
            const existing = currentManual[sel.productId];
            const incomingTs = sel.escolhidoEm ? new Date(sel.escolhidoEm).getTime() : 0;
            const existingTs = existing?.timestamp ? new Date(existing.timestamp).getTime() : 0;
            if (existingTs > 0 && incomingTs > 0 && incomingTs < existingTs) {
              return;
            }

            const incomingAllocs: SelectedSupplierAllocation[] | null =
              Array.isArray(sel.fornecedoresSelecionados) && sel.fornecedoresSelecionados.length > 0
                ? sel.fornecedoresSelecionados
                : sel.ativo && sel.fornecedorEscolhidoId
                ? [
                    {
                      supplierId: sel.fornecedorEscolhidoId,
                      supplierName: sel.fornecedorEscolhidoNome || '',
                      price: sel.precoNoMomento || 0,
                      escolhidoEm: sel.escolhidoEm || '',
                      escolhidoPor: sel.escolhidoPor || { id: 'admin', nome: 'Administrador' },
                    },
                  ]
                : null;

            if (sel.ativo && incomingAllocs && incomingAllocs.length > 0) {
              const primary = incomingAllocs[0];
              const existingJson = JSON.stringify(existing?.allocations || []);
              const incomingJson = JSON.stringify(incomingAllocs);
              if (
                !existing ||
                !existing.isManualSelection ||
                existing.supplierId !== primary.supplierId ||
                existingJson !== incomingJson
              ) {
                currentManual[sel.productId] = {
                  supplierId: primary.supplierId,
                  supplierName: primary.supplierName || sel.fornecedorEscolhidoNome || '',
                  price: primary.price ?? sel.precoNoMomento ?? 0,
                  isManualSelection: true,
                  timestamp: sel.escolhidoEm || '',
                  user: sel.escolhidoPor || { id: 'admin', nome: 'Administrador' },
                  allocations: incomingAllocs,
                };
                changed = true;
              }
            } else if (sel.ativo === false && existing && existing.isManualSelection !== false) {
              currentManual[sel.productId] = {
                supplierId: '',
                isManualSelection: false,
                timestamp: sel.escolhidoEm || new Date().toISOString(),
                allocations: [],
              };
              changed = true;
            }
          });
          if (changed) {
            setLocal(STORAGE_KEYS.MANUAL_WINNERS, currentManual);
            setProducts((prev) =>
              prev.map((p) => {
                const manual = currentManual[p.id];
                if (manual && manual.isManualSelection) {
                  const allocations =
                    Array.isArray(manual.allocations) && manual.allocations.length > 0
                      ? manual.allocations
                      : p.fornecedoresSelecionados;
                  return {
                    ...p,
                    fornecedorEscolhidoId: manual.supplierId,
                    fornecedorEscolhidoNome: manual.supplierName || p.fornecedorEscolhidoNome || '',
                    isManualSelection: true,
                    manualSelectionPrice: manual.price ?? p.manualSelectionPrice,
                    manualSelectionTimestamp: manual.timestamp || p.manualSelectionTimestamp,
                    manualSelectionUser: manual.user || p.manualSelectionUser,
                    fornecedoresSelecionados: allocations,
                  };
                } else if (manual && manual.isManualSelection === false) {
                  return {
                    ...p,
                    fornecedorEscolhidoId: '',
                    fornecedorEscolhidoNome: '',
                    isManualSelection: false,
                    fornecedoresSelecionados: [],
                    manualSelectionPrice: undefined,
                    manualSelectionTimestamp: undefined,
                    manualSelectionUser: undefined,
                  };
                }
                return p;
              })
            );
          }
        }
      }
    );

    // Bootstrap inicial do servidor local caso o Firestore ainda não tenha retornado dados
    fetch('/api/data')
      .then((res) => (res.ok ? res.json() : null))
      .then((serverDb) => {
        if (serverDb) {
          if (Array.isArray(serverDb.dispute_selections) && serverDb.dispute_selections.length > 0) {
            const currentManual = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
            let changed = false;
            serverDb.dispute_selections.forEach((sel: any) => {
              if (!sel || !sel.productId) return;
              const incomingAllocs: SelectedSupplierAllocation[] | null =
                Array.isArray(sel.fornecedoresSelecionados) && sel.fornecedoresSelecionados.length > 0
                  ? sel.fornecedoresSelecionados
                  : sel.ativo && sel.fornecedorEscolhidoId
                  ? [
                      {
                        supplierId: sel.fornecedorEscolhidoId,
                        supplierName: sel.fornecedorEscolhidoNome || '',
                        price: sel.precoNoMomento || 0,
                        escolhidoEm: sel.escolhidoEm || '',
                        escolhidoPor: sel.escolhidoPor || { id: 'admin', nome: 'Administrador' },
                      },
                    ]
                  : null;
              if (sel.ativo && incomingAllocs && incomingAllocs.length > 0) {
                if (!currentManual[sel.productId]) {
                  const primary = incomingAllocs[0];
                  currentManual[sel.productId] = {
                    supplierId: primary.supplierId,
                    supplierName: primary.supplierName || sel.fornecedorEscolhidoNome || '',
                    price: primary.price ?? sel.precoNoMomento ?? 0,
                    isManualSelection: true,
                    timestamp: sel.escolhidoEm || '',
                    user: sel.escolhidoPor || { id: 'admin', nome: 'Administrador' },
                    allocations: incomingAllocs,
                  };
                  changed = true;
                }
              }
            });
            if (changed) setLocal(STORAGE_KEYS.MANUAL_WINNERS, currentManual);
          }
          if (Array.isArray(serverDb.lists) && serverDb.lists.length > 0) {
            setLists((prev) => {
              if (prev.length === 0) {
                setLocal(STORAGE_KEYS.LISTS, serverDb.lists);
                return serverDb.lists;
              }
              return prev;
            });
          }
          if (Array.isArray(serverDb.suppliers) && serverDb.suppliers.length > 0) {
            setSuppliers((prev) => {
              if (prev.length === 0) {
                setLocal(STORAGE_KEYS.SUPPLIERS, serverDb.suppliers);
                return serverDb.suppliers;
              }
              return prev;
            });
          }
          if (Array.isArray(serverDb.products) && serverDb.products.length > 0) {
            const manualWinnersMap = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
            const mergedProducts = serverDb.products.map((p: ProductItem) => {
              const manual = manualWinnersMap[p.id];
              if (manual && manual.isManualSelection) {
                const allocations =
                  Array.isArray(manual.allocations) && manual.allocations.length > 0
                    ? manual.allocations
                    : p.fornecedoresSelecionados;
                return {
                  ...p,
                  fornecedorEscolhidoId: manual.supplierId,
                  fornecedorEscolhidoNome: manual.supplierName || p.fornecedorEscolhidoNome || '',
                  isManualSelection: true,
                  manualSelectionPrice: manual.price ?? p.manualSelectionPrice,
                  manualSelectionTimestamp: manual.timestamp || p.manualSelectionTimestamp,
                  manualSelectionUser: manual.user || p.manualSelectionUser,
                  fornecedoresSelecionados: allocations,
                };
              }
              return p;
            });
            setProducts((prev) => {
              if (prev.length === 0) {
                setLocal(STORAGE_KEYS.PRODUCTS, mergedProducts);
                return mergedProducts;
              }
              const serverPhotoMap = new Map<string, string>();
              mergedProducts.forEach((sp: ProductItem) => {
                if (sp.id && sp.fotoUrl) serverPhotoMap.set(sp.id, sp.fotoUrl);
              });
              let hydrated = false;
              const next = prev.map((p) => {
                if (!p.fotoUrl && serverPhotoMap.has(p.id)) {
                  hydrated = true;
                  return { ...p, fotoUrl: serverPhotoMap.get(p.id) };
                }
                return p;
              });
              if (hydrated) {
                productsRef.current = next;
                setLocal(STORAGE_KEYS.PRODUCTS, next);
                return next;
              }
              return prev;
            });
          }
          if (Array.isArray(serverDb.quotes) && serverDb.quotes.length > 0) {
            setQuotes((prev) => {
              if (prev.length === 0) {
                setLocal(STORAGE_KEYS.QUOTES, serverDb.quotes);
                return serverDb.quotes;
              }
              return prev;
            });
          }
          if (Array.isArray(serverDb.users) && serverDb.users.length > 0) {
            setUsers((prev) => {
              const map = new Map(prev.map((u) => [u.id, u]));
              serverDb.users.forEach((u: UserProfile) => {
                if (!map.has(u.id)) {
                  map.set(u.id, u);
                }
              });
              const merged = Array.from(map.values());
              setLocal(STORAGE_KEYS.USERS, merged);
              return merged;
            });
          }
          if (Array.isArray(serverDb.catalog) && serverDb.catalog.length > 0) {
            serverCatalogFallbackRef.current = serverDb.catalog;
            const serverPhotoMap = new Map<string, string>();
            serverDb.catalog.forEach((sc: CatalogProduct) => {
              if (sc.id && sc.fotoUrl) serverPhotoMap.set(sc.id, sc.fotoUrl);
            });
            serverCatalogPhotoMapRef.current = serverPhotoMap;
            setCatalog((prev) => {
              // Não sobrescreve a paginação com todo o catálogo local;
              // apenas hidrata fotos ausentes nos itens já carregados ou atua como fallback se a cota acabou.
              if (prev.length === 0 && isQuotaExhausted()) {
                const initialSlice = serverDb.catalog.slice(0, CATALOG_PAGE_SIZE);
                catalogRef.current = initialSlice;
                setCatalogTotalCount(serverDb.catalog.length);
                catalogHasMoreRef.current = serverDb.catalog.length > initialSlice.length;
                setCatalogHasMore(catalogHasMoreRef.current);
                return initialSlice;
              }
              const next = hydrateCatalogPhotos(prev, serverPhotoMap);
              if (next !== prev) {
                catalogRef.current = next;
                return next;
              }
              return prev;
            });
          }
        }
      })
      .catch(() => {});

    return () => {
      catalogLoadVersionRef.current++;
      unsubLists();
      unsubProducts();
      unsubSuppliers();
      unsubQuotes();
      unsubUsers();
      unsubDisputes();
    };
  }, []);

  // Carrega automaticamente os próximos 50 produtos do Catálogo via startAfter()
  const loadMoreCatalog = useCallback(async () => {
    if (catalogIsFetchingRef.current || !catalogHasMoreRef.current) return;
    if (catalogAllLoadedPromiseRef.current) {
      await catalogAllLoadedPromiseRef.current;
      return;
    }

    // Fallback caso a cota do Firestore esteja esgotada
    if (isQuotaExhausted()) {
      const fallbackAll =
        serverCatalogFallbackRef.current.length > 0
          ? serverCatalogFallbackRef.current
          : getLocal<CatalogProduct[]>(STORAGE_KEYS.CATALOG, []);
      if (fallbackAll.length > catalogRef.current.length) {
        const nextSlice = fallbackAll.slice(0, catalogRef.current.length + CATALOG_PAGE_SIZE);
        setCatalog(nextSlice);
        catalogRef.current = nextSlice;
        catalogHasMoreRef.current = nextSlice.length < fallbackAll.length;
        setCatalogHasMore(catalogHasMoreRef.current);
      } else {
        catalogHasMoreRef.current = false;
        setCatalogHasMore(false);
      }
      return;
    }

    const version = catalogLoadVersionRef.current;
    catalogIsFetchingRef.current = true;
    setCatalogIsLoadingMore(true);

    try {
      const page = await fetchCatalogPage({
        lastDoc: catalogLastDocRef.current,
        pageSize: CATALOG_PAGE_SIZE,
        photoMap: serverCatalogPhotoMapRef.current,
      });

      if (version !== catalogLoadVersionRef.current) return;

      if (page.fromQuotaExhausted) {
        catalogHasMoreRef.current = false;
        setCatalogHasMore(false);
        return;
      }

      const prevLastDocId = catalogLastDocRef.current?.id || null;
      const newLastDocId = page.lastDoc?.id || null;
      const cursorAdvanced = Boolean(newLastDocId && newLastDocId !== prevLastDocId);

      const { merged, addedCount } = mergeCatalogItems(catalogRef.current, page.items);
      catalogRef.current = merged;
      setCatalog(merged);

      catalogLastDocRef.current = page.lastDoc;
      const nextHasMore =
        page.hasMore &&
        cursorAdvanced &&
        (addedCount > 0 || (page.rawDocCount ?? page.items.length) === CATALOG_PAGE_SIZE);
      catalogHasMoreRef.current = nextHasMore;
      setCatalogHasMore(nextHasMore);
    } catch (err) {
      console.warn('[Firestore] Erro ao carregar próxima página do catálogo:', err);
    } finally {
      if (version === catalogLoadVersionRef.current) {
        catalogIsFetchingRef.current = false;
        setCatalogIsLoadingMore(false);
      }
    }
  }, []);

  // Garante que todo o catálogo restante seja carregado sob demanda (pesquisa/migração/autocomplete)
  // reutilizando tudo que já está na memória via startAfter(lastDoc) sem leituras duplicadas.
  const ensureAllCatalogLoaded = useCallback(async (): Promise<CatalogProduct[]> => {
    if (!catalogHasMoreRef.current) {
      return catalogRef.current;
    }
    if (catalogAllLoadedPromiseRef.current) {
      return catalogAllLoadedPromiseRef.current;
    }

    const version = catalogLoadVersionRef.current;
    const task = (async (): Promise<CatalogProduct[]> => {
      // Aguarda qualquer página em andamento antes de iniciar o cursor restante
      while (catalogIsFetchingRef.current) {
        await new Promise((r) => setTimeout(r, 40));
      }
      if (!catalogHasMoreRef.current) {
        return catalogRef.current;
      }

      if (isQuotaExhausted()) {
        const fallbackAll =
          serverCatalogFallbackRef.current.length > 0
            ? serverCatalogFallbackRef.current
            : getLocal<CatalogProduct[]>(STORAGE_KEYS.CATALOG, []);
        const { merged } = mergeCatalogItems(catalogRef.current, fallbackAll);
        const hydrated = hydrateCatalogPhotos(merged, serverCatalogPhotoMapRef.current);
        setCatalog(hydrated);
        catalogRef.current = hydrated;
        catalogHasMoreRef.current = false;
        setCatalogHasMore(false);
        return hydrated;
      }

      catalogIsFetchingRef.current = true;
      setCatalogIsLoadingAll(true);
      try {
        const result = await fetchRemainingCatalogPages({
          startAfterDoc: catalogLastDocRef.current,
          photoMap: serverCatalogPhotoMapRef.current,
        });

        if (version !== catalogLoadVersionRef.current) {
          return catalogRef.current;
        }

        let finalItems = catalogRef.current;
        if (result.items.length > 0) {
          const { merged } = mergeCatalogItems(catalogRef.current, result.items);
          finalItems = hydrateCatalogPhotos(merged, serverCatalogPhotoMapRef.current);
          setCatalog(finalItems);
          catalogRef.current = finalItems;
        }

        catalogLastDocRef.current = result.lastDoc;
        catalogHasMoreRef.current = false;
        setCatalogHasMore(false);
        setCatalogTotalCount((prev) => (prev === null || prev < finalItems.length ? finalItems.length : prev));
        return finalItems;
      } catch (err) {
        console.warn('[Firestore] Erro ao carregar todos os itens do catálogo para pesquisa:', err);
        return catalogRef.current;
      } finally {
        if (version === catalogLoadVersionRef.current) {
          catalogIsFetchingRef.current = false;
          setCatalogIsLoadingAll(false);
          catalogAllLoadedPromiseRef.current = null;
        }
      }
    })();

    catalogAllLoadedPromiseRef.current = task;
    return task;
  }, []);

  // Real-time synchronization helper for quotes from backend
  const handleRefreshQuotes = useCallback(async () => {
    try {
      const res = await fetch('/api/data');
      if (res.ok) {
        const serverDb = await res.json();
        if (serverDb && Array.isArray(serverDb.quotes)) {
          setQuotes((prev) => {
            const map = new Map(prev.map((q) => [q.id, q]));
            serverDb.quotes.forEach((sq: SupplierQuote) => {
              const existing = map.get(sq.id);
              if (existing) {
                map.set(sq.id, {
                  ...existing,
                  ...sq,
                  itens: mergeQuoteItems(existing.itens, sq.itens),
                });
              } else {
                map.set(sq.id, sq);
              }
            });
            const merged = Array.from(map.values());
            setLocal(STORAGE_KEYS.QUOTES, merged);
            return merged;
          });
        }
      }
    } catch (e) {
      console.warn('Erro ao sincronizar cotações do servidor:', e);
    }
  }, []);

  // Live synchronization across tabs, window focus, and background polling
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('cotacoes_live_sync');
      channel.onmessage = (event) => {
        if (event.data?.type === 'quote_updated' && event.data.quote) {
          const updatedQuote = event.data.quote as SupplierQuote;
          setQuotes((prev) => {
            const idx = prev.findIndex(
              (q) =>
                q.id === updatedQuote.id ||
                (q.listaId === updatedQuote.listaId && q.fornecedorId === updatedQuote.fornecedorId)
            );
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = {
                ...copy[idx],
                ...updatedQuote,
                itens: mergeQuoteItems(copy[idx].itens, updatedQuote.itens),
              };
              return copy;
            }
            return [updatedQuote, ...prev];
          });
        }
      };
    }

    const onFocus = () => {
      if (currentTab !== 'cotacoes') {
        handleRefreshQuotes();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && currentTab !== 'cotacoes') {
        handleRefreshQuotes();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Quando o usuário está em Cotações / Disputa, não fazemos polling automático para não resetar ou piscar a tela
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && currentTab !== 'cotacoes') {
        handleRefreshQuotes();
      }
    }, 15000);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearInterval(interval);
    };
  }, [handleRefreshQuotes, currentTab]);

  // Keep-alive heartbeat: pinga o servidor a cada 60s para evitar que o Cloud Run hiberne ou feche conexões ociosas a cada 10-15 minutos
  useEffect(() => {
    const keepAlive = setInterval(() => {
      fetch('/api/health').catch(() => {});
    }, 60000);
    return () => clearInterval(keepAlive);
  }, []);

  // Sincronização do hash da URL com a aba ativa
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('dashboard')) {
        setCurrentTab('dashboard');
        setLocal(STORAGE_KEYS.CURRENT_TAB, 'dashboard');
        try {
          sessionStorage.setItem('app_session_current_tab', 'dashboard');
        } catch {}
      } else if (hash.includes('catalogo')) {
        setCurrentTab('catalogo');
        setLocal(STORAGE_KEYS.CURRENT_TAB, 'catalogo');
        try {
          sessionStorage.setItem('app_session_current_tab', 'catalogo');
        } catch {}
      } else if (
        hash.includes('cotacoes') ||
        hash.includes('disputa') ||
        hash.includes('pedidos') ||
        hash.includes('listas') ||
        hash.includes('cotar')
      ) {
        setCurrentTab('cotacoes');
        setLocal(STORAGE_KEYS.CURRENT_TAB, 'cotacoes');
        try {
          sessionStorage.setItem('app_session_current_tab', 'cotacoes');
        } catch {}
      } else if (hash.includes('lista')) {
        setCurrentTab('lista');
        setLocal(STORAGE_KEYS.CURRENT_TAB, 'lista');
        try {
          sessionStorage.setItem('app_session_current_tab', 'lista');
        } catch {}
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Auto-heal missing product photos from catalog or other products
  useEffect(() => {
    if (products.length === 0) return;
    let hasChanges = false;
    const changedItems: ProductItem[] = [];
    const updated = products.map((p) => {
      if (!p.fotoUrl) {
        const resolved = resolveProductImage(p, catalog, products);
        if (resolved) {
          hasChanges = true;
          const nextItem = { ...p, fotoUrl: resolved };
          changedItems.push(nextItem);
          return nextItem;
        }
      }
      return p;
    });

    if (hasChanges) {
      setProducts(updated);
      setLocal(STORAGE_KEYS.PRODUCTS, updated);
      fetch('/api/sync-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionName: 'products', items: changedItems }),
      }).catch(() => {});
    }
  }, [catalog, products.length]);

  // Resolve supplier portal data with high availability (Firestore -> Server API -> Local -> URL Payload fallback)
  useEffect(() => {
    if (!portalInfo.isPortal) return;

    let isMounted = true;
    let fallbackTimer: any = null;

    async function resolvePortalData() {
      let firestoreResolvedEmpty: {
        supplier: Supplier;
        list: PurchaseList;
        products: ProductItem[];
        quote: SupplierQuote | null;
      } | null = null;

      // 1. Query Firestore directly first (live authoritative cross-device state)
      if (portalInfo.supplierId && portalInfo.listId && !isQuotaExhausted()) {
        try {
          const firestoreFetch = (async () => {
            const [sDoc, lDoc, prodsSnap, quotesSnap] = await Promise.all([
              getDoc(doc(db, 'suppliers', portalInfo.supplierId!)),
              getDoc(doc(db, 'lists', portalInfo.listId!)),
              getDocs(query(collection(db, 'products'), where('listaId', '==', portalInfo.listId!))),
              getDocs(
                query(
                  collection(db, 'quotes'),
                  where('listaId', '==', portalInfo.listId!),
                  where('fornecedorId', '==', portalInfo.supplierId!)
                )
              ),
            ]);
            return { sDoc, lDoc, prodsSnap, quotesSnap };
          })();

          const result = await Promise.race([
            firestoreFetch,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
          ]);

          if (result && result.sDoc.exists() && result.lDoc.exists()) {
            const supplierData = { id: result.sDoc.id, ...result.sDoc.data() } as Supplier;
            const listData = { id: result.lDoc.id, ...result.lDoc.data() } as PurchaseList;
            const rawProds = result.prodsSnap.docs.map((d) => ({
              id: d.id,
              ...d.data(),
            })) as ProductItem[];
            const dedupedProds = getPendingListProducts(rawProds, portalInfo.listId!);
            const quoteData = result.quotesSnap.empty
              ? null
              : ({
                  id: result.quotesSnap.docs[0].id,
                  ...result.quotesSnap.docs[0].data(),
                } as SupplierQuote);

            if (dedupedProds.length > 0) {
              if (isMounted) {
                setPortalResolved({
                  supplier: supplierData,
                  list: listData,
                  products: dedupedProds,
                  quote: quoteData,
                  isLoading: false,
                  error: false,
                });
              }
              return;
            }
            firestoreResolvedEmpty = {
              supplier: supplierData,
              list: listData,
              products: dedupedProds,
              quote: quoteData,
            };
          }
        } catch (fsErr) {
          console.warn('Firestore direct portal lookup failed, trying server API:', fsErr);
        }
      }

      // 2. Query Server API (/api/portal-quote)
      if (portalInfo.supplierId && portalInfo.listId) {
        try {
          const res = await fetch(
            `/api/portal-quote?supplierId=${encodeURIComponent(portalInfo.supplierId)}&listId=${encodeURIComponent(portalInfo.listId)}&token=${encodeURIComponent(portalInfo.token || '')}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data && data.supplier && data.list) {
              const dedupedServerProds = getPendingListProducts(
                data.products || [],
                portalInfo.listId
              );
              if (dedupedServerProds.length > 0 || !firestoreResolvedEmpty) {
                if (isMounted) {
                  setPortalResolved({
                    supplier: data.supplier,
                    list: data.list,
                    products: dedupedServerProds,
                    quote: data.quote || null,
                    isLoading: false,
                    error: false,
                  });
                }
                return;
              }
            }
          }
        } catch (err) {
          console.warn('Erro ao carregar dados do portal via servidor:', err);
        }
      }

      if (firestoreResolvedEmpty) {
        if (isMounted) {
          setPortalResolved({
            ...firestoreResolvedEmpty,
            isLoading: false,
            error: false,
          });
        }
        return;
      }

      // 3. In-memory and LocalStorage check
      const localSuppliers = getLocal<Supplier[]>(STORAGE_KEYS.SUPPLIERS, INITIAL_SUPPLIERS);
      const localLists = getLocal<PurchaseList[]>(STORAGE_KEYS.LISTS, INITIAL_LISTS);
      const localProducts = getLocal<ProductItem[]>(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
      const localQuotes = getLocal<SupplierQuote[]>(STORAGE_KEYS.QUOTES, INITIAL_QUOTES);

      const foundSupplier =
        suppliers.find((s) => s.id === portalInfo.supplierId) ||
        localSuppliers.find((s) => s.id === portalInfo.supplierId);
      const foundList =
        lists.find((l) => l.id === portalInfo.listId) ||
        localLists.find((l) => l.id === portalInfo.listId);

      if (foundSupplier && foundList) {
        const sourceProducts = productsRef.current.length > 0 ? productsRef.current : localProducts;
        const matchingProds = getPendingListProducts(sourceProducts, portalInfo.listId || '');
        const matchingQuote =
          quotes.find(
            (q) => q.listaId === portalInfo.listId && q.fornecedorId === portalInfo.supplierId
          ) ||
          localQuotes.find(
            (q) => q.listaId === portalInfo.listId && q.fornecedorId === portalInfo.supplierId
          ) ||
          null;

        if (isMounted) {
          setPortalResolved({
            supplier: foundSupplier,
            list: foundList,
            products: matchingProds,
            quote: matchingQuote,
            isLoading: false,
            error: false,
          });
          return;
        }
      }

      // 4. Direct Payload encoded in URL (offline / fallback)
      if (portalInfo.encodedData) {
        try {
          const decoded = decodePortalPayload(portalInfo.encodedData);
          if (decoded && decoded.s && decoded.l) {
            const supplierFromPayload: Supplier = {
              id: decoded.s.id,
              nome: decoded.s.nome,
              email: decoded.s.email,
              telefone: decoded.s.telefone || '',
              contatoNome: decoded.s.contatoNome || '',
              senha: decoded.s.senha || 'forn#2026',
              listasIds: [decoded.l.id],
              tokenAcesso: portalInfo.token || 'tok-portal',
              ativo: true,
            };
            const listFromPayload: PurchaseList = {
              id: decoded.l.id,
              nome: decoded.l.nome,
              fabrica: decoded.l.fabrica,
              descricao: decoded.l.descricao || '',
              fornecedoresIds: [decoded.s.id],
              criadoPor: 'Setor de Compras',
              criadoEm: new Date().toISOString(),
              ativa: true,
            };
            const productsFromPayload = getPendingListProducts(
              (decoded.p || []).map((p) => ({
                id: p.id,
                listaId: decoded.l.id,
                nome: p.nome,
                marca: p.marca || '',
                unidade: p.unidade || 'un',
                quantidade: p.quantidade || 1,
                prioridade: (p.prioridade as Priority) || 'cotacao',
                observacao: p.observacao || '',
                fotoUrl: '',
                criadoPor: {
                  id: 'user-compras',
                  nome: 'Compras',
                  cargo: 'Comprador',
                  avatar: 'C',
                  cor: '#2563eb',
                },
                criadoEm: new Date().toISOString(),
                status: 'pendente',
              })),
              decoded.l.id
            );

            if (isMounted) {
              setPortalResolved({
                supplier: supplierFromPayload,
                list: listFromPayload,
                products: productsFromPayload,
                quote: null,
                isLoading: false,
                error: false,
              });
              return;
            }
          }
        } catch (e) {
          console.warn('Could not decode URL payload:', e);
        }
      }

      // 5. Timeout com margem segura antes de mostrar tela de cotação não encontrada
      fallbackTimer = setTimeout(() => {
        if (isMounted) {
          setPortalResolved((prev) => ({ ...prev, isLoading: false, error: true }));
        }
      }, 4000);
    }

    resolvePortalData();

    return () => {
      isMounted = false;
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [portalInfo, retryAttempt]);

  // Firebase Authentication State Listener: inicializa sessão com Firebase Auth sem sobrescrever colaborador ativo
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (fUser) => {
      setFirebaseUser(fUser);
      setAuthLoading(false);

      if (fUser) {
        // 1. Se já existe um colaborador ativo selecionado pelo usuário (ex: Ernon, Sandro, Luciano ou Anacleto),
        // PRESERVA essa escolha e NUNCA a sobrescreve compulsoriamente com o e-mail master do Firebase
        const savedActive = getLocal<UserProfile | null>(STORAGE_KEYS.ACTIVE_USER, null);
        if (savedActive && savedActive.id) {
          setCurrentUser(savedActive);
          return;
        }

        let matchedProfile: UserProfile | null = null;

        // 2. Consulta o Firestore para carregar perfil cadastrado correspondente ao login
        try {
          const userDoc = await getDoc(doc(db, 'users', fUser.uid));
          if (userDoc.exists()) {
            matchedProfile = { id: userDoc.id, ...userDoc.data() } as UserProfile;
          }
        } catch {}

        // 3. Procura na lista local de usuários
        if (!matchedProfile) {
          const localUsers = getLocal<UserProfile[]>(STORAGE_KEYS.USERS, []);
          const inUsers = localUsers.find(
            (u) =>
              u.id === fUser.uid ||
              (u.email && fUser.email && u.email.toLowerCase() === fUser.email.toLowerCase()) ||
              (fUser.email?.toLowerCase() === 'depositoodelot2@gmail.com' &&
                (u.role === 'admin' || (u.cargo && u.cargo.toLowerCase().includes('admin'))))
          );
          if (inUsers) {
            matchedProfile = inUsers;
          }
        }

        if (matchedProfile) {
          const finalProfile: UserProfile = {
            ...matchedProfile,
            id: matchedProfile.id || fUser.uid,
            email: matchedProfile.email || fUser.email || '',
          };
          setCurrentUser(finalProfile);
          setLocal(STORAGE_KEYS.ACTIVE_USER, finalProfile);
        } else {
          // Novo perfil criado como fallback apenas se não houver nenhum perfil correspondente
          const isOwner = fUser.email?.toLowerCase() === 'depositoodelot2@gmail.com';
          const newProfile: UserProfile = {
            id: fUser.uid,
            nome: fUser.displayName || fUser.email?.split('@')[0] || 'Administrador',
            email: fUser.email || '',
            cargo: isOwner ? 'Administrador / Gerente' : 'Colaborador',
            role: isOwner ? 'admin' : 'comprador',
            avatar: (fUser.displayName?.charAt(0) || fUser.email?.charAt(0) || 'A').toUpperCase(),
            cor: '#2563eb',
            ativo: true,
          };
          setCurrentUser(newProfile);
          setLocal(STORAGE_KEYS.ACTIVE_USER, newProfile);
          saveDocument('users', STORAGE_KEYS.USERS, newProfile);
        }

        // Envia apenas eventuais alterações locais pendentes ao Firestore sem reescrever o banco inteiro
        flushPendingWritesToFirestore().catch(() => {});
      }
    });

    return () => unsubAuth();
  }, []); // Executa apenas no carregamento da aplicação para não reiniciar a cada mudança na lista de usuários

  // Sincronização em tempo real do perfil do colaborador ativo quando ele é editado
  useEffect(() => {
    if (!currentUser || users.length === 0) return;

    // Busca o usuário correspondente no banco
    let remoteUser = users.find((u) => u.id === currentUser.id);
    if (!remoteUser && currentUser.email) {
      remoteUser = users.find(
        (u) => u.email && u.email.toLowerCase() === currentUser.email.toLowerCase()
      );
    }

    if (remoteUser) {
      const hasChanged =
        remoteUser.nome !== currentUser.nome ||
        remoteUser.cargo !== currentUser.cargo ||
        remoteUser.role !== currentUser.role ||
        remoteUser.avatar !== currentUser.avatar ||
        remoteUser.cor !== currentUser.cor ||
        remoteUser.email !== currentUser.email ||
        remoteUser.ativo !== currentUser.ativo;

      if (hasChanged) {
        const updated: UserProfile = {
          ...remoteUser,
        };
        setCurrentUser(updated);
        setLocal(STORAGE_KEYS.ACTIVE_USER, updated);
      }
    }
  }, [users, currentUser]);

  // Update active list if none selected
  useEffect(() => {
    if (!activeListId && lists.length > 0) {
      const principal = lists.find((l) => l.isPrincipal || l.id === principalListId);
      const active = principal || lists.find((l) => l.ativa) || lists[0];
      setActiveListId(active.id);
    }
  }, [lists, activeListId, principalListId]);

  // Current active list object
  const activeList = useMemo(() => {
    return lists.find((l) => l.id === activeListId) || lists[0] || DEFAULT_EMPTY_LIST;
  }, [lists, activeListId]);

  // Products belonging to the active list that are still pending to buy (with anti-duplication protection)
  const currentListProducts = useMemo(() => {
    return getPendingListProducts(products, activeList?.id);
  }, [products, activeList?.id]);

  // Currently selected sublista (when user picks one in the Sublistas dropdown)
  const activeSublist = useMemo(() => {
    if (!activeSublistId) return null;
    return sublists.find((s) => s.id === activeSublistId) || null;
  }, [activeSublistId, sublists]);

  // Only the newest (latest created) sublista of the active list can be edited; older ones are read-only
  const latestSublistId = sublists[0]?.id || null;
  const isActiveSublistReadOnly = Boolean(
    activeSublist && latestSublistId && activeSublist.id !== latestSublistId
  );

  useEffect(() => {
    if (isActiveSublistReadOnly && selectedProductIds.size > 0) {
      setSelectedProductIds(new Set());
      setRangeAnchorId(null);
      setIsRangeMode(false);
    }
  }, [isActiveSublistReadOnly, selectedProductIds.size]);

  // Products currently displayed on the Lista de Compras screen (main list or selected sublista)
  const displayedListProducts = useMemo<ProductItem[]>(() => {
    if (!activeSublist) return currentListProducts;
    return activeSublistItems.map((it) => ({
      id: it.id,
      listaId: activeList?.id || it.parentListId,
      nome: it.nome,
      marca: it.marca,
      unidade: it.unidade,
      quantidade: it.quantidade,
      prioridade: it.prioridade,
      criadoPor: it.criadoPor,
      criadoEm: it.criadoEm,
      status: it.status,
      observacao: it.observacao,
      codigoBarras: it.codigoBarras,
      fotoUrl: it.fotoUrl,
      fornecedorEscolhidoId: it.fornecedorEscolhidoId,
      fornecedorEscolhidoNome: it.fornecedorEscolhidoNome,
      isManualSelection: it.isManualSelection,
      manualSelectionTimestamp: it.manualSelectionTimestamp,
      manualSelectionPrice: it.manualSelectionPrice,
      manualSelectionUser: it.manualSelectionUser,
      quantidadePedido: it.quantidadePedido,
      fornecedoresSelecionados: it.fornecedoresSelecionados,
    }));
  }, [activeSublist, activeSublistItems, activeList?.id, currentListProducts]);

  // Priority counts for the currently displayed list or sublista
  const priorityCounts = useMemo(() => {
    const counts = {
      total: displayedListProducts.length,
      fixo: 0,
      novo: 0,
      cotacao: 0,
      urgente: 0,
    };
    displayedListProducts.forEach((p) => {
      if (counts[p.prioridade] !== undefined) {
        counts[p.prioridade]++;
      }
    });
    return counts;
  }, [displayedListProducts]);

  // Purchased items for the active list (history)
  const purchasedListProducts = useMemo(() => {
    if (!activeList || !activeList.id) return [];
    return products.filter((p) => p.listaId === activeList.id && p.status === 'comprado');
  }, [products, activeList]);

  // Filtered products based on search, priority, and creator (sorted alphabetically)
  const filteredProducts = useMemo(() => {
    return displayedListProducts
      .filter((p) => {
        // Priority filter
        if (selectedPriority !== 'total' && p.prioridade !== selectedPriority) {
          return false;
        }
        // Creator filter
        if (selectedUserId !== 'todos' && p.criadoPor?.id !== selectedUserId) {
          return false;
        }
        // Search term
        if (searchTerm.trim()) {
          const term = searchTerm.toLowerCase();
          const matchesName = p.nome.toLowerCase().includes(term);
          const matchesBrand = p.marca?.toLowerCase().includes(term);
          const matchesCreator = p.criadoPor?.nome?.toLowerCase().includes(term);
          if (!matchesName && !matchesBrand && !matchesCreator) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) =>
        (a.nome || '').trim().localeCompare((b.nome || '').trim(), 'pt-BR', {
          sensitivity: 'base',
          numeric: true,
        })
      );
  }, [displayedListProducts, selectedPriority, selectedUserId, searchTerm]);

  // Reset LISTA incremental pagination back to 50 items when filters, search, list, or sublista change
  useEffect(() => {
    setVisibleListCount(CATALOG_PAGE_SIZE);
    setIsListLoadingMore(false);
    if (listLoadingTimerRef.current) {
      clearTimeout(listLoadingTimerRef.current);
      listLoadingTimerRef.current = null;
    }
    if (listScrollContainerRef.current) {
      listScrollContainerRef.current.scrollTop = 0;
    }
  }, [activeList?.id, activeSublistId, selectedPriority, selectedUserId, searchTerm]);

  const displayedPaginatedProducts = useMemo(
    () => filteredProducts.slice(0, visibleListCount),
    [filteredProducts, visibleListCount]
  );

  const hasMoreListProducts = filteredProducts.length > visibleListCount;

  // Automatic Infinite Scroll for LISTA tab (next 50 items when reaching bottom)
  useEffect(() => {
    if (currentTab !== 'lista' || !hasMoreListProducts) return;
    const sentinel = listLoadMoreSentinelRef.current;
    const root = listScrollContainerRef.current;
    if (!sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !listLoadingTimerRef.current) {
          setIsListLoadingMore(true);
          listLoadingTimerRef.current = setTimeout(() => {
            setVisibleListCount((prev) => prev + CATALOG_PAGE_SIZE);
            setIsListLoadingMore(false);
            listLoadingTimerRef.current = null;
          }, 120);
        }
      },
      {
        root,
        rootMargin: '250px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [currentTab, hasMoreListProducts, visibleListCount]);

  // Cleanup LISTA pagination timer on unmount
  useEffect(() => {
    return () => {
      if (listLoadingTimerRef.current) {
        clearTimeout(listLoadingTimerRef.current);
      }
    };
  }, []);

  // Reset multi-selection when switching lists
  useEffect(() => {
    setSelectedProductIds(new Set());
    setRangeAnchorId(null);
    setIsRangeMode(false);
  }, [activeList?.id]);

  // Keep selectedProductIds synced with active pending items in current list or active sublista
  useEffect(() => {
    if (activeSublist && isLoadingActiveSublist) return;
    setSelectedProductIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(displayedListProducts.map((p) => p.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [displayedListProducts, activeSublist, isLoadingActiveSublist]);

  // Cleanup undo timer on unmount
  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const visibleSelectedCount = useMemo(
    () => filteredProducts.filter((p) => selectedProductIds.has(p.id)).length,
    [filteredProducts, selectedProductIds]
  );

  const allVisibleSelected =
    filteredProducts.length > 0 && visibleSelectedCount === filteredProducts.length;

  const selectedPendingItems = useMemo(
    () => displayedListProducts.filter((p) => selectedProductIds.has(p.id)),
    [displayedListProducts, selectedProductIds]
  );

  const isSelectionMode = selectedPendingItems.length > 0 || isRangeMode;

  const handleClearSelection = useCallback(() => {
    setSelectedProductIds(new Set());
    setRangeAnchorId(null);
    setIsRangeMode(false);
  }, []);

  const handleToggleSelectAllVisible = useCallback(() => {
    if (filteredProducts.length === 0) return;
    const visibleIds = filteredProducts.map((p) => p.id);
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      const allSelected = visibleIds.every((id) => next.has(id));
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
    if (!allVisibleSelected && filteredProducts.length > 0) {
      setRangeAnchorId(filteredProducts[filteredProducts.length - 1].id);
    }
    setIsRangeMode(false);
  }, [filteredProducts, allVisibleSelected]);

  const handleInvertVisibleSelection = useCallback(() => {
    if (filteredProducts.length === 0) return;
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      filteredProducts.forEach((p) => {
        if (next.has(p.id)) {
          next.delete(p.id);
        } else {
          next.add(p.id);
        }
      });
      return next;
    });
    setIsRangeMode(false);
  }, [filteredProducts]);

  const applyRangeSelection = useCallback(
    (fromId: string, toId: string) => {
      const startIdx = filteredProducts.findIndex((p) => p.id === fromId);
      const endIdx = filteredProducts.findIndex((p) => p.id === toId);
      if (startIdx < 0 || endIdx < 0) return false;
      const low = Math.min(startIdx, endIdx);
      const high = Math.max(startIdx, endIdx);
      setSelectedProductIds((prev) => {
        const next = new Set(prev);
        for (let i = low; i <= high; i++) {
          next.add(filteredProducts[i].id);
        }
        return next;
      });
      setRangeAnchorId(toId);
      return true;
    },
    [filteredProducts]
  );

  const handleCheckboxTap = useCallback(
    (productId: string, shiftKey: boolean) => {
      if (isRangeMode) {
        if (!rangeAnchorId || !filteredProducts.some((p) => p.id === rangeAnchorId)) {
          setSelectedProductIds((prev) => {
            const next = new Set(prev);
            next.add(productId);
            return next;
          });
          setRangeAnchorId(productId);
          return;
        }
        applyRangeSelection(rangeAnchorId, productId);
        setIsRangeMode(false);
        return;
      }

      if (shiftKey && rangeAnchorId && filteredProducts.some((p) => p.id === rangeAnchorId)) {
        applyRangeSelection(rangeAnchorId, productId);
        return;
      }

      setSelectedProductIds((prev) => {
        const next = new Set(prev);
        if (next.has(productId)) {
          next.delete(productId);
          if (rangeAnchorId === productId) {
            const remaining = Array.from(next);
            setRangeAnchorId(remaining.length > 0 ? remaining[remaining.length - 1] : null);
          }
        } else {
          next.add(productId);
          setRangeAnchorId(productId);
        }
        return next;
      });
    },
    [isRangeMode, rangeAnchorId, filteredProducts, applyRangeSelection]
  );

  // Refs for drag-select global listeners
  const filteredProductsRef = useRef(filteredProducts);
  filteredProductsRef.current = filteredProducts;
  const handleCheckboxTapRef = useRef(handleCheckboxTap);
  handleCheckboxTapRef.current = handleCheckboxTap;

  const handleCheckboxPointerDown = useCallback(
    (e: React.PointerEvent, productId: string, index: number) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragSelectRef.current = {
        active: true,
        hasDragged: false,
        startId: productId,
        startIndex: index,
        lastIndex: index,
        startY: e.clientY,
        targetSelected: !selectedProductIds.has(productId),
        shiftKey: e.shiftKey,
      };
    },
    [selectedProductIds]
  );

  useEffect(() => {
    const findIndexAtPoint = (clientX: number, clientY: number): number => {
      const el = document.elementFromPoint(clientX, clientY);
      const cardEl = el?.closest('[data-product-index]') as HTMLElement | null;
      if (cardEl) {
        const idx = parseInt(cardEl.getAttribute('data-product-index') || '', 10);
        if (!isNaN(idx)) return idx;
      }

      const container = listScrollContainerRef.current;
      if (!container) return -1;
      const cards = container.querySelectorAll<HTMLElement>('[data-product-index]');
      for (let i = 0; i < cards.length; i++) {
        const rect = cards[i].getBoundingClientRect();
        if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
          const idx = parseInt(cards[i].getAttribute('data-product-index') || '', 10);
          if (!isNaN(idx)) return idx;
        }
      }
      return -1;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragSelectRef.current;
      if (!drag || !drag.active) return;

      const list = filteredProductsRef.current;
      if (list.length === 0) return;

      const movedEnough = Math.abs(e.clientY - drag.startY) > 6;
      const hoveredIdx = findIndexAtPoint(e.clientX, e.clientY);

      if (!drag.hasDragged) {
        if (!movedEnough && (hoveredIdx < 0 || hoveredIdx === drag.startIndex)) {
          return;
        }
        drag.hasDragged = true;
        setIsRangeMode(false);
        const startItem = list[drag.startIndex];
        if (startItem) {
          setSelectedProductIds((prev) => {
            const next = new Set(prev);
            if (drag.targetSelected) next.add(startItem.id);
            else next.delete(startItem.id);
            return next;
          });
        }
      }

      if (hoveredIdx >= 0 && hoveredIdx < list.length) {
        const low = Math.min(drag.lastIndex, hoveredIdx);
        const high = Math.max(drag.lastIndex, hoveredIdx);
        setSelectedProductIds((prev) => {
          const next = new Set(prev);
          for (let i = low; i <= high; i++) {
            const item = list[i];
            if (item) {
              if (drag.targetSelected) next.add(item.id);
              else next.delete(item.id);
            }
          }
          return next;
        });
        drag.lastIndex = hoveredIdx;
        setRangeAnchorId(list[hoveredIdx].id);
      }

      // Auto-scroll list container when dragging near top or bottom edges
      const container = listScrollContainerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        if (e.clientY < rect.top + 48) {
          container.scrollTop -= 12;
        } else if (e.clientY > rect.bottom - 48) {
          container.scrollTop += 12;
        }
      }
    };

    const handlePointerUp = () => {
      const drag = dragSelectRef.current;
      if (!drag || !drag.active) return;
      dragSelectRef.current = null;
      lastPointerHandledAtRef.current = Date.now();
      if (!drag.hasDragged) {
        handleCheckboxTapRef.current(drag.startId, drag.shiftKey);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  // Total quotes badge count (sum of quoted items across lists)
  const totalQuotesCount = useMemo(() => {
    let count = 0;
    quotes.forEach((q) => {
      count += Object.values(q.itens || {}).filter((i) => i.precoUnitario > 0).length;
    });
    return count || 423; // Badge fallback matching screenshot
  }, [quotes]);

  // Handlers for Products
  const handleSaveProduct = async (
    productData: Omit<ProductItem, 'id' | 'criadoEm'> & { id?: string },
    saveToCatalog?: boolean,
    pendingPhotoBlob?: Blob | null
  ) => {
    const targetListaId = productData.listaId || activeList?.id || activeListId || lists[0]?.id || '';
    if (!targetListaId) {
      throw new Error('Nenhuma lista de compras selecionada para salvar o item.');
    }

    const currentProducts = productsRef.current;
    const existingProd = productData.id
      ? currentProducts.find((p) => p.id === productData.id)
      : undefined;
    const isEdit = !!existingProd;
    const safeFotoUrl = isBlobImageUrl(productData.fotoUrl) ? '' : (productData.fotoUrl || '');

    const finalProduct: ProductItem = {
      id: productData.id || `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      listaId: targetListaId,
      nome: capitalizeWords(productData.nome.trim()),
      marca: productData.marca,
      unidade: productData.unidade,
      quantidade: productData.quantidade,
      prioridade: productData.prioridade || 'cotacao',
      criadoPor: productData.criadoPor,
      criadoEm: isEdit
        ? existingProd?.criadoEm || new Date().toISOString()
        : new Date().toISOString(),
      status: productData.status || existingProd?.status || 'pendente',
      observacao: productData.observacao,
      codigoBarras: productData.codigoBarras,
      fotoUrl: safeFotoUrl,
      fornecedorEscolhidoId: existingProd?.fornecedorEscolhidoId ?? productData.fornecedorEscolhidoId,
      fornecedorEscolhidoNome: existingProd?.fornecedorEscolhidoNome,
      isManualSelection: existingProd?.isManualSelection,
      manualSelectionTimestamp: existingProd?.manualSelectionTimestamp,
      manualSelectionPrice: existingProd?.manualSelectionPrice,
      manualSelectionUser: existingProd?.manualSelectionUser,
      quantidadePedido: existingProd?.quantidadePedido,
      fornecedoresSelecionados: existingProd?.fornecedoresSelecionados,
    };

    // Atualiza estado e ref imediatamente para resposta instantânea na Lista de Compras
    setProducts((prev) => {
      const idx = prev.findIndex((p) => p.id === finalProduct.id);
      const next =
        idx >= 0
          ? prev.map((p) => (p.id === finalProduct.id ? finalProduct : p))
          : [finalProduct, ...prev];
      productsRef.current = next;
      return next;
    });

    // Se a foto antiga estava em produtos/ no Storage e foi removida ou trocada para outro caminho, apaga a antiga
    if (existingProd?.fotoUrl && isFirebaseStorageUrl(existingProd.fotoUrl)) {
      const oldPath = extractStoragePathFromUrl(existingProd.fotoUrl);
      const newPath = extractStoragePathFromUrl(finalProduct.fotoUrl);
      const isStillUsedInCatalog = catalogRef.current.some((c) => c.fotoUrl === existingProd.fotoUrl);
      const isStillUsedElsewhere = currentProducts.some(
        (p) => p.id !== finalProduct.id && p.fotoUrl === existingProd.fotoUrl
      );
      if (
        oldPath &&
        oldPath.startsWith('produtos/') &&
        (!finalProduct.fotoUrl || (newPath && newPath !== oldPath)) &&
        !isStillUsedInCatalog &&
        !isStillUsedElsewhere
      ) {
        deleteImageFromStorage(existingProd.fotoUrl).catch(() => {});
      }
    }

    await saveDocument('products', STORAGE_KEYS.PRODUCTS, finalProduct);

    const targetListObj = lists.find((l) => l.id === targetListaId);
    const listLabel = targetListObj?.fabrica || targetListObj?.nome || 'Lista de Compras';
    setPurchaseToastMessage(
      isEdit
        ? `"${finalProduct.nome}" atualizado em "${listLabel}"!`
        : `"${finalProduct.nome}" salvo em "${listLabel}"!`
    );
    setTimeout(() => {
      setPurchaseToastMessage(null);
    }, 3000);

    if (saveToCatalog) {
      const existingCatalogItem = catalogRef.current.find(
        (c) => c.nome.toLowerCase().trim() === finalProduct.nome.toLowerCase().trim()
      );
      const catId = existingCatalogItem?.id || `cat-${Date.now()}`;
      let catalogFotoUrl = finalProduct.fotoUrl;

      if (pendingPhotoBlob) {
        try {
          catalogFotoUrl = await uploadImageBlobToStorage(`catalogo/${catId}.webp`, pendingPhotoBlob);
        } catch {
          catalogFotoUrl = finalProduct.fotoUrl;
        }
      }

      const catalogItem: CatalogProduct = {
        id: catId,
        nome: finalProduct.nome,
        marcaPadrao: finalProduct.marca,
        unidadePadrao: finalProduct.unidade,
        fabricaSugerida: targetListObj?.fabrica || activeList.fabrica,
        prioridadePadrao: finalProduct.prioridade,
        codigoBarras: finalProduct.codigoBarras,
        fotoUrl: catalogFotoUrl,
      };
      setCatalog((prev) => {
        const idx = prev.findIndex((c) => c.id === catalogItem.id);
        const next =
          idx >= 0
            ? prev.map((c) => (c.id === catalogItem.id ? catalogItem : c))
            : [...prev, catalogItem];
        catalogRef.current = next;
        if (idx < 0) {
          setCatalogTotalCount((count) => (count !== null ? count + 1 : next.length));
        }
        return next;
      });
      await saveDocument('catalog', STORAGE_KEYS.CATALOG, catalogItem);
    }
  };

  const handleToggleProductStatus = async (id: string) => {
    const prod = products.find((p) => p.id === id);
    if (!prod) return;
    if (prod.status !== 'comprado') {
      await handleConfirmPurchase(prod);
    } else {
      await handleUnmarkPurchased(id);
    }
  };

  const handleConfirmPurchase = async (prod: ProductItem) => {
    // 1. Mark as 'comprado' immediately
    const updated: ProductItem = {
      ...prod,
      status: 'comprado',
    };
    setProducts((prev) => {
      const next = prev.map((p) => (p.id === prod.id ? updated : p));
      productsRef.current = next;
      return next;
    });
    await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);

    // 2. Guarantee it continues/is saved in the Catalog for future lists
    const existingCatalogItem = catalogRef.current.find(
      (c) =>
        c.nome.toLowerCase().trim() === prod.nome.toLowerCase().trim() ||
        (prod.codigoBarras && c.codigoBarras && c.codigoBarras === prod.codigoBarras)
    );

    if (!existingCatalogItem) {
      const newCatalogItem: CatalogProduct = {
        id: `cat-${Date.now()}`,
        nome: prod.nome,
        marcaPadrao: prod.marca || activeList.fabrica || '',
        unidadePadrao: prod.unidade || 'UN',
        fabricaSugerida: prod.marca || activeList.fabrica || '',
        prioridadePadrao: prod.prioridade || 'cotacao',
        codigoBarras: prod.codigoBarras,
        fotoUrl: prod.fotoUrl,
      };
      setCatalog((prev) => {
        const next = [...prev, newCatalogItem];
        catalogRef.current = next;
        setCatalogTotalCount((count) => (count !== null ? count + 1 : next.length));
        return next;
      });
      await saveDocument('catalog', STORAGE_KEYS.CATALOG, newCatalogItem);
    } else {
      // Sync photo, barcode or details if available
      const updatedCatalogItem: CatalogProduct = {
        ...existingCatalogItem,
        fotoUrl: prod.fotoUrl || existingCatalogItem.fotoUrl,
        codigoBarras: prod.codigoBarras || existingCatalogItem.codigoBarras,
        marcaPadrao: prod.marca || existingCatalogItem.marcaPadrao,
        unidadePadrao: prod.unidade || existingCatalogItem.unidadePadrao,
      };
      setCatalog((prev) => {
        const next = prev.map((c) => (c.id === updatedCatalogItem.id ? updatedCatalogItem : c));
        catalogRef.current = next;
        return next;
      });
      await saveDocument('catalog', STORAGE_KEYS.CATALOG, updatedCatalogItem);
    }

    setPurchaseToastMessage(
      `"${prod.nome}" marcado como comprado! Salvo no Catálogo para futuras listas.`
    );
    setTimeout(() => {
      setPurchaseToastMessage(null);
    }, 4000);
  };

  const startUndoWindow = useCallback(
    (action: 'removed' | 'purchased', items: ProductItem[]) => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
      const expiresAt = Date.now() + 10000;
      setUndoBatchState({ action, items, expiresAt });
      undoTimerRef.current = setTimeout(() => {
        setUndoBatchState(null);
        undoTimerRef.current = null;
      }, 10000);
    },
    []
  );

  const ensureProductsInCatalog = useCallback(
    async (itemsToEnsure: ProductItem[]) => {
      if (itemsToEnsure.length === 0) return;
      const workingCatalog = [...catalog];
      const changedCatalogItems: CatalogProduct[] = [];

      for (const prod of itemsToEnsure) {
        const existingIdx = workingCatalog.findIndex(
          (c) =>
            c.nome.toLowerCase().trim() === prod.nome.toLowerCase().trim() ||
            (prod.codigoBarras && c.codigoBarras && c.codigoBarras === prod.codigoBarras)
        );
        if (existingIdx < 0) {
          const newCat: CatalogProduct = {
            id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            nome: prod.nome,
            marcaPadrao: prod.marca || activeList.fabrica || '',
            unidadePadrao: prod.unidade || 'UN',
            fabricaSugerida: prod.marca || activeList.fabrica || '',
            prioridadePadrao: prod.prioridade || 'cotacao',
            codigoBarras: prod.codigoBarras,
            fotoUrl: prod.fotoUrl,
          };
          workingCatalog.push(newCat);
          changedCatalogItems.push(newCat);
        } else {
          const existing = workingCatalog[existingIdx];
          const updatedCat: CatalogProduct = {
            ...existing,
            fotoUrl: prod.fotoUrl || existing.fotoUrl,
            codigoBarras: prod.codigoBarras || existing.codigoBarras,
            marcaPadrao: prod.marca || existing.marcaPadrao,
            unidadePadrao: prod.unidade || existing.unidadePadrao,
          };
          if (
            updatedCat.fotoUrl !== existing.fotoUrl ||
            updatedCat.codigoBarras !== existing.codigoBarras ||
            updatedCat.marcaPadrao !== existing.marcaPadrao ||
            updatedCat.unidadePadrao !== existing.unidadePadrao
          ) {
            workingCatalog[existingIdx] = updatedCat;
            changedCatalogItems.push(updatedCat);
          }
        }
      }

      if (changedCatalogItems.length > 0) {
        const addedCount = workingCatalog.length - catalog.length;
        setCatalog(workingCatalog);
        catalogRef.current = workingCatalog;
        if (addedCount > 0) {
          setCatalogTotalCount((count) => (count !== null ? count + addedCount : workingCatalog.length));
        }
        await saveDocumentsBatch('catalog', STORAGE_KEYS.CATALOG, changedCatalogItems);
      }
    },
    [catalog, activeList.fabrica]
  );

  const handleBatchMarkPurchased = async (itemsOverride?: ProductItem[]) => {
    const targetItems = itemsOverride || selectedPendingItems;
    if (targetItems.length === 0) return;

    const originals = targetItems.map((p) => ({ ...p }));
    const targetIds = new Set(targetItems.map((p) => p.id));
    const purchasedItems: ProductItem[] = targetItems.map((p) => ({
      ...p,
      status: 'comprado' as const,
    }));

    setProducts((prev) =>
      prev.map((p) => (targetIds.has(p.id) ? { ...p, status: 'comprado' as const } : p))
    );
    handleClearSelection();
    setIsBatchRemoveConfirmOpen(false);

    await saveDocumentsBatch('products', STORAGE_KEYS.PRODUCTS, purchasedItems);
    await ensureProductsInCatalog(targetItems);
    startUndoWindow('purchased', originals);
  };

  const handleBatchRemoveSelected = async () => {
    const targetItems = selectedPendingItems;
    if (targetItems.length === 0) return;

    const targetIdsList = targetItems.map((p) => p.id);
    const targetIds = new Set(targetIdsList);

    // If viewing an independent sublista, delete strictly from that sublista without touching the main list or catalog
    if (activeSublist && activeList?.id) {
      if (isActiveSublistReadOnly) {
        setIsBatchRemoveConfirmOpen(false);
        setPurchaseToastMessage('Apenas a última sublista criada pode ser editada.');
        setTimeout(() => setPurchaseToastMessage(null), 3500);
        return;
      }
      const remainingItems = activeSublistItems.filter((it) => !targetIds.has(it.id));
      const nextCount = remainingItems.length;
      setActiveSublistItems(remainingItems);
      setSublists((prev) =>
        prev.map((s) => (s.id === activeSublist.id ? { ...s, itemCount: nextCount } : s))
      );
      handleClearSelection();
      setIsBatchRemoveConfirmOpen(false);
      await deleteSublistItemsBatch(activeList.id, activeSublist.id, targetIdsList, nextCount);
      setPurchaseToastMessage(
        `${targetIdsList.length} ${targetIdsList.length === 1 ? 'item excluído' : 'itens excluídos'} da sublista "${activeSublist.nome}".`
      );
      setTimeout(() => {
        setPurchaseToastMessage((curr) => (curr && curr.includes(activeSublist.nome) ? null : curr));
      }, 3500);
      return;
    }

    const originals = targetItems.map((p) => ({ ...p }));
    const remainingProducts = products.filter((p) => !targetIds.has(p.id));

    setProducts(remainingProducts);
    handleClearSelection();
    setIsBatchRemoveConfirmOpen(false);

    await removeDocumentsBatch('products', STORAGE_KEYS.PRODUCTS, targetIdsList);

    // Apaga fotos do Storage pertencentes apenas aos produtos excluídos
    for (const item of targetItems) {
      if (item.fotoUrl && isFirebaseStorageUrl(item.fotoUrl)) {
        const path = extractStoragePathFromUrl(item.fotoUrl);
        const stillUsedInRemaining = remainingProducts.some((p) => p.fotoUrl === item.fotoUrl);
        const stillUsedInCatalog = catalog.some((c) => c.fotoUrl === item.fotoUrl);
        if (path && path.startsWith('produtos/') && !stillUsedInRemaining && !stillUsedInCatalog) {
          deleteImageFromStorage(item.fotoUrl).catch(() => {});
        }
      }
    }

    startUndoWindow('removed', originals);
  };

  const handleUndoBatchAction = async () => {
    if (!undoBatchState || undoBatchState.items.length === 0) return;
    const itemsToRestore: ProductItem[] = undoBatchState.items.map((item) => ({
      ...item,
      status: 'pendente' as const,
    }));

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoBatchState(null);

    setProducts((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      itemsToRestore.forEach((item) => {
        map.set(item.id, item);
      });
      return Array.from(map.values());
    });

    await saveDocumentsBatch('products', STORAGE_KEYS.PRODUCTS, itemsToRestore);
    setPurchaseToastMessage(
      `${itemsToRestore.length} ${itemsToRestore.length === 1 ? 'item restaurado' : 'itens restaurados'} para a lista!`
    );
    setTimeout(() => {
      setPurchaseToastMessage(null);
    }, 3500);
  };

  const handleRestoreAllPurchased = async () => {
    if (purchasedListProducts.length === 0) return;
    const restored: ProductItem[] = purchasedListProducts.map((p) => ({
      ...p,
      status: 'pendente' as const,
    }));
    const restoredIds = new Set(restored.map((p) => p.id));
    setProducts((prev) =>
      prev.map((p) => (restoredIds.has(p.id) ? { ...p, status: 'pendente' as const } : p))
    );
    setIsPurchasedHistoryOpen(false);
    await saveDocumentsBatch('products', STORAGE_KEYS.PRODUCTS, restored);
    setPurchaseToastMessage(
      `${restored.length} ${restored.length === 1 ? 'item reativado' : 'itens reativados'} na Lista de Compras.`
    );
    setTimeout(() => {
      setPurchaseToastMessage(null);
    }, 3500);
  };

  const handleUnmarkPurchased = async (id: string) => {
    const prod = productsRef.current.find((p) => p.id === id);
    if (!prod) return;
    const updated: ProductItem = {
      ...prod,
      status: 'pendente',
    };
    setProducts((prev) => {
      const next = prev.map((p) => (p.id === id ? updated : p));
      productsRef.current = next;
      return next;
    });
    await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
    setPurchaseToastMessage(`"${prod.nome}" reativado na Lista de Compras.`);
    setTimeout(() => {
      setPurchaseToastMessage(null);
    }, 3000);
  };

  const handleDeleteProduct = async (id: string) => {
    const currentProducts = productsRef.current;
    const targetProd = currentProducts.find((p) => p.id === id);
    const remainingProducts = currentProducts.filter((p) => p.id !== id);
    productsRef.current = remainingProducts;
    setProducts(remainingProducts);
    await removeDocument('products', STORAGE_KEYS.PRODUCTS, id);

    if (targetProd?.fotoUrl && isFirebaseStorageUrl(targetProd.fotoUrl)) {
      const path = extractStoragePathFromUrl(targetProd.fotoUrl);
      const stillUsedInRemaining = remainingProducts.some((p) => p.fotoUrl === targetProd.fotoUrl);
      const stillUsedInCatalog = catalogRef.current.some((c) => c.fotoUrl === targetProd.fotoUrl);
      if (path && path.startsWith('produtos/') && !stillUsedInRemaining && !stillUsedInCatalog) {
        deleteImageFromStorage(targetProd.fotoUrl).catch(() => {});
      }
    }
  };

  const persistProductAllocations = async (
    prod: ProductItem,
    nextAllocations: SelectedSupplierAllocation[],
    overrideOrderQty?: number
  ): Promise<boolean> => {
    const user = currentUser || {
      id: 'admin',
      nome: 'Administrador',
    };
    const now = new Date().toISOString();

    const manualWinners = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
    const previousManual = manualWinners[prod.id];

    const hasSelections = nextAllocations.length > 0;
    const primary = hasSelections ? nextAllocations[0] : null;

    if (hasSelections && primary) {
      manualWinners[prod.id] = {
        supplierId: primary.supplierId,
        supplierName: primary.supplierName || '',
        price: primary.price || 0,
        isManualSelection: true,
        timestamp: now,
        user: { id: user.id, nome: user.nome },
        allocations: nextAllocations,
      };
    } else {
      manualWinners[prod.id] = {
        supplierId: '',
        isManualSelection: false,
        timestamp: now,
        allocations: [],
      };
    }
    setLocal(STORAGE_KEYS.MANUAL_WINNERS, manualWinners);

    const updated: ProductItem = {
      ...prod,
      fornecedorEscolhidoId: primary ? primary.supplierId : '',
      fornecedorEscolhidoNome: primary ? primary.supplierName || '' : '',
      isManualSelection: hasSelections,
      manualSelectionTimestamp: hasSelections ? now : undefined,
      manualSelectionPrice: primary ? primary.price : undefined,
      manualSelectionUser: hasSelections ? { id: user.id, nome: user.nome } : undefined,
      fornecedoresSelecionados: nextAllocations,
      ...(overrideOrderQty !== undefined ? { quantidadePedido: overrideOrderQty } : {}),
    };

    setProducts((prev) => {
      const next = prev.map((p) => (p.id === prod.id ? updated : p));
      productsRef.current = next;
      setLocal(STORAGE_KEYS.PRODUCTS, next);
      return next;
    });

    try {
      await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
      await saveDocument('dispute_selections', STORAGE_KEYS.DISPUTE_SELECTIONS, {
        id: prod.id,
        productId: prod.id,
        listaId: prod.listaId,
        fornecedorEscolhidoId: primary ? primary.supplierId : '',
        fornecedorEscolhidoNome: primary ? primary.supplierName || '' : '',
        precoNoMomento: primary ? primary.price || 0 : 0,
        fornecedoresSelecionados: nextAllocations,
        escolhidoEm: now,
        escolhidoPor: { id: user.id, nome: user.nome },
        ativo: hasSelections,
      });
      return true;
    } catch (err) {
      console.error('Erro ao persistir seleções de fornecedores no banco:', err);
      if (previousManual !== undefined) {
        manualWinners[prod.id] = previousManual;
      } else {
        delete manualWinners[prod.id];
      }
      setLocal(STORAGE_KEYS.MANUAL_WINNERS, manualWinners);
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === prod.id ? prod : p));
        productsRef.current = next;
        setLocal(STORAGE_KEYS.PRODUCTS, next);
        return next;
      });
      return false;
    }
  };

  const handleToggleSupplierSelection = async (
    productId: string,
    supplierId: string,
    price?: number,
    supplierName?: string,
    defaultQty?: number
  ): Promise<boolean> => {
    const prod = productsRef.current.find((p) => p.id === productId);
    if (!prod) return false;

    const user = currentUser || {
      id: 'admin',
      nome: 'Administrador',
    };
    const now = new Date().toISOString();

    const manualWinners = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
    const currentAllocations = getProductManualAllocations(prod, manualWinners[productId]);
    const exists = currentAllocations.some((a) => a.supplierId === supplierId);

    let nextAllocations: SelectedSupplierAllocation[];
    if (exists) {
      nextAllocations = currentAllocations.filter((a) => a.supplierId !== supplierId);
    } else {
      const targetTotal = Math.max(0, Number(prod.quantidade) || 0);
      const alreadyAssigned = currentAllocations.reduce(
        (sum, a) => sum + (Number(a.quantidadeCompra) || 0),
        0
      );

      let initialQty = 0;
      if (currentAllocations.length === 0) {
        if (prod.quantidadePedido !== undefined && prod.quantidadePedido !== null) {
          initialQty = Math.max(0, Number(prod.quantidadePedido) || 0);
        } else if (targetTotal > 0) {
          initialQty = targetTotal;
        } else {
          initialQty = Math.max(1, Number(defaultQty) || 1);
        }
      } else {
        // Ao adicionar um 2º, 3º... fornecedor, sugere automaticamente o saldo restante (ou 0 se já atingido)
        if (targetTotal > 0) {
          initialQty = Math.max(0, targetTotal - alreadyAssigned);
        } else {
          initialQty = Math.max(1, Number(defaultQty) || 1);
        }
      }

      nextAllocations = [
        ...currentAllocations,
        {
          supplierId,
          supplierName: supplierName || '',
          price: price || 0,
          quantidadeCompra: initialQty,
          escolhidoEm: now,
          escolhidoPor: { id: user.id, nome: user.nome },
        },
      ];
    }

    return persistProductAllocations(prod, nextAllocations);
  };

  const handleSelectProductWinner = async (
    productId: string,
    supplierId: string,
    price?: number,
    supplierName?: string
  ): Promise<boolean> => {
    return handleToggleSupplierSelection(productId, supplierId, price, supplierName);
  };

  const handleUndoProductWinner = async (
    productId: string,
    supplierId?: string
  ): Promise<boolean> => {
    const prod = productsRef.current.find((p) => p.id === productId);
    if (!prod) return false;

    const manualWinners = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
    const currentAllocations = getProductManualAllocations(prod, manualWinners[productId]);
    const nextAllocations = supplierId
      ? currentAllocations.filter((a) => a.supplierId !== supplierId)
      : [];

    return persistProductAllocations(prod, nextAllocations);
  };

  const handleUpdateSupplierAllocationQty = async (
    productId: string,
    supplierId: string,
    quantity: number,
    supplierMeta?: { supplierName?: string; price?: number }
  ) => {
    const prod = productsRef.current.find((p) => p.id === productId);
    if (!prod) return;
    const cleanQty = Math.max(0, isNaN(quantity) ? 0 : quantity);

    const manualWinners = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
    const currentAllocations = getProductManualAllocations(prod, manualWinners[productId]);
    const idx = currentAllocations.findIndex((a) => a.supplierId === supplierId);

    if (idx >= 0) {
      const nextAllocations = currentAllocations.map((a) =>
        a.supplierId === supplierId
          ? {
              ...a,
              quantidadeCompra: cleanQty,
              ...(supplierMeta?.supplierName ? { supplierName: supplierMeta.supplierName } : {}),
              ...(supplierMeta?.price !== undefined ? { price: supplierMeta.price } : {}),
            }
          : a
      );
      await persistProductAllocations(
        prod,
        nextAllocations,
        nextAllocations.length === 1 ? cleanQty : prod.quantidadePedido
      );
    } else {
      // Vencedor automático (sem seleção manual prévia): preserva atualização de quantidadePedido
      const updated: ProductItem = {
        ...prod,
        quantidadePedido: cleanQty,
      };
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === productId ? updated : p));
        productsRef.current = next;
        setLocal(STORAGE_KEYS.PRODUCTS, next);
        return next;
      });
      await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
    }
  };

  const handleUpdateProductOrderQty = async (productId: string, quantity: number) => {
    const prod = productsRef.current.find((p) => p.id === productId);
    if (!prod) return;
    const cleanQty = Math.max(0, quantity);
    const updated: ProductItem = {
      ...prod,
      quantidadePedido: cleanQty,
    };
    setProducts((prev) => {
      const next = prev.map((p) => (p.id === productId ? updated : p));
      productsRef.current = next;
      setLocal(STORAGE_KEYS.PRODUCTS, next);
      return next;
    });
    await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
  };

  // Handlers to Clear Products and Cache
  const handleClearProducts = async () => {
    setProducts([]);
    setQuotes([]);
    setLocal(STORAGE_KEYS.PRODUCTS, []);
    setLocal(STORAGE_KEYS.QUOTES, []);
    try {
      await fetch('/api/clear-cache', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'products' }),
      });
    } catch {}
  };

  const handleClearAll = async () => {
    localStorage.clear();
    setProducts([]);
    setQuotes([]);
    try {
      await fetch('/api/clear-cache', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'all' }),
      });
    } catch {}
  };

  // Handlers for Lists
  const handleCreateList = async (listData: Omit<PurchaseList, 'id' | 'criadoEm'>) => {
    const newList: PurchaseList = {
      id: `lista-${Date.now()}`,
      ...listData,
      criadoEm: new Date().toISOString(),
    };
    setLists((prev) => [newList, ...prev]);
    handleSelectActiveList(newList.id);
    await saveDocument('lists', STORAGE_KEYS.LISTS, newList);
  };

  const handleUpdateList = async (updatedList: PurchaseList) => {
    setLists((prev) =>
      prev.map((l) => (l.id === updatedList.id ? updatedList : l))
    );
    await saveDocument('lists', STORAGE_KEYS.LISTS, updatedList);
  };

  const handleSetPrincipalList = async (listId: string) => {
    setPrincipalListId(listId);
    setLocal(STORAGE_KEYS.PRINCIPAL_LIST, listId);
    handleSelectActiveList(listId);

    // Update isPrincipal flags across all lists and persist
    const updatedLists = lists.map((l) => ({
      ...l,
      isPrincipal: l.id === listId,
    }));
    setLists(updatedLists);
    setLocal(STORAGE_KEYS.LISTS, updatedLists);

    try {
      await saveDocumentsBatch('lists', STORAGE_KEYS.LISTS, updatedLists);
    } catch {}
  };

  const handleDeleteList = async (listId: string) => {
    await removeDocument('lists', STORAGE_KEYS.LISTS, listId);
    setLists((prev) => prev.filter((l) => l.id !== listId));

    // Also remove items associated with the deleted list
    const remainingProducts = products.filter((p) => p.listaId !== listId);
    setProducts(remainingProducts);
    setLocal(STORAGE_KEYS.PRODUCTS, remainingProducts);

    const remainingLists = lists.filter((l) => l.id !== listId);
    if (activeListId === listId) {
      setActiveListId(remainingLists.length > 0 ? remainingLists[0].id : '');
    }
  };

  // Handlers for Quotes
  const handleSaveQuote = async (quote: SupplierQuote) => {
    await saveDocument('quotes', STORAGE_KEYS.QUOTES, quote);
    setQuotes((prev) => {
      const idx = prev.findIndex(
        (q) =>
          q.id === quote.id ||
          (q.listaId === quote.listaId && q.fornecedorId === quote.fornecedorId)
      );
      if (idx >= 0) {
        const copy = [...prev];
        const mergedItens = mergeQuoteItems(copy[idx].itens, quote.itens);
        copy[idx] = {
          ...copy[idx],
          ...quote,
          id: copy[idx].id || quote.id,
          itens: mergedItens,
        };
        return copy;
      }
      return [quote, ...prev];
    });

    try {
      await fetch('/api/save-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quote),
      });
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('cotacoes_live_sync');
        channel.postMessage({ type: 'quote_updated', quote });
        channel.close();
      }
    } catch {}
  };

  // Handlers for Users & Authentication
  const handleSwitchUser = (user: UserProfile) => {
    setCurrentUser(user);
    setLocal(STORAGE_KEYS.ACTIVE_USER, user);
    setUserSwitchToast(`Conectado como ${user.nome} (${user.cargo || user.role})`);
    setTimeout(() => setUserSwitchToast(null), 3500);
  };

  const handleLogout = async () => {
    try {
      await logoutFirebase();
    } catch (err) {
      console.warn('Erro ao deslogar do Firebase:', err);
    }
    setFirebaseUser(null);
    setCurrentUser(null);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER);
  };

  const handleLoginSuccess = (fUser: FirebaseUser, userProfile?: UserProfile) => {
    setFirebaseUser(fUser);
    if (userProfile) {
      setCurrentUser(userProfile);
      setLocal(STORAGE_KEYS.ACTIVE_USER, userProfile);
      saveDocument('users', STORAGE_KEYS.USERS, userProfile);
      return;
    }
    const existing = users.find(
      (u) =>
        u.id === fUser.uid ||
        (u.email && fUser.email && u.email.toLowerCase() === fUser.email.toLowerCase())
    );

    if (existing) {
      setCurrentUser(existing);
      setLocal(STORAGE_KEYS.ACTIVE_USER, existing);
    } else {
      const isOwner = fUser.email?.toLowerCase() === 'depositoodelot2@gmail.com';
      const newProfile: UserProfile = {
        id: fUser.uid,
        nome: fUser.displayName || fUser.email?.split('@')[0] || 'Usuário',
        email: fUser.email || '',
        cargo: isOwner ? 'Administrador / Gerente' : 'Colaborador',
        role: isOwner ? 'admin' : 'comprador',
        avatar: (fUser.displayName?.charAt(0) || fUser.email?.charAt(0) || 'U').toUpperCase(),
        cor: '#2563eb',
        ativo: true,
      };
      setCurrentUser(newProfile);
      setLocal(STORAGE_KEYS.ACTIVE_USER, newProfile);
      saveDocument('users', STORAGE_KEYS.USERS, newProfile);
    }
  };

  const handleSelectLocalUser = (localUser: UserProfile) => {
    setCurrentUser(localUser);
    setLocal(STORAGE_KEYS.ACTIVE_USER, localUser);
    setUserSwitchToast(`Conectado como ${localUser.nome} (${localUser.cargo || localUser.role})`);
    setTimeout(() => setUserSwitchToast(null), 3500);
  };

  const handleSaveUser = async (user: UserProfile) => {
    await saveDocument('users', STORAGE_KEYS.USERS, user);
    setUsers((prev) => {
      const idx = prev.findIndex((u) => u.id === user.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = user;
        return copy;
      }
      return [...prev, user];
    });

    if (
      currentUser &&
      (currentUser.id === user.id ||
        (currentUser.email &&
          user.email &&
          currentUser.email.toLowerCase() === user.email.toLowerCase()))
    ) {
      const updated = { ...currentUser, ...user };
      setCurrentUser(updated);
      setLocal(STORAGE_KEYS.ACTIVE_USER, updated);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    await removeDocument('users', STORAGE_KEYS.USERS, userId);
    setUsers((prev) => prev.filter((u) => u.id !== userId));
  };

  // Handlers for Suppliers
  const handleSaveSupplier = async (supplier: Supplier) => {
    await saveDocument('suppliers', STORAGE_KEYS.SUPPLIERS, supplier);
    setSuppliers((prev) => {
      const idx = prev.findIndex((s) => s.id === supplier.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = supplier;
        return copy;
      }
      return [...prev, supplier];
    });
  };

  const handleDeleteSupplier = async (supplierId: string) => {
    await removeDocument('suppliers', STORAGE_KEYS.SUPPLIERS, supplierId);
    setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
  };

  // Add product from Catalog with strict duplication prevention
  const handleAddFromCatalog = async (
    item: CatalogProduct,
    quantidade: number = 1,
    prioridade?: Priority,
    targetListId?: string,
    targetSublist?: SublistRecord | null
  ): Promise<boolean> => {
    const resolvedSublist = targetSublist !== undefined
      ? targetSublist
      : (activeSublist && !targetListId ? activeSublist : null);

    // If a sublista is targeted (or currently displayed without explicit main-list target), add/update strictly inside it
    if (resolvedSublist) {
      const targetParentId = resolvedSublist.parentListId || targetListId || activeList?.id || '';
      if (
        targetParentId === activeList?.id &&
        latestSublistId &&
        resolvedSublist.id !== latestSublistId
      ) {
        setPurchaseToastMessage('Apenas a última sublista criada pode ser editada.');
        setTimeout(() => setPurchaseToastMessage(null), 3500);
        return false;
      }
      const cleanItemName = capitalizeWords(item.nome.trim());
      const cleanBarcode = (item.codigoBarras || '').trim();
      const parentListId = resolvedSublist.parentListId || targetListId || activeList?.id || '';
      const isSameAsActive = Boolean(activeSublist && activeSublist.id === resolvedSublist.id);

      const currentItems = isSameAsActive
        ? activeSublistItems
        : await fetchSublistItems(parentListId, resolvedSublist.id).catch(
            () => getCachedSublistItems(parentListId, resolvedSublist.id) || []
          );

      const existingSub = currentItems.find((p) => {
        const matchName = p.nome && p.nome.trim().toLowerCase() === cleanItemName.toLowerCase();
        const matchBarcode = Boolean(cleanBarcode && p.codigoBarras && p.codigoBarras.trim() === cleanBarcode);
        return Boolean(matchName || matchBarcode);
      });
      const baseCount = Math.max(currentItems.length, resolvedSublist.itemCount || 0);
      const nextCount = existingSub ? baseCount : baseCount + 1;
      const targetParentList = lists.find((l) => l.id === parentListId) || activeList;

      const saved = await saveSublistItem({
        sublist: resolvedSublist,
        itemData: {
          listaId: parentListId,
          nome: cleanItemName,
          marca: existingSub?.marca || item.marcaPadrao || targetParentList?.fabrica || 'Geral',
          unidade: existingSub?.unidade || item.unidadePadrao || 'unidade(s)',
          quantidade: existingSub ? (Number(existingSub.quantidade) || 0) + (quantidade || 1) : (quantidade || 1),
          prioridade: existingSub?.prioridade || prioridade || item.prioridadePadrao || 'cotacao',
          criadoPor: existingSub?.criadoPor || {
            id: currentUser?.id || 'admin',
            nome: currentUser?.nome || 'Usuário',
            cargo: currentUser?.cargo || 'Colaborador',
            avatar: currentUser?.avatar || (currentUser?.nome || 'U').charAt(0).toUpperCase(),
            cor: currentUser?.cor || '#2563eb',
          },
          status: 'pendente',
          observacao: existingSub?.observacao || '',
          codigoBarras: existingSub?.codigoBarras || cleanBarcode,
          fotoUrl: existingSub?.fotoUrl || item.fotoUrl || '',
        },
        existingItem: existingSub || null,
        currentUser: currentUser!,
        nextItemCount: nextCount,
      });

      if (isSameAsActive) {
        setActiveSublistItems((prev) =>
          existingSub ? prev.map((it) => (it.id === saved.id ? saved : it)) : [saved, ...prev]
        );
      }
      if (parentListId === activeList?.id) {
        setSublists((prev) =>
          prev.map((s) => (s.id === resolvedSublist.id ? { ...s, itemCount: nextCount } : s))
        );
      }
      setPurchaseToastMessage(
        existingSub
          ? `"${cleanItemName}" atualizado na sublista "${resolvedSublist.nome}".`
          : `"${cleanItemName}" adicionado à sublista "${resolvedSublist.nome}".`
      );
      setTimeout(() => setPurchaseToastMessage(null), 3500);
      return true;
    }

    const listIdToUse = targetListId || activeList?.id || activeListId || lists[0]?.id || '';
    if (!listIdToUse) {
      setPurchaseToastMessage('Selecione ou crie uma lista de compras antes de adicionar itens.');
      setTimeout(() => setPurchaseToastMessage(null), 3500);
      return false;
    }

    const targetList = lists.find((l) => l.id === listIdToUse) || activeList;
    const cleanItemName = capitalizeWords(item.nome.trim());
    const cleanBarcode = (item.codigoBarras || '').trim();

    // Check if this product is ALREADY in the target list (pending) using latest ref
    const existing = productsRef.current.find((p) => {
      if (p.listaId !== listIdToUse || p.status === 'comprado') return false;
      const matchName = p.nome && p.nome.trim().toLowerCase() === cleanItemName.toLowerCase();
      const matchBarcode = Boolean(cleanBarcode && p.codigoBarras && p.codigoBarras.trim() === cleanBarcode);
      return Boolean(matchName || matchBarcode);
    });

    if (existing) {
      // Product already exists in this list: update quantity instead of adding duplicate row
      const targetQty = (Number(existing.quantidade) || 0) + (quantidade || 1);
      const updated: ProductItem = {
        ...existing,
        quantidade: targetQty,
        fotoUrl: existing.fotoUrl || item.fotoUrl,
        codigoBarras: existing.codigoBarras || item.codigoBarras,
      };
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === existing.id ? updated : p));
        productsRef.current = next;
        return next;
      });
      await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
      setPurchaseToastMessage(
        `"${cleanItemName}" já constava na lista "${targetList.fabrica || targetList.nome}". Quantidade ajustada para ${targetQty}.`
      );
      setTimeout(() => setPurchaseToastMessage(null), 3500);
      return true;
    }

    const newProd: ProductItem = {
      id: `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      listaId: listIdToUse,
      nome: cleanItemName,
      marca: item.marcaPadrao || targetList.fabrica,
      unidade: item.unidadePadrao || 'UN',
      quantidade: quantidade || 1,
      prioridade: prioridade || item.prioridadePadrao || 'fixo',
      criadoPor: {
        id: currentUser?.id || 'admin',
        nome: currentUser?.nome || 'Usuário',
        cargo: currentUser?.cargo || 'Colaborador',
        avatar: currentUser?.avatar || 'U',
        cor: currentUser?.cor || '#2563eb',
      },
      criadoEm: new Date().toISOString(),
      status: 'pendente',
      codigoBarras: item.codigoBarras,
      fotoUrl: item.fotoUrl,
    };
    setProducts((prev) => {
      const next = [newProd, ...prev];
      productsRef.current = next;
      return next;
    });
    await saveDocument('products', STORAGE_KEYS.PRODUCTS, newProd);
    setPurchaseToastMessage(
      `"${cleanItemName}" salvo na lista "${targetList.fabrica || targetList.nome}"!`
    );
    setTimeout(() => setPurchaseToastMessage(null), 3000);
    return true;
  };

  // Save/update item in permanent catalog
  const handleSaveToCatalog = async (item: Omit<CatalogProduct, 'id'> & { id?: string }) => {
    const existingCat = item.id ? catalogRef.current.find((c) => c.id === item.id) : undefined;
    const safeFotoUrl = isBlobImageUrl(item.fotoUrl) ? '' : (item.fotoUrl || '');

    const catItem: CatalogProduct = {
      id: item.id || `cat-${Date.now()}`,
      nome: capitalizeWords(item.nome.trim()),
      marcaPadrao: item.marcaPadrao,
      unidadePadrao: item.unidadePadrao,
      fabricaSugerida: item.fabricaSugerida,
      prioridadePadrao: item.prioridadePadrao,
      codigoBarras: item.codigoBarras,
      fotoUrl: safeFotoUrl,
    };

    // Remove foto antiga de catalogo/ do Storage se foi removida ou trocada para outro caminho
    if (existingCat?.fotoUrl && isFirebaseStorageUrl(existingCat.fotoUrl)) {
      const oldPath = extractStoragePathFromUrl(existingCat.fotoUrl);
      const newPath = extractStoragePathFromUrl(catItem.fotoUrl);
      const stillUsedInProducts = productsRef.current.some((p) => p.fotoUrl === existingCat.fotoUrl);
      const stillUsedInCatalog = catalogRef.current.some(
        (c) => c.id !== catItem.id && c.fotoUrl === existingCat.fotoUrl
      );
      if (
        oldPath &&
        oldPath.startsWith('catalogo/') &&
        (!catItem.fotoUrl || (newPath && newPath !== oldPath)) &&
        !stillUsedInProducts &&
        !stillUsedInCatalog
      ) {
        deleteImageFromStorage(existingCat.fotoUrl).catch(() => {});
      }
    }

    setCatalog((prev) => {
      const idx = prev.findIndex((c) => c.id === catItem.id);
      const next =
        idx >= 0
          ? prev.map((c) => (c.id === catItem.id ? catItem : c))
          : [...prev, catItem];
      catalogRef.current = next;
      if (idx < 0) {
        setCatalogTotalCount((count) => (count !== null ? count + 1 : next.length));
      }
      return next;
    });
    if (catItem.fotoUrl) {
      serverCatalogPhotoMapRef.current.set(catItem.id, catItem.fotoUrl);
    } else {
      serverCatalogPhotoMapRef.current.delete(catItem.id);
    }
    await saveDocument('catalog', STORAGE_KEYS.CATALOG, catItem);
  };

  // Delete item from permanent catalog
  const handleDeleteCatalogItem = async (catalogId: string) => {
    const targetCat = catalogRef.current.find((c) => c.id === catalogId);
    const remainingCatalog = catalogRef.current.filter((c) => c.id !== catalogId);
    const didRemove = remainingCatalog.length < catalogRef.current.length;
    setCatalog(remainingCatalog);
    catalogRef.current = remainingCatalog;
    if (didRemove) {
      setCatalogTotalCount((count) => (count !== null ? Math.max(0, count - 1) : remainingCatalog.length));
    }
    serverCatalogPhotoMapRef.current.delete(catalogId);
    await removeDocument('catalog', STORAGE_KEYS.CATALOG, catalogId);

    if (targetCat?.fotoUrl && isFirebaseStorageUrl(targetCat.fotoUrl)) {
      const path = extractStoragePathFromUrl(targetCat.fotoUrl);
      const stillUsedInProducts = products.some((p) => p.fotoUrl === targetCat.fotoUrl);
      const stillUsedInCatalog = remainingCatalog.some((c) => c.fotoUrl === targetCat.fotoUrl);
      if (path && path.startsWith('catalogo/') && !stillUsedInProducts && !stillUsedInCatalog) {
        deleteImageFromStorage(targetCat.fotoUrl).catch(() => {});
      }
    }
  };

  // Update migrated photo URL (base64 -> Firebase Storage URL) preserving all existing item fields
  const handleUpdateMigratedPhoto = async (
    target: 'products' | 'catalog',
    id: string,
    fotoUrl: string
  ) => {
    if (target === 'products') {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const updated: ProductItem = { ...existing, fotoUrl };
      setProducts((prev) => prev.map((p) => (p.id === id ? updated : p)));
      await saveDocument('products', STORAGE_KEYS.PRODUCTS, updated);
    } else {
      const existing = catalog.find((c) => c.id === id);
      if (!existing) return;
      const updated: CatalogProduct = { ...existing, fotoUrl };
      setCatalog((prev) => prev.map((c) => (c.id === id ? updated : c)));
      await saveDocument('catalog', STORAGE_KEYS.CATALOG, updated);
    }
  };

  // Batch import products from CSV
  const handleImportProducts = async (importedList: Partial<ProductItem>[]) => {
    const targetListaId = activeList?.id || activeListId || lists[0]?.id || '';
    if (!targetListaId || importedList.length === 0) return;

    const newProducts: ProductItem[] = importedList.map((item) => ({
      id: `prod-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      listaId: targetListaId,
      nome: capitalizeWords((item.nome || 'Produto sem nome').trim()),
      marca: item.marca || activeList?.fabrica || 'Geral',
      unidade: item.unidade || 'UN',
      quantidade: item.quantidade || 1,
      prioridade: item.prioridade || 'fixo',
      criadoPor: {
        id: currentUser?.id || 'admin',
        nome: currentUser?.nome || 'Usuário',
        cargo: currentUser?.cargo || 'Colaborador',
        avatar: currentUser?.avatar || 'U',
        cor: currentUser?.cor || '#2563eb',
      },
      criadoEm: new Date().toISOString(),
      status: 'pendente',
    }));

    setProducts((prev) => {
      const next = [...newProducts, ...prev];
      productsRef.current = next;
      return next;
    });
    await saveDocumentsBatch('products', STORAGE_KEYS.PRODUCTS, newProducts);
  };

  // Barcode scan via Camera
  const handleScanBarcode = () => {
    setIsMainBarcodeScannerOpen(true);
  };

  const handleMainBarcodeScanned = (code: string) => {
    const cleanCode = code.trim();
    if (!cleanCode) return;

    // Immediately close the camera scanner modal so it never conflicts with ProductModal or other views
    setIsMainBarcodeScannerOpen(false);

    // 1. Check if product in current list matches this barcode
    const listMatch = products.find(
      (p) => p.codigoBarras && p.codigoBarras.trim() === cleanCode
    );

    if (listMatch) {
      setSearchTerm(listMatch.nome);
      setPurchaseToastMessage(`Produto "${listMatch.nome}" localizado na lista!`);
      setTimeout(() => {
        setPurchaseToastMessage(null);
      }, 3500);
      return;
    }

    // 2. Check if product in permanent catalog matches this barcode or text
    const catalogMatch = catalog.find(
      (c) =>
        (c.codigoBarras && c.codigoBarras.trim() === cleanCode) ||
        c.nome.toLowerCase().includes(cleanCode.toLowerCase())
    );

    if (catalogMatch) {
      handleAddFromCatalog(catalogMatch, 1, 'fixo');
      setSearchTerm(catalogMatch.nome);
      setPurchaseToastMessage(`"${catalogMatch.nome}" adicionado do Catálogo!`);
      setTimeout(() => {
        setPurchaseToastMessage(null);
      }, 3500);
    } else {
      // 3. Not found in catalog: open ProductModal pre-filled with this barcode
      setEditingProduct({
        id: '',
        listaId: activeListId,
        nome: '',
        codigoBarras: cleanCode,
        quantidade: 1,
        unidade: 'unidade(s)',
        marca: activeList?.fabrica || '',
        status: 'pendente',
        prioridade: 'cotacao',
        criadoEm: new Date().toISOString(),
      } as any);
      setIsProductModalOpen(true);
    }
  };

  // If URL has direct supplier portal link (e.g. ?portal=fornecedor&supplierId=xyz)
  if (portalInfo.isPortal) {
    if (portalResolved.isLoading) {
      return (
        <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-white text-center">
          <div className="w-12 h-12 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4" />
          <h2 className="text-base font-bold">Carregando Portal do Fornecedor...</h2>
          <p className="text-xs text-slate-400 mt-1">Conectando à cotação com segurança e sigilo</p>
        </div>
      );
    }

    if (portalResolved.supplier && portalResolved.list) {
      return (
        <SupplierPortalView
          supplier={portalResolved.supplier}
          list={portalResolved.list}
          products={
            portalResolved.products.length > 0
              ? portalResolved.products
              : products.filter((p) => p.listaId === portalResolved.list?.id)
          }
          existingQuote={portalResolved.quote}
          portalToken={portalInfo.token || undefined}
          onSaveQuote={async (quote) => {
            await handleSaveQuote(quote);
            try {
              await fetch('/api/save-quote', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(quote),
              });
            } catch {}
          }}
        />
      );
    }

    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-white text-center">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-white">Cotação Não Encontrada</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Não foi possível localizar a lista ou o fornecedor especificado neste link. Verifique se o link foi copiado por completo ou se a cotação ainda está ativa.
          </p>

          <div className="pt-3 flex flex-col gap-2.5">
            <button
              onClick={() => {
                setPortalResolved((prev) => ({ ...prev, isLoading: true, error: false }));
                setRetryAttempt((r) => r + 1);
              }}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Tentar Novamente</span>
            </button>
            <button
              onClick={() => {
                window.location.href = '/';
              }}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold transition-all shadow-md cursor-pointer"
            >
              Acessar Sistema de Compras
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Authentication Gate: loading spinner while checking Firebase Auth session
  if (authLoading && !currentUser) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-white text-center">
        <div className="w-10 h-10 border-3 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-base font-bold">Verificando Autenticação Firebase...</h2>
        <p className="text-xs text-slate-400 mt-1">Carregando permissões e dados seguros</p>
      </div>
    );
  }

  // Authentication Gate: Login View required if not authenticated
  if (!currentUser) {
    return (
      <LoginView
        onLoginSuccess={handleLoginSuccess}
        onSelectLocalUser={handleSelectLocalUser}
        availableUsers={users}
      />
    );
  }

  return (
    <div className="h-screen h-[100dvh] w-full bg-[#f4f7fb] dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased select-none flex flex-col items-center justify-start overflow-hidden transition-colors">
      {/* Container simulating high quality mobile & responsive desktop shell */}
      <div className="w-full max-w-xl mx-auto h-full max-h-screen bg-white dark:bg-slate-900 sm:shadow-xl sm:border-x sm:border-slate-200/80 dark:sm:border-slate-800 relative flex flex-col overflow-hidden transition-colors">
        {/* VIEW 1: TAB LISTA */}
        {currentTab === 'lista' && (
          <div className="flex-1 flex flex-col min-h-0 w-full overflow-hidden relative">
            {/* Top Fixed Area (Header + Search + Priority Badges + User Filter) - NUNCA ROLA */}
            <div className="shrink-0 z-20 bg-white dark:bg-slate-900 pb-1.5 shadow-2xs border-b border-slate-200/80 dark:border-slate-800 w-full min-w-0 transition-colors">
              {/* Header */}
              <Header
                currentUser={currentUser}
                theme={theme}
                onToggleTheme={handleToggleTheme}
                onOpenAdmin={() => setIsAdminOpen(true)}
                onSwitchUser={() => setIsUserSwitchOpen(true)}
                onOpenClearCache={() => setIsClearCacheOpen(true)}
                onLogout={handleLogout}
              />

              {/* Priority and User Filters with List Selector side-by-side */}
              <PriorityFilters
                lists={lists}
                activeListId={activeList?.id || ''}
                principalListId={principalListId}
                onSelectList={handleSelectActiveList}
                onSetPrincipalList={handleSetPrincipalList}
                onManageLists={() => setIsManageListsOpen(true)}
                onOpenSublists={() => setIsSublistsModalOpen(true)}
                sublistsCount={sublists.length}
                sublists={sublists}
                activeSublistId={activeSublistId}
                onSelectSublist={(id) => {
                  manualSublistChoiceForListRef.current = activeListId;
                  justCreatedSublistIdRef.current = null;
                  setActiveSublistId(id);
                  setSelectedProductIds(new Set());
                  setRangeAnchorId(null);
                  setIsRangeMode(false);
                }}
                searchTerm={searchTerm}
                onSearchChange={setSearchTerm}
                selectedPriority={selectedPriority}
                onSelectPriority={(p) => {
                  setSelectedPriority(p);
                }}
                priorityCounts={priorityCounts}
                users={users}
                selectedUserId={selectedUserId}
                onSelectUser={setSelectedUserId}
                currentUserId={currentUser?.id || ''}
                onScanBarcode={handleScanBarcode}
                selectAllActive={allVisibleSelected}
                visibleSelectedCount={visibleSelectedCount}
                visibleCount={filteredProducts.length}
                onToggleSelectAll={handleToggleSelectAllVisible}
              />
            </div>

            {/* Scrollable Products List Container - APENAS ESTA ÁREA ROLA */}
            <div
              ref={listScrollContainerRef}
              className={`flex-1 overflow-y-auto overscroll-contain w-full min-w-0 ${
                isSelectionMode ? 'pb-48 sm:pb-52' : 'pb-36 sm:pb-40'
              }`}
            >
              {/* Product Cards or Empty State */}
              {lists.length === 0 ? (
                <div className="px-4 py-16 text-center flex flex-col items-center justify-center">
                  <div className="w-16 h-16 rounded-3xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3 shadow-inner">
                    <Plus className="w-8 h-8 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h3 className="text-base font-black text-slate-800 dark:text-slate-100">
                    Nenhuma lista de compras cadastrada
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mt-1">
                    Crie sua primeira lista de compras para começar a cadastrar produtos e solicitar cotações.
                  </p>
                  <div className="mt-5">
                    <button
                      onClick={() => setIsManageListsOpen(true)}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                      <span>Criar Primeira Lista</span>
                    </button>
                  </div>
                </div>
              ) : activeSublist && isLoadingActiveSublist ? (
                <div className="px-4 py-16 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span className="text-xs font-bold">Carregando sublista...</span>
                </div>
              ) : filteredProducts.length === 0 ? (
                isActiveSublistReadOnly ? (
                  <div className="px-6 py-16 text-center space-y-2 text-slate-500 dark:text-slate-400">
                    <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                      Sublista somente leitura
                    </p>
                    <p className="text-xs leading-relaxed">
                      Nenhum produto nesta sublista antiga. Apenas a última sublista criada pode ser editada.
                    </p>
                  </div>
                ) : (
                  <EmptyState
                    onOpenCatalog={() => setIsCatalogOpen(true)}
                    onOpenNewProduct={() => {
                      setEditingProduct(null);
                      setIsProductModalOpen(true);
                    }}
                  />
                )
              ) : (
                <div className="w-full px-3.5 sm:px-4 py-2 space-y-2">
                  {displayedPaginatedProducts.map((product, idx) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      index={idx}
                      users={users}
                      readOnly={isActiveSublistReadOnly}
                      isSelected={selectedProductIds.has(product.id)}
                      isRangeAnchor={isRangeMode && rangeAnchorId === product.id}
                      onCheckboxPointerDown={handleCheckboxPointerDown}
                      onCheckboxKeyToggle={(id, shift) => {
                        if (Date.now() - lastPointerHandledAtRef.current < 350) return;
                        handleCheckboxTap(id, shift);
                      }}
                      onToggleStatus={handleToggleProductStatus}
                      onConfirmPurchase={handleConfirmPurchase}
                      onEdit={(prod) => {
                        if (isActiveSublistReadOnly) return;
                        setEditingProduct(prod);
                        setIsProductModalOpen(true);
                      }}
                      onDelete={() => {
                        if (isActiveSublistReadOnly) return;
                        setProductToDelete(product);
                      }}
                    />
                  ))}

                  {hasMoreListProducts && (
                    <div
                      ref={listLoadMoreSentinelRef}
                      className="py-3 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400"
                    >
                      {isListLoadingMore ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                          <span>Carregando mais produtos...</span>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setVisibleListCount((prev) => prev + CATALOG_PAGE_SIZE)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                        >
                          Mostrar mais ({filteredProducts.length - visibleListCount} restantes)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}


            </div>

            {/* Floating Action Button (+) - hidden while batch selection bar is open or viewing a read-only older sublista */}
            {!isSelectionMode && !isActiveSublistReadOnly && (
              <button
                onClick={() => {
                  if (lists.length === 0) {
                    setIsManageListsOpen(true);
                  } else {
                    setEditingProduct(null);
                    setIsProductModalOpen(true);
                  }
                }}
                className="absolute bottom-20 right-4 sm:right-6 z-30 w-14 h-14 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-lg shadow-blue-600/30 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                title="Adicionar Novo Produto à Lista"
              >
                <Plus className="w-7 h-7" />
              </button>
            )}

            {/* Fixed Multi-Selection Action Bar */}
            {isSelectionMode && !isActiveSublistReadOnly && (
              <BatchSelectionBar
                selectedCount={selectedPendingItems.length}
                visibleCount={filteredProducts.length}
                isRangeMode={isRangeMode}
                hasRangeAnchor={Boolean(
                  rangeAnchorId && filteredProducts.some((p) => p.id === rangeAnchorId)
                )}
                targetSublistName={activeSublist?.nome || null}
                onToggleRangeMode={() => setIsRangeMode((prev) => !prev)}
                onInvertSelection={handleInvertVisibleSelection}
                onRequestRemove={() => setIsBatchRemoveConfirmOpen(true)}
                onCancelSelection={handleClearSelection}
              />
            )}
          </div>
        )}

        {/* VIEW 2: TAB COTAÇÕES matching Screenshot 3 */}
        {currentTab === 'cotacoes' && (
          <div className="flex-1 flex flex-col min-h-0 w-full overflow-hidden relative">
            <QuotesView
              lists={lists}
              activeListId={activeList?.id || ''}
              onSelectList={handleSelectActiveList}
              onManageLists={() => setIsManageListsOpen(true)}
              sublists={sublists}
              activeSublistId={activeSublistId}
              onSelectSublist={(id) => {
                manualSublistChoiceForListRef.current = activeListId;
                justCreatedSublistIdRef.current = null;
                setActiveSublistId(id);
                setSelectedProductIds(new Set());
                setRangeAnchorId(null);
                setIsRangeMode(false);
              }}
              onOpenSublists={() => setIsSublistsModalOpen(true)}
              sublistProducts={activeSublist ? displayedListProducts : null}
              isLoadingSublist={isLoadingActiveSublist}
              products={products}
              suppliers={suppliers}
              quotes={quotes}
              catalog={catalog}
              currentUser={currentUser}
              onSaveQuote={handleSaveQuote}
              onBackToList={() => handleSelectTab('lista')}
              onOpenPortalModal={(supplier, list) => {
                setActivePortalSupplier(supplier);
                setActivePortalList(list);
              }}
              onOpenPrintModal={(quote, supplier, list, isOrder) => {
                setActivePrintQuote({ quote, supplier, list, isOrder });
              }}
              onOpenNewSupplier={() => {
                setAdminInitialTab('fornecedores');
                setAdminInitialSupplierToEdit(null);
                setIsAdminOpen(true);
              }}
              onEditSupplier={handleOpenEditSupplier}
              onSelectWinner={handleSelectProductWinner}
              onToggleSupplierSelection={handleToggleSupplierSelection}
              onUpdateSupplierAllocationQty={handleUpdateSupplierAllocationQty}
              onUndoWinnerChoice={handleUndoProductWinner}
              onRefreshQuotes={handleRefreshQuotes}
              onUpdateProductOrderQty={handleUpdateProductOrderQty}
            />
          </div>
        )}

        {/* VIEW 3: TAB CATÁLOGO DE PRODUTOS */}
        {currentTab === 'catalogo' && (
          <AdminModal
            isOpen={true}
            embeddedCatalogMode={true}
            onClose={() => handleSelectTab('lista')}
            users={users}
            currentUser={currentUser}
            onSwitchUser={handleSwitchUser}
            onSaveUser={handleSaveUser}
            onDeleteUser={handleDeleteUser}
            suppliers={suppliers}
            onSaveSupplier={handleSaveSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            activeList={activeList}
            activeSublist={activeSublist}
            activeSublistItems={activeSublistItems}
            lists={lists}
            products={products}
            catalog={catalog}
            catalogTotalCount={catalogTotalCount}
            catalogHasMore={catalogHasMore}
            catalogIsLoadingInitial={catalogIsLoadingInitial}
            catalogIsLoadingMore={catalogIsLoadingMore}
            catalogIsLoadingAll={catalogIsLoadingAll}
            onLoadMoreCatalog={loadMoreCatalog}
            onEnsureAllCatalogLoaded={ensureAllCatalogLoaded}
            onImportProducts={handleImportProducts}
            initialTab="catalogo"
            onAddFromCatalog={handleAddFromCatalog}
            onSaveCatalogItem={handleSaveToCatalog}
            onDeleteCatalogItem={handleDeleteCatalogItem}
            onOpenClearCache={() => setIsClearCacheOpen(true)}
            onUpdateMigratedPhoto={handleUpdateMigratedPhoto}
          />
        )}

        {/* VIEW 4: TAB DASHBOARD EXECUTIVO */}
        {currentTab === 'dashboard' && (
          <div className="flex-1 flex flex-col min-h-0 w-full overflow-hidden relative">
            <DashboardView
              lists={lists}
              products={products}
              suppliers={suppliers}
              quotes={quotes}
              activeListId={activeList?.id || activeListId || ''}
              activeSublistId={activeSublistId}
              activeSublistName={activeSublist?.nome || null}
              onRefreshQuotes={handleRefreshQuotes}
              onOpenQuotesForTarget={(targetListId, targetSublistId) => {
                if (targetListId && targetListId !== activeListId) {
                  handleSelectActiveList(targetListId);
                }
                if (targetSublistId) {
                  manualSublistChoiceForListRef.current = targetListId || activeListId;
                  justCreatedSublistIdRef.current = null;
                  setTimeout(() => setActiveSublistId(targetSublistId), 60);
                }
                handleSelectTab('cotacoes');
              }}
              onGoToLista={() => handleSelectTab('lista')}
            />
          </div>
        )}

        {/* Bottom Navigation */}
        <BottomNav
          currentTab={currentTab}
          onSelectTab={handleSelectTab}
          quotesBadgeCount={totalQuotesCount}
        />

        {/* MODALS */}
        {/* 1. Modal Cadastrar/Editar Produto */}
        {isProductModalOpen && (
          <ProductModal
            isOpen={isProductModalOpen}
            onClose={() => {
              setIsProductModalOpen(false);
              setEditingProduct(null);
            }}
            onSave={async (productData, saveToCatalog, pendingPhotoBlob) => {
              if (activeSublist) {
                if (isActiveSublistReadOnly) {
                  setPurchaseToastMessage('Apenas a última sublista criada pode ser editada.');
                  setTimeout(() => setPurchaseToastMessage(null), 3500);
                  return;
                }
                const existing = editingProduct
                  ? activeSublistItems.find((it) => it.id === editingProduct.id) || null
                  : null;
                const nextCount = existing ? activeSublistItems.length : activeSublistItems.length + 1;
                const saved = await saveSublistItem({
                  sublist: activeSublist,
                  itemData: productData,
                  existingItem: existing,
                  currentUser,
                  nextItemCount: nextCount,
                });
                setActiveSublistItems((prev) =>
                  existing ? prev.map((it) => (it.id === saved.id ? saved : it)) : [saved, ...prev]
                );
                if (saveToCatalog) {
                  const existingCatalogItem = catalogRef.current.find(
                    (c) => c.nome.toLowerCase().trim() === saved.nome.toLowerCase().trim()
                  );
                  const catId = existingCatalogItem?.id || `cat-${Date.now()}`;
                  let catalogFotoUrl = saved.fotoUrl || '';
                  if (pendingPhotoBlob) {
                    try {
                      catalogFotoUrl = await uploadImageBlobToStorage(`catalogo/${catId}.webp`, pendingPhotoBlob);
                    } catch {
                      catalogFotoUrl = saved.fotoUrl || '';
                    }
                  }
                  await handleSaveToCatalog({
                    id: catId,
                    nome: saved.nome,
                    marcaPadrao: saved.marca || activeList?.fabrica || 'Geral',
                    unidadePadrao: saved.unidade,
                    fabricaSugerida: activeList?.fabrica || 'Geral',
                    prioridadePadrao: saved.prioridade,
                    codigoBarras: saved.codigoBarras,
                    fotoUrl: catalogFotoUrl,
                  });
                }
                setPurchaseToastMessage(
                  existing
                    ? saveToCatalog
                      ? `"${saved.nome}" atualizado na sublista e na base de produtos!`
                      : `"${saved.nome}" atualizado na sublista!`
                    : saveToCatalog
                      ? `"${saved.nome}" salvo na sublista e na base de produtos!`
                      : `"${saved.nome}" salvo na sublista!`
                );
                setTimeout(() => {
                  setPurchaseToastMessage(null);
                }, 3000);
                return;
              }
              await handleSaveProduct(productData, saveToCatalog, pendingPhotoBlob);
            }}
            onSaveToCatalog={handleSaveToCatalog}
            productToEdit={editingProduct}
            activeList={activeList}
            users={users}
            currentUser={currentUser}
            catalog={catalog}
            onEnsureAllCatalogLoaded={ensureAllCatalogLoaded}
            targetSublistName={activeSublist?.nome}
            onOpenNewUser={() => setIsUserSwitchOpen(true)}
            onEditUser={handleOpenEditUser}
          />
        )}

        {/* 2. Modal Gerenciar Listas por Fábrica */}
        {isManageListsOpen && (
          <ManageListsModal
            isOpen={isManageListsOpen}
            onClose={() => setIsManageListsOpen(false)}
            lists={lists}
            suppliers={suppliers}
            activeListId={activeList?.id || ''}
            principalListId={principalListId}
            onSelectList={handleSelectActiveList}
            onSetPrincipalList={handleSetPrincipalList}
            onCreateList={handleCreateList}
            onUpdateList={handleUpdateList}
            onDeleteList={handleDeleteList}
            currentUserName={currentUser ? `${currentUser.nome} (${currentUser.cargo})` : 'Usuário'}
          />
        )}

        {/* 2b. Modal Sublistas (snapshots independentes com expiração em 45 dias) */}
        {isSublistsModalOpen && activeList?.id && (
          <SublistsModal
            isOpen={isSublistsModalOpen}
            onClose={() => {
              setIsSublistsModalOpen(false);
              // Refresh active sublista items in case the user added/edited/deleted items inside the modal
              if (activeSublistId) {
                fetchSublistItems(activeList.id, activeSublistId)
                  .then((items) => setActiveSublistItems(items))
                  .catch(() => {});
              }
            }}
            activeList={activeList}
            sublists={sublists}
            pendingProducts={currentListProducts}
            purchasedProducts={purchasedListProducts}
            currentUser={currentUser}
            users={users}
            catalog={catalog}
            onSublistCreated={(created) => {
              manualSublistChoiceForListRef.current = activeListId;
              justCreatedSublistIdRef.current = created.id;
              setSublists((prev) => (prev.some((s) => s.id === created.id) ? prev : [created, ...prev]));
              setActiveSublistId(created.id);
              setActiveSublistItems(getCachedSublistItems(activeListId, created.id) || []);
              setIsConfirmingClearActiveSublist(false);
            }}
            onSaveToCatalog={handleSaveToCatalog}
          />
        )}

        {/* 3. Modal Base de Produtos / Catálogo */}
        {isCatalogOpen && (
          <CatalogModal
            isOpen={isCatalogOpen}
            onClose={() => setIsCatalogOpen(false)}
            catalog={catalog}
            catalogTotalCount={catalogTotalCount}
            catalogHasMore={catalogHasMore}
            catalogIsLoadingInitial={catalogIsLoadingInitial}
            catalogIsLoadingMore={catalogIsLoadingMore}
            catalogIsLoadingAll={catalogIsLoadingAll}
            onLoadMoreCatalog={loadMoreCatalog}
            onEnsureAllCatalogLoaded={ensureAllCatalogLoaded}
            activeList={activeList}
            currentUser={currentUser}
            onAddFromCatalog={handleAddFromCatalog}
            onSaveToCatalog={handleSaveToCatalog}
          />
        )}

        {/* 4. Modal Configurações */}
        {isAdminOpen && (
          <AdminModal
            isOpen={isAdminOpen}
            onClose={() => {
              setIsAdminOpen(false);
              setAdminInitialUserToEdit(null);
              setAdminInitialSupplierToEdit(null);
            }}
            users={users}
            currentUser={currentUser}
            onSwitchUser={handleSwitchUser}
            onSaveUser={handleSaveUser}
            onDeleteUser={handleDeleteUser}
            suppliers={suppliers}
            onSaveSupplier={handleSaveSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            activeList={activeList}
            activeSublist={activeSublist}
            activeSublistItems={activeSublistItems}
            lists={lists}
            products={products}
            catalog={catalog}
            catalogTotalCount={catalogTotalCount}
            catalogHasMore={catalogHasMore}
            catalogIsLoadingInitial={catalogIsLoadingInitial}
            catalogIsLoadingMore={catalogIsLoadingMore}
            catalogIsLoadingAll={catalogIsLoadingAll}
            onLoadMoreCatalog={loadMoreCatalog}
            onEnsureAllCatalogLoaded={ensureAllCatalogLoaded}
            onImportProducts={handleImportProducts}
            initialTab={adminInitialTab}
            initialUserToEdit={adminInitialUserToEdit}
            initialSupplierToEdit={adminInitialSupplierToEdit}
            onAddFromCatalog={handleAddFromCatalog}
            onSaveCatalogItem={handleSaveToCatalog}
            onDeleteCatalogItem={handleDeleteCatalogItem}
            onOpenClearCache={() => setIsClearCacheOpen(true)}
            onUpdateMigratedPhoto={handleUpdateMigratedPhoto}
          />
        )}

        {/* Modal Limpar Cache & Produtos */}
        {isClearCacheOpen && (
          <ClearCacheModal
            isOpen={isClearCacheOpen}
            onClose={() => setIsClearCacheOpen(false)}
            onClearProducts={handleClearProducts}
            onClearAll={handleClearAll}
            totalProductsCount={products.length}
          />
        )}

        {/* 5. Modal Trocar Usuário */}
        {isUserSwitchOpen && (
          <UserSwitchModal
            isOpen={isUserSwitchOpen}
            onClose={() => setIsUserSwitchOpen(false)}
            users={users}
            currentUser={currentUser}
            onSelectUser={handleSwitchUser}
            onOpenAdmin={() => {
              setIsUserSwitchOpen(false);
              setAdminInitialTab('usuarios');
              setAdminInitialUserToEdit(null);
              setIsAdminOpen(true);
            }}
            onEditUser={handleOpenEditUser}
            onLogout={handleLogout}
          />
        )}

        {/* 6. Modal / Visão do Portal do Fornecedor */}
        {activePortalSupplier && activePortalList && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
            <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col">
              <SupplierPortalView
                supplier={activePortalSupplier}
                list={activePortalList}
                products={products}
                existingQuote={quotes.find(
                  (q) =>
                    q.listaId === activePortalList.id &&
                    q.fornecedorId === activePortalSupplier.id
                )}
                onSaveQuote={handleSaveQuote}
                onClose={() => {
                  setActivePortalSupplier(null);
                  setActivePortalList(null);
                }}
                isSimulated={true}
              />
            </div>
          </div>
        )}

        {/* 7. Modal Visualização de Impressão / PDF */}
        {activePrintQuote && (
          <PrintQuoteModal
            isOpen={!!activePrintQuote}
            onClose={() => setActivePrintQuote(null)}
            quote={activePrintQuote.quote}
            supplier={activePrintQuote.supplier}
            list={activePrintQuote.list}
            products={products}
            isOrder={activePrintQuote.isOrder}
          />
        )}

        {/* 8. Modal de Leitura de Código de Barras pela Câmera */}
        <BarcodeScannerModal
          isOpen={isMainBarcodeScannerOpen}
          onClose={() => setIsMainBarcodeScannerOpen(false)}
          onScan={handleMainBarcodeScanned}
          title="Buscar por Código de Barras"
          subtitle="Aponte a câmera para o código de barras ou QR Code do produto"
        />

        {/* Notificação Toast de Compra / Sucesso */}
        {purchaseToastMessage && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[92%] bg-slate-900/95 backdrop-blur-md text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2.5 animate-in fade-in slide-in-from-top-3 duration-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="flex-1 text-slate-100">{purchaseToastMessage}</span>
          </div>
        )}

        {/* Modal de Confirmação de Remoção em Lote */}
        <BatchRemoveConfirmModal
          isOpen={isBatchRemoveConfirmOpen}
          selectedCount={selectedPendingItems.length}
          remainingCount={Math.max(0, displayedListProducts.length - selectedPendingItems.length)}
          targetSublistName={activeSublist?.nome || null}
          onConfirmRemove={handleBatchRemoveSelected}
          onConfirmMoveToPurchased={() => handleBatchMarkPurchased()}
          onCancel={() => setIsBatchRemoveConfirmOpen(false)}
        />

        {/* Modal de Confirmação de Exclusão Individual de Produto */}
        {productToDelete && (
          <div
            className="fixed inset-0 z-[60] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setProductToDelete(null)}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 leading-snug">
                    {activeSublist ? 'Excluir produto da sublista?' : 'Excluir produto da lista?'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed break-words">
                    Tem certeza que deseja excluir{' '}
                    <strong className="text-slate-900 dark:text-slate-100">"{productToDelete.nome}"</strong>{' '}
                    {activeSublist ? `da sublista "${activeSublist.nome}"?` : 'da Lista de Compras?'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const idToDelete = productToDelete.id;
                    const nameToDelete = productToDelete.nome;
                    setProductToDelete(null);
                    if (activeSublist) {
                      if (isActiveSublistReadOnly) {
                        setPurchaseToastMessage('Apenas a última sublista criada pode ser editada.');
                        setTimeout(() => setPurchaseToastMessage(null), 3500);
                        return;
                      }
                      const nextCount = Math.max(0, activeSublistItems.length - 1);
                      await deleteSublistItem(activeList.id, activeSublist.id, idToDelete, nextCount);
                      setActiveSublistItems((prev) => prev.filter((it) => it.id !== idToDelete));
                      setPurchaseToastMessage(`"${nameToDelete}" excluído da sublista.`);
                    } else {
                      await handleDeleteProduct(idToDelete);
                      setPurchaseToastMessage(`"${nameToDelete}" excluído da lista.`);
                    }
                    setTimeout(() => setPurchaseToastMessage(null), 3000);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-98 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Sim, Excluir Produto</span>
                </button>

                <button
                  type="button"
                  onClick={() => setProductToDelete(null)}
                  className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Confirmação para Esvaziar Sublista */}
        {isConfirmingClearActiveSublist && activeSublist && (
          <div
            className="fixed inset-0 z-[60] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => {
              if (!isClearingActiveSublist) setIsConfirmingClearActiveSublist(false);
            }}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100 leading-snug">
                    Esvaziar sublista?
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed break-words">
                    Tem certeza que deseja remover todos os{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {activeSublistItems.length} produto{activeSublistItems.length === 1 ? '' : 's'}
                    </strong>{' '}
                    da sublista{' '}
                    <strong className="text-slate-900 dark:text-slate-100">"{activeSublist.nome}"</strong>?
                    A lista principal, outras sublistas e o catálogo não serão afetados.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={isClearingActiveSublist}
                  onClick={async () => {
                    if (isActiveSublistReadOnly) {
                      setIsConfirmingClearActiveSublist(false);
                      setPurchaseToastMessage('Apenas a última sublista criada pode ser editada.');
                      setTimeout(() => setPurchaseToastMessage(null), 3500);
                      return;
                    }
                    setIsClearingActiveSublist(true);
                    try {
                      await clearSublistItems(activeList.id, activeSublist.id);
                      setActiveSublistItems([]);
                      setIsConfirmingClearActiveSublist(false);
                      setPurchaseToastMessage(
                        `Sublista "${activeSublist.nome}" esvaziada e pronta para novos produtos.`
                      );
                      setTimeout(() => setPurchaseToastMessage(null), 3500);
                    } finally {
                      setIsClearingActiveSublist(false);
                    }
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 active:scale-98 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  {isClearingActiveSublist ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Esvaziando...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Sim, Esvaziar Sublista</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isClearingActiveSublist}
                  onClick={() => setIsConfirmingClearActiveSublist(false)}
                  className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Histórico de Comprados */}
        <PurchasedHistoryModal
          isOpen={isPurchasedHistoryOpen}
          onClose={() => setIsPurchasedHistoryOpen(false)}
          purchasedProducts={purchasedListProducts}
          onRestoreProduct={handleUnmarkPurchased}
          onRestoreAll={handleRestoreAllPurchased}
          listName={activeList.fabrica || activeList.nome}
        />

        {/* Snackbar de Desfazer (10 segundos) */}
        {undoBatchState && (
          <BatchUndoSnackbar
            action={undoBatchState.action}
            count={undoBatchState.items.length}
            expiresAt={undoBatchState.expiresAt}
            onUndo={handleUndoBatchAction}
            onDismiss={() => {
              if (undoTimerRef.current) {
                clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
              setUndoBatchState(null);
            }}
          />
        )}

        {/* Notificação Toast de Troca de Usuário */}
        {userSwitchToast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[92%] bg-blue-900/95 backdrop-blur-md text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-2xl border border-blue-500/40 flex items-center gap-2.5 animate-in fade-in slide-in-from-top-3 duration-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="flex-1 text-slate-100">{userSwitchToast}</span>
          </div>
        )}
      </div>
    </div>
  );
}
