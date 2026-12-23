import React from 'react';
import { AlertTriangle, Package, Check, X } from 'lucide-react';
import type { DuplicateBarcodeMatch } from '../services/catalogPaginationService';

interface DuplicateBarcodeModalProps {
  isOpen: boolean;
  barcode: string;
  matches: DuplicateBarcodeMatch[];
  onCancel: () => void;
  onConfirmSave: () => void;
  title?: string;
  message?: string;
}

export const DuplicateBarcodeModal: React.FC<DuplicateBarcodeModalProps> = ({
  isOpen,
  barcode,
  matches,
  onCancel,
  onConfirmSave,
  title,
  message,
}) => {
  if (!isOpen || matches.length === 0) return null;

  const isMultiple = matches.length > 1;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-[390px] rounded-2xl shadow-2xl border border-amber-200/90 dark:border-amber-800/60 overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-amber-100 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/40 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-snug">
                {title || 'Código de barras já cadastrado'}
              </h3>
              {barcode && (
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300/90 mt-0.5 font-mono truncate">
                  EAN: {barcode}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 overflow-y-auto flex-1">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {message
              ? message
              : isMultiple
              ? 'Encontramos produtos já cadastrados com este código de barras:'
              : 'Encontramos um produto já cadastrado com este código de barras:'}
          </p>

          <div className="space-y-2">
            {matches.map((item) => (
              <div
                key={`${item.source}-${item.id}`}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 flex items-center gap-3"
              >
                <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 overflow-hidden">
                  {item.fotoUrl ? (
                    <img
                      src={item.fotoUrl}
                      alt={item.nome}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                      {item.nome}
                    </p>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wide ${
                        item.source === 'lista'
                          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                      }`}
                    >
                      {item.source === 'lista' ? 'Lista' : 'Catálogo'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {item.codigoBarras && (
                      <span className="font-mono font-medium">{item.codigoBarras}</span>
                    )}
                    {item.codigoBarras && item.sublabel && <span>•</span>}
                    {item.sublabel && <span className="truncate">{item.sublabel}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 pt-1">
            Deseja realmente salvar este produto mesmo assim?
          </p>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-xl bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirmSave}
            className="flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Salvar mesmo assim</span>
          </button>
        </div>
      </div>
    </div>
  );
};
