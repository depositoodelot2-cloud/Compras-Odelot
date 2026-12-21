import React, { useState, useRef, useEffect } from 'react';
import {
  Check,
  Camera,
  MoreVertical,
  Edit3,
  Trash2,
  User,
  Tag,
  MessageSquare,
  Sparkles,
  ZoomIn,
  ScanBarcode,
  Lock,
} from 'lucide-react';
import { ProductItem, Priority, UserProfile } from '../types';
import { getUserColorHex } from '../utils';
import { ImageZoomModal } from './ImageZoomModal';

interface ProductCardProps {
  product: ProductItem;
  index?: number;
  onToggleStatus: (id: string) => void;
  onConfirmPurchase?: (product: ProductItem) => void;
  onRequestConfirmPurchase?: (product: ProductItem) => void;
  onEdit: (product: ProductItem) => void;
  onDelete: (id: string) => void;
  isSelected?: boolean;
  isRangeAnchor?: boolean;
  onToggleSelect?: (id: string) => void;
  onCheckboxPointerDown?: (e: React.PointerEvent, productId: string, index: number) => void;
  onCheckboxKeyToggle?: (productId: string, shiftKey: boolean) => void;
  users?: UserProfile[];
  readOnly?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  index = 0,
  onToggleStatus,
  onConfirmPurchase,
  onRequestConfirmPurchase,
  onEdit,
  onDelete,
  isSelected,
  isRangeAnchor,
  onToggleSelect,
  onCheckboxPointerDown,
  onCheckboxKeyToggle,
  users,
  readOnly = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openUpwards, setOpenUpwards] = useState(false);
  const [isPhotoZoomed, setIsPhotoZoomed] = useState(false);
  const [showConfirmInline, setShowConfirmInline] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const isPurchased = product.status === 'comprado';

  // Find user who added this product
  const matchedUser = users?.find(
    (u) =>
      (product.criadoPor?.id && u.id === product.criadoPor.id) ||
      (product.criadoPor?.nome &&
        u.nome.toLowerCase().trim() === product.criadoPor.nome.toLowerCase().trim())
  );

  const creatorName = matchedUser?.nome || product.criadoPor?.nome || 'Usuário';
  const rawInitial =
    matchedUser?.avatar ||
    product.criadoPor?.avatar ||
    (creatorName ? creatorName.charAt(0) : 'U');
  const creatorInitial = rawInitial.toUpperCase();
  const creatorColor = getUserColorHex(matchedUser?.cor || product.criadoPor?.cor);

  const updateMenuPosition = () => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      // BottomNav is 64px, menu is ~180-220px. If less than 240px below, open upwards!
      setOpenUpwards(spaceBelow < 240);
    }
  };

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!menuOpen) {
      updateMenuPosition();
    }
    setMenuOpen((prev) => !prev);
  };

  // Close menu and inline confirmation on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
      if (cardRef.current && !cardRef.current.contains(event.target as Node)) {
        setShowConfirmInline(false);
      }
    };
    if (menuOpen || showConfirmInline) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [menuOpen, showConfirmInline]);

  // Keep menu position updated on scroll or resize when open
  useEffect(() => {
    if (menuOpen) {
      updateMenuPosition();
      const handleScrollOrResize = () => {
        updateMenuPosition();
      };
      window.addEventListener('resize', handleScrollOrResize);
      window.addEventListener('scroll', handleScrollOrResize, true);
      return () => {
        window.removeEventListener('resize', handleScrollOrResize);
        window.removeEventListener('scroll', handleScrollOrResize, true);
      };
    }
  }, [menuOpen]);

  // Priority badge styling matching image.png
  const getPriorityStyle = (prioridade: Priority) => {
    switch (prioridade) {
      case 'cotacao':
        return {
          label: 'COTAÇÃO',
          className: 'border border-amber-300 bg-amber-50/90 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300',
        };
      case 'fixo':
        return {
          label: 'FIXO',
          className: 'border border-blue-300 bg-blue-50/90 text-blue-800 dark:border-blue-700/70 dark:bg-blue-950/60 dark:text-blue-300',
        };
      case 'novo':
        return {
          label: 'NOVO',
          className: 'border border-emerald-300 bg-emerald-50/90 text-emerald-800 dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300',
        };
      case 'urgente':
        return {
          label: 'URGENTE',
          className: 'border border-rose-300 bg-rose-50/90 text-rose-800 dark:border-rose-700/70 dark:bg-rose-950/60 dark:text-rose-300',
        };
      default:
        return {
          label: 'COTAÇÃO',
          className: 'border border-amber-300 bg-amber-50/90 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300',
        };
    }
  };

  const pStyle = getPriorityStyle(product.prioridade);

  return (
    <div
      ref={cardRef}
      data-product-index={index}
      data-product-id={product.id}
      className={`w-full relative bg-white dark:bg-slate-900 rounded-xl border transition-all py-2 px-3 sm:py-2.5 sm:px-3.5 flex items-center gap-2.5 sm:gap-3 shadow-2xs hover:shadow-xs ${
        isPurchased
          ? 'bg-slate-50/75 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-80'
          : isSelected
          ? 'bg-emerald-50/35 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/70'
          : 'border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700'
      } ${isRangeAnchor ? 'ring-2 ring-blue-500 border-blue-500' : ''} ${
        showConfirmInline && !isSelected ? 'ring-2 ring-emerald-500/70 border-emerald-500' : ''
      } ${
        menuOpen ? 'z-30' : 'z-0'
      }`}
    >
      {/* Numeração sequencial discreta no canto superior esquerdo */}
      <span
        className="absolute -top-1.5 -left-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200/90 ring-2 ring-white dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:ring-slate-950 text-[9.5px] font-black tabular-nums leading-none flex items-center justify-center shadow-2xs pointer-events-none select-none"
        aria-hidden="true"
      >
        {index + 1}
      </span>

      {/* 1. Left Checkbox (supports tap, Shift/Intervalo & vertical drag-select) + Botão de confirmação inline (via menu) */}
      <div
        data-product-checkbox-id={product.id}
        className="flex items-center gap-2 shrink-0 touch-none select-none py-1.5 -my-1.5 pl-1 -ml-1 pr-1"
        onPointerDown={(e) => {
          if (!isPurchased && !readOnly && onCheckboxPointerDown) {
            e.stopPropagation();
            onCheckboxPointerDown(e, product.id, index);
          }
        }}
      >
        <button
          type="button"
          disabled={readOnly}
          onClick={(e) => {
            e.stopPropagation();
            if (readOnly) return;
            if (isPurchased) {
              onToggleStatus(product.id);
              return;
            }
            if (onCheckboxPointerDown) {
              // Keyboard activation (Enter / Space) has e.detail === 0
              if (e.detail === 0) {
                onCheckboxKeyToggle?.(product.id, e.shiftKey);
              }
            } else if (onToggleSelect) {
              onToggleSelect(product.id);
            } else {
              setShowConfirmInline(!showConfirmInline);
            }
          }}
          className={`w-6 h-6 sm:w-6.5 sm:h-6.5 rounded-lg border-2 flex items-center justify-center transition-colors shrink-0 ${
            readOnly
              ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 cursor-not-allowed'
              : isPurchased || isSelected || showConfirmInline
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs cursor-pointer'
              : 'border-slate-300 dark:border-slate-600 hover:border-emerald-500 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/50 bg-white dark:bg-slate-800 text-transparent cursor-pointer'
          }`}
          title={
            readOnly
              ? 'Sublista antiga (somente leitura)'
              : isPurchased
              ? 'Comprado'
              : isSelected
              ? 'Desmarcar item'
              : 'Selecionar item (arraste verticalmente para marcar vários)'
          }
          aria-pressed={!!isSelected}
        >
          {readOnly ? (
            <Lock className="w-3 h-3" />
          ) : (
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          )}
        </button>

        {/* Botão de confirmação na frente do checkbox */}
        {showConfirmInline && !isPurchased && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowConfirmInline(false);
              if (onConfirmPurchase) {
                onConfirmPurchase(product);
              } else if (onRequestConfirmPurchase) {
                onRequestConfirmPurchase(product);
              } else {
                onToggleStatus(product.id);
              }
            }}
            className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-sm transition-all cursor-pointer whitespace-nowrap shrink-0 animate-in fade-in slide-in-from-left-2 duration-150"
            title="Confirmar compra deste produto"
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
            <span>Sim, já foi comprado</span>
          </button>
        )}
      </div>

      {/* 2. Center Content: Product title above Photo + metadata row */}
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* Product Title starting directly above the product image */}
        <h3
          className={`font-extrabold text-[13px] sm:text-sm leading-snug tracking-tight break-words ${
            isPurchased ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'
          }`}
          title={product.nome}
        >
          {product.nome}
        </h3>

        {/* Photo + Priority Badge + User Initial Circle + Blue Quantity + Barcode */}
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Photo square with 3x zoom on click */}
          <div
            onClick={() => {
              if (product.fotoUrl) {
                setIsPhotoZoomed(true);
              }
            }}
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center shrink-0 overflow-hidden relative group transition-colors ${
              product.fotoUrl
                ? 'cursor-zoom-in hover:border-blue-400 bg-slate-50 dark:bg-slate-800'
                : 'cursor-default bg-slate-50/50 dark:bg-slate-800/50'
            }`}
            title={
              product.fotoUrl
                ? 'Clique na foto para visualizar em tamanho ampliado (1x)'
                : 'Sem foto cadastrada (para editar ou adicionar foto, use os 3 pontinhos)'
            }
          >
            {product.fotoUrl ? (
              <>
                <img
                  src={product.fotoUrl}
                  alt={product.nome}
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
                <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-0.5">
                  Foto
                </span>
              </>
            )}
          </div>

          {/* Priority Badge + User Initial Circle + Blue Quantity + Barcode */}
          <div className="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
            {/* Priority Badge */}
            <span
              className={`px-1.5 py-0.5 rounded-md font-bold text-[10px] uppercase tracking-wide leading-none ${pStyle.className}`}
            >
              {pStyle.label}
            </span>

            {/* User Initial Circle with User Color */}
            <span
              style={{
                borderColor: creatorColor,
                color: creatorColor,
                backgroundColor: `${creatorColor}15`,
              }}
              className="w-4.5 h-4.5 rounded-full border-[1.5px] font-black text-[9.5px] flex items-center justify-center shrink-0 leading-none shadow-2xs select-none transition-transform hover:scale-110"
              title={`Adicionado por: ${creatorName}`}
            >
              {creatorInitial}
            </span>

            {/* Quantity in Bold Blue */}
            <span className="text-blue-600 dark:text-blue-400 font-extrabold text-xs sm:text-sm leading-none">
              {product.quantidade}
            </span>

            {/* Barcode numbers after quantity when present */}
            {product.codigoBarras && product.codigoBarras.trim() && (
              <span
                className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 px-1.5 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700 leading-none transition-colors"
                title={`Código de Barras: ${product.codigoBarras}`}
              >
                <ScanBarcode className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                <span>{product.codigoBarras}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4. 3-dots Menu Icon on the right */}
      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={handleToggleMenu}
          className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
          title="Opções do produto"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {/* Dropdown Action Menu */}
        {menuOpen && (
          <div
            className={`absolute right-0 z-50 w-52 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 animate-in fade-in zoom-in-95 duration-150 max-h-[min(320px,75vh)] overflow-y-auto ${
              openUpwards
                ? 'bottom-full mb-1.5 origin-bottom-right'
                : 'top-full mt-1.5 origin-top-right'
            }`}
          >
            {readOnly ? (
              <div className="px-3 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <span>Somente leitura</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(product);
                }}
                className="w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Editar Produto</span>
              </button>
            )}

            {product.observacao && (
              <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 italic max-h-16 overflow-y-auto break-words">
                "{product.observacao}"
              </div>
            )}

            {product.criadoPor?.nome && (
              <div className="px-3 py-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <User className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                <span>Por: {product.criadoPor.nome}</span>
              </div>
            )}

            {!readOnly && (
              <>
                <div className="border-t border-slate-100 dark:border-slate-800 my-1"></div>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(product.id);
                  }}
                  className="w-full px-3 py-1.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  <span>Excluir Produto</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 5. 3x Zoom Image Modal Lightbox */}
      {product.fotoUrl && (
        <ImageZoomModal
          isOpen={isPhotoZoomed}
          onClose={() => setIsPhotoZoomed(false)}
          imageUrl={product.fotoUrl}
          title={product.nome}
          subtitle={`Prioridade: ${pStyle.label} • Quantidade: ${product.quantidade}`}
          badge={pStyle.label}
        />
      )}
    </div>
  );
};

interface EmptyStateProps {
  onOpenCatalog: () => void;
  onOpenNewProduct: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  onOpenCatalog,
  onOpenNewProduct,
}) => {
  return (
    <div className="px-4 py-12 text-center flex flex-col items-center justify-center">
      <div className="w-16 h-16 rounded-3xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3 shadow-inner">
        <Camera className="w-8 h-8 text-blue-500 dark:text-blue-400" />
      </div>
      <h3 className="text-base font-black text-slate-800 dark:text-slate-100">
        Nenhum produto nesta lista
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mt-1">
        Adicione produtos com fotos, prioridade (Fixo, Novo, Cotação, Urgente) ou importe da base.
      </p>

      <div className="flex items-center gap-2 mt-4">
        <button
          onClick={onOpenCatalog}
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
        >
          Base de Produtos
        </button>
        <button
          onClick={onOpenNewProduct}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-2xs cursor-pointer"
        >
          + Adicionar Produto
        </button>
      </div>
    </div>
  );
};
