import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  DollarSign,
  FileText,
  Building2,
  Lock,
  Mail,
  Copy,
  MessageSquare,
  Eye,
  Plus,
  ChevronDown,
  CheckCircle2,
  Trophy,
  AlertTriangle,
  Send,
  Save,
  Clock,
  Printer,
  Edit3,
  Package,
  X,
  ExternalLink,
  Check,
  RefreshCw,
  Loader2,
  Layers,
  CheckSquare,
} from 'lucide-react';
import {
  PurchaseList,
  ProductItem,
  Supplier,
  SupplierQuote,
  QuoteItemResponse,
  UserProfile,
  CatalogProduct,
  SublistRecord,
  SublistItemRecord,
} from '../types';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import {
  getDaysRemaining,
  DISPUTA_PAGE_SIZE,
  fetchSublistItemsPage,
  fetchSublistItemsTotalCount,
  mergeSublistItems,
} from '../services/sublistsService';
import {
  formatCurrency,
  formatBRLInput,
  parseBRLInput,
  PRIORITY_CONFIG,
  generateSupplierQuoteLink,
  buildWhatsAppQuoteMessage,
  buildWhatsAppQuoteUrl,
  copyTextToClipboard,
  syncPortalDataToServer,
  resolveProductImage,
  getProductQuoteResponse,
  mergeQuoteItems,
  getPendingListProducts,
  getProductManualAllocations,
} from '../utils';
import { saveDocument, STORAGE_KEYS, getLocal, setLocal } from '../firebase';

interface QuotesViewProps {
  lists: PurchaseList[];
  activeListId: string;
  onSelectList: (id: string) => void;
  onManageLists: () => void;
  sublists?: SublistRecord[];
  activeSublistId?: string | null;
  onSelectSublist?: (sublistId: string | null) => void;
  onOpenSublists?: () => void;
  sublistProducts?: ProductItem[] | null;
  isLoadingSublist?: boolean;
  products: ProductItem[];
  suppliers: Supplier[];
  quotes: SupplierQuote[];
  catalog?: CatalogProduct[];
  currentUser: UserProfile;
  onSaveQuote: (quote: SupplierQuote) => void;
  onBackToList: () => void;
  onOpenPortalModal: (supplier: Supplier, list: PurchaseList) => void;
  onOpenPrintModal: (quote: SupplierQuote, supplier: Supplier, list: PurchaseList, isOrder?: boolean) => void;
  onOpenNewSupplier: () => void;
  onEditSupplier?: (supplier: Supplier) => void;
  onSelectWinner?: (
    productId: string,
    supplierId: string,
    price?: number,
    supplierName?: string
  ) => Promise<boolean> | boolean | void;
  onToggleSupplierSelection?: (
    productId: string,
    supplierId: string,
    price?: number,
    supplierName?: string,
    defaultQty?: number
  ) => Promise<boolean> | boolean | void;
  onUpdateSupplierAllocationQty?: (
    productId: string,
    supplierId: string,
    quantity: number,
    supplierMeta?: { supplierName?: string; price?: number }
  ) => Promise<void> | void;
  onUndoWinnerChoice?: (productId: string, supplierId?: string) => Promise<boolean> | boolean | void;
  onRefreshQuotes?: () => Promise<void> | void;
  onUpdateProductOrderQty?: (productId: string, quantity: number) => Promise<void> | void;
}

type SubTab = 'cotar' | 'disputa' | 'listas';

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

export const QuotesView: React.FC<QuotesViewProps> = ({
  lists,
  activeListId,
  onSelectList,
  onManageLists,
  sublists = [],
  activeSublistId = null,
  onSelectSublist,
  onOpenSublists,
  sublistProducts = null,
  isLoadingSublist = false,
  products,
  suppliers,
  quotes,
  catalog = [],
  currentUser,
  onSaveQuote,
  onBackToList,
  onOpenPortalModal,
  onOpenPrintModal,
  onOpenNewSupplier,
  onEditSupplier,
  onSelectWinner,
  onToggleSupplierSelection,
  onUpdateSupplierAllocationQty,
  onUndoWinnerChoice,
  onRefreshQuotes,
  onUpdateProductOrderQty,
}) => {
  const [subTab, setSubTab] = useState<SubTab>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('disputa')) return 'disputa';
      if (hash.includes('listas') || hash.includes('pedidos')) return 'listas';
      if (hash.includes('cotar')) return 'cotar';
      const saved = getLocal<string>(STORAGE_KEYS.QUOTES_SUBTAB, '');
      if (saved === 'disputa' || saved === 'cotar' || saved === 'listas') {
        return saved as SubTab;
      }
    }
    return 'cotar';
  });

  const handleSelectSubTab = (newSubTab: SubTab) => {
    setSubTab(newSubTab);
    setLocal(STORAGE_KEYS.QUOTES_SUBTAB, newSubTab);
    try {
      sessionStorage.setItem('app_session_current_tab', 'cotacoes');
    } catch {}
    if (typeof window !== 'undefined') {
      window.location.hash = `#cotacoes/${newSubTab}`;
    }
  };

  // Sincroniza subTab com alterações no hash da URL
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('disputa')) {
        setSubTab('disputa');
        setLocal(STORAGE_KEYS.QUOTES_SUBTAB, 'disputa');
      } else if (hash.includes('listas') || hash.includes('pedidos')) {
        setSubTab('listas');
        setLocal(STORAGE_KEYS.QUOTES_SUBTAB, 'listas');
      } else if (hash.includes('cotar')) {
        setSubTab('cotar');
        setLocal(STORAGE_KEYS.QUOTES_SUBTAB, 'cotar');
      }
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedSenha, setCopiedSenha] = useState(false);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleManualRefresh = async () => {
    if (!onRefreshQuotes || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshQuotes();
      setCopyToast('Cotações atualizadas em tempo real!');
      setTimeout(() => setCopyToast(null), 2500);
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  // Rotina de atualização automática segura a cada 5 minutos (300.000 ms)
  // Preserva integralmente as escolhas manuais e a estabilidade da tela
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        onRefreshQuotes?.();
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [onRefreshQuotes]);

  const activeList = lists.find((l) => l.id === activeListId) || lists[0] || DEFAULT_EMPTY_LIST;
  const activeSublist = useMemo(() => {
    if (!activeSublistId) return null;
    return sublists.find((s) => s.id === activeSublistId) || null;
  }, [activeSublistId, sublists]);

  const [isSublistDropdownOpen, setIsSublistDropdownOpen] = useState(false);
  const sublistDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSublistDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (
        sublistDropdownRef.current &&
        !sublistDropdownRef.current.contains(event.target as Node)
      ) {
        setIsSublistDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isSublistDropdownOpen]);

  const listProducts = useMemo(() => {
    if (activeSublistId && sublistProducts !== null) return sublistProducts;
    return getPendingListProducts(products, activeList?.id);
  }, [activeSublistId, sublistProducts, products, activeList?.id]);

  // Paginação inteligente da aba Disputa (lotes de 50 produtos com rolagem infinita)
  const disputaContextKey = `${activeList?.id || ''}::${activeSublistId || 'principal'}`;
  const [disputaPagedItems, setDisputaPagedItems] = useState<ProductItem[]>([]);
  const [disputaTotalCount, setDisputaTotalCount] = useState<number | null>(null);
  const [disputaHasMore, setDisputaHasMore] = useState(false);
  const [disputaIsLoadingInitial, setDisputaIsLoadingInitial] = useState(false);
  const [disputaIsLoadingMore, setDisputaIsLoadingMore] = useState(false);
  const [disputaVisibleCount, setDisputaVisibleCount] = useState<number>(DISPUTA_PAGE_SIZE);

  const disputaCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const disputaInFlightRef = useRef(false);
  const disputaContextKeyRef = useRef(disputaContextKey);
  const disputaLoadedContextRef = useRef('');
  const disputaUsingFallbackRef = useRef(false);
  const disputaLoadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const disputaLocalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listProductsRef = useRef(listProducts);
  listProductsRef.current = listProducts;

  const mapSublistRecordToProduct = useCallback(
    (it: SublistItemRecord, parentListId: string): ProductItem => ({
      id: it.id,
      listaId: parentListId || it.parentListId,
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
    }),
    []
  );

  // Reset paginação somente quando muda a lista ou sublista ativa
  useEffect(() => {
    disputaContextKeyRef.current = disputaContextKey;
    disputaInFlightRef.current = false;
    disputaCursorRef.current = null;
    disputaLoadedContextRef.current = '';
    disputaUsingFallbackRef.current = false;
    if (disputaLocalTimerRef.current) {
      clearTimeout(disputaLocalTimerRef.current);
      disputaLocalTimerRef.current = null;
    }
    setDisputaPagedItems([]);
    setDisputaTotalCount(null);
    setDisputaHasMore(false);
    setDisputaIsLoadingInitial(false);
    setDisputaIsLoadingMore(false);
    setDisputaVisibleCount(DISPUTA_PAGE_SIZE);
  }, [disputaContextKey]);

  useEffect(() => {
    return () => {
      if (disputaLocalTimerRef.current) {
        clearTimeout(disputaLocalTimerRef.current);
        disputaLocalTimerRef.current = null;
      }
    };
  }, []);

  const loadDisputaPage = useCallback(
    async (mode: 'initial' | 'more') => {
      const parentListId = activeList?.id || '';
      const reqKey = disputaContextKey;

      if (!parentListId) return;

      // Lista principal ou fallback local: paginação incremental em lotes de 50 com trava contra chamadas simultâneas
      if (!activeSublistId || disputaUsingFallbackRef.current) {
        if (mode === 'more' && !disputaLocalTimerRef.current) {
          setDisputaIsLoadingMore(true);
          disputaLocalTimerRef.current = setTimeout(() => {
            if (disputaContextKeyRef.current === reqKey) {
              setDisputaVisibleCount((prev) => prev + DISPUTA_PAGE_SIZE);
            }
            setDisputaIsLoadingMore(false);
            disputaLocalTimerRef.current = null;
          }, 120);
        }
        return;
      }

      // Proteção contra consultas simultâneas duplicadas no Firestore
      if (disputaInFlightRef.current) return;
      if (mode === 'more' && !disputaHasMore) return;

      disputaInFlightRef.current = true;
      if (mode === 'initial') {
        setDisputaIsLoadingInitial(true);
      } else {
        setDisputaIsLoadingMore(true);
      }

      try {
        const cursor = mode === 'more' ? disputaCursorRef.current : null;
        const [page, total] = await Promise.all([
          fetchSublistItemsPage({
            parentListId,
            sublistId: activeSublistId,
            lastDoc: cursor,
            pageSize: DISPUTA_PAGE_SIZE,
          }),
          mode === 'initial'
            ? fetchSublistItemsTotalCount(parentListId, activeSublistId)
            : Promise.resolve(null),
        ]);

        // Descarta resposta obsoleta se o usuário trocou de lista/sublista durante a requisição
        if (disputaContextKeyRef.current !== reqKey) return;

        if (mode === 'initial' && total !== null) {
          setDisputaTotalCount(total);
        }

        if (
          page.fromQuotaExhausted ||
          (mode === 'initial' && page.rawDocCount === 0 && listProductsRef.current.length > 0)
        ) {
          disputaUsingFallbackRef.current = true;
          disputaLoadedContextRef.current = reqKey;
          setDisputaHasMore(false);
          return;
        }

        const mapped = page.items.map((it) => mapSublistRecordToProduct(it, parentListId));
        disputaCursorRef.current = page.lastDoc;
        disputaLoadedContextRef.current = reqKey;

        setDisputaPagedItems((prev) => {
          const base = mode === 'initial' ? [] : prev;
          const { merged } = mergeSublistItems(base, mapped);
          return merged;
        });
        setDisputaHasMore(page.hasMore);
      } catch (err) {
        if (disputaContextKeyRef.current !== reqKey) return;
        console.warn('[Disputa] Falha ao paginar itens no Firestore, usando lista carregada:', err);
        disputaUsingFallbackRef.current = true;
        disputaLoadedContextRef.current = reqKey;
        setDisputaHasMore(false);
      } finally {
        if (disputaContextKeyRef.current === reqKey) {
          disputaInFlightRef.current = false;
          setDisputaIsLoadingInitial(false);
          setDisputaIsLoadingMore(false);
        }
      }
    },
    [activeList?.id, activeSublistId, disputaContextKey, disputaHasMore, mapSublistRecordToProduct]
  );

  // Carrega o primeiro lote de 50 itens ao abrir as abas Cotar ou Disputa em uma sublista
  useEffect(() => {
    if (subTab !== 'cotar' && subTab !== 'disputa') return;
    if (!activeList?.id || !activeSublistId) return;
    if (disputaLoadedContextRef.current === disputaContextKey) return;
    void loadDisputaPage('initial');
  }, [subTab, activeList?.id, activeSublistId, disputaContextKey, loadDisputaPage]);

  // Mescla estado ao vivo (fotos e escolhas manuais) nos itens paginados e garante ausência de duplicados
  const { disputaDisplayedProducts, disputaHasMoreToShow, disputaTotalForDisplay } = useMemo(() => {
    const liveById = new Map<string, ProductItem>();
    for (const item of listProducts) {
      if (item?.id && !liveById.has(item.id)) {
        liveById.set(item.id, item);
      }
    }

    const useFirestorePages =
      Boolean(activeSublistId) &&
      !disputaUsingFallbackRef.current &&
      disputaPagedItems.length > 0;

    if (useFirestorePages) {
      const seen = new Set<string>();
      const merged: ProductItem[] = [];
      for (const item of disputaPagedItems) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        const live = liveById.get(item.id);
        if (live) {
          merged.push({
            ...item,
            quantidade: live.quantidade,
            status: live.status,
            fotoUrl: live.fotoUrl || item.fotoUrl,
            fornecedorEscolhidoId: live.fornecedorEscolhidoId,
            fornecedorEscolhidoNome: live.fornecedorEscolhidoNome,
            isManualSelection: live.isManualSelection,
            manualSelectionTimestamp: live.manualSelectionTimestamp,
            manualSelectionPrice: live.manualSelectionPrice,
            manualSelectionUser: live.manualSelectionUser,
            quantidadePedido: live.quantidadePedido,
            fornecedoresSelecionados: live.fornecedoresSelecionados,
          });
        } else {
          merged.push(item);
        }
      }
      const totalKnown = disputaHasMore
        ? Math.max(disputaTotalCount ?? 0, listProducts.length, merged.length)
        : merged.length;
      return {
        disputaDisplayedProducts: merged,
        disputaHasMoreToShow: disputaHasMore,
        disputaTotalForDisplay: totalKnown,
      };
    }

    const uniqueList = Array.from(liveById.values());
    const sliced = uniqueList.slice(0, disputaVisibleCount);
    return {
      disputaDisplayedProducts: sliced,
      disputaHasMoreToShow: uniqueList.length > disputaVisibleCount,
      disputaTotalForDisplay: uniqueList.length,
    };
  }, [
    listProducts,
    activeSublistId,
    disputaPagedItems,
    disputaHasMore,
    disputaTotalCount,
    disputaVisibleCount,
  ]);

  // Suppliers enabled for this factory/list (configured when creating/editing the list)
  const enabledSuppliers = useMemo(() => {
    if (!activeList || !activeList.id) return [];
    const enabledIds = activeList.fornecedoresIds || [];
    return suppliers.filter(
      (s) =>
        enabledIds.includes(s.id) ||
        (s.listasIds && s.listasIds.includes(activeList.id))
    );
  }, [suppliers, activeList]);

  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');

  // Keep selectedSupplierId synchronized with enabledSuppliers
  useEffect(() => {
    if (enabledSuppliers.length > 0) {
      if (!selectedSupplierId || !enabledSuppliers.some((s) => s.id === selectedSupplierId)) {
        setSelectedSupplierId(enabledSuppliers[0].id);
      }
    } else {
      setSelectedSupplierId('');
    }
  }, [enabledSuppliers, activeList?.id]);

  const activeSupplier = useMemo(() => {
    if (enabledSuppliers.length === 0) return null;
    return (
      enabledSuppliers.find((s) => s.id === selectedSupplierId) ||
      enabledSuppliers[0]
    );
  }, [enabledSuppliers, selectedSupplierId]);

  // Active quote for current list & supplier
  const existingQuote = useMemo(() => {
    if (!activeSupplier || !activeList?.id) return null;
    return (
      quotes.find(
        (q) =>
          q.listaId === activeList.id && q.fornecedorId === activeSupplier.id
      ) || null
    );
  }, [quotes, activeList?.id, activeSupplier?.id]);

  // Form states for items
  const [quoteItems, setQuoteItems] = useState<Record<string, QuoteItemResponse>>(() => {
    if (!existingQuote?.itens) return {};
    const currentProductIds = new Set(listProducts.map((p) => p.id));
    if (currentProductIds.size === 0) return existingQuote.itens;
    const filtered: Record<string, QuoteItemResponse> = {};
    for (const [k, v] of Object.entries(existingQuote.itens)) {
      if (currentProductIds.has(k)) {
        filtered[k] = v;
      }
    }
    return filtered;
  });
  const [prazoEntrega, setPrazoEntrega] = useState(
    existingQuote?.prazoEntrega || '24 a 48 horas'
  );
  const [condicoesPagamento, setCondicoesPagamento] = useState(
    existingQuote?.condicoesPagamento || '28 DDL'
  );
  const [frete, setFrete] = useState(existingQuote?.frete || 'CIF (Incluso)');
  const [observacoesGerais, setObservacoesGerais] = useState(
    existingQuote?.observacoesGerais || ''
  );
  const [isSavedRecently, setIsSavedRecently] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);

  // Subtab 'listas' (Pedidos por Fornecedor) state com persistência em LocalStorage e Firestore
  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>(() => {
    if (typeof window !== 'undefined' && activeListId) {
      return getLocal<Record<string, number>>(`app_compras_order_qty_${activeListId}`, {});
    }
    return {};
  });
  const [selectedOrderSupplierId, setSelectedOrderSupplierId] = useState<string>('');
  const [copiedOrderText, setCopiedOrderText] = useState(false);

  const dirtyAllocKeysRef = useRef<Set<string>>(new Set());
  const allocSaveTimeoutsRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Re-sincroniza orderQuantities ao mudar de lista ou quando os produtos carregam do Firestore
  useEffect(() => {
    if (!activeList?.id) return;
    const storageKey = `app_compras_order_qty_${activeList.id}`;
    const localSaved = getLocal<Record<string, number>>(storageKey, {});
    const manualWinnersMap = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
    const fromProducts: Record<string, number> = {};
    listProducts.forEach((p) => {
      if (p.quantidadePedido !== undefined) {
        fromProducts[p.id] = p.quantidadePedido;
      }
      const allocs = getProductManualAllocations(p, manualWinnersMap[p.id]);
      allocs.forEach((a) => {
        if (a.quantidadeCompra !== undefined) {
          fromProducts[`${p.id}__${a.supplierId}`] = a.quantidadeCompra;
        }
      });
    });
    setOrderQuantities((prev) => {
      const merged: Record<string, number> = {
        ...localSaved,
        ...prev,
        ...fromProducts,
      };
      // Preserva edições em digitação recente que ainda não finalizaram o debounce
      dirtyAllocKeysRef.current.forEach((k) => {
        if (prev[k] !== undefined) {
          merged[k] = prev[k];
        }
      });
      return merged;
    });
  }, [activeList?.id, listProducts]);

  // Feedback visual e controle de estado para escolha de fornecedor na Disputa
  const [winnerSavingMap, setWinnerSavingMap] = useState<
    Record<
      string,
      {
        status: 'idle' | 'saving' | 'saved' | 'error';
        targetSupplierId?: string;
        message?: string;
      }
    >
  >({});

  const contentScrollRef = useRef<HTMLDivElement>(null);

  // Rolagem infinita automática nas abas Cotar e Disputa (próximo lote de 50 itens ao se aproximar do fim)
  useEffect(() => {
    if ((subTab !== 'cotar' && subTab !== 'disputa') || !disputaHasMoreToShow) return;
    if (disputaIsLoadingInitial || disputaIsLoadingMore) return;
    const sentinel = disputaLoadMoreSentinelRef.current;
    const root = contentScrollRef.current;
    if (!sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadDisputaPage('more');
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
  }, [
    subTab,
    disputaHasMoreToShow,
    disputaIsLoadingInitial,
    disputaIsLoadingMore,
    disputaDisplayedProducts.length,
    loadDisputaPage,
  ]);

  const anchorDisputaCardScroll = (productId: string) => {
    const container = contentScrollRef.current;
    if (!container) return () => {};
    const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(productId) : productId;
    const cardEl = container.querySelector<HTMLElement>(`[data-disputa-product-id="${escapedId}"]`);
    const initialOffsetTop = cardEl
      ? cardEl.getBoundingClientRect().top - container.getBoundingClientRect().top
      : null;
    const savedScrollTop = container.scrollTop;

    const restore = () => {
      const sc = contentScrollRef.current;
      if (!sc) return;
      const el = sc.querySelector<HTMLElement>(`[data-disputa-product-id="${escapedId}"]`);
      if (el && initialOffsetTop !== null) {
        const currentOffset = el.getBoundingClientRect().top - sc.getBoundingClientRect().top;
        const delta = currentOffset - initialOffsetTop;
        if (Math.abs(delta) > 1) {
          sc.scrollTop += delta;
        }
      } else if (Math.abs(sc.scrollTop - savedScrollTop) > 1) {
        sc.scrollTop = savedScrollTop;
      }
    };

    return () => {
      requestAnimationFrame(() => {
        restore();
        requestAnimationFrame(restore);
      });
    };
  };

  const handleChooseWinner = async (
    productId: string,
    supplierId: string,
    price: number,
    supplierName: string,
    supplierQty: number = 1,
    wasSelected: boolean = false
  ) => {
    const restoreScroll = anchorDisputaCardScroll(productId);

    // 1. Marca imediatamente como "Salvando..."
    setWinnerSavingMap((prev) => ({
      ...prev,
      [productId]: {
        status: 'saving',
        targetSupplierId: supplierId,
        message: wasSelected ? 'Removendo seleção...' : 'Salvando seleção...',
      },
    }));
    restoreScroll();

    try {
      const result = onToggleSupplierSelection
        ? await onToggleSupplierSelection(productId, supplierId, price, supplierName, supplierQty)
        : await onSelectWinner?.(productId, supplierId, price, supplierName);
      restoreScroll();
      if (result !== false) {
        setWinnerSavingMap((prev) => ({
          ...prev,
          [productId]: {
            status: 'saved',
            targetSupplierId: supplierId,
            message: wasSelected ? 'Seleção removida' : 'Fornecedor selecionado',
          },
        }));
        restoreScroll();
        setTimeout(() => {
          setWinnerSavingMap((prev) => {
            if (prev[productId]?.status === 'saved') {
              const copy = { ...prev };
              delete copy[productId];
              return copy;
            }
            return prev;
          });
        }, 2000);
      } else {
        throw new Error('Falha ao gravar no banco');
      }
    } catch (err: any) {
      setWinnerSavingMap((prev) => ({
        ...prev,
        [productId]: {
          status: 'error',
          targetSupplierId: supplierId,
          message: 'Erro ao salvar. Seleção revertida.',
        },
      }));
      setTimeout(() => {
        setWinnerSavingMap((prev) => {
          if (prev[productId]?.status === 'error') {
            const copy = { ...prev };
            delete copy[productId];
            return copy;
          }
          return prev;
        });
      }, 4000);
    }
  };

  const handleUndoWinner = async (productId: string, supplierId?: string) => {
    const restoreScroll = anchorDisputaCardScroll(productId);

    setWinnerSavingMap((prev) => ({
      ...prev,
      [productId]: { status: 'saving', targetSupplierId: supplierId, message: 'Removendo...' },
    }));
    restoreScroll();

    try {
      const result = await onUndoWinnerChoice?.(productId, supplierId);
      restoreScroll();
      if (result !== false) {
        setWinnerSavingMap((prev) => ({
          ...prev,
          [productId]: {
            status: 'saved',
            targetSupplierId: supplierId,
            message: supplierId ? 'Seleção removida' : 'Voltou ao menor preço',
          },
        }));
        restoreScroll();
        setTimeout(() => {
          setWinnerSavingMap((prev) => {
            if (prev[productId]?.status === 'saved') {
              const copy = { ...prev };
              delete copy[productId];
              return copy;
            }
            return prev;
          });
        }, 2000);
      } else {
        throw new Error('Falha ao remover seleção manual');
      }
    } catch (err) {
      setWinnerSavingMap((prev) => ({
        ...prev,
        [productId]: {
          status: 'error',
          targetSupplierId: supplierId,
          message: 'Erro ao remover seleção.',
        },
      }));
      setTimeout(() => {
        setWinnerSavingMap((prev) => {
          if (prev[productId]?.status === 'error') {
            const copy = { ...prev };
            delete copy[productId];
            return copy;
          }
          return prev;
        });
      }, 4000);
    }
  };

  // Track last active supplier and list to avoid re-syncing while user is actively typing
  const lastLoadedQuoteKeyRef = useRef<string>('');
  const lastLoadedQuoteIdRef = useRef<string | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const latestQuoteItemsRef = useRef(quoteItems);
  latestQuoteItemsRef.current = quoteItems;

  // Cleanup auto-save timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  // Sync state when supplier, list, or sublista changes (or when quote is first loaded from database)
  React.useEffect(() => {
    if (activeSublistId && isLoadingSublist) return;
    const key = `${activeList.id}_${activeSublistId || 'principal'}_${activeSupplier?.id || ''}`;
    const quoteId = existingQuote?.id || null;
    const isNewContext = lastLoadedQuoteKeyRef.current !== key;
    const isInitialQuoteLoad = !lastLoadedQuoteIdRef.current && !!quoteId;

    if (isNewContext || isInitialQuoteLoad) {
      lastLoadedQuoteKeyRef.current = key;
      lastLoadedQuoteIdRef.current = quoteId;

      if (existingQuote && existingQuote.itens) {
        const currentProductIds = new Set(listProducts.map((p) => p.id));
        const sanitized: Record<string, QuoteItemResponse> = {};
        Object.entries(existingQuote.itens).forEach(([k, val]) => {
          if (currentProductIds.size > 0 && !currentProductIds.has(k)) {
            return;
          }
          const b = (val.ma || '').trim();
          sanitized[k] = {
            ...val,
            ma:
              b &&
              b.toLowerCase() !== 'principal' &&
              b.toLowerCase() !== (activeList.fabrica || '').toLowerCase()
                ? b
                : '',
          };
        });
        setQuoteItems(sanitized);
        setPrazoEntrega(existingQuote.prazoEntrega || '24 a 48 horas');
        setCondicoesPagamento(existingQuote.condicoesPagamento || '28 DDL');
        setFrete(existingQuote.frete || 'CIF (Incluso)');
        setObservacoesGerais(existingQuote.observacoesGerais || '');
      } else {
        // Pre-initialize empty items with requested quantities (starting with 1) and empty brand
        const initial: Record<string, QuoteItemResponse> = {};
        listProducts.forEach((p) => {
          initial[p.id] = {
            precoUnitario: 0,
            quantidade: 1,
            ma: '',
            observacao: '',
          };
        });
        setQuoteItems(initial);
        setPrazoEntrega('24 a 48 horas');
        setCondicoesPagamento('28 DDL');
        setFrete('CIF (Incluso)');
        setObservacoesGerais('');
      }
    }
  }, [existingQuote, activeSupplier?.id, activeList.id, activeSublistId, isLoadingSublist, listProducts]);

  const triggerAutoSave = useCallback(
    (itemsToSave: Record<string, QuoteItemResponse>) => {
      if (!activeSupplier || !activeList?.id) return;
      const currentProductIds = new Set(listProducts.map((p) => p.id));
      if (activeSublistId && currentProductIds.size === 0) return;
      const activeListQuoteItems: Record<string, QuoteItemResponse> = {};
      for (const [k, v] of Object.entries(itemsToSave)) {
        if (currentProductIds.size === 0 || currentProductIds.has(k)) {
          activeListQuoteItems[k] = v;
        }
      }
      const hasPrices = Object.values(activeListQuoteItems).some(
        (i) => Number(i.precoUnitario) > 0
      );
      const newQuote: SupplierQuote = {
        id: existingQuote ? existingQuote.id : `quote-${Date.now()}`,
        listaId: activeList.id,
        fornecedorId: activeSupplier.id,
        itens: activeListQuoteItems,
        status: hasPrices ? 'respondido' : 'pendente',
        preenchidoPor: 'empresa',
        prazoEntrega: prazoEntrega || '24 a 48 horas',
        condicoesPagamento: condicoesPagamento || '28 DDL',
        frete: frete || 'CIF (Incluso)',
        observacoesGerais: observacoesGerais || '',
        atualizadoEm: new Date().toISOString(),
      };
      onSaveQuote(newQuote);
    },
    [
      activeSupplier,
      activeList.id,
      activeSublistId,
      listProducts,
      existingQuote,
      prazoEntrega,
      condicoesPagamento,
      frete,
      observacoesGerais,
      onSaveQuote,
    ]
  );

  // Handle item change with debounced auto-save (smooth typing without flickering or letter disappearing)
  const handleItemFieldChange = (
    productId: string,
    field: keyof QuoteItemResponse,
    value: any
  ) => {
    setQuoteItems((prev) => {
      const current = prev[productId] || {
        precoUnitario: 0,
        quantidade: 1,
        ma: '',
      };
      const updated = {
        ...prev,
        [productId]: {
          ...current,
          [field]: value,
        },
      };

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        triggerAutoSave(updated);
      }, 500);

      return updated;
    });
  };

  const handleFieldBlur = () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      triggerAutoSave(latestQuoteItemsRef.current);
    }
  };

  // Keyboard navigation: Enter moves to next input (Preço -> Qtd -> Marca -> Obs.: -> Próximo Card)
  const handleInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    cardIndex: number,
    fieldIndex: number // 0: Preço, 1: Qtd, 2: Marca, 3: Obs.:
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const nextField = e.shiftKey ? fieldIndex - 1 : fieldIndex + 1;
      let targetCard = cardIndex;
      let targetField = nextField;

      if (nextField > 3) {
        // Move to first field (Preço) of next card
        targetCard = cardIndex + 1;
        targetField = 0;
      } else if (nextField < 0) {
        // Move to last field (Obs.:) of previous card
        targetCard = cardIndex - 1;
        targetField = 3;
      }

      if (targetCard < 0) return;
      if (targetCard >= disputaDisplayedProducts.length) {
        if (disputaHasMoreToShow) {
          void loadDisputaPage('more');
        }
        return;
      }

      const nextInput = document.querySelector<HTMLInputElement>(
        `[data-nav-input="${targetCard}-${targetField}"]`
      );

      if (nextInput) {
        nextInput.focus();
        setTimeout(() => {
          try {
            nextInput.select();
            if ('setSelectionRange' in nextInput) {
              nextInput.setSelectionRange(0, nextInput.value.length);
            }
          } catch {}
        }, 20);
        try {
          nextInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch {}
      }
    }
  };

  // Quoted count - apenas produtos que pertencem à lista ativa
  const quotedCount = useMemo(() => {
    if (!listProducts || listProducts.length === 0) return 0;
    const currentProductIds = new Set(listProducts.map((p) => p.id));
    return Object.entries(quoteItems).filter(
      ([pId, i]) => currentProductIds.has(pId) && Number(i.precoUnitario) > 0
    ).length;
  }, [quoteItems, listProducts]);

  // Quotes for this list (for Disputa tab) - sorted by latest and merged by supplier
  const quotesForList = useMemo(() => {
    if (!activeList?.id) return [];
    const map = new Map<string, SupplierQuote>();
    // Sort quotes by atualizadoEm descending so the newest/most complete comes first
    const sorted = [...quotes]
      .filter((q) => q.listaId === activeList.id)
      .sort((a, b) => {
        const tA = a.atualizadoEm ? new Date(a.atualizadoEm).getTime() : 0;
        const tB = b.atualizadoEm ? new Date(b.atualizadoEm).getTime() : 0;
        return tB - tA;
      });

    sorted.forEach((q) => {
      if (!map.has(q.fornecedorId)) {
        map.set(q.fornecedorId, q);
      } else {
        const existing = map.get(q.fornecedorId)!;
        const mergedItens = mergeQuoteItems(existing.itens, q.itens);
        map.set(q.fornecedorId, { ...existing, itens: mergedItens });
      }
    });

    return Array.from(map.values());
  }, [quotes, activeList?.id]);

  // Group winning/selected products by supplier for the current active list (for Listas de Pedidos tab)
  const { wonProductsBySupplier, unquotedProducts } = useMemo(() => {
    const wonMap: Record<
      string,
      Array<{
        product: ProductItem;
        price: number;
        ma?: string;
        supplierQty: number;
        allocatedQty?: number;
        isManualChoice: boolean;
        isLowestPrice: boolean;
        isSplitOrder: boolean;
        splitCount: number;
        quote: SupplierQuote;
      }>
    > = {};

    const unquoted: ProductItem[] = [];
    const manualWinnersMap = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});

    listProducts.forEach((p) => {
      // Find all quotes for this product with precoUnitario > 0
      const validQuotes: Array<{
        quote: SupplierQuote;
        supplierId: string;
        price: number;
        ma?: string;
        supplierQty: number;
      }> = [];

      quotesForList.forEach((q) => {
        const resp = getProductQuoteResponse(q, p, listProducts);
        const price = Number(resp?.precoUnitario) || 0;
        if (price > 0) {
          validQuotes.push({
            quote: q,
            supplierId: q.fornecedorId,
            price,
            ma: resp?.ma,
            supplierQty: Number(resp?.quantidade) || 1,
          });
        }
      });

      if (validQuotes.length === 0) {
        unquoted.push(p);
        return;
      }

      const minPrice = Math.min(...validQuotes.map((v) => v.price));
      const lowestQuote = validQuotes.find((v) => v.price === minPrice);

      const manualAllocations = getProductManualAllocations(p, manualWinnersMap[p.id]);
      const matchedAllocations = manualAllocations
        .map((alloc) => {
          const qItem = validQuotes.find((v) => v.supplierId === alloc.supplierId);
          return qItem ? { alloc, qItem } : null;
        })
        .filter((x): x is { alloc: NonNullable<typeof manualAllocations[number]>; qItem: typeof validQuotes[number] } => x !== null);

      if (matchedAllocations.length > 0) {
        const isSplitOrder = matchedAllocations.length > 1;
        matchedAllocations.forEach(({ alloc, qItem }) => {
          const sId = qItem.supplierId;
          if (!wonMap[sId]) {
            wonMap[sId] = [];
          }
          wonMap[sId].push({
            product: p,
            price: qItem.price,
            ma: qItem.ma,
            supplierQty: qItem.supplierQty,
            allocatedQty: alloc.quantidadeCompra,
            isManualChoice: true,
            isLowestPrice: qItem.price === minPrice,
            isSplitOrder,
            splitCount: matchedAllocations.length,
            quote: qItem.quote,
          });
        });
      } else if (lowestQuote) {
        const sId = lowestQuote.supplierId;
        if (!wonMap[sId]) {
          wonMap[sId] = [];
        }
        wonMap[sId].push({
          product: p,
          price: lowestQuote.price,
          ma: lowestQuote.ma,
          supplierQty: lowestQuote.supplierQty,
          allocatedQty: p.quantidadePedido,
          isManualChoice: false,
          isLowestPrice: true,
          isSplitOrder: false,
          splitCount: 1,
          quote: lowestQuote.quote,
        });
      }
    });

    return { wonProductsBySupplier: wonMap, unquotedProducts: unquoted };
  }, [listProducts, quotesForList]);

  // Suppliers who won or were selected for at least one product
  const suppliersWithWonItems = useMemo(() => {
    return suppliers.filter((s) => wonProductsBySupplier[s.id]?.length > 0);
  }, [suppliers, wonProductsBySupplier]);

  // Active selected supplier in the Listas subtab
  const activeOrderSupplier = useMemo(() => {
    if (selectedOrderSupplierId && suppliers.some((s) => s.id === selectedOrderSupplierId)) {
      return suppliers.find((s) => s.id === selectedOrderSupplierId)!;
    }
    if (suppliersWithWonItems.length > 0) {
      return suppliersWithWonItems[0];
    }
    return suppliers[0] || null;
  }, [selectedOrderSupplierId, suppliers, suppliersWithWonItems]);

  const wonItemsForActiveSupplier = useMemo(() => {
    if (!activeOrderSupplier) return [];
    return wonProductsBySupplier[activeOrderSupplier.id] || [];
  }, [activeOrderSupplier, wonProductsBySupplier]);

  const resolveOrderItemQty = useCallback(
    (
      item: {
        product: ProductItem;
        supplierQty: number;
        allocatedQty?: number;
        isSplitOrder?: boolean;
      },
      supplierId: string
    ): number => {
      const pairKey = `${item.product.id}__${supplierId}`;
      if (orderQuantities[pairKey] !== undefined) {
        return Math.max(0, Number(orderQuantities[pairKey]) || 0);
      }
      if (item.allocatedQty !== undefined) {
        return Math.max(0, Number(item.allocatedQty) || 0);
      }
      if (!item.isSplitOrder && orderQuantities[item.product.id] !== undefined) {
        return Math.max(0, Number(orderQuantities[item.product.id]) || 0);
      }
      if (!item.isSplitOrder && item.product.quantidadePedido !== undefined) {
        return Math.max(0, Number(item.product.quantidadePedido) || 0);
      }
      return Math.max(0, Number(item.supplierQty) || 0);
    },
    [orderQuantities]
  );

  const totalOrderValue = useMemo(() => {
    if (!activeOrderSupplier) return 0;
    return wonItemsForActiveSupplier.reduce((sum, item) => {
      const qty = resolveOrderItemQty(item, activeOrderSupplier.id);
      return sum + item.price * Math.max(0, qty);
    }, 0);
  }, [wonItemsForActiveSupplier, activeOrderSupplier, resolveOrderItemQty]);

  const persistAllocationQuantity = useCallback(
    (
      productId: string,
      supplierId: string,
      nextQty: number,
      immediate: boolean,
      supplierMeta?: { supplierName?: string; price?: number },
      alsoUpdateLegacyProductQty?: boolean
    ) => {
      const pairKey = `${productId}__${supplierId}`;
      const cleanQty = Math.max(0, isNaN(nextQty) ? 0 : nextQty);

      setOrderQuantities((prev) => {
        const updated: Record<string, number> = {
          ...prev,
          [pairKey]: cleanQty,
          ...(alsoUpdateLegacyProductQty ? { [productId]: cleanQty } : {}),
        };
        if (activeList?.id) {
          setLocal(`app_compras_order_qty_${activeList.id}`, updated);
        }
        return updated;
      });

      dirtyAllocKeysRef.current.add(pairKey);
      if (allocSaveTimeoutsRef.current[pairKey]) {
        clearTimeout(allocSaveTimeoutsRef.current[pairKey]);
      }

      const flush = async () => {
        try {
          if (onUpdateSupplierAllocationQty) {
            await onUpdateSupplierAllocationQty(productId, supplierId, cleanQty, supplierMeta);
          } else if (alsoUpdateLegacyProductQty) {
            await onUpdateProductOrderQty?.(productId, cleanQty);
          }
        } finally {
          setTimeout(() => {
            dirtyAllocKeysRef.current.delete(pairKey);
          }, 400);
        }
      };

      if (immediate) {
        flush();
      } else {
        allocSaveTimeoutsRef.current[pairKey] = setTimeout(flush, 300);
      }
    },
    [activeList?.id, onUpdateSupplierAllocationQty, onUpdateProductOrderQty]
  );

  const handleUpdateOrderQty = (productId: string, delta: number) => {
    if (!activeOrderSupplier) return;
    const wonItem = wonItemsForActiveSupplier.find((item) => item.product.id === productId);
    if (!wonItem) return;
    const current = resolveOrderItemQty(wonItem, activeOrderSupplier.id);
    const next = Math.max(0, current + delta);
    persistAllocationQuantity(
      productId,
      activeOrderSupplier.id,
      next,
      true,
      { supplierName: activeOrderSupplier.nome, price: wonItem.price },
      !wonItem.isSplitOrder
    );
  };

  const handleSetOrderQty = (productId: string, val: number) => {
    if (!activeOrderSupplier) return;
    const wonItem = wonItemsForActiveSupplier.find((item) => item.product.id === productId);
    const next = Math.max(0, val);
    persistAllocationQuantity(
      productId,
      activeOrderSupplier.id,
      next,
      false,
      wonItem ? { supplierName: activeOrderSupplier.nome, price: wonItem.price } : undefined,
      !wonItem?.isSplitOrder
    );
  };

  const handleSendOrderWhatsApp = () => {
    if (!activeOrderSupplier) return;
    const phone = activeOrderSupplier.telefone.replace(/\D/g, '');
    let msg = `*PEDIDO DE COMPRA - ${activeList.fabrica.toUpperCase()}*\n`;
    msg += `Fornecedor: ${activeOrderSupplier.nome}\n`;
    msg += `Contato: ${activeOrderSupplier.contatoNome || 'Vendas'}\n\n`;
    msg += `Olá! Segue a relação de itens aprovados para faturamento:\n\n`;

    let lineNum = 0;
    wonItemsForActiveSupplier.forEach((item) => {
      const qty = resolveOrderItemQty(item, activeOrderSupplier.id);
      if (qty > 0) {
        lineNum += 1;
        const sub = item.price * qty;
        msg += `${lineNum}. *${item.product.nome}*\n`;
        msg += `   • Qtd a comprar: ${qty} ${item.product.unidade}\n`;
        msg += `   • Preço cotado: ${formatCurrency(item.price)}/${item.product.unidade}\n`;
        if (item.ma) msg += `   • Marca: ${item.ma}\n`;
        msg += `   • Subtotal: ${formatCurrency(sub)}\n\n`;
      }
    });

    msg += `*VALOR TOTAL DO PEDIDO: ${formatCurrency(totalOrderValue)}*\n\n`;
    msg += `Favor confirmar o recebimento e o prazo de entrega deste pedido. Obrigado!`;

    const url = `https://wa.me/55${phone}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  const handleCopyOrderSummary = () => {
    if (!activeOrderSupplier) return;
    let msg = `*PEDIDO DE COMPRA - ${activeList.fabrica.toUpperCase()}*\n`;
    msg += `Fornecedor: ${activeOrderSupplier.nome}\n`;
    msg += `Contato: ${activeOrderSupplier.contatoNome || 'Vendas'} (${activeOrderSupplier.telefone})\n\n`;
    msg += `ITENS DO PEDIDO:\n`;

    let lineNum = 0;
    wonItemsForActiveSupplier.forEach((item) => {
      const qty = resolveOrderItemQty(item, activeOrderSupplier.id);
      if (qty > 0) {
        lineNum += 1;
        const sub = item.price * qty;
        msg += `${lineNum}. ${item.product.nome}\n`;
        msg += `   Qtd: ${qty} ${item.product.unidade} | Unit: ${formatCurrency(item.price)} | Subtotal: ${formatCurrency(sub)}\n`;
        if (item.ma) msg += `   Marca: ${item.ma}\n`;
      }
    });

    msg += `\n*VALOR TOTAL:* ${formatCurrency(totalOrderValue)}\n`;
    navigator.clipboard.writeText(msg);
    setCopiedOrderText(true);
    setTimeout(() => setCopiedOrderText(false), 2000);
  };

  const handleOpenOrderPrintModal = () => {
    if (!activeOrderSupplier) return;
    const baseQuote = wonItemsForActiveSupplier[0]?.quote || existingQuote || {
      id: `order-${Date.now()}`,
      listaId: activeList.id,
      fornecedorId: activeOrderSupplier.id,
      itens: {},
      status: 'respondido' as const,
      atualizadoEm: new Date().toISOString(),
    };

    const quoteWithCustomQuantities: SupplierQuote = {
      ...baseQuote,
      fornecedorId: activeOrderSupplier.id,
      itens: Object.fromEntries(
        wonItemsForActiveSupplier.map((item) => {
          const qty = resolveOrderItemQty(item, activeOrderSupplier.id);
          return [
            item.product.id,
            {
              precoUnitario: item.price,
              quantidade: qty,
              ma: (item.ma || '').trim(),
            },
          ];
        })
      ),
    };

    onOpenPrintModal(quoteWithCustomQuantities, activeOrderSupplier, activeList, true);
  };

  // Save current quote
  const handleSaveCurrentQuote = () => {
    if (!activeSupplier) return;

    const currentProductIds = new Set(listProducts.map((p) => p.id));
    const activeListQuoteItems: Record<string, QuoteItemResponse> = {};
    for (const [k, v] of Object.entries(quoteItems)) {
      if (currentProductIds.size === 0 || currentProductIds.has(k)) {
        activeListQuoteItems[k] = v;
      }
    }

    const newQuote: SupplierQuote = {
      id: existingQuote ? existingQuote.id : `quote-${Date.now()}`,
      listaId: activeList.id,
      fornecedorId: activeSupplier.id,
      itens: activeListQuoteItems,
      status: quotedCount > 0 ? 'respondido' : 'pendente',
      preenchidoPor: 'empresa',
      prazoEntrega,
      condicoesPagamento,
      frete,
      observacoesGerais,
      atualizadoEm: new Date().toISOString(),
    };

    onSaveQuote(newQuote);
    setIsSavedRecently(true);
    setTimeout(() => setIsSavedRecently(false), 2000);
  };

  const getProductPhoto = (p?: ProductItem | null) => resolveProductImage(p, catalog, products);

  const openExternalUrl = (url: string) => {
    try {
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win || win.closed || typeof win.closed === 'undefined') {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch {
      window.location.href = url;
    }
  };

  const supplierQuoteLink = activeSupplier
    ? generateSupplierQuoteLink(
        activeSupplier.id,
        activeList.id,
        activeSupplier.tokenAcesso || 'tok-default',
        {
          supplier: activeSupplier,
          list: activeList,
          products: listProducts,
        }
      )
    : '';

  const handleCopyLink = async () => {
    if (!supplierQuoteLink || !activeSupplier || !activeList) return;

    const hasExistingPrices = Boolean(
      existingQuote &&
      Object.values(existingQuote.itens || {}).some((i) => Number(i.precoUnitario) > 0)
    );

    // Sincroniza ativamente em background sem bloquear, substituindo lista pendente no servidor
    syncPortalDataToServer({
      supplier: activeSupplier,
      list: activeList,
      products: listProducts,
      quote: hasExistingPrices ? existingQuote : null,
      replaceForList: true,
    }).catch(() => {});
    saveDocument('suppliers', STORAGE_KEYS.SUPPLIERS, activeSupplier).catch(() => {});
    saveDocument('lists', STORAGE_KEYS.LISTS, activeList).catch(() => {});

    const success = await copyTextToClipboard(supplierQuoteLink);
    if (success) {
      setCopiedLink(true);
      setCopyToast('Link da cotação copiado com sucesso! Você pode colar em qualquer navegador para testar.');
      setTimeout(() => setCopiedLink(false), 2500);
      setTimeout(() => setCopyToast(null), 3500);
    }
  };

  const handleOpenDirectLink = () => {
    if (!supplierQuoteLink || !activeSupplier || !activeList) return;

    const hasExistingPrices = Boolean(
      existingQuote &&
      Object.values(existingQuote.itens || {}).some((i) => Number(i.precoUnitario) > 0)
    );

    // Sincroniza em background sem delay assíncrono para não ser bloqueado por popup blocker
    syncPortalDataToServer({
      supplier: activeSupplier,
      list: activeList,
      products: listProducts,
      quote: hasExistingPrices ? existingQuote : null,
      replaceForList: true,
    }).catch(() => {});
    saveDocument('suppliers', STORAGE_KEYS.SUPPLIERS, activeSupplier).catch(() => {});
    saveDocument('lists', STORAGE_KEYS.LISTS, activeList).catch(() => {});

    setCopyToast('Abrindo link da cotação em nova aba...');
    setTimeout(() => setCopyToast(null), 2500);

    // Abre imediatamente na thread do clique do usuário
    openExternalUrl(supplierQuoteLink);
  };

  const handleOpenWhatsApp = () => {
    if (!activeSupplier || !activeList) return;

    const hasExistingPrices = Boolean(
      existingQuote &&
      Object.values(existingQuote.itens || {}).some((i) => Number(i.precoUnitario) > 0)
    );

    // Sincroniza em background
    syncPortalDataToServer({
      supplier: activeSupplier,
      list: activeList,
      products: listProducts,
      quote: hasExistingPrices ? existingQuote : null,
      replaceForList: true,
    }).catch(() => {});
    saveDocument('suppliers', STORAGE_KEYS.SUPPLIERS, activeSupplier).catch(() => {});
    saveDocument('lists', STORAGE_KEYS.LISTS, activeList).catch(() => {});

    const msg = buildWhatsAppQuoteMessage(
      activeSupplier.nome,
      activeList.fabrica,
      listProducts.length,
      supplierQuoteLink,
      activeSupplier.email,
      activeSupplier.senha || 'forn#2026'
    );

    const url = buildWhatsAppQuoteUrl(activeSupplier.telefone, msg);

    setCopyToast('Abrindo WhatsApp para enviar a cotação...');
    setTimeout(() => setCopyToast(null), 3000);

    // Abre imediatamente sem await prévio para garantir sucesso em qualquer navegador
    openExternalUrl(url);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full h-full bg-slate-50 dark:bg-slate-950 overflow-hidden relative transition-colors">
      {/* Top Header - FIXO NO TOPO */}
      <div className="shrink-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-white px-4 py-3 shadow-2xs w-full min-w-0 transition-colors">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={onBackToList}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title="Voltar para a Lista"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight leading-tight text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>Cotações</span>
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">Lançamento e envio para fornecedores.</p>
            </div>
          </div>

          {/* Top header buttons removed per user request */}
        </div>

        {/* Sub Tabs: $ Cotar, 🏆 Disputa (n), 📑 Pedidos (n) */}
        <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <button
            onClick={() => handleSelectSubTab('cotar')}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
              subTab === 'cotar'
                ? 'bg-blue-100 text-blue-700 border-blue-200 shadow-2xs dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700/60'
                : 'bg-slate-100 text-slate-700 border-transparent hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>Cotar</span>
          </button>

          <button
            onClick={() => handleSelectSubTab('disputa')}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
              subTab === 'disputa'
                ? 'bg-blue-100 text-blue-700 border-blue-200 shadow-2xs dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700/60'
                : 'bg-slate-100 text-slate-700 border-transparent hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Trophy className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Disputa</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-emerald-500 text-white">
              {quotesForList.length}
            </span>
          </button>

          <button
            onClick={() => handleSelectSubTab('listas')}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
              subTab === 'listas'
                ? 'bg-blue-100 text-blue-700 border-blue-200 shadow-2xs dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700/60'
                : 'bg-slate-100 text-slate-700 border-transparent hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-300" />
            <span>Pedidos</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-blue-500 text-white">
              {listProducts.length}
            </span>
          </button>
        </div>
      </div>

      {/* Main Content Area - ROLAGEM SUAVE COM CABEÇALHO FIXO */}
      <div
        ref={contentScrollRef}
        className="flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] p-4 space-y-4 max-w-3xl w-full mx-auto pb-28"
      >
        {/* SUBTAB 1: COTAR */}
        {subTab === 'cotar' && (
          <>
            {/* Card 1: COTAÇÃO e LISTA */}
            <div className="relative z-20 p-3.5 sm:p-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-2xs transition-colors">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <span className="w-[82px] shrink-0 text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0"></span>
                  Cotação:
                </span>

                <div className="relative flex-1 min-w-0">
                  <select
                    value={activeListId}
                    onChange={(e) => onSelectList(e.target.value)}
                    className="w-full py-2.5 px-3 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-slate-100 appearance-none pr-8 cursor-pointer focus:outline-hidden transition-colors"
                  >
                    {lists.length === 0 ? (
                      <option value="" className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">
                        Nenhuma lista cadastrada
                      </option>
                    ) : (
                      lists.map((l) => (
                        <option
                          key={l.id}
                          value={l.id}
                          className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {l.nome || l.fabrica}
                        </option>
                      ))
                    )}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Sublista Dropdown */}
              {(onSelectSublist || onOpenSublists) && (
                <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5 sm:gap-3">
                  <span className="w-[82px] shrink-0 text-[11px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    Lista:
                  </span>

                  <div className="relative flex-1 min-w-0" ref={sublistDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setIsSublistDropdownOpen((prev) => !prev)}
                      className={`w-full py-2.5 px-3 rounded-2xl border text-sm font-bold flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                        activeSublist
                          ? 'bg-indigo-50/90 dark:bg-indigo-950/60 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/60 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-100'
                          : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {activeSublist ? (
                          <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        ) : (
                          <CheckSquare className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">
                          {activeSublist
                            ? activeSublist.nome
                            : `Lista principal (${activeList?.fabrica || 'Atual'})`}
                        </span>
                        {!activeSublist && sublists.length > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 text-[10px] font-black shrink-0">
                            {sublists.length} {sublists.length === 1 ? 'sublista' : 'sublistas'}
                          </span>
                        ) : null}
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                          isSublistDropdownOpen ? 'rotate-180' : ''
                        } ${activeSublist ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'}`}
                      />
                    </button>

                    {isSublistDropdownOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                        <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            Cotar produtos de
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 truncate max-w-[140px]">
                            {activeList?.fabrica || ''}
                          </span>
                        </div>

                        <div className="p-1 space-y-0.5 max-h-64 overflow-y-auto">
                          {sublists.length === 0 ? (
                            <div className="px-3 py-3 text-center text-[11px] font-medium text-slate-400 dark:text-slate-500">
                              Nenhuma sublista salva ainda.
                            </div>
                          ) : (
                            sublists.map((sub) => {
                              const isSelected = activeSublistId === sub.id;
                              const daysLeft = getDaysRemaining(sub.expiresAtIso);
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectSublist?.(sub.id);
                                    setIsSublistDropdownOpen(false);
                                  }}
                                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-200 font-bold'
                                      : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <div
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                      isSelected
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400'
                                    }`}
                                  >
                                    <Layers className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs font-bold leading-tight truncate">
                                      {sub.nome}
                                    </div>
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                                      {sub.itemCount} produto{sub.itemCount === 1 ? '' : 's'} · {daysLeft}d restante{daysLeft === 1 ? '' : 's'}
                                    </div>
                                  </div>
                                  {isSelected && (
                                    <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>

                        {onOpenSublists && (
                          <div className="px-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => {
                                setIsSublistDropdownOpen(false);
                                onOpenSublists();
                              }}
                              className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Layers className="w-3.5 h-3.5" />
                              <span>Gerenciar / Nova sublista</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Card 2: Fornecedor Selecionado + Acesso Exclusivo e Sigiloso (unificado) */}
            <div className="p-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-2xs transition-colors">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-blue-700 dark:text-blue-400 leading-tight">
                    Você está cotando como:
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 whitespace-nowrap shrink-0">
                  {quotedCount} de {listProducts.length} cotados
                </span>
              </div>

              {enabledSuppliers.length > 0 ? (
                <>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <select
                        value={activeSupplier?.id || ''}
                        onChange={(e) => setSelectedSupplierId(e.target.value)}
                        className="w-full p-3 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-slate-100 appearance-none pr-8 cursor-pointer focus:outline-hidden transition-colors"
                      >
                        {enabledSuppliers.map((s) => (
                          <option
                            key={s.id}
                            value={s.id}
                            className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {s.nome}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={onOpenNewSupplier}
                        className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 dark:hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
                        title="Cadastrar Novo Fornecedor"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {activeSupplier && (
                    <div className="mt-2.5 flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 flex-wrap">
                      <span className="text-emerald-600 dark:text-emerald-400">📞 {activeSupplier.telefone}</span>
                      <span>•</span>
                      <span>{activeSupplier.contatoNome}</span>
                      <span className="ml-auto text-[10px] text-blue-700 dark:text-blue-300 font-bold bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md border border-blue-100 dark:border-blue-800/60">
                        Habilitado para {activeList.fabrica}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-xs">
                  <div className="font-bold mb-1 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                    Nenhum fornecedor habilitado para a fábrica {activeList.fabrica}
                  </div>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300/90 mb-2 leading-relaxed">
                    Esta lista ainda não possui fornecedores habilitados. Você pode editar a lista agora e selecionar os fornecedores que vendem produtos desta fábrica.
                  </p>
                  <button
                    onClick={onManageLists}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                  >
                    Gerenciar / Habilitar Fornecedores da Lista
                  </button>
                </div>
              )}

              {/* Ações e Acesso Exclusivo do Fornecedor (integrado no mesmo card) */}
              {activeSupplier && (
                <div className="mt-3 space-y-3">
                  {/* 4 Action Buttons: Copiar Link, Abrir Link, WhatsApp, Ver Portal */}
                  {(() => {
                    const whatsappUrl = activeSupplier && activeList
                      ? buildWhatsAppQuoteUrl(
                          activeSupplier.telefone,
                          buildWhatsAppQuoteMessage(
                            activeSupplier.nome,
                            activeList.fabrica,
                            listProducts.length,
                            supplierQuoteLink,
                            activeSupplier.email,
                            activeSupplier.senha || 'forn#2026'
                          )
                        )
                      : '#';

                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {/* Copiar Link */}
                        <button
                          type="button"
                          onClick={handleCopyLink}
                          className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                          title="Copiar link da cotação para a área de transferência"
                        >
                          {copiedLink ? (
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <Copy className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          )}
                          <span>{copiedLink ? 'Link Copiado!' : 'Copiar Link'}</span>
                        </button>

                        {/* Abrir Link em Nova Aba */}
                        <a
                          href={supplierQuoteLink || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            if (!supplierQuoteLink) {
                              e.preventDefault();
                              return;
                            }
                            handleOpenDirectLink();
                          }}
                          className="py-2.5 px-3 rounded-xl border border-blue-200 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-800 dark:text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs text-center"
                          title="Abrir o link direto do fornecedor em uma nova aba do navegador"
                        >
                          <ExternalLink className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Abrir Link</span>
                        </a>

                        {/* WhatsApp */}
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            if (!whatsappUrl || whatsappUrl === '#') {
                              e.preventDefault();
                              return;
                            }
                            handleOpenWhatsApp();
                          }}
                          className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs text-center"
                          title="Enviar cotação e dados de login para o WhatsApp do fornecedor"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>WhatsApp</span>
                        </a>

                        {/* Ver Portal do Fornecedor */}
                        <button
                          type="button"
                          onClick={() => onOpenPortalModal(activeSupplier, activeList)}
                          className="py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-black dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
                          title="Simular visualização do portal dentro do sistema"
                        >
                          <Eye className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>Ver Portal</span>
                        </button>
                      </div>
                    );
                  })()}

                  {/* Feedback Toast Notification */}
                  {copyToast && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in duration-200">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-medium">{copyToast}</span>
                    </div>
                  )}

                  <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <Lock className="w-4 h-4" />
                        </div>
                        <h3 className="text-xs font-black text-slate-900 dark:text-slate-100 leading-snug">
                          Acesso Exclusivo e Sigiloso deste FORNECEDOR.
                        </h3>
                      </div>

                      <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4" />
                      </div>
                    </div>

                    <div className="bg-blue-50/50 dark:bg-slate-950 p-3 rounded-2xl border border-blue-100 dark:border-slate-800 text-xs font-mono space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          <strong className="text-slate-900 dark:text-slate-100">E-MAIL DE ACESSO:</strong> {activeSupplier.email}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await copyTextToClipboard(activeSupplier.email);
                            setCopiedEmail(true);
                            setTimeout(() => setCopiedEmail(false), 2000);
                          }}
                          className="text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-bold ml-2 underline cursor-pointer shrink-0"
                        >
                          {copiedEmail ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          <strong className="text-slate-900 dark:text-slate-100">SENHA DE ACESSO:</strong> {activeSupplier.senha || 'forn#2026'}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await copyTextToClipboard(activeSupplier.senha || 'forn#2026');
                            setCopiedSenha(true);
                            setTimeout(() => setCopiedSenha(false), 2000);
                          }}
                          className="text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-bold ml-2 underline cursor-pointer shrink-0"
                        >
                          {copiedSenha ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Table / Cards of Products to Price */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {activeSublist
                    ? `Produtos da Sublista: ${activeSublist.nome} (${listProducts.length} itens)`
                    : `Produtos da Lista (${listProducts.length} itens)`}
                </span>
              </div>

              {(activeSublist && isLoadingSublist) || (disputaIsLoadingInitial && disputaDisplayedProducts.length === 0) ? (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span>Carregando produtos da lista...</span>
                </div>
              ) : disputaDisplayedProducts.length === 0 ? (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 text-xs">
                  {activeSublist
                    ? `Nenhum produto cadastrado na sublista ${activeSublist.nome}. Volte para a aba LISTA para adicionar produtos.`
                    : `Nenhum produto cadastrado na lista ${activeList.nome}. Volte para a aba LISTA para cadastrar produtos.`}
                </div>
              ) : (
                disputaDisplayedProducts.map((p, idx) => {
                  const pConfig = PRIORITY_CONFIG[p.prioridade];
                  const itemResp = quoteItems[p.id] || {
                    precoUnitario: 0,
                    quantidade: 1,
                    ma: '',
                  };
                  const currentQty =
                    itemResp.quantidade !== undefined &&
                    itemResp.quantidade !== null &&
                    Number(itemResp.quantidade) > 0
                      ? itemResp.quantidade
                      : 1;
                  const subtotal = (Number(itemResp.precoUnitario) || 0) * (Number(currentQty) || 0);

                  return (
                    <div
                      key={p.id}
                      className="relative p-3 sm:p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs hover:border-blue-300 dark:hover:border-blue-700 transition-all space-y-2.5"
                    >
                      {/* Numeração sequencial discreta no canto superior esquerdo */}
                      <span
                        className="absolute -top-1.5 -left-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 ring-2 ring-white dark:ring-slate-900 text-[9.5px] font-black tabular-nums leading-none flex items-center justify-center shadow-2xs pointer-events-none select-none"
                        aria-hidden="true"
                      >
                        {idx + 1}
                      </span>

                      {/* Top: Product Image + Info + Subtotal */}
                      <div className="flex items-start gap-3">
                        {/* Lugar para Imagem do Produto */}
                        {(() => {
                          const productPhoto = getProductPhoto(p);
                          return (
                            <div
                              onClick={() => {
                                if (productPhoto) {
                                  setPreviewImage({ url: productPhoto, title: p.nome });
                                }
                              }}
                              className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden shadow-2xs relative group select-none ${
                                productPhoto
                                  ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:ring-2 hover:ring-blue-400'
                                  : 'border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60'
                              }`}
                              title={productPhoto ? 'Clique para ampliar a foto do produto' : 'Produto sem foto anexada'}
                            >
                              {productPhoto ? (
                                <>
                                  <img
                                    src={productPhoto}
                                    alt={p.nome}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover rounded-xl"
                                  />
                                  <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-xl">
                                    <Eye className="w-4 h-4 text-white drop-shadow" />
                                  </div>
                                </>
                              ) : (
                                <div className="flex flex-col items-center justify-center text-slate-300 dark:text-slate-600 p-1 text-center">
                                  <Package className="w-5 h-5 text-slate-300 dark:text-slate-600 stroke-[1.6]" />
                                  <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-1">
                                    Foto
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Product Info */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md ${pConfig.bgColor}`}
                            >
                              {pConfig.label} ({pConfig.letter})
                            </span>
                            {p.marca && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {p.marca}
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                            {p.nome}
                          </h4>
                        </div>

                        {/* Subtotal */}
                        {subtotal > 0 && (
                          <div className="text-right shrink-0">
                            <span className="text-[9.5px] uppercase font-bold text-slate-400 dark:text-slate-500 block">
                              Total
                            </span>
                            <span className="text-xs sm:text-sm font-black text-emerald-700 dark:text-emerald-400">
                              {formatCurrency(subtotal)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Inputs Linha 1: Preço e Qtd */}
                      <div className="grid grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 items-end">
                        {/* Preço com máscara e alinhamento à direita */}
                        <div className="col-span-7 sm:col-span-8">
                          <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                            Preço
                          </label>
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 dark:text-slate-500 pointer-events-none select-none">
                              R$
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0,00"
                              data-nav-input={`${idx}-0`}
                              value={formatBRLInput(itemResp.precoUnitario)}
                              onFocus={(e) => {
                                const target = e.currentTarget;
                                setTimeout(() => {
                                  try {
                                    target.select();
                                  } catch {}
                                }, 50);
                              }}
                              onClick={(e) => {
                                const target = e.currentTarget;
                                setTimeout(() => {
                                  try {
                                    target.select();
                                  } catch {}
                                }, 50);
                              }}
                              onKeyDown={(e) => handleInputKeyDown(e, idx, 0)}
                              onChange={(e) => {
                                const val = parseBRLInput(e.target.value);
                                handleItemFieldChange(p.id, 'precoUnitario', val);
                              }}
                              className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-blue-600 dark:focus:border-blue-500 text-xs font-black text-slate-900 dark:text-slate-100 text-right outline-hidden bg-slate-50/50 dark:bg-slate-800/80 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                            />
                          </div>
                        </div>

                        {/* Qtd (sempre inicia com 1) */}
                        <div className="col-span-5 sm:col-span-4">
                          <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                            Qtd
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="1"
                            data-nav-input={`${idx}-1`}
                            value={currentQty}
                            onFocus={(e) => {
                              const target = e.currentTarget;
                              setTimeout(() => {
                                try {
                                  target.select();
                                  target.setSelectionRange(0, target.value.length);
                                } catch {}
                              }, 30);
                            }}
                            onClick={(e) => {
                              const target = e.currentTarget;
                              setTimeout(() => {
                                try {
                                  target.select();
                                  target.setSelectionRange(0, target.value.length);
                                } catch {}
                              }, 30);
                            }}
                            onKeyDown={(e) => handleInputKeyDown(e, idx, 1)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                handleItemFieldChange(p.id, 'quantidade', '');
                                return;
                              }
                              const clean = raw.replace(',', '.');
                              if (/^\d*\.?\d*$/.test(clean)) {
                                handleItemFieldChange(p.id, 'quantidade', clean);
                              }
                            }}
                            onBlur={(e) => {
                              const raw = String(e.target.value).trim().replace(',', '.');
                              const num = parseFloat(raw);
                              if (isNaN(num) || num <= 0) {
                                handleItemFieldChange(p.id, 'quantidade', 1);
                              } else {
                                handleItemFieldChange(p.id, 'quantidade', num);
                              }
                            }}
                            className="w-full px-2 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-blue-600 dark:focus:border-blue-500 text-xs font-bold text-slate-900 dark:text-slate-100 text-center outline-hidden bg-slate-50/50 dark:bg-slate-800/80 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                          />
                        </div>
                      </div>

                      {/* Inputs Linha 2: Marca e Obs.: */}
                      <div className="grid grid-cols-12 gap-2 pt-1.5 items-end">
                        {/* Marca */}
                        <div className="col-span-6 sm:col-span-6">
                          <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                            Marca
                          </label>
                          <input
                            type="text"
                            placeholder=""
                            data-nav-input={`${idx}-2`}
                            value={itemResp.ma || ''}
                            onBlur={handleFieldBlur}
                            onKeyDown={(e) => handleInputKeyDown(e, idx, 2)}
                            onChange={(e) =>
                              handleItemFieldChange(p.id, 'ma', e.target.value)
                            }
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-blue-600 dark:focus:border-blue-500 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-hidden bg-slate-50/50 dark:bg-slate-800/80"
                          />
                        </div>

                        {/* Observação (Obs.:) */}
                        <div className="col-span-6 sm:col-span-6">
                          <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                            Obs.:
                          </label>
                          <input
                            type="text"
                            placeholder=""
                            data-nav-input={`${idx}-3`}
                            value={itemResp.observacao || ''}
                            onBlur={handleFieldBlur}
                            onKeyDown={(e) => handleInputKeyDown(e, idx, 3)}
                            onChange={(e) =>
                              handleItemFieldChange(p.id, 'observacao', e.target.value)
                            }
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-blue-600 dark:focus:border-blue-500 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-hidden bg-slate-50/50 dark:bg-slate-800/80"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Sentinela de rolagem infinita e indicador discreto de carregamento / fim da coleção */}
              {!disputaIsLoadingInitial && !(activeSublist && isLoadingSublist) && disputaDisplayedProducts.length > 0 && (
                <div
                  ref={disputaLoadMoreSentinelRef}
                  className="py-4 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400"
                >
                  {disputaIsLoadingMore ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                      <span>
                        Carregando mais produtos... ({disputaDisplayedProducts.length}
                        {disputaTotalForDisplay > disputaDisplayedProducts.length
                          ? ` de ${disputaTotalForDisplay}`
                          : ''}
                        )
                      </span>
                    </>
                  ) : disputaHasMoreToShow ? (
                    <button
                      type="button"
                      onClick={() => void loadDisputaPage('more')}
                      className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shadow-2xs"
                    >
                      Carregar mais produtos
                      {disputaTotalForDisplay > disputaDisplayedProducts.length
                        ? ` (${disputaTotalForDisplay - disputaDisplayedProducts.length} restantes)`
                        : ''}
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      Todos os {disputaDisplayedProducts.length}{' '}
                      {disputaDisplayedProducts.length === 1 ? 'produto carregado' : 'produtos carregados'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* SUBTAB 2: DISPUTA DE PREÇOS */}
        {subTab === 'disputa' && (
          <div className="space-y-4">
            <div className="p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/30 rounded-3xl border border-amber-200 dark:border-amber-800/60">
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  <h3 className="text-sm font-black text-amber-900 dark:text-amber-200 uppercase">
                    Disputa de Menor Preço - Fábrica {activeList.fabrica}
                  </h3>
                </div>
                {onRefreshQuotes && (
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    disabled={isRefreshing}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600/10 dark:bg-amber-500/20 hover:bg-amber-600/20 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 text-xs font-bold transition-all cursor-pointer border border-amber-300 dark:border-amber-700/70"
                    title="Atualizar cotações recebidas dos fornecedores"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>{isRefreshing ? 'Atualizando...' : 'Atualizar Cotações'}</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300/90">
                O fornecedor de menor preço é sempre identificado em <strong>1º lugar</strong>. Você pode clicar em <strong>"Escolher"</strong> em um, dois ou mais fornecedores para o mesmo produto e distribuir as quantidades entre eles.
              </p>
            </div>

            {/* Price Battle Matrix */}
            <div className="space-y-3">
              {disputaIsLoadingInitial && disputaDisplayedProducts.length === 0 ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600 dark:text-amber-400" />
                  <span>Carregando produtos da disputa...</span>
                </div>
              ) : disputaDisplayedProducts.length === 0 ? (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Nenhum produto disponível para disputa nesta lista.
                </div>
              ) : (
                disputaDisplayedProducts.map((p, prodIdx) => {
                // Collect only suppliers that actually quoted this product (precoUnitario > 0)
                // Deduplicate by supplierId to avoid multiple rows for same supplier
                const supplierQuotesMap = new Map<
                  string,
                  {
                    supplierId: string;
                    supplierName: string;
                    price: number;
                    ma?: string;
                    quantidade: number;
                    quoteId: string;
                  }
                >();

                quotesForList.forEach((q) => {
                  const resp = getProductQuoteResponse(q, p, listProducts);
                  const price = Number(resp?.precoUnitario) || 0;
                  if (price > 0) {
                    const sup = suppliers.find((s) => s.id === q.fornecedorId);
                    supplierQuotesMap.set(q.fornecedorId, {
                      supplierId: q.fornecedorId,
                      supplierName: sup?.nome || 'Fornecedor',
                      price,
                      ma: resp?.ma,
                      quantidade: Number(resp?.quantidade) || 1,
                      quoteId: q.id,
                    });
                  }
                });

                const quotedRows = Array.from(supplierQuotesMap.values());

                // Calculate automatic lowest price (winner classification ALWAYS preserved)
                const lowestPrice =
                  quotedRows.length > 0
                    ? Math.min(...quotedRows.map((r) => r.price))
                    : Infinity;
                const lowestPriceRow = quotedRows.find((r) => r.price === lowestPrice);
                const lowestWinnerSupplierId = lowestPriceRow?.supplierId;

                // Sort strictly by price ascending: 1º (lowest price), 2º, 3º...
                const sortedQuotedRows = [...quotedRows].sort((a, b) => a.price - b.price);

                // Resolve manual selections (1, 2, 3+ suppliers) preserving compatibility
                const manualWinnersMap = getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
                const localManual = manualWinnersMap[p.id];
                const selectedAllocations = getProductManualAllocations(p, localManual);
                const selectedMap = new Map(selectedAllocations.map((a) => [a.supplierId, a]));

                const validSelectedAllocations = selectedAllocations.filter((a) =>
                  quotedRows.some((r) => r.supplierId === a.supplierId)
                );

                const hasManualSelections = validSelectedAllocations.length > 0;
                const hasSplitSelection = validSelectedAllocations.length >= 2;
                const targetTotalQty = Math.max(0, Number(p.quantidade) || 0);

                const getAllocBuyQty = (supplierId: string, fallbackSupplierQty: number): number => {
                  const pairKey = `${p.id}__${supplierId}`;
                  if (orderQuantities[pairKey] !== undefined) {
                    return Math.max(0, Number(orderQuantities[pairKey]) || 0);
                  }
                  const alloc = selectedMap.get(supplierId);
                  if (alloc?.quantidadeCompra !== undefined) {
                    return Math.max(0, Number(alloc.quantidadeCompra) || 0);
                  }
                  if (!hasSplitSelection && p.quantidadePedido !== undefined) {
                    return Math.max(0, Number(p.quantidadePedido) || 0);
                  }
                  return targetTotalQty > 0 ? targetTotalQty : fallbackSupplierQty;
                };

                const totalDistributedQty = validSelectedAllocations.reduce((sum, alloc) => {
                  const qRow = quotedRows.find((r) => r.supplierId === alloc.supplierId);
                  return sum + getAllocBuyQty(alloc.supplierId, qRow?.quantidade || 1);
                }, 0);

                const diffQty = targetTotalQty > 0 ? totalDistributedQty - targetTotalQty : 0;

                return (
                  <div
                    key={p.id}
                    data-disputa-product-id={p.id}
                    className={`relative p-3.5 sm:p-4 bg-white dark:bg-slate-900 rounded-2xl border shadow-2xs space-y-3 transition-all ${
                      hasManualSelections
                        ? 'border-emerald-300 dark:border-emerald-700 ring-1 ring-emerald-400/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {/* Numeração sequencial discreta no canto superior esquerdo */}
                    <span
                      className="absolute -top-1.5 -left-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 ring-2 ring-white dark:ring-slate-900 text-[9.5px] font-black tabular-nums leading-none flex items-center justify-center shadow-2xs pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      {prodIdx + 1}
                    </span>

                    {/* Header do Produto */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Imagem do Produto com clique para ampliar */}
                        {(() => {
                          const productPhoto = getProductPhoto(p);
                          return (
                            <div
                              onClick={() => {
                                if (productPhoto) {
                                  setPreviewImage({ url: productPhoto, title: p.nome });
                                }
                              }}
                              className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden shadow-2xs relative group select-none ${
                                productPhoto
                                  ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:ring-2 hover:ring-blue-400'
                                  : 'border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60'
                              }`}
                              title={productPhoto ? 'Clique para ampliar foto' : 'Sem foto'}
                            >
                              {productPhoto ? (
                                <>
                                  <img
                                    src={productPhoto}
                                    alt={p.nome}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover rounded-xl"
                                  />
                                  <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-xl">
                                    <Eye className="w-4 h-4 text-white drop-shadow" />
                                  </div>
                                </>
                              ) : (
                                <Package className="w-5 h-5 text-slate-300 dark:text-slate-600 stroke-[1.6]" />
                              )}
                            </div>
                          );
                        })()}

                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                            {p.nome}
                          </h4>
                          <div className="flex items-center gap-2 flex-wrap mt-0.5">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Qtd: <strong className="text-slate-700 dark:text-slate-200">{p.quantidade} {p.unidade}</strong>
                            </span>
                            {hasManualSelections && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                {validSelectedAllocations.length}{' '}
                                {validSelectedAllocations.length === 1 ? 'selecionado' : 'selecionados'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Controle visual de distribuição de quantidades quando 2+ fornecedores estão selecionados */}
                    {hasSplitSelection && (
                      <div
                        className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 flex-wrap ${
                          targetTotalQty === 0
                            ? 'bg-blue-50/80 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/60 text-blue-900 dark:text-blue-200'
                            : diffQty === 0
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                            : diffQty < 0
                            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                            : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span>
                            Distribuído:{' '}
                            <strong className="font-black">
                              {totalDistributedQty}
                              {targetTotalQty > 0 ? ` de ${targetTotalQty}` : ''} {p.unidade}
                            </strong>
                          </span>
                        </div>
                        {targetTotalQty > 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              diffQty === 0
                                ? 'bg-emerald-600 text-white'
                                : diffQty < 0
                                ? 'bg-amber-200 dark:bg-amber-900/80 text-amber-950 dark:text-amber-100'
                                : 'bg-rose-200 dark:bg-rose-900/80 text-rose-950 dark:text-rose-100'
                            }`}
                          >
                            {diffQty === 0
                              ? 'Distribuição completa'
                              : diffQty < 0
                              ? `Faltam ${Math.abs(diffQty)} ${p.unidade}`
                              : `Excede ${diffQty} ${p.unidade}`}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Feedback Visual de Salvamento / Sucesso / Erro */}
                    {winnerSavingMap[p.id] && (
                      <div
                        className={`p-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in duration-150 ${
                          winnerSavingMap[p.id].status === 'saving'
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800/60'
                            : winnerSavingMap[p.id].status === 'saved'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800/60'
                            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {winnerSavingMap[p.id].status === 'saving' && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                          )}
                          {winnerSavingMap[p.id].status === 'saved' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          {winnerSavingMap[p.id].status === 'error' && (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          )}
                          <span>
                            {winnerSavingMap[p.id].status === 'saving'
                              ? winnerSavingMap[p.id].message || 'Salvando seleção no banco de dados...'
                              : winnerSavingMap[p.id].message || 'Seleção salva'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Ranking de fornecedores cotados: 1º (menor preço) sempre preservado, múltipla seleção independente */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      {sortedQuotedRows.length === 0 ? (
                        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-center text-xs text-slate-400 dark:text-slate-500">
                          Nenhum fornecedor cotou este item ainda.
                        </div>
                      ) : (
                        sortedQuotedRows.map((r, idx) => {
                          const isLowestWinner = r.supplierId === lowestWinnerSupplierId;
                          const isSelected = selectedMap.has(r.supplierId);
                          const isSavingThisRow =
                            winnerSavingMap[p.id]?.status === 'saving' &&
                            winnerSavingMap[p.id]?.targetSupplierId === r.supplierId;

                          return (
                            <div
                              key={r.supplierId}
                              className={`p-2.5 sm:p-3 rounded-xl border flex flex-col gap-1 transition-all ${
                                isSelected
                                  ? 'bg-emerald-50/95 dark:bg-emerald-950/45 border-emerald-400 dark:border-emerald-700 ring-2 ring-emerald-500/25 shadow-xs'
                                  : isLowestWinner
                                  ? 'bg-amber-50/45 dark:bg-amber-950/30 border-amber-300/90 dark:border-amber-700/70 shadow-2xs'
                                  : 'bg-slate-50/80 dark:bg-slate-800/70 hover:bg-blue-50/70 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-700 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2.5">
                                {/* Left: Rank badge, Name, Winner/Selected tags */}
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-black ${
                                      isSelected
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : isLowestWinner
                                        ? 'bg-amber-500 text-white shadow-xs'
                                        : 'bg-slate-200/90 dark:bg-slate-700 text-slate-600 dark:text-slate-200'
                                    }`}
                                  >
                                    {idx + 1}º
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        className={`text-xs truncate ${
                                          isSelected || isLowestWinner
                                            ? 'font-black text-slate-900 dark:text-slate-100'
                                            : 'font-semibold text-slate-800 dark:text-slate-200'
                                        }`}
                                      >
                                        {r.supplierName}:
                                      </span>
                                      {isLowestWinner && (
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border flex items-center gap-1 ${
                                            isSelected
                                              ? 'bg-emerald-200/80 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                                              : 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700/70'
                                          }`}
                                        >
                                          <Trophy className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                                          1º Lugar (Menor Preço)
                                        </span>
                                      )}
                                      {isSelected && !isLowestWinner && (
                                        <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-200/80 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 flex items-center gap-1">
                                          <Check className="w-2.5 h-2.5 text-emerald-700 dark:text-emerald-300" />
                                          Selecionado
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Right: Price & Multi-Select Toggle Button */}
                                <div className="text-right shrink-0 flex items-center gap-2.5">
                                  <div>
                                    <span
                                      className={`text-xs sm:text-sm font-black block ${
                                        isSelected
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : isLowestWinner
                                          ? 'text-amber-800 dark:text-amber-300'
                                          : 'text-slate-800 dark:text-slate-100'
                                      }`}
                                    >
                                      {formatCurrency(r.price)}
                                    </span>
                                  </div>

                                  {isSelected ? (
                                    <button
                                      type="button"
                                      disabled={isSavingThisRow}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.currentTarget.blur();
                                        handleChooseWinner(
                                          p.id,
                                          r.supplierId,
                                          r.price,
                                          r.supplierName,
                                          r.quantidade,
                                          true
                                        );
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-rose-600 text-white text-[11px] font-black transition-all cursor-pointer shadow-xs flex items-center gap-1 disabled:opacity-50"
                                      title="Clique para remover a seleção deste fornecedor"
                                    >
                                      {isSavingThisRow ? (
                                        <>
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                          <span>Removendo...</span>
                                        </>
                                      ) : (
                                        <>
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          <span>Selecionado</span>
                                          <X className="w-3 h-3 opacity-85 ml-0.5" />
                                        </>
                                      )}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isSavingThisRow}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.currentTarget.blur();
                                        handleChooseWinner(
                                          p.id,
                                          r.supplierId,
                                          r.price,
                                          r.supplierName,
                                          r.quantidade,
                                          false
                                        );
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-blue-600 dark:hover:bg-blue-600 hover:text-white hover:border-blue-600 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-all cursor-pointer shadow-2xs flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      {isSavingThisRow ? (
                                        <>
                                          <Loader2 className="w-3 h-3 animate-spin text-blue-600 dark:text-blue-400" />
                                          <span>Salvando...</span>
                                        </>
                                      ) : (
                                        <span>Escolher</span>
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="pl-[34px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                <span className="shrink-0">
                                  Qtd: <strong className="font-semibold text-slate-600 dark:text-slate-300">{r.quantidade}</strong>
                                </span>
                                {r.ma && (
                                  <span className="break-words">
                                    • Marca: {r.ma}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })
              )}

              {/* Sentinela de rolagem infinita e indicador discreto de carregamento / fim da coleção */}
              {!disputaIsLoadingInitial && disputaDisplayedProducts.length > 0 && (
                <div
                  ref={disputaLoadMoreSentinelRef}
                  className="py-4 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400"
                >
                  {disputaIsLoadingMore ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 dark:text-amber-400" />
                      <span>
                        Carregando mais produtos... ({disputaDisplayedProducts.length}
                        {disputaTotalForDisplay > disputaDisplayedProducts.length
                          ? ` de ${disputaTotalForDisplay}`
                          : ''}
                        )
                      </span>
                    </>
                  ) : disputaHasMoreToShow ? (
                    <button
                      type="button"
                      onClick={() => void loadDisputaPage('more')}
                      className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shadow-2xs"
                    >
                      Carregar mais produtos
                      {disputaTotalForDisplay > disputaDisplayedProducts.length
                        ? ` (${disputaTotalForDisplay - disputaDisplayedProducts.length} restantes)`
                        : ''}
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      Todos os {disputaDisplayedProducts.length}{' '}
                      {disputaDisplayedProducts.length === 1 ? 'produto carregado' : 'produtos carregados'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUBTAB 3: LISTAS DE PEDIDOS POR FORNECEDOR (CONFORME IMAGEM) */}
        {subTab === 'listas' && (
          <div className="space-y-4">
            {/* Card Unificado: Listas de Pedidos por Fornecedor, Ações e Valor Total */}
            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3 transition-colors">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5 border border-blue-100 dark:border-blue-800/60">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 leading-snug">
                      Listas de Pedidos por Fornecedor
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Edite a quantidade antes de gerar o PDF.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1.5">
                  SELECIONE O FORNECEDOR:
                </label>
                <div className="flex items-center gap-1.5 w-full min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={activeOrderSupplier?.id || ''}
                      onChange={(e) => setSelectedOrderSupplierId(e.target.value)}
                      className="w-full h-9 pl-8 pr-7 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold text-xs text-slate-800 dark:text-slate-100 focus:border-blue-600 dark:focus:border-blue-500 outline-hidden shadow-2xs appearance-none cursor-pointer transition-colors truncate"
                    >
                      {(enabledSuppliers.length > 0 ? enabledSuppliers : suppliers).map((s) => {
                        const wonCount = wonProductsBySupplier[s.id]?.length || 0;
                        return (
                          <option
                            key={s.id}
                            value={s.id}
                            className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {s.nome} ({wonCount} {wonCount === 1 ? 'item' : 'itens'})
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  {/* Botões de Ação inline: WhatsApp (somente ícone), PDF, Copiar */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleSendOrderWhatsApp}
                      disabled={!activeOrderSupplier || wonItemsForActiveSupplier.length === 0}
                      className="w-9 h-9 rounded-xl bg-[#25D366] hover:bg-[#20ba59] disabled:opacity-40 text-white flex items-center justify-center transition-all cursor-pointer shadow-xs shrink-0"
                      title="Enviar pedido por WhatsApp"
                      aria-label="WhatsApp"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenOrderPrintModal}
                      disabled={!activeOrderSupplier || wonItemsForActiveSupplier.length === 0}
                      className="h-9 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-black flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs shrink-0"
                      title="Gerar PDF do pedido"
                    >
                      <Printer className="w-3.5 h-3.5 shrink-0" />
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyOrderSummary}
                      disabled={!activeOrderSupplier || wonItemsForActiveSupplier.length === 0}
                      className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shadow-2xs shrink-0"
                      title="Copiar dados do pedido"
                      aria-label="Copiar dados do pedido"
                    >
                      {copiedOrderText ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Banner Verde: Valor Total do Pedido */}
              {activeOrderSupplier && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/45 border border-emerald-200/90 dark:border-emerald-800/60 flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    VALOR TOTAL DO PEDIDO
                  </span>
                  <span className="text-xl sm:text-2xl font-black text-emerald-800 dark:text-emerald-400 tracking-tight">
                    {formatCurrency(totalOrderValue)}
                  </span>
                </div>
              )}
            </div>

            {/* Lista dos Produtos Ganhos com Stepper de Quantidade */}
            <div className="space-y-3">
              {wonItemsForActiveSupplier.length === 0 ? (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs space-y-2">
                  <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="font-bold text-slate-700 dark:text-slate-200">
                    Nenhum produto ganho por {activeOrderSupplier?.nome || 'este fornecedor'} nesta lista.
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Insira cotações na aba "Cotar" ou escolha fornecedores na aba "Disputa" para montar os pedidos automaticamente.
                  </p>
                </div>
              ) : (
                wonItemsForActiveSupplier.map((item, idx) => {
                  const qtyToBuy = activeOrderSupplier
                    ? resolveOrderItemQty(item, activeOrderSupplier.id)
                    : item.supplierQty;
                  const subtotal = item.price * qtyToBuy;

                  return (
                    <div
                      key={`${item.product.id}_${activeOrderSupplier?.id || 'sup'}`}
                      className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2.5"
                    >
                      {/* Top: Número, Foto e Nome do Produto */}
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center text-xs font-black shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        {/* Foto do Produto */}
                        {(() => {
                          const itemPhoto = getProductPhoto(item.product);
                          return (
                            <div
                              onClick={() => {
                                if (itemPhoto) {
                                  setPreviewImage({ url: itemPhoto, title: item.product.nome });
                                }
                              }}
                              className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden shadow-2xs relative group select-none ${
                                itemPhoto
                                  ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer hover:ring-2 hover:ring-blue-400'
                                  : 'border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60'
                              }`}
                              title={itemPhoto ? 'Clique para ampliar foto' : 'Sem foto'}
                            >
                              {itemPhoto ? (
                                <>
                                  <img
                                    src={itemPhoto}
                                    alt={item.product.nome}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover rounded-xl"
                                  />
                                  <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-xl">
                                    <Eye className="w-3.5 h-3.5 text-white drop-shadow" />
                                  </div>
                                </>
                              ) : (
                                <Package className="w-4 h-4 text-slate-300 dark:text-slate-600 stroke-[1.6]" />
                              )}
                            </div>
                          );
                        })()}
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                            {item.product.nome}
                          </h4>
                        </div>
                      </div>

                      {/* Stepper QTD A COMPRAR (abaixo da imagem e nome) */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          QTD A COMPRAR:
                        </span>
                        <div className="flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderQty(item.product.id, -1)}
                            className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center transition-colors cursor-pointer text-sm"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={qtyToBuy}
                            onFocus={(e) => {
                              const target = e.currentTarget;
                              setTimeout(() => {
                                try {
                                  target.select();
                                } catch {}
                              }, 50);
                            }}
                            onClick={(e) => {
                              const target = e.currentTarget;
                              setTimeout(() => {
                                try {
                                  target.select();
                                } catch {}
                              }, 50);
                            }}
                            onChange={(e) =>
                              handleSetOrderQty(
                                item.product.id,
                                parseInt(e.target.value) || 0
                              )
                            }
                            className="w-12 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-bold text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 dark:focus:border-blue-500 outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderQty(item.product.id, 1)}
                            className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center transition-colors cursor-pointer text-sm"
                          >
                            +
                          </button>
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 min-w-[20px] text-left">
                            {item.product.unidade}
                          </span>
                        </div>
                      </div>

                      {/* Middle: Badge Cotado e Subtotal */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-bold">
                          Cotado: {formatCurrency(item.price)}/{item.product.unidade}
                        </span>
                        <span className="text-xs font-black text-slate-900 dark:text-slate-100">
                          Subtotal: {formatCurrency(subtotal)}
                        </span>
                      </div>

                      {/* Bottom: Marca, Badge Menor Preço/Escolhido e Quantidades */}
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 pt-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {Boolean(item.ma && item.ma.trim()) && (
                            <span>
                              Marca: <strong className="text-slate-700 dark:text-slate-200">{item.ma!.trim()}</strong>
                            </span>
                          )}
                          {item.isLowestPrice ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-1">
                              🏅 Menor Preço
                            </span>
                          ) : item.isManualChoice ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700/70 flex items-center gap-1">
                              🏆 Selecionado
                            </span>
                          ) : null}
                          {item.isSplitOrder && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60">
                              Dividido ({item.splitCount} fornecedores)
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          Qtd informada pelo fornecedor: <strong className="text-slate-700 dark:text-slate-200">{item.supplierQty} {item.product.unidade}</strong>
                        </div>
                        <div className="text-[10.5px] text-slate-400 dark:text-slate-500">
                          Qtd necessária no produto: {item.product.quantidade} {item.product.unidade}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Aviso de itens não cotados (conforme imagem) */}
            {unquotedProducts.length > 0 && (
              <div className="p-4 bg-slate-100/90 dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 flex items-start gap-3">
                <div className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700/70 flex items-center justify-center shrink-0 mt-0.5 text-xs font-black">
                  !
                </div>
                <div>
                  <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {unquotedProducts.length} {unquotedProducts.length === 1 ? 'item ainda não possui' : 'itens ainda não possuem'} nenhuma cotação cadastrada
                  </h5>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Para que apareçam na lista de um fornecedor, insira a cotação na aba "Cotar" ou envie o link do portal para o distribuidor.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Lightbox de Imagem do Produto */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 relative animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <Package className="w-4 h-4 text-blue-400 shrink-0" />
                <h4 className="text-xs font-bold truncate">
                  {previewImage.title}
                </h4>
              </div>
              <button
                onClick={() => setPreviewImage(null)}
                className="p-1 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-100 dark:bg-slate-950 flex items-center justify-center min-h-[250px] max-h-[70vh]">
              <img
                src={previewImage.url}
                alt={previewImage.title}
                className="max-h-[65vh] w-auto max-w-full object-contain rounded-xl shadow-xs"
              />
            </div>
            <div className="p-3 bg-white dark:bg-slate-900 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Foto de identificação do item
              </span>
              <button
                onClick={() => setPreviewImage(null)}
                className="px-3.5 py-1.5 bg-slate-900 dark:bg-slate-800 hover:bg-black dark:hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
