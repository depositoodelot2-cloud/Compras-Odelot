import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  Plus,
  PackageCheck,
  Check,
  Camera,
  MoreVertical,
  Tag,
  Sparkles,
  ZoomIn,
  ScanBarcode,
  Loader2,
} from 'lucide-react';
import { CatalogProduct, Priority, PurchaseList, UserProfile } from '../types';
import {
  CATALOG_PAGE_SIZE,
  filterCatalogItems,
  sortCatalogItems,
} from '../services/catalogPaginationService';
import { ImageZoomModal } from './ImageZoomModal';

interface CatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: CatalogProduct[];
  catalogTotalCount?: number | null;
  catalogHasMore?: boolean;
  catalogIsLoadingInitial?: boolean;
  catalogIsLoadingMore?: boolean;
  catalogIsLoadingAll?: boolean;
  onLoadMoreCatalog?: () => void | Promise<void>;
  onEnsureAllCatalogLoaded?: () => Promise<CatalogProduct[]>;
  activeList: PurchaseList;
  currentUser: UserProfile;
  onAddFromCatalog: (
    item: CatalogProduct,
    quantidade: number,
    prioridade: Priority
  ) => void | Promise<boolean>;
  onSaveToCatalog: (item: Omit<CatalogProduct, 'id'>) => void;
}

export const CatalogModal: React.FC<CatalogModalProps> = ({
  isOpen,
  onClose,
  catalog,
  catalogTotalCount = null,
  catalogHasMore = false,
  catalogIsLoadingInitial = false,
  catalogIsLoadingMore = false,
  catalogIsLoadingAll = false,
  onLoadMoreCatalog,
  onEnsureAllCatalogLoaded,
  activeList,
  currentUser,
  onAddFromCatalog,
  onSaveToCatalog,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novaMarca, setNovaMarca] = useState(activeList.fabrica || '');
  const [novaUnidade, setNovaUnidade] = useState('UN');
  const [novaPrioridade, setNovaPrioridade] = useState<Priority>('cotacao');
  const [addedItemIds, setAddedItemIds] = useState<Record<string, boolean>>({});
  const [zoomedCatalogProduct, setZoomedCatalogProduct] = useState<CatalogProduct | null>(null);
  const isAddingRef = useRef<Record<string, boolean>>({});
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [searchVisibleCount, setSearchVisibleCount] = useState<number>(CATALOG_PAGE_SIZE);
  const searchEnsureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trimmedSearch = searchTerm.trim();
  const isSearching = trimmedSearch.length > 0;

  useEffect(() => {
    setSearchVisibleCount(CATALOG_PAGE_SIZE);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [trimmedSearch]);

  useEffect(() => {
    if (searchEnsureTimerRef.current) {
      clearTimeout(searchEnsureTimerRef.current);
      searchEnsureTimerRef.current = null;
    }
    if (isSearching && catalogHasMore && onEnsureAllCatalogLoaded) {
      searchEnsureTimerRef.current = setTimeout(() => {
        void onEnsureAllCatalogLoaded();
      }, 250);
    }
    return () => {
      if (searchEnsureTimerRef.current) {
        clearTimeout(searchEnsureTimerRef.current);
        searchEnsureTimerRef.current = null;
      }
    };
  }, [trimmedSearch, isSearching, catalogHasMore, onEnsureAllCatalogLoaded]);

  const filteredSorted = useMemo(() => {
    const list = isSearching ? filterCatalogItems(catalog, trimmedSearch) : catalog;
    return sortCatalogItems(list);
  }, [catalog, isSearching, trimmedSearch]);

  const filtered = useMemo(
    () => (isSearching ? filteredSorted.slice(0, searchVisibleCount) : filteredSorted),
    [filteredSorted, isSearching, searchVisibleCount]
  );

  const hasMoreVisible = isSearching
    ? filteredSorted.length > searchVisibleCount || catalogHasMore
    : catalogHasMore;

  useEffect(() => {
    if (!isOpen || !hasMoreVisible) return;
    const sentinel = sentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (isSearching) {
          if (filteredSorted.length > searchVisibleCount) {
            setSearchVisibleCount((prev) => prev + CATALOG_PAGE_SIZE);
          } else if (catalogHasMore && onEnsureAllCatalogLoaded && !catalogIsLoadingAll) {
            void onEnsureAllCatalogLoaded();
          }
        } else if (catalogHasMore && onLoadMoreCatalog && !catalogIsLoadingMore && !catalogIsLoadingInitial) {
          void onLoadMoreCatalog();
        }
      },
      { root, rootMargin: '250px 0px', threshold: 0.01 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    isOpen,
    hasMoreVisible,
    isSearching,
    filteredSorted.length,
    searchVisibleCount,
    catalogHasMore,
    catalogIsLoadingMore,
    catalogIsLoadingInitial,
    catalogIsLoadingAll,
    onLoadMoreCatalog,
    onEnsureAllCatalogLoaded,
  ]);

  if (!isOpen) return null;

  const handleQuickAdd = async (item: CatalogProduct) => {
    if (!activeList?.id) return;
    if (isAddingRef.current[item.id]) return;
    isAddingRef.current[item.id] = true;
    try {
      const added = await onAddFromCatalog(item, 1, item.prioridadePadrao || 'cotacao');
      if (added !== false) {
        setAddedItemIds((prev) => ({ ...prev, [item.id]: true }));
        setTimeout(() => {
          setAddedItemIds((prev) => ({ ...prev, [item.id]: false }));
        }, 1500);
      }
    } finally {
      setTimeout(() => {
        delete isAddingRef.current[item.id];
      }, 600);
    }
  };

  const handleCreateCatalogItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoNome.trim()) return;

    onSaveToCatalog({
      nome: novoNome.trim(),
      marcaPadrao: novaMarca.trim() || activeList.fabrica || 'Geral',
      unidadePadrao: novaUnidade,
      fabricaSugerida: novaMarca.trim() || activeList.fabrica || 'Geral',
      prioridadePadrao: novaPrioridade,
    });

    setNovoNome('');
    setShowAddForm(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-950/50">
          <div>
            <h2 className="text-lg font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <span>Base de Produtos / Catálogo</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adicione itens frequentes à lista <strong>{activeList.nome}</strong> com 1 clique
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div ref={scrollContainerRef} className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Search & Actions */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar no catálogo..."
                className={`w-full pl-9 ${searchTerm ? 'pr-10' : 'pr-3'} py-2.5 bg-slate-100 focus:bg-white dark:bg-slate-800 dark:focus:bg-slate-900 rounded-2xl text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-transparent dark:border-slate-700 focus:border-blue-400 outline-hidden transition-all`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={(e) => {
                    const input = e.currentTarget.closest('.relative')?.querySelector('input');
                    setSearchTerm('');
                    input?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-200 dark:hover:bg-slate-700 p-1 rounded-full transition-colors cursor-pointer"
                  title="Limpar busca"
                  aria-label="Limpar busca"
                >
                  <X className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="px-3.5 py-2.5 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{showAddForm ? 'Fechar' : 'Novo Item Base'}</span>
            </button>
          </div>

          {/* New Catalog Form */}
          {showAddForm && (
            <form onSubmit={handleCreateCatalogItem} className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
              <p className="text-xs font-extrabold uppercase text-slate-600 dark:text-slate-300">
                Cadastrar Item na Base Permanente
              </p>
              <div>
                <input
                  type="text"
                  required
                  placeholder="Nome do produto padrão..."
                  value={novoNome}
                  onChange={(e) => setNovoNome(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Marca padrão (ex: Tigre)"
                  value={novaMarca}
                  onChange={(e) => setNovaMarca(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden"
                />
                <select
                  value={novaPrioridade}
                  onChange={(e) => setNovaPrioridade(e.target.value as Priority)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 outline-hidden"
                >
                  <option value="cotacao" className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">Prioridade: Cotação</option>
                  <option value="fixo" className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">Prioridade: Fixo</option>
                  <option value="novo" className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">Prioridade: Novo</option>
                  <option value="urgente" className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">Prioridade: Urgente</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Salvar na Base
              </button>
            </form>
          )}

          {/* List of Catalog Products matching image.png */}
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1">
            <span>
              Produtos ({catalogTotalCount !== null ? catalogTotalCount : catalog.length} itens)
            </span>
            {catalogIsLoadingAll && (
              <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Buscando tudo...</span>
              </span>
            )}
          </div>
          <div className="space-y-2 pl-1.5 pt-1">
            {catalogIsLoadingInitial && catalog.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
                <span>Carregando produtos...</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500">
                {catalogIsLoadingAll ? 'Pesquisando em todos os produtos...' : 'Nenhum produto correspondente na base de dados.'}
              </div>
            ) : (
              filtered.map((item, idx) => {
                const isAdded = !!addedItemIds[item.id];

                return (
                  <div
                    key={item.id}
                    className={`relative bg-white dark:bg-slate-900 rounded-xl border transition-all py-2.5 px-3 sm:px-3.5 flex flex-col gap-2 shadow-2xs hover:shadow-xs ${
                      isAdded
                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/20 dark:bg-emerald-950/30'
                        : 'border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700'
                    }`}
                  >
                    {/* Numeração sequencial discreta no canto superior esquerdo */}
                    <span
                      className="absolute -top-1.5 -left-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200/90 ring-2 ring-white dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:ring-slate-900 text-[9.5px] font-black tabular-nums leading-none flex items-center justify-center shadow-2xs pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      {idx + 1}
                    </span>

                    {/* 1. Nome do produto iniciando no início e indo até o final do card */}
                    <h4
                      onClick={() => handleQuickAdd(item)}
                      className="w-full font-bold text-xs sm:text-sm leading-snug tracking-tight hover:text-blue-700 dark:hover:text-blue-400 transition-colors text-slate-900 dark:text-slate-100 cursor-pointer break-words"
                      title={item.nome}
                    >
                      {item.nome}
                    </h4>

                    {/* 2. Linha inferior: Foto + Código de barras à esquerda e botão (+) à direita */}
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {/* Photo thumbnail */}
                        <div
                          onClick={() => {
                            if (item.fotoUrl) {
                              setZoomedCatalogProduct(item);
                            } else {
                              handleQuickAdd(item);
                            }
                          }}
                          className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center shrink-0 overflow-hidden relative group transition-colors ${
                            item.fotoUrl
                              ? 'cursor-zoom-in hover:border-blue-400 bg-slate-50 dark:bg-slate-800'
                              : 'cursor-pointer hover:border-blue-400 bg-slate-50/50 dark:bg-slate-800/50'
                          }`}
                          title={
                            item.fotoUrl
                              ? 'Clique na foto para visualizar (1x)'
                              : 'Adicionar item à lista'
                          }
                        >
                          {item.fotoUrl ? (
                            <>
                              <img
                                src={item.fotoUrl}
                                alt={item.nome}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover rounded-lg group-hover:scale-105 transition-transform"
                              />
                              <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-lg">
                                <ZoomIn className="w-3.5 h-3.5 text-white drop-shadow-sm" />
                              </div>
                            </>
                          ) : (
                            <>
                              <Camera className="w-4 h-4 text-slate-400 dark:text-slate-500 stroke-[1.8]" />
                              <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-0.5">Foto</span>
                            </>
                          )}
                        </div>

                        {/* Código de barras quando presente */}
                        {item.codigoBarras && item.codigoBarras.trim() && (
                          <div
                            className="min-w-0 flex-1 cursor-pointer flex items-center gap-1.5 flex-wrap"
                            onClick={() => handleQuickAdd(item)}
                          >
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 px-1.5 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700 leading-none transition-colors"
                              title={`Código de Barras: ${item.codigoBarras}`}
                            >
                              <ScanBarcode className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                              <span>{item.codigoBarras}</span>
                            </span>
                          </div>
                        )}
                      </div>

                      {/* 3. Action Button: Single (+) button without the word Adicionar */}
                      <div className="shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item)}
                          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95 ${
                            isAdded
                              ? 'bg-emerald-600 text-white shadow-emerald-500/20'
                              : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-600 hover:text-white border border-blue-200/80 dark:border-blue-800/70 hover:border-blue-600'
                          }`}
                          title={isAdded ? 'Adicionado à lista!' : `Adicionar "${item.nome}" à lista`}
                        >
                          {isAdded ? (
                            <Check className="w-4 h-4 stroke-[3]" />
                          ) : (
                            <Plus className="w-4 h-4 stroke-[2.8]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item)}
                          className="w-8 h-8 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                          title="Mais opções"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {!catalogIsLoadingInitial && filtered.length > 0 && (
            <div ref={sentinelRef} className="py-3 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {catalogIsLoadingMore || catalogIsLoadingAll ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                  <span>{catalogIsLoadingAll ? 'Buscando em toda a base...' : 'Carregando mais produtos...'}</span>
                </>
              ) : hasMoreVisible ? (
                <button
                  type="button"
                  onClick={() => {
                    if (isSearching) {
                      if (filteredSorted.length > searchVisibleCount) {
                        setSearchVisibleCount((prev) => prev + CATALOG_PAGE_SIZE);
                      } else if (onEnsureAllCatalogLoaded) {
                        void onEnsureAllCatalogLoaded();
                      }
                    } else if (onLoadMoreCatalog) {
                      void onLoadMoreCatalog();
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  Carregar mais produtos
                </button>
              ) : (
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  Todos os {filtered.length} produtos exibidos
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 dark:bg-slate-700 text-white font-bold text-xs hover:bg-slate-900 dark:hover:bg-slate-600 transition-colors cursor-pointer"
          >
            Concluir
          </button>
        </div>
      </div>

      {/* 3x Zoom Image Modal */}
      {zoomedCatalogProduct && zoomedCatalogProduct.fotoUrl && (
        <ImageZoomModal
          isOpen={!!zoomedCatalogProduct}
          onClose={() => setZoomedCatalogProduct(null)}
          imageUrl={zoomedCatalogProduct.fotoUrl}
          title={zoomedCatalogProduct.nome}
          subtitle={`Unidade: ${zoomedCatalogProduct.unidadePadrao || 'UN'}${
            zoomedCatalogProduct.marcaPadrao ? ` • Marca: ${zoomedCatalogProduct.marcaPadrao}` : ''
          }`}
          badge={zoomedCatalogProduct.prioridadePadrao?.toUpperCase()}
        />
      )}
    </div>
  );
};
