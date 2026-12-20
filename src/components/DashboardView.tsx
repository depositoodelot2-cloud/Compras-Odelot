import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronDown,
  RefreshCw,
  ArrowRight,
  TrendingDown,
  Award,
  AlertCircle,
  Clock,
  BarChart3,
  Loader2,
  Layers,
  Check,
  Lock,
} from 'lucide-react';
import {
  PurchaseList,
  ProductItem,
  Supplier,
  SupplierQuote,
  SublistRecord,
  SublistItemRecord,
} from '../types';
import {
  formatCurrency,
  getProductQuoteResponse,
  getProductManualAllocations,
  mergeQuoteItems,
} from '../utils';
import { getLocal, STORAGE_KEYS } from '../firebase';
import {
  subscribeToSublists,
  fetchSublistItems,
  getCachedSublistItems,
  formatShortDate,
} from '../services/sublistsService';

interface DashboardViewProps {
  lists: PurchaseList[];
  products: ProductItem[];
  suppliers: Supplier[];
  quotes: SupplierQuote[];
  activeListId: string;
  activeSublistId?: string | null;
  activeSublistName?: string | null;
  onRefreshQuotes: () => Promise<void> | void;
  onOpenQuotesForTarget: (listId: string, sublistId?: string | null) => void;
  onGoToLista: () => void;
}

type ChartSegmentTab = 'sublistas' | 'fornecedores' | 'evolucao';

interface EvaluatedLineItem {
  product: ProductItem;
  winningSupplierId: string;
  winningSupplierName: string;
  unitPricePaid: number;
  qty: number;
  totalPaid: number;
  highestUnitPrice: number;
  totalHighest: number;
  savings: number;
  savingsPct: number;
  proposalsCount: number;
  isSplit: boolean;
  isFinalized: boolean;
}

interface EvaluatedRound {
  id: string;
  code: string;
  label: string;
  sublabel: string;
  listId: string;
  listName: string;
  sublistId: string | null;
  dateIso: string;
  dateLabel: string;
  timestamp: number;
  totalProductsCount: number;
  quotedItemsCount: number;
  unquotedItemsCount: number;
  totalPaid: number;
  totalHighest: number;
  savings: number;
  savingsPct: number;
  respondingSuppliersCount: number;
  avgProposalsPerItem: number;
  status: 'finalizado' | 'aberto' | 'pendente';
  itemPreview: string;
  items: EvaluatedLineItem[];
  urgentCount: number;
  wonSuppliersSet: Set<string>;
}

interface SupplierMetric {
  supplierId: string;
  supplierName: string;
  totalWonValue: number;
  totalHighestValue: number;
  totalSavingsGenerated: number;
  savingsPct: number;
  itemsWonCount: number;
  roundsParticipated: number;
  sharePct: number;
}

function formatPercentPt(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0,0%';
  return `${value.toFixed(1).replace('.', ',')}%`;
}

function formatRoundCode(seed: string, fallbackIndex: number): string {
  const digits = seed.replace(/\D/g, '');
  if (digits.length >= 3) {
    return `COT-${digits.slice(-3)}`;
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 900;
  }
  return `COT-${String(100 + ((hash + fallbackIndex * 17) % 899)).padStart(3, '0')}`;
}

function parseTimestamp(dateIso?: string): number {
  if (!dateIso) return 0;
  const parsed = Date.parse(dateIso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDateBr(dateIso?: string): string {
  if (!dateIso) return '—';
  const short = formatShortDate(dateIso);
  if (short && short !== '—') return short;
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
}

function toProductItemFromSublist(item: SublistItemRecord, parentListId: string): ProductItem {
  return {
    id: item.id,
    listaId: parentListId,
    nome: item.nome,
    marca: item.marca,
    unidade: item.unidade,
    quantidade: item.quantidade,
    prioridade: item.prioridade,
    criadoPor: item.criadoPor,
    criadoEm: item.criadoEm,
    status: item.status,
    observacao: item.observacao,
    codigoBarras: item.codigoBarras,
    fotoUrl: item.fotoUrl,
    fornecedorEscolhidoId: item.fornecedorEscolhidoId,
    fornecedorEscolhidoNome: item.fornecedorEscolhidoNome,
    isManualSelection: item.isManualSelection,
    manualSelectionTimestamp: item.manualSelectionTimestamp,
    manualSelectionPrice: item.manualSelectionPrice,
    manualSelectionUser: item.manualSelectionUser,
    quantidadePedido: item.quantidadePedido,
    fornecedoresSelecionados: item.fornecedoresSelecionados,
  };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lists,
  products,
  suppliers,
  quotes,
  activeListId,
  activeSublistId = null,
  activeSublistName = null,
  onRefreshQuotes,
  onOpenQuotesForTarget,
  onGoToLista,
}) => {
  const [selectedListFilter, setSelectedListFilter] = useState<string>(() => activeListId || 'all');
  const [selectedSublistFilter, setSelectedSublistFilter] = useState<string>(() => activeSublistId || 'all');
  const hasManuallyChangedFilterRef = useRef<boolean>(false);
  const [isSublistDropdownOpen, setIsSublistDropdownOpen] = useState<boolean>(false);
  const sublistDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hasManuallyChangedFilterRef.current) return;
    if (activeListId) {
      setSelectedListFilter(activeListId);
    }
    if (activeSublistId) {
      setSelectedSublistFilter(activeSublistId);
    }
  }, [activeListId, activeSublistId]);
  const [segmentTab, setSegmentTab] = useState<ChartSegmentTab>('sublistas');
  const [expandedRoundId, setExpandedRoundId] = useState<string | null>(null);
  const [selectedEvoIndex, setSelectedEvoIndex] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (!isSublistDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (sublistDropdownRef.current && !sublistDropdownRef.current.contains(event.target as Node)) {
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

  const [sublistsByListId, setSublistsByListId] = useState<Record<string, SublistRecord[]>>({});
  const [sublistItemsById, setSublistItemsById] = useState<Record<string, SublistItemRecord[]>>({});
  const [isLoadingSublists, setIsLoadingSublists] = useState<boolean>(false);

  // Sync sublists for all existing lists (real-time lightweight subscription)
  const listIdsKey = useMemo(() => lists.map((l) => l.id).sort().join('|'), [lists]);

  useEffect(() => {
    if (lists.length === 0) {
      setSublistsByListId({});
      setIsLoadingSublists(false);
      return;
    }

    setIsLoadingSublists(true);
    const unsubs: Array<() => void> = [];
    const receivedSet = new Set<string>();

    const fallbackTimer = setTimeout(() => {
      setIsLoadingSublists(false);
    }, 1800);

    lists.forEach((list) => {
      const unsub = subscribeToSublists(list.id, (items) => {
        receivedSet.add(list.id);
        setSublistsByListId((prev) => ({ ...prev, [list.id]: items }));
        if (receivedSet.size >= lists.length) {
          setIsLoadingSublists(false);
        }
      });
      unsubs.push(unsub);
    });

    return () => {
      clearTimeout(fallbackTimer);
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [listIdsKey]);

  // Fetch items for each known sublist (cache-first, background refresh)
  const sublistKeys = useMemo(() => {
    const entries: Array<{ listId: string; sublistId: string }> = [];
    Object.entries(sublistsByListId).forEach(([listId, listSubs]) => {
      (listSubs || []).forEach((s) => {
        entries.push({ listId, sublistId: s.id });
      });
    });
    return entries;
  }, [sublistsByListId]);

  const sublistKeysSignature = useMemo(
    () => sublistKeys.map((e) => `${e.listId}:${e.sublistId}`).sort().join('|'),
    [sublistKeys]
  );

  useEffect(() => {
    if (sublistKeys.length === 0) return;
    let cancelled = false;

    sublistKeys.forEach(({ listId, sublistId }) => {
      const cached = getCachedSublistItems(listId, sublistId);
      if (cached && cached.length > 0) {
        setSublistItemsById((prev) => (prev[sublistId] ? prev : { ...prev, [sublistId]: cached }));
      }
      fetchSublistItems(listId, sublistId)
        .then((items) => {
          if (!cancelled) {
            setSublistItemsById((prev) => ({ ...prev, [sublistId]: items }));
          }
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, [sublistKeysSignature]);

  const supplierNameMap = useMemo(() => {
    const map = new Map<string, string>();
    suppliers.forEach((s) => map.set(s.id, s.nome || 'Fornecedor'));
    return map;
  }, [suppliers]);

  const manualWinnersMap = useMemo(() => {
    return getLocal<Record<string, any>>(STORAGE_KEYS.MANUAL_WINNERS, {});
  }, [quotes, products]);

  // Evaluate every list / sublista using the exact same winner/price logic as QuotesView
  const allRounds = useMemo<EvaluatedRound[]>(() => {
    const results: EvaluatedRound[] = [];

    const filteredLists =
      selectedListFilter === 'all'
        ? lists
        : lists.filter((l) => l.id === selectedListFilter);

    filteredLists.forEach((list, listIdx) => {
      const listName = list.fabrica || list.nome || 'Lista';
      const rawQuotesForList = quotes
        .filter((q) => q.listaId === list.id)
        .sort((a, b) => parseTimestamp(b.atualizadoEm) - parseTimestamp(a.atualizadoEm));
      const quotesBySupplier = new Map<string, SupplierQuote>();
      rawQuotesForList.forEach((q) => {
        if (!quotesBySupplier.has(q.fornecedorId)) {
          quotesBySupplier.set(q.fornecedorId, q);
        } else {
          const existing = quotesBySupplier.get(q.fornecedorId)!;
          quotesBySupplier.set(q.fornecedorId, {
            ...existing,
            itens: mergeQuoteItems(existing.itens, q.itens),
          });
        }
      });
      const quotesForList = Array.from(quotesBySupplier.values());
      const allListProducts = products.filter((p) => p.listaId === list.id);
      const listSublists = sublistsByListId[list.id] || [];

      const evaluateProductSet = (
        roundId: string,
        label: string,
        sublabel: string,
        sublistId: string | null,
        dateIso: string,
        roundProducts: ProductItem[],
        idxSeed: number
      ): EvaluatedRound | null => {
        if (roundProducts.length === 0) return null;

        // Scope quote matching strictly to the products belonging to this round/sublista
        // so sublist items never inherit historical quotes from unrelated main-list IDs.
        const referencePool = roundProducts;
        const evaluatedItems: EvaluatedLineItem[] = [];
        const respondingSuppliersSet = new Set<string>();
        const wonSuppliersSet = new Set<string>();
        let totalPaid = 0;
        let totalHighest = 0;
        let totalProposalsSum = 0;
        let unquotedCount = 0;
        let urgentCount = 0;

        roundProducts.forEach((prod) => {
          if (prod.prioridade === 'urgente') urgentCount++;

          const validQuotes: Array<{
            supplierId: string;
            supplierName: string;
            price: number;
            supplierQty: number;
          }> = [];

          quotesForList.forEach((q) => {
            const resp = getProductQuoteResponse(q, prod, referencePool);
            const price = Number(resp?.precoUnitario) || 0;
            if (price > 0) {
              respondingSuppliersSet.add(q.fornecedorId);
              validQuotes.push({
                supplierId: q.fornecedorId,
                supplierName: supplierNameMap.get(q.fornecedorId) || 'Fornecedor',
                price,
                supplierQty: Number(resp?.quantidade) || Number(prod.quantidade) || 1,
              });
            }
          });

          if (validQuotes.length === 0) {
            unquotedCount++;
            return;
          }

          totalProposalsSum += validQuotes.length;
          const minPrice = Math.min(...validQuotes.map((v) => v.price));
          const maxPrice = Math.max(...validQuotes.map((v) => v.price));
          const lowestQuote = validQuotes.find((v) => v.price === minPrice) || validQuotes[0];

          const manualAllocs = getProductManualAllocations(prod, manualWinnersMap[prod.id]);
          const matchedAllocs = manualAllocs
            .map((alloc) => {
              const qMatch = validQuotes.find((v) => v.supplierId === alloc.supplierId);
              return qMatch ? { alloc, qMatch } : null;
            })
            .filter(
              (
                x
              ): x is {
                alloc: NonNullable<(typeof manualAllocs)[number]>;
                qMatch: (typeof validQuotes)[number];
              } => x !== null
            );

          let itemPaid = 0;
          let itemQty = 0;
          let winSupplierId = lowestQuote.supplierId;
          let winSupplierName = lowestQuote.supplierName;
          let isSplit = false;
          let isFinalized = prod.status === 'comprado' || matchedAllocs.length > 0;

          if (matchedAllocs.length > 0) {
            isSplit = matchedAllocs.length > 1;
            winSupplierId = matchedAllocs[0].qMatch.supplierId;
            winSupplierName = isSplit
              ? `${matchedAllocs.length} fornecedores`
              : matchedAllocs[0].qMatch.supplierName;

            matchedAllocs.forEach(({ alloc, qMatch }) => {
              const q =
                alloc.quantidadeCompra !== undefined
                  ? Math.max(0, Number(alloc.quantidadeCompra) || 0)
                  : Math.max(1, Number(prod.quantidadePedido ?? prod.quantidade) || 1);
              itemQty += q;
              itemPaid += qMatch.price * q;
              wonSuppliersSet.add(qMatch.supplierId);
            });
          } else {
            const q =
              prod.quantidadePedido !== undefined
                ? Math.max(0, Number(prod.quantidadePedido) || 0)
                : Math.max(1, Number(prod.quantidade) || 1);
            itemQty = q;
            itemPaid = lowestQuote.price * q;
            wonSuppliersSet.add(lowestQuote.supplierId);
          }

          const effectiveHighest = validQuotes.length >= 2 ? maxPrice : itemQty > 0 ? itemPaid / itemQty : 0;
          const itemHighestTotal = effectiveHighest * itemQty;
          const itemSavings = validQuotes.length >= 2 ? Math.max(0, itemHighestTotal - itemPaid) : 0;
          const itemSavingsPct =
            itemHighestTotal > 0 ? (itemSavings / itemHighestTotal) * 100 : 0;

          totalPaid += itemPaid;
          totalHighest += itemHighestTotal;

          evaluatedItems.push({
            product: prod,
            winningSupplierId: winSupplierId,
            winningSupplierName: winSupplierName,
            unitPricePaid: itemQty > 0 ? itemPaid / itemQty : lowestQuote.price,
            qty: itemQty,
            totalPaid: itemPaid,
            highestUnitPrice: effectiveHighest,
            totalHighest: itemHighestTotal,
            savings: itemSavings,
            savingsPct: itemSavingsPct,
            proposalsCount: validQuotes.length,
            isSplit,
            isFinalized,
          });
        });

        const quotedItemsCount = evaluatedItems.length;
        const savings = Math.max(0, totalHighest - totalPaid);
        const savingsPct = totalHighest > 0 ? (savings / totalHighest) * 100 : 0;
        const avgProposalsPerItem =
          quotedItemsCount > 0 ? totalProposalsSum / quotedItemsCount : 0;

        let latestQuoteIso = dateIso;
        if (respondingSuppliersSet.size > 0) {
          quotesForList.forEach((q) => {
            if (
              respondingSuppliersSet.has(q.fornecedorId) &&
              q.atualizadoEm &&
              parseTimestamp(q.atualizadoEm) > parseTimestamp(latestQuoteIso)
            ) {
              latestQuoteIso = q.atualizadoEm;
            }
          });
        }

        const status: 'finalizado' | 'aberto' | 'pendente' =
          quotedItemsCount === 0
            ? 'pendente'
            : unquotedCount === 0 && evaluatedItems.every((it) => it.isFinalized)
            ? 'finalizado'
            : 'aberto';

        const previewSource = evaluatedItems.length > 0
          ? evaluatedItems.map((it) => it.product.nome)
          : roundProducts.map((p) => p.nome);
        const firstItem = previewSource[0] || label;
        const restCount = Math.max(0, previewSource.length - 1);
        const itemPreview = restCount > 0 ? `${firstItem} (+${restCount})` : firstItem;

        return {
          id: roundId,
          code: formatRoundCode(roundId, idxSeed),
          label,
          sublabel,
          listId: list.id,
          listName,
          sublistId,
          dateIso: latestQuoteIso || dateIso,
          dateLabel: formatDateBr(latestQuoteIso || dateIso),
          timestamp: parseTimestamp(latestQuoteIso || dateIso),
          totalProductsCount: roundProducts.length,
          quotedItemsCount,
          unquotedItemsCount: unquotedCount,
          totalPaid,
          totalHighest,
          savings,
          savingsPct,
          respondingSuppliersCount: respondingSuppliersSet.size,
          avgProposalsPerItem,
          status,
          itemPreview,
          items: evaluatedItems,
          urgentCount,
          wonSuppliersSet,
        };
      };

      if (listSublists.length > 0) {
        listSublists.forEach((sub, subIdx) => {
          if (selectedSublistFilter !== 'all' && sub.id !== selectedSublistFilter) return;
          const rawSubItems = sublistItemsById[sub.id] || getCachedSublistItems(list.id, sub.id) || [];
          const subProds = rawSubItems.map((it) => toProductItemFromSublist(it, list.id));
          if (subProds.length === 0) return;
          const evaluated = evaluateProductSet(
            `sub_${sub.id}`,
            sub.nome,
            listName,
            sub.id,
            sub.criadoEm,
            subProds,
            listIdx * 10 + subIdx + 1
          );
          if (evaluated) results.push(evaluated);
        });
      } else if (selectedSublistFilter === 'all' && allListProducts.length > 0) {
        const evaluated = evaluateProductSet(
          `list_${list.id}`,
          listName,
          'Lista principal',
          null,
          list.criadoEm,
          allListProducts,
          listIdx * 10 + 1
        );
        if (evaluated) results.push(evaluated);
      }
    });

    return results.sort((a, b) => b.timestamp - a.timestamp);
  }, [lists, products, quotes, sublistsByListId, sublistItemsById, selectedListFilter, selectedSublistFilter, supplierNameMap, manualWinnersMap]);

  const availableSublists = useMemo(() => {
    const targetLists =
      selectedListFilter === 'all'
        ? lists
        : lists.filter((l) => l.id === selectedListFilter);

    const out: Array<{ sublist: SublistRecord; listName: string; isLatest: boolean }> = [];
    targetLists.forEach((l) => {
      const listSubs = sublistsByListId[l.id] || [];
      const listName = l.fabrica || l.nome || 'Lista';
      listSubs.forEach((sub, idx) => {
        out.push({ sublist: sub, listName, isLatest: idx === 0 });
      });
    });

    return out.sort((a, b) => parseTimestamp(b.sublist.criadoEm) - parseTimestamp(a.sublist.criadoEm));
  }, [lists, selectedListFilter, sublistsByListId]);

  const selectedSublistObj = useMemo(() => {
    if (selectedSublistFilter === 'all') return null;
    return availableSublists.find((e) => e.sublist.id === selectedSublistFilter)?.sublist || null;
  }, [selectedSublistFilter, availableSublists]);

  // Global KPI aggregates computed strictly from evaluated real rounds
  const kpis = useMemo(() => {
    let totalPaid = 0;
    let totalHighest = 0;
    let totalSavings = 0;
    let totalQuotedItems = 0;
    let totalUnquotedItems = 0;
    let totalUrgentItems = 0;
    let activeRoundsCount = 0;
    let approvedRoundsCount = 0;
    let proposalsWeightedSum = 0;

    allRounds.forEach((r) => {
      totalPaid += r.totalPaid;
      totalHighest += r.totalHighest;
      totalSavings += r.savings;
      totalQuotedItems += r.quotedItemsCount;
      totalUnquotedItems += r.unquotedItemsCount;
      totalUrgentItems += r.urgentCount;

      if (r.quotedItemsCount > 0) {
        activeRoundsCount++;
        proposalsWeightedSum += r.avgProposalsPerItem * r.quotedItemsCount;
      }
      if (r.status === 'finalizado' || r.quotedItemsCount > 0) {
        approvedRoundsCount++;
      }
    });

    const savingsPct = totalHighest > 0 ? (totalSavings / totalHighest) * 100 : 0;
    const avgProposals =
      totalQuotedItems > 0 ? proposalsWeightedSum / totalQuotedItems : 0;

    return {
      totalPaid,
      totalHighest,
      totalSavings,
      savingsPct,
      totalQuotedItems,
      totalUnquotedItems,
      totalUrgentItems,
      activeRoundsCount,
      approvedRoundsCount,
      avgProposals,
    };
  }, [allRounds]);

  // Supplier breakdown metrics
  const supplierMetrics = useMemo<SupplierMetric[]>(() => {
    const map = new Map<
      string,
      {
        supplierId: string;
        supplierName: string;
        totalWonValue: number;
        totalHighestValue: number;
        totalSavingsGenerated: number;
        itemsWonCount: number;
        roundIds: Set<string>;
      }
    >();

    let grandTotal = 0;

    allRounds.forEach((round) => {
      round.items.forEach((it) => {
        if (it.isSplit) return;
        grandTotal += it.totalPaid;
        const curr = map.get(it.winningSupplierId) || {
          supplierId: it.winningSupplierId,
          supplierName: it.winningSupplierName,
          totalWonValue: 0,
          totalHighestValue: 0,
          totalSavingsGenerated: 0,
          itemsWonCount: 0,
          roundIds: new Set<string>(),
        };
        curr.totalWonValue += it.totalPaid;
        curr.totalHighestValue += it.totalHighest;
        curr.totalSavingsGenerated += it.savings;
        curr.itemsWonCount += 1;
        curr.roundIds.add(round.id);
        map.set(it.winningSupplierId, curr);
      });
    });

    return Array.from(map.values())
      .map((s) => ({
        supplierId: s.supplierId,
        supplierName: s.supplierName,
        totalWonValue: s.totalWonValue,
        totalHighestValue: s.totalHighestValue,
        totalSavingsGenerated: s.totalSavingsGenerated,
        savingsPct:
          s.totalHighestValue > 0
            ? (s.totalSavingsGenerated / s.totalHighestValue) * 100
            : 0,
        itemsWonCount: s.itemsWonCount,
        roundsParticipated: s.roundIds.size,
        sharePct: grandTotal > 0 ? (s.totalWonValue / grandTotal) * 100 : 0,
      }))
      .sort((a, b) => b.totalWonValue - a.totalWonValue);
  }, [allRounds]);

  // Chronological rounds for Evolução chart (oldest -> newest)
  const evolutionSeries = useMemo(() => {
    return [...allRounds]
      .filter((r) => r.quotedItemsCount > 0)
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-8);
  }, [allRounds]);

  // Executive Indications derived strictly from real computed data
  const indications = useMemo(() => {
    const items: Array<{
      id: string;
      tone: 'emerald' | 'blue' | 'amber' | 'rose';
      icon: React.ReactNode;
      title: string;
      description: string;
      actionLabel?: string;
      onAction?: () => void;
    }> = [];

    const topSupplier = supplierMetrics[0];
    if (topSupplier) {
      items.push({
        id: 'top-supplier',
        tone: 'emerald',
        icon: <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        title: `Fornecedor destaque: ${topSupplier.supplierName}`,
        description: `Venceu ${topSupplier.itemsWonCount} ${
          topSupplier.itemsWonCount === 1 ? 'item' : 'itens'
        } (${formatCurrency(topSupplier.totalWonValue)} · ${formatPercentPt(
          topSupplier.sharePct
        )} do volume), gerando ${formatCurrency(topSupplier.totalSavingsGenerated)} em economia.`,
      });
    }

    let biggestSavingItem: EvaluatedLineItem | null = null;
    allRounds.forEach((r) => {
      r.items.forEach((it) => {
        if (
          it.savings > 0 &&
          (!biggestSavingItem || it.savings > biggestSavingItem.savings)
        ) {
          biggestSavingItem = it;
        }
      });
    });

    if (biggestSavingItem) {
      const winner = biggestSavingItem as EvaluatedLineItem;
      items.push({
        id: 'biggest-saving',
        tone: 'blue',
        icon: <TrendingDown className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
        title: `Maior economia unitária: ${winner.product.nome}`,
        description: `${formatCurrency(winner.savings)} abaixo do maior preço (${formatPercentPt(
          winner.savingsPct
        )}) escolhendo ${winner.winningSupplierName}.`,
      });
    }

    if (kpis.totalUnquotedItems > 0) {
      const targetList = selectedListFilter !== 'all' ? selectedListFilter : activeListId || lists[0]?.id || '';
      items.push({
        id: 'unquoted-items',
        tone: 'amber',
        icon: <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
        title: `${kpis.totalUnquotedItems} ${
          kpis.totalUnquotedItems === 1 ? 'item aguardando cotação' : 'itens aguardando cotação'
        }`,
        description: 'Envie o link aos fornecedores para comparar preços e ampliar sua economia.',
        actionLabel: 'Ir para Cotações',
        onAction: () => targetList && onOpenQuotesForTarget(targetList, null),
      });
    }

    if (kpis.totalUrgentItems > 0) {
      items.push({
        id: 'urgent-items',
        tone: 'rose',
        icon: <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
        title: `${kpis.totalUrgentItems} ${
          kpis.totalUrgentItems === 1 ? 'item urgente na lista' : 'itens urgentes na lista'
        }`,
        description: 'Priorize a aprovação desses produtos para evitar ruptura de estoque.',
        actionLabel: 'Ver Lista',
        onAction: onGoToLista,
      });
    }

    return items;
  }, [supplierMetrics, allRounds, kpis, selectedListFilter, activeListId, lists, onOpenQuotesForTarget, onGoToLista]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshQuotes();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const maxBarValue = useMemo(() => {
    if (segmentTab === 'sublistas') {
      return Math.max(
        1,
        ...allRounds.filter((r) => r.quotedItemsCount > 0).map((r) => r.totalHighest || r.totalPaid)
      );
    }
    if (segmentTab === 'fornecedores') {
      return Math.max(
        1,
        ...supplierMetrics.map((s) => s.totalHighestValue || s.totalWonValue)
      );
    }
    return Math.max(
      1,
      ...evolutionSeries.map((r) => r.totalHighest || r.totalPaid)
    );
  }, [segmentTab, allRounds, supplierMetrics, evolutionSeries]);

  const quotedRounds = useMemo(
    () => allRounds.filter((r) => r.quotedItemsCount > 0),
    [allRounds]
  );

  const selectedEvoRound =
    selectedEvoIndex !== null && evolutionSeries[selectedEvoIndex]
      ? evolutionSeries[selectedEvoIndex]
      : evolutionSeries.length > 0
      ? evolutionSeries[evolutionSeries.length - 1]
      : null;

  return (
    <div className="flex-1 w-full overflow-y-auto bg-slate-50 dark:bg-slate-950 pb-24">
      <div className="w-full max-w-4xl mx-auto px-3.5 sm:px-6 py-4 space-y-4">
        {/* Top Toolbar: Title + List Filter + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight leading-tight">
              Dashboard Executivo
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Indicadores de economia, volume cotado e desempenho por fornecedor
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="relative">
              <select
                value={selectedListFilter}
                onChange={(e) => {
                  hasManuallyChangedFilterRef.current = true;
                  setSelectedListFilter(e.target.value);
                  setSelectedSublistFilter('all');
                  setExpandedRoundId(null);
                  setSelectedEvoIndex(null);
                }}
                aria-label="Filtrar por lista"
                className="appearance-none h-9 pl-3 pr-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 outline-hidden cursor-pointer"
              >
                <option value="all">Todas as listas</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.fabrica || l.nome || 'Lista'}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Sublistas Dropdown Button (right in front of List selector) */}
            <div className="relative shrink-0" ref={sublistDropdownRef}>
              <button
                type="button"
                onClick={() => setIsSublistDropdownOpen((prev) => !prev)}
                className="h-9 px-3 rounded-2xl border border-blue-200 dark:border-blue-700/60 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/50 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-200 flex items-center gap-1.5 text-xs font-extrabold shadow-2xs transition-all cursor-pointer active:scale-[0.98] whitespace-nowrap shrink-0"
                title="Filtrar dashboard por sublista"
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[92px] sm:max-w-[130px]">
                  {selectedSublistObj
                    ? selectedSublistObj.nome
                    : selectedSublistFilter !== 'all' &&
                      selectedSublistFilter === activeSublistId &&
                      activeSublistName
                    ? activeSublistName
                    : 'Sublistas'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-blue-500 dark:text-blue-300 shrink-0 transition-transform duration-200 ${
                    isSublistDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isSublistDropdownOpen && (
                <div className="absolute right-0 mt-1.5 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Filtrar por Sublista
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                      {availableSublists.length}
                    </span>
                  </div>

                  <div className="p-1 space-y-0.5 max-h-64 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        hasManuallyChangedFilterRef.current = true;
                        setSelectedSublistFilter('all');
                        setExpandedRoundId(null);
                        setSelectedEvoIndex(null);
                        setIsSublistDropdownOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        selectedSublistFilter === 'all'
                          ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-200 font-bold'
                          : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                        <Layers className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold leading-tight truncate">
                          Todas as sublistas
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                          Consolidado do período
                        </div>
                      </div>
                      {selectedSublistFilter === 'all' && (
                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </button>

                    {availableSublists.length > 0 && (
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    )}

                    {availableSublists.length === 0 ? (
                      <div className="px-3 py-3 text-center text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        Nenhuma sublista encontrada.
                      </div>
                    ) : (
                      availableSublists.map(({ sublist: sub, listName, isLatest }) => {
                        const isSelected = selectedSublistFilter === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              hasManuallyChangedFilterRef.current = true;
                              setSelectedSublistFilter(sub.id);
                              setExpandedRoundId(null);
                              setSelectedEvoIndex(null);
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
                                  : isLatest
                                  ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400'
                                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                              }`}
                            >
                              {isLatest ? (
                                <Layers className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold leading-tight truncate">
                                {sub.nome}
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight truncate">
                                {selectedListFilter === 'all' ? `${listName} · ` : ''}
                                {sub.itemCount} produto{sub.itemCount === 1 ? '' : 's'}
                                {!isLatest ? ' · Somente leitura' : ''}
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
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              title="Atualizar dados do dashboard"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
          </div>
        </div>

        {/* 2x2 KPI Grid (matching reference image) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* KPI 1: Economia */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between min-h-[112px]">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Economia acumulada
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 tracking-tight leading-none">
              {formatCurrency(kpis.totalSavings)}
            </div>
            <span className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 leading-snug">
              {kpis.totalHighest > 0 && kpis.totalSavings > 0
                ? `${formatPercentPt(kpis.savingsPct)} abaixo do maior preço`
                : 'Compare 2+ propostas para medir'}
            </span>
          </div>

          {/* KPI 2: Total Comprado */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between min-h-[112px]">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total comprado
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 tracking-tight leading-none">
              {formatCurrency(kpis.totalPaid)}
            </div>
            <span className="mt-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-snug">
              {kpis.approvedRoundsCount}{' '}
              {kpis.approvedRoundsCount === 1 ? 'pedido aprovado' : 'pedidos aprovados'}
            </span>
          </div>

          {/* KPI 3: Cotações Realizadas */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between min-h-[112px]">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Cotações realizadas
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400 tracking-tight leading-none">
              {kpis.activeRoundsCount}{' '}
              <span className="text-base sm:text-lg font-bold font-sans">
                {kpis.activeRoundsCount === 1 ? 'rodada' : 'rodadas'}
              </span>
            </div>
            <span className="mt-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-snug">
              Média de {kpis.avgProposals.toFixed(1)} propostas
            </span>
          </div>

          {/* KPI 4: Volume Cotado */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between min-h-[112px]">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Volume cotado
            </span>
            <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100 tracking-tight leading-none">
              {kpis.totalQuotedItems}{' '}
              <span className="text-base sm:text-lg font-bold font-sans">
                {kpis.totalQuotedItems === 1 ? 'item' : 'itens'}
              </span>
            </div>
            <span className="mt-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-snug">
              {kpis.totalQuotedItems === 0
                ? 'Sem itens cotados'
                : kpis.totalUnquotedItems === 0
                ? 'Tudo concluído'
                : `${kpis.totalUnquotedItems} pendente${kpis.totalUnquotedItems === 1 ? '' : 's'}`}
            </span>
          </div>
        </div>

        {/* Loading indicator only on initial sublist hydrate when no rounds yet */}
        {isLoadingSublists && allRounds.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-8 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-semibold">Carregando indicadores das sublistas...</span>
          </div>
        ) : quotedRounds.length === 0 ? (
          /* Clean Empty State */
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-sm mx-auto">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Nenhuma cotação respondida ainda
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Assim que os fornecedores preencherem preços na aba Cotações, os gráficos de economia, comparativos e rodadas aparecerão automaticamente aqui.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onOpenQuotesForTarget(
                  selectedListFilter !== 'all' ? selectedListFilter : activeListId || lists[0]?.id || '',
                  null
                )
              }
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Ir para Cotações</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            {/* Desempenho das Cotações Card (Segmented Tabs + Charts) */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                  Desempenho das Cotações
                </h2>
                <div className="flex items-center gap-3 shrink-0 pt-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
                    Pago
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                    Economia
                  </span>
                </div>
              </div>

              {/* Segmented Tabs: Sublistas | Fornecedores | Evolução */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'sublistas', label: 'Sublistas' },
                    { id: 'fornecedores', label: 'Fornecedores' },
                    { id: 'evolucao', label: 'Evolução' },
                  ] as const
                ).map((tab) => {
                  const active = segmentTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSegmentTab(tab.id)}
                      className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap truncate ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content: Sublistas */}
              {segmentTab === 'sublistas' && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {quotedRounds.map((round) => {
                    const hasValue = round.totalHighest > 0 || round.totalPaid > 0;
                    const barBase = Math.max(round.totalHighest, round.totalPaid, 0.01);
                    const totalScaleWidth = hasValue
                      ? Math.max(12, Math.min(100, (barBase / maxBarValue) * 100))
                      : 0;
                    const paidRatio = hasValue ? (round.totalPaid / barBase) * 100 : 0;
                    const savingsRatio =
                      hasValue && round.savings > 0 ? Math.max(0, 100 - paidRatio) : 0;

                    return (
                      <div key={round.id} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 truncate">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {round.label}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                            <span className="text-slate-500 dark:text-slate-400 font-medium">
                              {round.sublabel}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100 shrink-0">
                            {formatCurrency(round.totalPaid)}
                          </span>
                        </div>

                        <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full flex rounded-full overflow-hidden transition-all duration-300"
                            style={{ width: `${totalScaleWidth}%` }}
                          >
                            <div
                              className="h-full bg-blue-600"
                              style={{ width: `${paidRatio}%` }}
                              title={`Pago: ${formatCurrency(round.totalPaid)}`}
                            />
                            {savingsRatio > 0 && (
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${savingsRatio}%` }}
                                title={`Economia: ${formatCurrency(round.savings)}`}
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">
                            {round.quotedItemsCount}{' '}
                            {round.quotedItemsCount === 1 ? 'item cotado' : 'itens cotados'} ·{' '}
                            {round.respondingSuppliersCount}{' '}
                            {round.respondingSuppliersCount === 1 ? 'fornecedor' : 'fornecedores'}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                            {round.savings > 0
                              ? `Economia ${formatCurrency(round.savings)} (${formatPercentPt(round.savingsPct)})`
                              : 'Cotação única'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tab Content: Fornecedores */}
              {segmentTab === 'fornecedores' && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {supplierMetrics.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhum fornecedor com itens vencedores ainda.
                    </p>
                  ) : (
                    supplierMetrics.map((sup) => {
                      const hasValue = sup.totalHighestValue > 0 || sup.totalWonValue > 0;
                      const barBase = Math.max(sup.totalHighestValue, sup.totalWonValue, 0.01);
                      const totalScaleWidth = hasValue
                        ? Math.max(12, Math.min(100, (barBase / maxBarValue) * 100))
                        : 0;
                      const paidRatio = hasValue ? (sup.totalWonValue / barBase) * 100 : 0;
                      const savingsRatio =
                        hasValue && sup.totalSavingsGenerated > 0
                          ? Math.max(0, 100 - paidRatio)
                          : 0;

                      return (
                        <div key={sup.supplierId} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 truncate">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {sup.supplierName}
                              </span>
                              <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                              <span className="text-slate-500 dark:text-slate-400 font-medium font-mono tabular-nums">
                                {formatPercentPt(sup.sharePct)}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100 shrink-0">
                              {formatCurrency(sup.totalWonValue)}
                            </span>
                          </div>

                          <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full flex rounded-full overflow-hidden transition-all duration-300"
                              style={{ width: `${totalScaleWidth}%` }}
                            >
                              <div
                                className="h-full bg-blue-600"
                                style={{ width: `${paidRatio}%` }}
                              />
                              {savingsRatio > 0 && (
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${savingsRatio}%` }}
                                />
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 font-medium">
                              {sup.itemsWonCount}{' '}
                              {sup.itemsWonCount === 1 ? 'item vencido' : 'itens vencidos'} ·{' '}
                              {sup.roundsParticipated}{' '}
                              {sup.roundsParticipated === 1 ? 'rodada' : 'rodadas'}
                            </span>
                            <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                              {sup.totalSavingsGenerated > 0
                                ? `Economia ${formatCurrency(sup.totalSavingsGenerated)} (${formatPercentPt(sup.savingsPct)})`
                                : 'Sem comparativo'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Tab Content: Evolução */}
              {segmentTab === 'evolucao' && (
                <div className="space-y-4">
                  <div className="pt-2">
                    <div className="h-44 sm:h-52 flex items-end justify-around gap-2 sm:gap-4 px-2 border-b border-slate-200 dark:border-slate-800">
                      {evolutionSeries.map((round, idx) => {
                        const paidH = Math.max(6, Math.round((round.totalPaid / maxBarValue) * 140));
                        const savingsH =
                          round.savings > 0
                            ? Math.max(4, Math.round((round.savings / maxBarValue) * 140))
                            : 0;
                        const isSelected = selectedEvoRound?.id === round.id;

                        return (
                          <button
                            key={round.id}
                            type="button"
                            onClick={() => setSelectedEvoIndex(idx)}
                            className={`flex-1 max-w-[68px] flex flex-col items-center justify-end gap-1 pb-1.5 pt-2 px-1 rounded-t-xl transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-blue-50/80 dark:bg-blue-950/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="w-full flex items-end justify-center gap-1 h-[144px]">
                              <div
                                className={`w-3.5 sm:w-5 rounded-t-md bg-blue-600 transition-all duration-300 ${
                                  isSelected ? 'opacity-100' : 'opacity-80'
                                }`}
                                style={{ height: `${paidH}px` }}
                                title={`Pago: ${formatCurrency(round.totalPaid)}`}
                              />
                              {savingsH > 0 && (
                                <div
                                  className={`w-3.5 sm:w-5 rounded-t-md bg-emerald-500 transition-all duration-300 ${
                                    isSelected ? 'opacity-100' : 'opacity-80'
                                  }`}
                                  style={{ height: `${savingsH}px` }}
                                  title={`Economia: ${formatCurrency(round.savings)}`}
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-start justify-around gap-2 sm:gap-4 px-2 pt-2">
                      {evolutionSeries.map((round, idx) => {
                        const isSelected = selectedEvoRound?.id === round.id;
                        return (
                          <button
                            key={round.id}
                            type="button"
                            onClick={() => setSelectedEvoIndex(idx)}
                            className={`flex-1 max-w-[68px] text-center cursor-pointer ${
                              isSelected
                                ? 'text-blue-700 dark:text-blue-400 font-bold'
                                : 'text-slate-500 dark:text-slate-400 font-medium'
                            }`}
                          >
                            <div className="text-[10px] sm:text-[11px] truncate">{round.label}</div>
                            <div className="text-[9.5px] opacity-75 font-mono tabular-nums truncate">
                              {round.dateLabel.slice(0, 5)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selectedEvoRound && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {selectedEvoRound.label} · {selectedEvoRound.listName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {selectedEvoRound.dateLabel} · {selectedEvoRound.quotedItemsCount} itens cotados
                        </div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                        <div className="text-right">
                          <div className="text-[10px] font-sans text-slate-400 dark:text-slate-500">Pago</div>
                          <div className="font-extrabold text-blue-700 dark:text-blue-400">
                            {formatCurrency(selectedEvoRound.totalPaid)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] font-sans text-slate-400 dark:text-slate-500">Economia</div>
                          <div className="font-extrabold text-emerald-700 dark:text-emerald-400">
                            {formatCurrency(selectedEvoRound.savings)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Executive Indications */}
            {indications.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 px-0.5">
                  Indicações Executivas
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {indications.map((ind) => (
                    <div
                      key={ind.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 flex items-start gap-3"
                    >
                      <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                        {ind.icon}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                          {ind.title}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          {ind.description}
                        </p>
                        {ind.actionLabel && ind.onAction && (
                          <button
                            type="button"
                            onClick={ind.onAction}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <span>{ind.actionLabel}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Collapsible Quotation Round Cards (matching bottom card in reference image) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Rodadas de Cotação
                </h2>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {allRounds.length} {allRounds.length === 1 ? 'registro' : 'registros'}
                </span>
              </div>

              <div className="space-y-2.5">
                {allRounds.map((round) => {
                  const isExpanded = expandedRoundId === round.id;
                  const barBase = Math.max(round.totalHighest, round.totalPaid, 0.01);
                  const paidPct = round.quotedItemsCount > 0 ? (round.totalPaid / barBase) * 100 : 0;
                  const savingsPctBar =
                    round.quotedItemsCount > 0 ? Math.max(0, 100 - paidPct) : 0;

                  const statusLabel =
                    round.status === 'finalizado'
                      ? 'Finalizado'
                      : round.status === 'aberto'
                      ? 'Em aberto'
                      : 'Sem cotação';
                  const statusColor =
                    round.status === 'finalizado'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : round.status === 'aberto'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400';

                  return (
                    <div
                      key={round.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedRoundId(isExpanded ? null : round.id)}
                        className="w-full p-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0 truncate text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            <span className="font-bold text-blue-600 dark:text-blue-400 shrink-0">
                              {round.code}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{round.dateLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans truncate">{round.listName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`font-bold text-[11px] ${statusColor}`}>
                              {statusLabel}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 dark:text-slate-500 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {round.itemPreview}
                          </div>
                          {round.quotedItemsCount > 0 && (
                            <span className="font-mono tabular-nums text-xs font-extrabold text-slate-800 dark:text-slate-200 shrink-0">
                              {formatCurrency(round.totalPaid)}
                            </span>
                          )}
                        </div>

                        {/* Proportional progress bar */}
                        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                          {round.quotedItemsCount > 0 && (
                            <>
                              <div
                                className="h-full bg-blue-600 transition-all duration-300"
                                style={{ width: `${paidPct}%` }}
                              />
                              {savingsPctBar > 0 && (
                                <div
                                  className="h-full bg-emerald-400 dark:bg-emerald-500 transition-all duration-300"
                                  style={{ width: `${savingsPctBar}%` }}
                                />
                              )}
                            </>
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <strong className="text-slate-700 dark:text-slate-200">
                                {round.label}
                              </strong>{' '}
                              · {round.quotedItemsCount}/{round.totalProductsCount} itens cotados
                            </span>
                            {round.savings > 0 && (
                              <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                                Economia: {formatCurrency(round.savings)} ({formatPercentPt(round.savingsPct)})
                              </span>
                            )}
                          </div>

                          {round.items.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                              Nenhum preço foi registrado para esta rodada ainda.
                            </p>
                          ) : (
                            <div className="overflow-x-auto -mx-1 px-1">
                              <table className="w-full text-left border-collapse min-w-[420px]">
                                <thead>
                                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[10.5px] font-bold text-slate-400 dark:text-slate-500">
                                    <th className="py-1.5 pr-2">Produto</th>
                                    <th className="py-1.5 pr-2">Fornecedor</th>
                                    <th className="py-1.5 pr-2 text-right">Qtd</th>
                                    <th className="py-1.5 pr-2 text-right">Total</th>
                                    <th className="py-1.5 text-right">Economia</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[11px]">
                                  {round.items.map((it) => (
                                    <tr
                                      key={it.product.id}
                                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                                    >
                                      <td className="py-2 pr-2 font-semibold text-slate-800 dark:text-slate-200 max-w-[160px] truncate">
                                        {it.product.nome}
                                      </td>
                                      <td className="py-2 pr-2 text-slate-500 dark:text-slate-400 max-w-[120px] truncate">
                                        {it.winningSupplierName}
                                      </td>
                                      <td className="py-2 pr-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                        {it.qty}
                                      </td>
                                      <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                                        {formatCurrency(it.totalPaid)}
                                      </td>
                                      <td className="py-2 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                                        {it.savings > 0 ? formatCurrency(it.savings) : '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => onOpenQuotesForTarget(round.listId, round.sublistId)}
                              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <span>Abrir em Cotações</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
