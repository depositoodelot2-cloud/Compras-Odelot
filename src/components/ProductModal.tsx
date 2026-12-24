import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ScanBarcode,
  Plus,
  Minus,
  Camera,
  Check,
  ChevronDown,
  AlertCircle,
  Loader2,
  ShoppingCart,
  Upload,
  Archive,
  Pencil,
} from 'lucide-react';
import { ProductItem, Priority, UserProfile, PurchaseList, CatalogProduct } from '../types';
import { getUserColorHex, capitalizeWords, normalizeSearchText, matchesTokenizedSearch } from '../utils';
import { CameraModal } from './CameraModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { DuplicateBarcodeModal } from './DuplicateBarcodeModal';
import { compressImageToBlob } from '../utils/imageUtils';
import {
  findCatalogDuplicatesByBarcode,
  findListDuplicatesByBarcode,
  type DuplicateBarcodeMatch,
} from '../services/catalogPaginationService';
import {
  uploadImageWithFallback,
  translateStorageError,
  isBlobImageUrl,
} from '../firebase';

interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    productData: Omit<ProductItem, 'id' | 'criadoEm'> & { id?: string },
    saveToCatalog?: boolean,
    pendingPhotoBlob?: Blob | null
  ) => void | Promise<void>;
  onSaveToCatalog?: (item: Omit<CatalogProduct, 'id'> & { id?: string }) => void | Promise<void>;
  productToEdit?: ProductItem | null;
  activeList: PurchaseList;
  users: UserProfile[];
  currentUser: UserProfile;
  catalog?: CatalogProduct[];
  existingProducts?: ProductItem[];
  onEnsureAllCatalogLoaded?: () => Promise<CatalogProduct[]>;
  onOpenNewUser?: () => void;
  onEditUser?: (user: UserProfile) => void;
  targetSublistName?: string;
}

const COMMON_UNITS = [
  'unidade(s)',
  'barra(s)',
  'caixa(s)',
  'metro(s)',
  'quilo(s)',
  'pacote(s)',
  'rolo(s)',
  'par(es)',
  'litro(s)',
];

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onSaveToCatalog,
  productToEdit,
  activeList,
  users,
  currentUser,
  catalog = [],
  existingProducts = [],
  onEnsureAllCatalogLoaded,
  onOpenNewUser,
  onEditUser,
  targetSublistName,
}) => {
  const [prioridade, setPrioridade] = useState<Priority>('cotacao');
  const [selectedUserId, setSelectedUserId] = useState<string>(currentUser?.id || '');
  const [codigoBarras, setCodigoBarras] = useState('');
  const [nome, setNome] = useState('');
  const [marca, setMarca] = useState(activeList?.fabrica || '');
  const [quantidade, setQuantidade] = useState<number>(1);
  const [unidade, setUnidade] = useState('unidade(s)');
  const [fotoUrl, setFotoUrl] = useState<string>('');
  const [pendingPhotoBlob, setPendingPhotoBlob] = useState<Blob | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingActionWithoutPhoto, setPendingActionWithoutPhoto] = useState<{
    saveToCatalog: boolean;
    onlyCatalog: boolean;
  } | null>(null);
  const [showCatalogSuggestions, setShowCatalogSuggestions] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [saveToCatalogChecked, setSaveToCatalogChecked] = useState(true);
  const [isCheckingBarcode, setIsCheckingBarcode] = useState(false);
  const [duplicateBarcodeMatches, setDuplicateBarcodeMatches] = useState<DuplicateBarcodeMatch[]>([]);
  const [pendingDuplicateSaveArgs, setPendingDuplicateSaveArgs] = useState<{
    saveToCatalog: boolean;
    onlyCatalog: boolean;
    skipPhotoUpload: boolean;
    barcode: string;
  } | null>(null);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const draftProductIdRef = useRef<string>('');
  const previewObjectUrlRef = useRef<string | null>(null);
  const lastInitializedKeyRef = useRef<string | null>(null);
  const hasManuallyToggledCatalogRef = useRef(false);

  const revokePreviewUrl = () => {
    if (previewObjectUrlRef.current && previewObjectUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      } catch {}
    }
    previewObjectUrlRef.current = null;
  };

  useEffect(() => {
    if (!isOpen) {
      lastInitializedKeyRef.current = null;
      return;
    }

    const initKey = `${productToEdit?.id || 'new'}_${productToEdit?.codigoBarras || ''}`;
    if (lastInitializedKeyRef.current === initKey) {
      return;
    }
    lastInitializedKeyRef.current = initKey;

    revokePreviewUrl();
    setPendingPhotoBlob(null);
    setIsProcessingPhoto(false);
    setIsUploadingPhoto(false);
    setIsSaving(false);
    setPhotoError(null);
    setSaveError(null);
    setPendingActionWithoutPhoto(null);
    setShowCatalogSuggestions(false);
    setIsCheckingBarcode(false);
    setDuplicateBarcodeMatches([]);
    setPendingDuplicateSaveArgs(null);
    hasManuallyToggledCatalogRef.current = false;

    if (productToEdit) {
      draftProductIdRef.current = productToEdit.id || `prod-${Date.now()}`;
      setPrioridade(productToEdit.prioridade || 'cotacao');
      setSelectedUserId(productToEdit.criadoPor?.id || currentUser?.id || '');
      setCodigoBarras(productToEdit.codigoBarras || '');
      setNome(capitalizeWords(productToEdit.nome || ''));
      setMarca(productToEdit.marca || activeList?.fabrica || '');
      setQuantidade(productToEdit.quantidade !== undefined && productToEdit.quantidade !== null ? productToEdit.quantidade : 1);
      setUnidade(productToEdit.unidade || 'unidade(s)');
      setFotoUrl(productToEdit.fotoUrl || '');
      setSaveToCatalogChecked(false);
    } else {
      draftProductIdRef.current = `prod-${Date.now()}`;
      setPrioridade('cotacao');
      setSelectedUserId(currentUser?.id || '');
      setCodigoBarras('');
      setNome('');
      setMarca(activeList?.fabrica || '');
      setQuantidade(1);
      setUnidade('unidade(s)');
      setFotoUrl('');
      setSaveToCatalogChecked(!targetSublistName);
    }
  }, [isOpen, productToEdit, activeList?.id, activeList?.fabrica, currentUser?.id, targetSublistName]);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, []);

  if (!isOpen) return null;

  const isEditingExisting = Boolean(productToEdit && productToEdit.id);
  const selectedBuyer = users.find((u) => u.id === selectedUserId) || currentUser;

  const getBuyerInitials = (user: UserProfile): string => {
    const clean = String(user?.nome || '').trim();
    if (clean.length >= 2) return clean.slice(0, 2).toUpperCase();
    return (user?.avatar || clean || 'U').slice(0, 2).toUpperCase();
  };

  const priorityOptions: Array<{ value: Priority; label: string; activeClass: string }> = [
    { value: 'cotacao', label: 'Cotação', activeClass: 'bg-orange-500 border-orange-500 text-white shadow-xs' },
    { value: 'urgente', label: 'Urgente', activeClass: 'bg-rose-600 border-rose-600 text-white shadow-xs' },
    { value: 'novo', label: 'Novo', activeClass: 'bg-emerald-600 border-emerald-600 text-white shadow-xs' },
    { value: 'fixo', label: 'Fixo', activeClass: 'bg-blue-600 border-blue-600 text-white shadow-xs' },
  ];

  // Filter catalog suggestions when typing in Nome (tokenized, accent-insensitive, any order)
  const normalizedNameQuery = normalizeSearchText(nome);
  const suggestions = normalizedNameQuery
    ? catalog.filter((c) => matchesTokenizedSearch(nome, [c.nome]))
    : [];

  // Trigger full catalog hydration on demand when typing in Nome so autocomplete searches the whole base
  useEffect(() => {
    if (!isOpen || !normalizedNameQuery || !onEnsureAllCatalogLoaded) return;
    const timer = setTimeout(() => {
      void onEnsureAllCatalogLoaded();
    }, 300);
    return () => clearTimeout(timer);
  }, [isOpen, normalizedNameQuery, onEnsureAllCatalogLoaded]);

  const handleSelectSuggestion = (catItem: CatalogProduct) => {
    setNome(capitalizeWords(catItem.nome));
    setMarca(catItem.marcaPadrao || activeList.fabrica);
    if (catItem.unidadePadrao) {
      const matchUnit = COMMON_UNITS.find((u) =>
        u.toLowerCase().startsWith(catItem.unidadePadrao.toLowerCase())
      );
      setUnidade(matchUnit || catItem.unidadePadrao);
    }
    if (catItem.codigoBarras) setCodigoBarras(catItem.codigoBarras);
    if (catItem.fotoUrl) {
      revokePreviewUrl();
      setPendingPhotoBlob(null);
      setPhotoError(null);
      setFotoUrl(catItem.fotoUrl);
    }
    setSaveToCatalogChecked(false);
    hasManuallyToggledCatalogRef.current = false;
    setShowCatalogSuggestions(false);
  };

  const handleScanBarcode = () => {
    setIsBarcodeScannerOpen(true);
  };

  const handleBarcodeScanned = (scannedCode: string) => {
    const cleanCode = scannedCode.trim();
    setCodigoBarras(cleanCode);
    setIsBarcodeScannerOpen(false);

    // If catalog has an item with this barcode, auto-populate details
    const matched = catalog.find(
      (c) => c.codigoBarras && c.codigoBarras.trim() === cleanCode
    );
    if (matched) {
      if (!nome.trim()) setNome(capitalizeWords(matched.nome));
      if (matched.marcaPadrao && !marca.trim()) setMarca(matched.marcaPadrao);
      if (matched.unidadePadrao) {
        const matchUnit = COMMON_UNITS.find((u) =>
          u.toLowerCase().startsWith(matched.unidadePadrao.toLowerCase())
        );
        setUnidade(matchUnit || matched.unidadePadrao);
      }
      if (matched.fotoUrl && !fotoUrl) {
        revokePreviewUrl();
        setPendingPhotoBlob(null);
        setPhotoError(null);
        setFotoUrl(matched.fotoUrl);
      }
      if (matched.prioridadePadrao) setPrioridade(matched.prioridadePadrao);
      if (!isEditingExisting && !hasManuallyToggledCatalogRef.current) {
        setSaveToCatalogChecked(false);
      }
    } else if (!isEditingExisting && !hasManuallyToggledCatalogRef.current) {
      const q = normalizeSearchText(nome);
      if (q && !catalog.some((c) => matchesTokenizedSearch(nome, [c.nome]))) {
        setSaveToCatalogChecked(true);
      }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPhotoError(null);
      setIsProcessingPhoto(true);
      try {
        const compressed = await compressImageToBlob(file, 800, 800, 0.7);
        revokePreviewUrl();
        previewObjectUrlRef.current = compressed.previewUrl;
        setFotoUrl(compressed.previewUrl);
        setPendingPhotoBlob(compressed.blob);
      } catch (err: any) {
        console.warn('Erro ao processar imagem:', err);
        setPhotoError(err?.message || 'Não foi possível processar a imagem selecionada. Tente outra foto.');
      } finally {
        setIsProcessingPhoto(false);
      }
      // Reset input value so selecting the same file again triggers onChange
      e.target.value = '';
    }
  };

  const handleQuantityIncrement = () => {
    setQuantidade((prev) => prev + 1);
  };

  const handleQuantityDecrement = () => {
    setQuantidade((prev) => (prev > 0 ? (prev > 1 ? prev - 1 : 0) : 0));
  };

  const handleSaveAction = async (
    saveToCatalog: boolean,
    onlyCatalog = false,
    skipPhotoUpload = false,
    skipBarcodeCheck = false
  ) => {
    if (isSaving || isUploadingPhoto || isProcessingPhoto || isCheckingBarcode) {
      return;
    }

    if (!nome.trim()) {
      setSaveError('Informe o nome do produto para salvar.');
      nameInputRef.current?.focus();
      return;
    }

    const targetListId = activeList?.id || productToEdit?.listaId || '';
    if (!onlyCatalog && !targetListId) {
      setSaveError('Nenhuma lista de compras selecionada. Selecione ou crie uma lista antes de salvar.');
      return;
    }

    const cleanBarcode = codigoBarras.trim();
    if (!isEditingExisting && !skipBarcodeCheck && cleanBarcode) {
      setIsCheckingBarcode(true);
      try {
        const listMatches = onlyCatalog
          ? []
          : findListDuplicatesByBarcode(cleanBarcode, existingProducts);
        const catalogMatches =
          saveToCatalog || onlyCatalog
            ? await findCatalogDuplicatesByBarcode(cleanBarcode, catalog)
            : [];
        const dedupedMap = new Map<string, DuplicateBarcodeMatch>();
        for (const m of [...listMatches, ...catalogMatches]) {
          if (!dedupedMap.has(`${m.source}-${m.id}`)) {
            dedupedMap.set(`${m.source}-${m.id}`, m);
          }
        }
        const combined = Array.from(dedupedMap.values());
        if (combined.length > 0) {
          setDuplicateBarcodeMatches(combined);
          setPendingDuplicateSaveArgs({
            saveToCatalog,
            onlyCatalog,
            skipPhotoUpload,
            barcode: cleanBarcode,
          });
          return;
        }
      } finally {
        setIsCheckingBarcode(false);
      }
    }

    const user = users.find((u) => u.id === selectedUserId) || currentUser;
    const prodId = (productToEdit && productToEdit.id) ? productToEdit.id : (draftProductIdRef.current || `prod-${Date.now()}`);
    let finalFotoUrl = skipPhotoUpload
      ? ((productToEdit?.fotoUrl && !isBlobImageUrl(productToEdit.fotoUrl)) ? productToEdit.fotoUrl : '')
      : fotoUrl;
    const activeBlobToSave = skipPhotoUpload ? null : pendingPhotoBlob;

    setPhotoError(null);
    setSaveError(null);
    setPendingActionWithoutPhoto(null);

    let blobToPassOnSave: Blob | null = activeBlobToSave;

    if (activeBlobToSave) {
      setIsUploadingPhoto(true);
      try {
        if (onlyCatalog) {
          const existingCatalogItem = catalog.find(
            (c) => c.nome.toLowerCase() === capitalizeWords(nome.trim()).toLowerCase()
          );
          const catId = existingCatalogItem?.id || `cat-${Date.now()}`;
          const uploadResult = await uploadImageWithFallback(`catalogo/${catId}.webp`, activeBlobToSave);
          finalFotoUrl = uploadResult.url;
          blobToPassOnSave = uploadResult.usedFallback ? null : activeBlobToSave;
          if (onSaveToCatalog) {
            await onSaveToCatalog({
              id: catId,
              nome: capitalizeWords(nome.trim()),
              marcaPadrao: marca.trim() || activeList?.fabrica || 'Geral',
              unidadePadrao: unidade,
              fabricaSugerida: activeList?.fabrica || 'Geral',
              prioridadePadrao: prioridade,
              codigoBarras: codigoBarras.trim() || undefined,
              fotoUrl: finalFotoUrl,
            });
          }
          revokePreviewUrl();
          setPendingPhotoBlob(null);
          setIsUploadingPhoto(false);
          onClose();
          return;
        }

        const uploadResult = await uploadImageWithFallback(`produtos/${prodId}.webp`, activeBlobToSave);
        finalFotoUrl = uploadResult.url;
        blobToPassOnSave = uploadResult.usedFallback ? null : activeBlobToSave;
      } catch (err: any) {
        setPhotoError(translateStorageError(err));
        setPendingActionWithoutPhoto({ saveToCatalog, onlyCatalog });
        setIsUploadingPhoto(false);
        return;
      }
      setIsUploadingPhoto(false);
    }

    setIsSaving(true);
    try {
      if (onlyCatalog && onSaveToCatalog) {
        const existingCatalogItem = catalog.find(
          (c) => c.nome.toLowerCase() === capitalizeWords(nome.trim()).toLowerCase()
        );
        await onSaveToCatalog({
          id: existingCatalogItem?.id,
          nome: capitalizeWords(nome.trim()),
          marcaPadrao: marca.trim() || activeList?.fabrica || 'Geral',
          unidadePadrao: unidade,
          fabricaSugerida: activeList?.fabrica || 'Geral',
          prioridadePadrao: prioridade,
          codigoBarras: codigoBarras.trim() || undefined,
          fotoUrl: isBlobImageUrl(finalFotoUrl) ? '' : (finalFotoUrl || ''),
        });
        revokePreviewUrl();
        setPendingPhotoBlob(null);
        onClose();
        return;
      }

      const parsedQtd = typeof quantidade === 'number' ? quantidade : parseFloat(String(quantidade));
      const finalQtd = isNaN(parsedQtd) || parsedQtd < 0 ? 0 : parsedQtd;
      const safeFotoUrl = isBlobImageUrl(finalFotoUrl) ? '' : (finalFotoUrl || '');

      await onSave(
        {
          id: productToEdit?.id ? productToEdit.id : prodId,
          listaId: targetListId,
          nome: capitalizeWords(nome.trim()),
          marca: marca.trim() || activeList?.fabrica || 'Geral',
          unidade,
          quantidade: finalQtd,
          prioridade,
          criadoPor: {
            id: user?.id || currentUser?.id || 'admin',
            nome: user?.nome || currentUser?.nome || 'Usuário',
            cargo: user?.cargo || currentUser?.cargo || 'Colaborador',
            avatar: user?.avatar || currentUser?.avatar || 'U',
            cor: user?.cor || currentUser?.cor || '#2563eb',
          },
          status: productToEdit?.status || 'pendente',
          codigoBarras: codigoBarras.trim() || undefined,
          fotoUrl: safeFotoUrl,
          fornecedorEscolhidoId: productToEdit?.fornecedorEscolhidoId,
        },
        saveToCatalog,
        blobToPassOnSave
      );

      revokePreviewUrl();
      setPendingPhotoBlob(null);
      onClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Não foi possível salvar o produto na lista. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={`fixed inset-0 ${targetSublistName ? 'z-[60]' : 'z-50'} flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200`}>
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-[28px] sm:rounded-[28px] shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[95vh] animate-in slide-in-from-bottom-6 duration-200">
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 tracking-tight truncate leading-tight">
                {isEditingExisting ? 'Editar Produto' : 'Adicionar Item à Lista'}
              </h2>
              {targetSublistName && (
                <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 truncate mt-0.5">
                  Sublista: {targetSublistName}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Content */}
        <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1">
          {/* Hidden file inputs for photo upload */}
          <input
            type="file"
            ref={galleryInputRef}
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <input
            type="file"
            ref={cameraInputRef}
            accept="image/*"
            capture="environment"
            onChange={handleFileUpload}
            className="hidden"
          />

          {/* Nome do Item / Produto * */}
          <div className="relative">
            <label className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
              Nome do Item / Produto <span className="text-rose-500">*</span>
            </label>
            <div className="relative flex items-center">
              <input
                ref={nameInputRef}
                type="text"
                required
                value={nome}
                onChange={(e) => {
                  const nextValue = capitalizeWords(e.target.value);
                  setNome(nextValue);
                  setSaveError(null);
                  setShowCatalogSuggestions(true);
                  if (!isEditingExisting && !hasManuallyToggledCatalogRef.current) {
                    const q = normalizeSearchText(nextValue);
                    if (!q) {
                      setSaveToCatalogChecked(!targetSublistName);
                    } else {
                      const hasMatch = catalog.some((c) => matchesTokenizedSearch(nextValue, [c.nome]));
                      setSaveToCatalogChecked(!hasMatch);
                    }
                  }
                }}
                onFocus={() => setShowCatalogSuggestions(true)}
                onBlur={() => {
                  setTimeout(() => setShowCatalogSuggestions(false), 160);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setShowCatalogSuggestions(false);
                  }
                }}
                placeholder="Ex: Joelho 90 Soldável 32mm Krona"
                className={`w-full pl-3.5 ${nome ? 'pr-10' : 'pr-3.5'} py-2.5 bg-slate-50 focus:bg-white dark:bg-slate-800 dark:focus:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden transition-all`}
                autoFocus
              />
              {nome && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setNome('');
                    setSaveError(null);
                    setShowCatalogSuggestions(false);
                    if (!isEditingExisting && !hasManuallyToggledCatalogRef.current) {
                      setSaveToCatalogChecked(!targetSublistName);
                    }
                  }}
                  className="absolute right-2 p-1 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors cursor-pointer flex items-center justify-center"
                  title="Limpar nome"
                  aria-label="Limpar nome"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Autocomplete suggestions dropdown */}
            {showCatalogSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 rounded-xl border border-blue-200 dark:border-slate-700 shadow-xl z-20 max-h-[308px] overflow-y-auto p-1.5 space-y-1">
                <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 px-2 py-0.5">
                  Sugestões da Base de Produtos:
                </p>
                {suggestions.map((sug) => (
                  <button
                    key={sug.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(sug)}
                    className="w-full text-left p-2 hover:bg-blue-50/80 dark:hover:bg-blue-950/50 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-blue-200 dark:hover:border-blue-700 text-xs flex items-center gap-2.5 transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center bg-slate-50 dark:bg-slate-800 shrink-0 text-slate-400 dark:text-slate-500 overflow-hidden">
                      {sug.fotoUrl ? (
                        <img src={sug.fotoUrl} alt={sug.nome} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-slate-900 dark:text-slate-100 block truncate">{sug.nome}</span>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">
                          {sug.marcaPadrao}
                        </span>
                        {sug.unidadePadrao && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{sug.unidadePadrao}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Photo Row */}
          <div>
            <div className="flex items-center gap-3">
              <div className="relative w-16 h-16 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                {fotoUrl ? (
                  <>
                    <img
                      src={fotoUrl}
                      alt="Foto do produto"
                      className="w-full h-full object-cover"
                    />
                    {isUploadingPhoto && (
                      <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center">
                        <Loader2 className="w-4 h-4 text-white animate-spin" />
                      </div>
                    )}
                    {!isUploadingPhoto && (
                      <button
                        type="button"
                        onClick={() => {
                          revokePreviewUrl();
                          setPendingPhotoBlob(null);
                          setPhotoError(null);
                          setFotoUrl('');
                        }}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs cursor-pointer"
                        title="Remover foto"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </>
                ) : isProcessingPhoto ? (
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
                ) : (
                  <Archive className="w-6 h-6 text-slate-500 dark:text-slate-400" />
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUploadingPhoto || isProcessingPhoto}
                  onClick={() => galleryInputRef.current?.click()}
                  className="w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 disabled:opacity-50 text-blue-600 dark:text-blue-400 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                  title="Selecionar foto da galeria"
                  aria-label="Selecionar foto da galeria"
                >
                  <Upload className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  disabled={isUploadingPhoto || isProcessingPhoto}
                  onClick={() => setIsCameraOpen(true)}
                  className="w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 disabled:opacity-50 text-blue-600 dark:text-blue-400 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                  title="Tirar foto com a câmera"
                  aria-label="Tirar foto com a câmera"
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>

              {(isUploadingPhoto || isProcessingPhoto) && (
                <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {isUploadingPhoto ? 'Enviando...' : 'Processando...'}
                </span>
              )}
            </div>

            {photoError && (
              <div className="mt-2.5 p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl space-y-2 text-xs text-rose-800 dark:text-rose-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span className="flex-1 leading-snug font-medium">{photoError}</span>
                </div>
                {pendingActionWithoutPhoto && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveAction(
                        pendingActionWithoutPhoto.saveToCatalog,
                        pendingActionWithoutPhoto.onlyCatalog,
                        true
                      )
                    }
                    className="w-full py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Salvar produto mesmo assim (sem foto)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Quantidade & Código de Barras (EAN) */}
          <div className="grid grid-cols-[minmax(132px,0.82fr)_1.18fr] gap-3">
            {/* Quantidade */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  Quantidade
                </label>
                <div className="relative inline-flex items-center shrink-0">
                  <select
                    value={unidade}
                    onChange={(e) => setUnidade(e.target.value)}
                    className="appearance-none bg-transparent pr-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer focus:outline-hidden max-w-[68px] truncate"
                    aria-label="Unidade"
                  >
                    {COMMON_UNITS.map((u) => (
                      <option key={u} value={u} className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">
                        {u}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute right-0 pointer-events-none" />
                </div>
              </div>
              <div className="h-[42px] bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center overflow-hidden">
                <button
                  type="button"
                  onClick={handleQuantityDecrement}
                  className="w-8 h-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  aria-label="Diminuir quantidade"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quantidade === 0 ? '0' : (quantidade || '')}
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
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '') {
                      setQuantidade(0);
                    } else {
                      const num = parseFloat(val);
                      setQuantidade(isNaN(num) ? 0 : Math.max(0, num));
                    }
                  }}
                  className="flex-1 min-w-0 h-full text-center text-sm font-black tabular-nums text-slate-900 dark:text-slate-100 bg-transparent outline-hidden"
                />
                <button
                  type="button"
                  onClick={handleQuantityIncrement}
                  className="w-8 h-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  aria-label="Aumentar quantidade"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Código de Barras (EAN) */}
            <div className="min-w-0">
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5 truncate">
                Código de Barras (EAN)
              </label>
              <div className="relative flex items-center h-[42px]">
                <input
                  type="text"
                  value={codigoBarras}
                  onChange={(e) => setCodigoBarras(e.target.value)}
                  placeholder="789..."
                  className="w-full h-full pl-3 pr-9 bg-slate-50 focus:bg-white dark:bg-slate-800 dark:focus:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-blue-500 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden transition-all"
                />
                <button
                  type="button"
                  onClick={handleScanBarcode}
                  className="absolute right-2.5 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
                  title="Escanear Código de Barras"
                  aria-label="Escanear Código de Barras"
                >
                  <ScanBarcode className="w-4.5 h-4.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Prioridade */}
          <div>
            <label className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
              Prioridade
            </label>
            <div className="grid grid-cols-4 gap-2">
              {priorityOptions.map((opt) => {
                const isActive = prioridade === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrioridade(opt.value)}
                    className={`min-h-[38px] px-2 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer text-center whitespace-nowrap ${
                      isActive
                        ? opt.activeClass
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Comprador */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 min-w-0 text-xs">
                <span className="font-bold text-slate-900 dark:text-slate-100 shrink-0">
                  Comprador
                </span>
                {selectedBuyer?.nome && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">•</span>
                    <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
                      {selectedBuyer.nome}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onEditUser && selectedBuyer && (
                  <button
                    type="button"
                    onClick={() => onEditUser(selectedBuyer)}
                    className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Editar</span>
                  </button>
                )}
                {onOpenNewUser && (
                  <button
                    type="button"
                    onClick={onOpenNewUser}
                    className="h-7 px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Novo</span>
                  </button>
                )}
              </div>
            </div>

            <div
              className={`grid gap-1.5 ${
                users.length <= 1
                  ? 'grid-cols-1'
                  : users.length === 2
                  ? 'grid-cols-2'
                  : users.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-4'
              }`}
            >
              {users.map((user) => {
                const isSelected = selectedUserId === user.id;
                const userColor = getUserColorHex(user.cor);
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => setSelectedUserId(user.id)}
                    className={`min-w-0 min-h-[40px] px-1.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-all active:scale-98 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                    }`}
                    title={`${user.nome} (${user.cargo})`}
                  >
                    {!isSelected && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: userColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{getBuyerInitials(user)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Checkbox: Salvar também na base de Produtos */}
          <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={saveToCatalogChecked}
              onChange={(e) => {
                hasManuallyToggledCatalogRef.current = true;
                setSaveToCatalogChecked(e.target.checked);
              }}
              className="w-4 h-4 rounded accent-blue-600 cursor-pointer shrink-0"
            />
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Salvar também na base de Produtos
            </span>
          </label>

          {saveError && (
            <div className="p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1 leading-snug font-semibold">{saveError}</span>
            </div>
          )}

          {/* Footer Buttons: [ Cancelar ] [ ✔ Adicionar Item ] */}
          <div className="grid grid-cols-2 gap-3 pt-1 pb-1">
            <button
              type="button"
              disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-200 font-bold text-sm flex items-center justify-center transition-colors cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={isSaving || isUploadingPhoto || isProcessingPhoto || isCheckingBarcode || !nome.trim()}
              onClick={() => handleSaveAction(saveToCatalogChecked)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-500/70 dark:disabled:bg-blue-700/50 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-98 cursor-pointer disabled:cursor-not-allowed"
            >
              {isCheckingBarcode ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Verificando...</span>
                </>
              ) : isUploadingPhoto ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Enviando...</span>
                </>
              ) : isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span className="truncate">
                    {isEditingExisting ? 'Salvar Alteração' : 'Adicionar Item'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Live Camera Viewfinder Modal */}
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(previewUrl, blob) => {
          revokePreviewUrl();
          if (previewUrl.startsWith('blob:')) {
            previewObjectUrlRef.current = previewUrl;
          }
          setFotoUrl(previewUrl);
          setPendingPhotoBlob(blob || null);
          setPhotoError(null);
        }}
        title={nome.trim() ? `Foto de: ${nome}` : 'Tirar Foto do Produto'}
      />

      {/* Real Barcode Scanner Camera Modal */}
      <BarcodeScannerModal
        isOpen={isBarcodeScannerOpen}
        onClose={() => setIsBarcodeScannerOpen(false)}
        onScan={handleBarcodeScanned}
        title="Ler Código de Barras"
        subtitle="Aponte a câmera para o código de barras ou QR Code"
      />

      {/* Aviso de Código de Barras já cadastrado */}
      <DuplicateBarcodeModal
        isOpen={duplicateBarcodeMatches.length > 0 && !!pendingDuplicateSaveArgs}
        barcode={pendingDuplicateSaveArgs?.barcode || ''}
        matches={duplicateBarcodeMatches}
        onCancel={() => {
          setDuplicateBarcodeMatches([]);
          setPendingDuplicateSaveArgs(null);
        }}
        onConfirmSave={() => {
          const args = pendingDuplicateSaveArgs;
          setDuplicateBarcodeMatches([]);
          setPendingDuplicateSaveArgs(null);
          if (args) {
            void handleSaveAction(args.saveToCatalog, args.onlyCatalog, args.skipPhotoUpload, true);
          }
        }}
      />
    </div>
  );
};
