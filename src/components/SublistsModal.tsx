import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Layers,
  Plus,
  Calendar,
  Clock,
  Trash2,
  ArrowLeft,
  Search,
  Loader2,
  Check,
  AlertCircle,
  Barcode,
  MessageSquareText,
  Package,
  Eye,
  Store,
  Image as ImageIcon,
  Pencil,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import {
  CatalogProduct,
  Priority,
  ProductItem,
  PurchaseList,
  SublistItemRecord,
  SublistRecord,
  UserProfile,
} from '../types';
import { PRIORITY_CONFIG, getUserColorHex } from '../utils';
import {
  SUBLIST_TTL_DAYS,
  clearSublistItems,
  createSublistSnapshot,
  deleteSublist,
  deleteSublistItem,
  fetchSublistItems,
  formatDateTime,
  formatShortDate,
  getCachedSublistItems,
  getDaysRemaining,
  saveSublistItem,
} from '../services/sublistsService';
import { ImageZoomModal } from './ImageZoomModal';
import { ProductModal } from './ProductModal';

interface SublistsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeList: PurchaseList;
  sublists: SublistRecord[];
  pendingProducts: ProductItem[];
  purchasedProducts: ProductItem[];
  currentUser: UserProfile;
  users: UserProfile[];
  catalog: CatalogProduct[];
  onSublistCreated?: (sublist: SublistRecord) => void;
  onSaveToCatalog?: (item: Omit<CatalogProduct, 'id'> & { id?: string }) => void | Promise<void>;
}

export const SublistsModal: React.FC<SublistsModalProps> = ({
  isOpen,
  onClose,
  activeList,
  sublists,
  pendingProducts,
  purchasedProducts,
  currentUser,
  users,
  catalog,
  onSublistCreated,
  onSaveToCatalog,
}) => {
  const [sublistName, setSublistName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [sublistToDeleteId, setSublistToDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Independent sublista editor/viewer state
  const [openedSublist, setOpenedSublist] = useState<SublistRecord | null>(null);
  const [openedItems, setOpenedItems] = useState<SublistItemRecord[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [viewerSearch, setViewerSearch] = useState('');
  const [viewerPriority, setViewerPriority] = useState<Priority | 'total'>('total');
  const [zoomedItem, setZoomedItem] = useState<{ url: string; name: string; brand?: string } | null>(null);
  const [isSublistProductModalOpen, setIsSublistProductModalOpen] = useState(false);
  const [editingSublistItem, setEditingSublistItem] = useState<SublistItemRecord | null>(null);
  const [itemToDeleteId, setItemToDeleteId] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [isConfirmingClearSublist, setIsConfirmingClearSublist] = useState(false);
  const [isClearingSublist, setIsClearingSublist] = useState(false);
  const openedSublistIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setShowCreateForm(false);
      setSublistName('');
      setFeedback(null);
      setSublistToDeleteId(null);
      setIsConfirmingClearSublist(false);
      openedSublistIdRef.current = null;
      setOpenedSublist(null);
      setOpenedItems([]);
      setViewerSearch('');
      setViewerPriority('total');
      setZoomedItem(null);
      setIsSublistProductModalOpen(false);
      setEditingSublistItem(null);
      setItemToDeleteId(null);
    }
  }, [isOpen]);

  // Reset viewer if the user switches active main list
  useEffect(() => {
    setOpenedSublist(null);
    setOpenedItems([]);
    setShowCreateForm(false);
    setSublistToDeleteId(null);
    setIsConfirmingClearSublist(false);
    setFeedback(null);
    setIsSublistProductModalOpen(false);
    setEditingSublistItem(null);
    setItemToDeleteId(null);
  }, [activeList?.id]);

  const expirationPreview = useMemo(() => {
    const exp = new Date(Date.now() + SUBLIST_TTL_DAYS * 24 * 60 * 60 * 1000);
    return formatShortDate(exp.toISOString());
  }, [isOpen, showCreateForm]);

  const viewerCounts = useMemo(() => {
    const counts = { total: openedItems.length, fixo: 0, novo: 0, cotacao: 0, urgente: 0 };
    openedItems.forEach((it) => {
      if (counts[it.prioridade] !== undefined) counts[it.prioridade]++;
    });
    return counts;
  }, [openedItems]);

  const filteredOpenedItems = useMemo(() => {
    const term = viewerSearch.trim().toLowerCase();
    return openedItems.filter((it) => {
      if (viewerPriority !== 'total' && it.prioridade !== viewerPriority) return false;
      if (!term) return true;
      return (
        String(it.nome || '').toLowerCase().includes(term) ||
        String(it.marca || '').toLowerCase().includes(term) ||
        String(it.codigoBarras || '').toLowerCase().includes(term) ||
        String(it.observacao || '').toLowerCase().includes(term) ||
        String(it.criadoPor?.nome || '').toLowerCase().includes(term)
      );
    });
  }, [openedItems, viewerPriority, viewerSearch]);

  if (!isOpen) return null;

  const handleOpenSublist = async (sublist: SublistRecord) => {
    openedSublistIdRef.current = sublist.id;
    setOpenedSublist(sublist);
    setViewerSearch('');
    setViewerPriority('total');
    setFeedback(null);

    const cached = getCachedSublistItems(activeList.id, sublist.id);
    if (cached !== null) {
      setOpenedItems(cached);
      setIsLoadingItems(false);
    } else {
      setOpenedItems([]);
      setIsLoadingItems(true);
    }

    try {
      const items = await fetchSublistItems(activeList.id, sublist.id, (partial) => {
        if (openedSublistIdRef.current === sublist.id && cached === null) {
          setOpenedItems(partial);
          setIsLoadingItems(false);
        }
      });
      if (openedSublistIdRef.current === sublist.id) {
        setOpenedItems(items);
      }
    } catch (err: any) {
      if (openedSublistIdRef.current === sublist.id && cached === null) {
        setFeedback({
          type: 'error',
          message: err?.message || 'Não foi possível carregar os itens desta sublista.',
        });
      }
    } finally {
      if (openedSublistIdRef.current === sublist.id) {
        setIsLoadingItems(false);
      }
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    if (!sublistName.trim()) {
      setFeedback({ type: 'error', message: 'Digite um nome personalizado para a sublista.' });
      return;
    }

    setIsCreating(true);
    setFeedback(null);
    try {
      const created = await createSublistSnapshot({
        parentList: activeList,
        name: sublistName,
        products: [],
        currentUser,
        includePurchased: false,
      });
      setSublistName('');
      setShowCreateForm(false);
      setOpenedSublist(created);
      const initialItems = getCachedSublistItems(activeList.id, created.id) || [];
      setOpenedItems(initialItems);
      setViewerSearch('');
      setViewerPriority('total');
      setIsConfirmingClearSublist(false);
      onSublistCreated?.(created);
      setFeedback({
        type: 'success',
        message:
          initialItems.length > 0
            ? `Sublista "${created.nome}" criada com ${initialItems.length} ${initialItems.length === 1 ? 'item Fixo herdado' : 'itens Fixos herdados'}.`
            : `Sublista "${created.nome}" criada limpa (0 produtos)! Adicione os produtos desejados.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro ao criar a sublista. Tente novamente.',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const latestSublistId = sublists[0]?.id || null;
  const isOpenedSublistReadOnly = Boolean(
    openedSublist && latestSublistId && openedSublist.id !== latestSublistId
  );

  const handleClearOpenedSublist = async () => {
    if (!openedSublist || isClearingSublist || isOpenedSublistReadOnly) return;
    setIsClearingSublist(true);
    setFeedback(null);
    try {
      await clearSublistItems(activeList.id, openedSublist.id);
      setOpenedItems([]);
      setOpenedSublist((prev) => (prev ? { ...prev, itemCount: 0 } : prev));
      setIsConfirmingClearSublist(false);
      setFeedback({
        type: 'success',
        message: `Sublista "${openedSublist.nome}" esvaziada (0 produtos) e pronta para novos itens.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Não foi possível esvaziar a sublista.',
      });
    } finally {
      setIsClearingSublist(false);
    }
  };

  const handleSaveSublistProduct = async (
    productData: Omit<ProductItem, 'id' | 'criadoEm'> & { id?: string },
    saveToCatalog?: boolean
  ) => {
    if (!openedSublist || isOpenedSublistReadOnly) return;
    const isEditing = Boolean(editingSublistItem);
    const nextCount = isEditing ? openedItems.length : openedItems.length + 1;

    const saved = await saveSublistItem({
      sublist: openedSublist,
      itemData: productData,
      existingItem: editingSublistItem,
      currentUser,
      nextItemCount: nextCount,
    });

    if (saveToCatalog && onSaveToCatalog) {
      const existingCatalogItem = catalog.find(
        (c) => c.nome.toLowerCase().trim() === saved.nome.toLowerCase().trim()
      );
      await onSaveToCatalog({
        id: existingCatalogItem?.id,
        nome: saved.nome,
        marcaPadrao: saved.marca || activeList?.fabrica || 'Geral',
        unidadePadrao: saved.unidade,
        fabricaSugerida: activeList?.fabrica || 'Geral',
        prioridadePadrao: saved.prioridade,
        codigoBarras: saved.codigoBarras,
        fotoUrl: saved.fotoUrl || '',
      });
    }

    setOpenedItems((prev) => {
      const updated = isEditing
        ? prev.map((it) => (it.id === saved.id ? saved : it))
        : [saved, ...prev];
      return updated.sort((a, b) =>
        String(a.nome || '')
          .trim()
          .localeCompare(String(b.nome || '').trim(), 'pt-BR', {
            sensitivity: 'base',
            numeric: true,
          })
      );
    });
    setOpenedSublist((prev) => (prev ? { ...prev, itemCount: nextCount } : prev));
    setEditingSublistItem(null);
    setFeedback({
      type: 'success',
      message: isEditing
        ? saveToCatalog && onSaveToCatalog
          ? `"${saved.nome}" atualizado nesta sublista e na base de produtos.`
          : `"${saved.nome}" atualizado nesta sublista.`
        : saveToCatalog && onSaveToCatalog
          ? `"${saved.nome}" adicionado nesta sublista e na base de produtos.`
          : `"${saved.nome}" adicionado exclusivamente nesta sublista.`,
    });
  };

  const handleConfirmDeleteItem = async (item: SublistItemRecord) => {
    if (!openedSublist || isOpenedSublistReadOnly) return;
    setDeletingItemId(item.id);
    setFeedback(null);
    try {
      const nextCount = Math.max(0, openedItems.length - 1);
      await deleteSublistItem(activeList.id, openedSublist.id, item.id, nextCount);
      setOpenedItems((prev) => prev.filter((it) => it.id !== item.id));
      setOpenedSublist((prev) => (prev ? { ...prev, itemCount: nextCount } : prev));
      setItemToDeleteId(null);
      setFeedback({
        type: 'success',
        message: `"${item.nome}" removido desta sublista.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Não foi possível excluir o produto da sublista.',
      });
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleConfirmDelete = async (sublist: SublistRecord) => {
    setDeletingId(sublist.id);
    setFeedback(null);
    try {
      await deleteSublist(activeList.id, sublist.id);
      setSublistToDeleteId(null);
      if (openedSublist?.id === sublist.id) {
        setOpenedSublist(null);
        setOpenedItems([]);
      }
      setFeedback({
        type: 'success',
        message: `Sublista "${sublist.nome}" excluída. A lista principal e o catálogo não foram alterados.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Não foi possível excluir a sublista.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleConclude = async () => {
    if (isCreating || deletingId !== null || deletingItemId !== null || isClearingSublist) return;

    // If the user filled out a new sublist name in the open form, create it empty before closing
    if (!openedSublist && showCreateForm && sublistName.trim()) {
      setIsCreating(true);
      setFeedback(null);
      try {
        const created = await createSublistSnapshot({
          parentList: activeList,
          name: sublistName,
          products: [],
          currentUser,
          includePurchased: false,
        });
        setSublistName('');
        setShowCreateForm(false);
        onSublistCreated?.(created);
        onClose();
      } catch (err: any) {
        setFeedback({
          type: 'error',
          message: err?.message || 'Erro ao criar a sublista. Tente novamente.',
        });
      } finally {
        setIsCreating(false);
      }
      return;
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-t-[28px] sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {openedSublist ? (
              <button
                type="button"
                onClick={() => {
                  setOpenedSublist(null);
                  setOpenedItems([]);
                  setViewerSearch('');
                  setViewerPriority('total');
                }}
                className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                title="Voltar para sublistas"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-800/70 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 truncate">
                {openedSublist ? openedSublist.nome : 'Sublistas'}
              </h2>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Lista principal: <strong className="text-slate-700 dark:text-slate-200">{activeList?.fabrica || activeList?.nome}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {feedback && (
            <div
              className={`p-3 rounded-2xl border flex items-start gap-2 text-xs font-semibold ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 leading-snug">{feedback.message}</span>
            </div>
          )}

          {!openedSublist ? (
            <>
              {/* Create snapshot card */}
              {!showCreateForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setShowCreateForm(true);
                  }}
                  className="w-full p-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white shadow-md shadow-indigo-500/20 flex items-center justify-between gap-3 transition-all cursor-pointer"
                >
                  <div className="text-left min-w-0">
                    <div className="text-sm font-black flex items-center gap-1.5">
                      <Plus className="w-4 h-4 stroke-[3]" />
                      <span>Nova sublista</span>
                    </div>
                    <p className="text-[11px] text-indigo-100 mt-0.5">
                      Sempre criada limpa (0 produtos), pronta para você adicionar itens independentes. Validade de {SUBLIST_TTL_DAYS} dias.
                    </p>
                  </div>
                  <Layers className="w-5 h-5 text-indigo-200 shrink-0" />
                </button>
              ) : (
                <form
                  onSubmit={handleCreateSubmit}
                  className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                      Nova Sublista Limpa (0 produtos)
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateForm(false);
                        setSublistName('');
                      }}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Nome personalizado <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      autoFocus
                      value={sublistName}
                      onChange={(e) => setSublistName(e.target.value)}
                      placeholder={`Ex: ${activeList?.fabrica || 'Atacado'} Dezembro, Cotação Semana 1...`}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:focus:ring-indigo-900/50 text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden"
                    />
                  </div>

                  <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-indigo-100 dark:border-indigo-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300">
                      <Package className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      Inicia limpa com 0 produtos
                    </span>
                    <span className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                      <Clock className="w-3.5 h-3.5" />
                      Expira em {SUBLIST_TTL_DAYS} dias ({expirationPreview})
                    </span>
                  </div>

                  <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
                    Toda nova sublista começa sem produtos e é 100% independente da lista principal <strong>{activeList?.fabrica}</strong>, de outras sublistas e do catálogo.
                  </p>

                  <button
                    type="submit"
                    disabled={isCreating}
                    className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Criando sublista...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 stroke-[2.5]" />
                        <span>Criar Sublista Limpa</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* List of saved sublists */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Sublistas Salvas ({sublists.length})
                  </span>
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
                    Exclusão automática após {SUBLIST_TTL_DAYS} dias
                  </span>
                </div>

                {sublists.length === 0 ? (
                  <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-500 dark:text-indigo-400 flex items-center justify-center mx-auto mb-2.5">
                      <Layers className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">
                      Nenhuma sublista salva ainda
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto mt-1">
                      Salve o estado atual de <strong>{activeList?.fabrica}</strong> para guardar pedidos e cotações anteriores com segurança.
                    </p>
                  </div>
                ) : (
                  sublists.map((sub, subIdx) => {
                    const isLatest = subIdx === 0;
                    const daysLeft = getDaysRemaining(sub.expiresAtIso);
                    const isExpiringSoon = daysLeft <= 7;
                    const isCritical = daysLeft <= 2;

                    return (
                      <div
                        key={sub.id}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/60 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all space-y-2.5 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                              <span className="truncate">{sub.nome}</span>
                              {!isLatest && (
                                <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 shrink-0">
                                  <Lock className="w-2.5 h-2.5" />
                                  Somente leitura
                                </span>
                              )}
                            </h4>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              <span className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                                <Package className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                                {sub.itemCount} produto{sub.itemCount === 1 ? '' : 's'}
                              </span>
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {formatDateTime(sub.criadoEm)}
                              </span>
                            </div>
                          </div>

                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 border ${
                              isCritical
                                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70'
                                : isExpiringSoon
                                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70'
                            }`}
                          >
                            {daysLeft === 0 ? 'Expira hoje' : `${daysLeft}d restante${daysLeft === 1 ? '' : 's'}`}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/70">
                          <div className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 truncate">
                            Por <span className="text-slate-600 dark:text-slate-300">{sub.criadoPor?.nome || 'Usuário'}</span> · Expira em {formatShortDate(sub.expiresAtIso)}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {sublistToDeleteId === sub.id ? (
                              <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 px-2 py-1 rounded-xl">
                                <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                  Excluir?
                                </span>
                                <button
                                  type="button"
                                  disabled={deletingId === sub.id}
                                  onClick={() => handleConfirmDelete(sub)}
                                  className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                                >
                                  {deletingId === sub.id ? '...' : 'Sim'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSublistToDeleteId(null)}
                                  className="px-2 py-0.5 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] font-bold cursor-pointer"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenSublist(sub)}
                                  className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{isLatest ? 'Abrir' : 'Visualizar'}</span>
                                </button>
                                {isLatest && (
                                  <button
                                    type="button"
                                    onClick={() => setSublistToDeleteId(sub.id)}
                                    className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                                    title="Excluir sublista"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            /* Independent Sublist Editor & Viewer */
            <div className="space-y-3">
              {/* Sublist Info Banner */}
              <div className={`p-3 rounded-2xl border text-[11px] space-y-1 ${
                isOpenedSublistReadOnly
                  ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  : 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1">
                    {isOpenedSublistReadOnly ? (
                      <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    ) : (
                      <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    )}
                    Criada em {formatDateTime(openedSublist.criadoEm)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    Expira em {formatShortDate(openedSublist.expiresAtIso)} ({getDaysRemaining(openedSublist.expiresAtIso)}d)
                  </span>
                </div>
                <p className="opacity-85">
                  {isOpenedSublistReadOnly
                    ? 'Sublista antiga (somente leitura). Apenas a última sublista criada pode ser editada.'
                    : 'Sublista independente. Adicione, edite ou exclua produtos apenas aqui — a lista principal, outras sublistas e o catálogo não são afetados.'}
                </p>
              </div>

              {/* Action buttons: add product + optional clear items (hidden on older read-only sublistas) */}
              {!isOpenedSublistReadOnly && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSublistItem(null);
                      setIsSublistProductModalOpen(true);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm shadow-indigo-500/20 transition-all cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>Adicionar Produto</span>
                  </button>

                  {openedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIsConfirmingClearSublist(true)}
                      className="py-2.5 px-3 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                      title="Remover todos os produtos desta sublista"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Esvaziar</span>
                    </button>
                  )}
                </div>
              )}

              {/* Viewer Search & Priority Pills */}
              <div className="space-y-2">
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    value={viewerSearch}
                    onChange={(e) => setViewerSearch(e.target.value)}
                    placeholder="Buscar produto nesta sublista..."
                    className="w-full h-9 pl-9 pr-8 bg-slate-100 focus:bg-white dark:bg-slate-800 dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden"
                  />
                  {viewerSearch && (
                    <button
                      type="button"
                      onClick={() => setViewerSearch('')}
                      className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {([
                    { id: 'total', label: 'T', count: viewerCounts.total, active: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' },
                    { id: 'cotacao', label: 'C', count: viewerCounts.cotacao, active: 'bg-amber-600 text-white' },
                    { id: 'urgente', label: 'U', count: viewerCounts.urgente, active: 'bg-rose-600 text-white' },
                    { id: 'novo', label: 'N', count: viewerCounts.novo, active: 'bg-emerald-600 text-white' },
                    { id: 'fixo', label: 'F', count: viewerCounts.fixo, active: 'bg-blue-600 text-white' },
                  ] as const).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setViewerPriority(pill.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer shrink-0 ${
                        viewerPriority === pill.id
                          ? `${pill.active} border-transparent`
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700'
                      }`}
                    >
                      {pill.label} ({pill.count})
                    </button>
                  ))}
                </div>
              </div>

              {isLoadingItems ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span className="text-xs font-bold">Carregando produtos da sublista...</span>
                </div>
              ) : openedItems.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">
                      Sublista vazia
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Esta sublista começou sem produtos para ser independente. Adicione o primeiro produto abaixo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSublistItem(null);
                      setIsSublistProductModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Adicionar primeiro produto</span>
                  </button>
                </div>
              ) : filteredOpenedItems.length === 0 ? (
                <div className="py-10 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Nenhum produto encontrado com esse filtro.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredOpenedItems.map((item, idx) => {
                    const pCfg = PRIORITY_CONFIG[item.prioridade] || PRIORITY_CONFIG.cotacao;
                    const userColor = getUserColorHex(item.criadoPor?.cor || '#2563eb');
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/60 flex items-start gap-3 shadow-2xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (item.fotoUrl) {
                              setZoomedItem({
                                url: item.fotoUrl,
                                name: item.nome,
                                brand: item.marca,
                              });
                            }
                          }}
                          className={`relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 shrink-0 flex items-center justify-center ${
                            item.fotoUrl ? 'cursor-zoom-in' : 'cursor-default'
                          }`}
                        >
                          {item.fotoUrl ? (
                            <img
                              src={item.fotoUrl}
                              alt={item.nome}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                          )}
                          <span className="absolute top-0 left-0 px-1 py-0.2 bg-slate-900/75 text-white text-[9px] font-black rounded-br-md">
                            {idx + 1}
                          </span>
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 leading-snug">
                              {item.nome}
                            </h4>
                            <span className="text-xs font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/70 px-2 py-0.5 rounded-lg shrink-0 font-mono">
                              {item.quantidade} {String(item.unidade || '').replace(/\(.*?\)/g, '').trim() || 'un'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                            <span className={`px-1.5 py-0.5 rounded-md border ${pCfg.bgColor} ${pCfg.textColor} ${pCfg.borderColor}`}>
                              {pCfg.label}
                            </span>
                            {item.marca && (
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                {item.marca}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded-md ${
                                item.status === 'comprado'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-700/70 dark:text-slate-300'
                              }`}
                            >
                              {item.status === 'comprado' ? 'Comprado' : 'Pendente'}
                            </span>
                            {item.codigoBarras && (
                              <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-mono">
                                <Barcode className="w-2.5 h-2.5" />
                                {item.codigoBarras}
                              </span>
                            )}
                          </div>

                          {item.fornecedorEscolhidoNome && (
                            <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <Store className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                Fornecedor: {item.fornecedorEscolhidoNome}
                                {item.manualSelectionPrice ? ` · R$ ${Number(item.manualSelectionPrice).toFixed(2)}` : ''}
                              </span>
                            </div>
                          )}

                          {item.observacao && (
                            <div className="flex items-start gap-1 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-700/70 rounded-lg px-2 py-1">
                              <MessageSquareText className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                              <span className="leading-snug">{item.observacao}</span>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                              <span
                                style={{ backgroundColor: userColor }}
                                className="w-4 h-4 rounded-full text-white font-black text-[9px] flex items-center justify-center shrink-0"
                              >
                                {item.criadoPor?.avatar || (item.criadoPor?.nome || 'U').charAt(0).toUpperCase()}
                              </span>
                              <span>{item.criadoPor?.nome || 'Usuário'}</span>
                            </div>

                            {!isOpenedSublistReadOnly && (
                              <div className="flex items-center gap-1 shrink-0">
                                {itemToDeleteId === item.id ? (
                                  <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 px-1.5 py-0.5 rounded-lg">
                                    <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                      Excluir?
                                    </span>
                                    <button
                                      type="button"
                                      disabled={deletingItemId === item.id}
                                      onClick={() => handleConfirmDeleteItem(item)}
                                      className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded text-[10px] font-bold cursor-pointer"
                                    >
                                      {deletingItemId === item.id ? '...' : 'Sim'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setItemToDeleteId(null)}
                                      className="px-1.5 py-0.5 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-bold cursor-pointer"
                                    >
                                      Não
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingSublistItem(item);
                                        setIsSublistProductModalOpen(true);
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:text-indigo-400 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
                                      title="Editar produto nesta sublista"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setItemToDeleteId(item.id)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                                      title="Remover produto desta sublista"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
          {openedSublist && (
            <button
              type="button"
              onClick={() => {
                setOpenedSublist(null);
                setOpenedItems([]);
                setItemToDeleteId(null);
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
            >
              Voltar
            </button>
          )}
          <button
            type="button"
            onClick={handleConclude}
            disabled={isCreating || deletingId !== null || deletingItemId !== null}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 shadow-sm shadow-emerald-600/20 transition-all cursor-pointer"
          >
            {isCreating || deletingId !== null || deletingItemId !== null ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Salvando...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Concluir</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isSublistProductModalOpen && openedSublist && (
        <ProductModal
          isOpen={isSublistProductModalOpen}
          onClose={() => {
            setIsSublistProductModalOpen(false);
            setEditingSublistItem(null);
          }}
          onSave={handleSaveSublistProduct}
          onSaveToCatalog={onSaveToCatalog}
          productToEdit={
            editingSublistItem
              ? {
                  id: editingSublistItem.id,
                  listaId: activeList.id,
                  nome: editingSublistItem.nome,
                  marca: editingSublistItem.marca,
                  unidade: editingSublistItem.unidade,
                  quantidade: editingSublistItem.quantidade,
                  prioridade: editingSublistItem.prioridade,
                  criadoPor: editingSublistItem.criadoPor,
                  criadoEm: editingSublistItem.criadoEm,
                  status: editingSublistItem.status,
                  observacao: editingSublistItem.observacao,
                  codigoBarras: editingSublistItem.codigoBarras,
                  fotoUrl: editingSublistItem.fotoUrl,
                }
              : null
          }
          activeList={activeList}
          users={users}
          currentUser={currentUser}
          catalog={catalog}
          targetSublistName={openedSublist.nome}
        />
      )}

      {zoomedItem && (
        <ImageZoomModal
          isOpen={true}
          onClose={() => setZoomedItem(null)}
          imageUrl={zoomedItem.url}
          title={zoomedItem.name}
          subtitle={zoomedItem.brand}
        />
      )}
      {isConfirmingClearSublist && openedSublist && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/65 dark:bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => {
            if (!isClearingSublist) setIsConfirmingClearSublist(false);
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
                    {openedItems.length} produto{openedItems.length === 1 ? '' : 's'}
                  </strong>{' '}
                  da sublista{' '}
                  <strong className="text-slate-900 dark:text-slate-100">"{openedSublist.nome}"</strong>?
                  A lista principal, outras sublistas e o catálogo não serão afetados.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={isClearingSublist}
                onClick={handleClearOpenedSublist}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 active:scale-98 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                {isClearingSublist ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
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
                disabled={isClearingSublist}
                onClick={() => setIsConfirmingClearSublist(false)}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
