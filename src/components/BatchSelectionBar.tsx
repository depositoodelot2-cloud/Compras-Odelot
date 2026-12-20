import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Trash2,
  X,
  ArrowLeftRight,
  GitCommitHorizontal,
  RotateCcw,
  AlertTriangle,
  History,
  Package,
} from 'lucide-react';
import { ProductItem } from '../types';

interface BatchSelectionBarProps {
  selectedCount: number;
  visibleCount: number;
  isRangeMode: boolean;
  hasRangeAnchor: boolean;
  targetSublistName?: string | null;
  onToggleRangeMode: () => void;
  onInvertSelection: () => void;
  onRequestRemove: () => void;
  onCancelSelection: () => void;
}

export const BatchSelectionBar: React.FC<BatchSelectionBarProps> = ({
  selectedCount,
  visibleCount,
  isRangeMode,
  hasRangeAnchor,
  targetSublistName,
  onToggleRangeMode,
  onInvertSelection,
  onRequestRemove,
  onCancelSelection,
}) => {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 flex justify-center pointer-events-none">
      <div className="w-full max-w-xl bg-white/98 dark:bg-slate-900/98 backdrop-blur-md border-t-2 border-blue-500/80 shadow-[0_-8px_30px_rgba(15,23,42,0.14)] px-3 sm:px-4 pt-2.5 pb-3 pointer-events-auto animate-in slide-in-from-bottom-4 duration-150">
        {/* Range mode guidance banner */}
        {isRangeMode && (
          <div className="mb-2 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-200 text-[11px] font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <GitCommitHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              {hasRangeAnchor
                ? 'Modo intervalo ativo: toque no último item para marcar todos entre eles.'
                : 'Modo intervalo ativo: toque no 1º item e depois no último.'}
            </span>
            <button
              type="button"
              onClick={onToggleRangeMode}
              className="text-blue-700 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-100 underline shrink-0 cursor-pointer"
            >
              Sair
            </button>
          </div>
        )}

        {/* Row 1: Counter + Cancel */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2.5 py-1 rounded-xl bg-blue-600 text-white text-xs font-black shadow-2xs shrink-0">
              {selectedCount} {selectedCount === 1 ? 'selecionado' : 'selecionados'}
            </span>
            {visibleCount > 0 && (
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                ({visibleCount} {visibleCount === 1 ? 'visível' : 'visíveis'} no filtro)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onCancelSelection}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 active:scale-95 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span>Cancelar seleção</span>
          </button>
        </div>

        {/* Row 2: Range Selection & Invert Selection */}
        <div className="grid grid-cols-2 gap-2 mb-2">
          <button
            type="button"
            onClick={onToggleRangeMode}
            className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
              isRangeMode
                ? 'bg-blue-600 border-blue-600 text-white shadow-sm ring-2 ring-blue-300 dark:ring-blue-700'
                : 'bg-blue-50/70 border-blue-200 text-blue-800 hover:bg-blue-100/80 dark:bg-blue-950/50 dark:border-blue-800/70 dark:text-blue-300 dark:hover:bg-blue-900/50'
            }`}
            title="Marque o 1º item, toque aqui e depois toque no último item para selecionar todo o intervalo"
          >
            <GitCommitHorizontal className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isRangeMode ? 'Intervalo ativo...' : 'Selecionar intervalo'}
            </span>
          </button>

          <button
            type="button"
            onClick={onInvertSelection}
            className="min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
            title="Marca o que está desmarcado e desmarca o que está marcado nos itens visíveis"
          >
            <ArrowLeftRight className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
            <span className="truncate">Inverter seleção</span>
          </button>
        </div>

        {/* Row 3: Primary Batch Action */}
        <div>
          <button
            type="button"
            onClick={onRequestRemove}
            disabled={selectedCount === 0}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {targetSublistName
                ? `Excluir selecionados da sublista`
                : 'Remover selecionados'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface BatchRemoveConfirmModalProps {
  isOpen: boolean;
  selectedCount: number;
  remainingCount: number;
  targetSublistName?: string | null;
  onConfirmRemove: () => void;
  onConfirmMoveToPurchased: () => void;
  onCancel: () => void;
}

export const BatchRemoveConfirmModal: React.FC<BatchRemoveConfirmModalProps> = ({
  isOpen,
  selectedCount,
  remainingCount,
  targetSublistName,
  onConfirmRemove,
  onConfirmMoveToPurchased,
  onCancel,
}) => {
  if (!isOpen) return null;

  const isSublist = Boolean(targetSublistName);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-black text-slate-900 dark:text-slate-100 leading-snug">
              {isSublist
                ? `Excluir ${selectedCount} ${selectedCount === 1 ? 'item' : 'itens'} da sublista?`
                : `Remover ${selectedCount} ${selectedCount === 1 ? 'item' : 'itens'} da lista?`}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed break-words">
              {isSublist ? (
                <>
                  Os itens selecionados serão excluídos apenas da sublista{' '}
                  <strong className="text-slate-900 dark:text-slate-100">"{targetSublistName}"</strong>.{' '}
                  {remainingCount === 0
                    ? 'A sublista ficará vazia.'
                    : remainingCount === 1
                    ? '1 item continuará na sublista.'
                    : `${remainingCount} itens continuarão na sublista.`}{' '}
                  A lista principal e o catálogo não serão alterados.
                </>
              ) : remainingCount === 0 ? (
                'Nenhum item restará pendente nesta lista para cotação.'
              ) : remainingCount === 1 ? (
                'O 1 item restante continuará para cotação.'
              ) : (
                `Os ${remainingCount} itens restantes continuarão para cotação.`
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={onConfirmRemove}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-98 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{isSublist ? 'Sim, excluir da sublista' : 'Sim, remover da lista'}</span>
          </button>

          {!isSublist && (
            <button
              type="button"
              onClick={onConfirmMoveToPurchased}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/70 active:scale-98 text-emerald-800 dark:text-emerald-300 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Mover para Comprado (Histórico + Catálogo)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCancel}
            className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};

interface BatchUndoSnackbarProps {
  action: 'removed' | 'purchased';
  count: number;
  expiresAt: number;
  onUndo: () => void;
  onDismiss: () => void;
}

export const BatchUndoSnackbar: React.FC<BatchUndoSnackbarProps> = ({
  action,
  count,
  expiresAt,
  onUndo,
  onDismiss,
}) => {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000))
  );

  useEffect(() => {
    const update = () => {
      const rem = Math.ceil((expiresAt - Date.now()) / 1000);
      setSecondsLeft(Math.max(0, rem));
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[65] max-w-md w-[94%] bg-slate-900/95 backdrop-blur-md text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200">
      <div className="flex items-center gap-2.5 min-w-0">
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <div className="text-xs font-semibold text-slate-100 leading-snug">
          {action === 'removed'
            ? `${count} ${count === 1 ? 'item removido' : 'itens removidos'} da lista.`
            : `${count} ${count === 1 ? 'item movido' : 'itens movidos'} para Comprado e salvo no Catálogo.`}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          className="min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
        >
          <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Desfazer ({secondsLeft}s)</span>
        </button>

        <button
          type="button"
          onClick={onDismiss}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          title="Fechar aviso"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

interface PurchasedHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  purchasedProducts: ProductItem[];
  onRestoreProduct: (id: string) => void;
  onRestoreAll: () => void;
  listName: string;
}

export const PurchasedHistoryModal: React.FC<PurchasedHistoryModalProps> = ({
  isOpen,
  onClose,
  purchasedProducts,
  onRestoreProduct,
  onRestoreAll,
  listName,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[82vh] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 truncate">
                Histórico de Comprados
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {listName} • {purchasedProducts.length}{' '}
                {purchasedProducts.length === 1 ? 'item' : 'itens'} (mantidos no Catálogo)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {purchasedProducts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              Nenhum item marcado como comprado nesta lista.
            </div>
          ) : (
            purchasedProducts.map((item) => (
              <div
                key={item.id}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate line-through">
                    {item.nome}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                    <span>Qtd: {item.quantidade} {item.unidade}</span>
                    {item.marca && <span>• {item.marca}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreProduct(item.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/70 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-700 dark:text-blue-400 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reativar</span>
                </button>
              </div>
            ))
          )}
        </div>

        {purchasedProducts.length > 0 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onRestoreAll}
              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reativar todos para lista</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
