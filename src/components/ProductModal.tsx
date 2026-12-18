import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ScanBarcode,
  Search,
  Plus,
  Minus,
  Camera,
  Image as ImageIcon,
  Check,
  Database,
  ListPlus,
  Trash2,
  Barcode as BarcodeIcon,
  ChevronDown,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { ProductItem, Priority, UserProfile, PurchaseList, CatalogProduct } from '../types';
import { getUserColorHex, capitalizeWords } from '../utils';
import { CameraModal } from './CameraModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { compressImageToBlob } from '../utils/imageUtils';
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
  onOpenNewUser?: () => void;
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
  onOpenNewUser,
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

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const draftProductIdRef = useRef<string>('');
  const previewObjectUrlRef = useRef<string | null>(null);
  const lastInitializedKeyRef = useRef<string | null>(null);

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
    } else {
      draftProductIdRef.current = `prod-${Date.now()}`;
      setPrioridade('cotacao'); // Default selected in Screenshot
      setSelectedUserId(currentUser?.id || '');
      setCodigoBarras('');
      setNome('');
      setMarca(activeList?.fabrica || '');
      setQuantidade(1);
      setUnidade('unidade(s)');
      setFotoUrl('');
    }
  }, [isOpen, productToEdit, activeList?.id, activeList?.fabrica, currentUser?.id]);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, []);

  if (!isOpen) return null;

  const isEditingExisting = Boolean(productToEdit && productToEdit.id);

  // Filter catalog suggestions when typing in Nome
  const suggestions = catalog.filter((c) =>
    nome.trim() && c.nome.toLowerCase().includes(nome.toLowerCase())
  );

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
    skipPhotoUpload = false
  ) => {
    if (isSaving || isUploadingPhoto || isProcessingPhoto) {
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-[32px] sm:rounded-[32px] shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[95vh] animate-in slide-in-from-bottom-6 duration-200">
        {/* Top Header matching Screenshot */}
        <div className="px-6 pt-6 pb-2 flex items-center justify-between">
          <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
            {isEditingExisting ? 'Editar Produto' : 'Novo Produto'}
          </h2>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Content */}
        <div className="px-6 py-3 overflow-y-auto space-y-4.5 flex-1">
          {/* 1. PRIORIDADE matching Screenshot */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Prioridade
            </label>

            <div className="bg-slate-100/90 dark:bg-slate-800 p-1.5 rounded-2xl flex items-center gap-1">
              {/* FIXO */}
              <button
                type="button"
                onClick={() => setPrioridade('fixo')}
                className={`flex-1 py-2 px-1 rounded-xl text-xs font-black transition-all cursor-pointer text-center ${
                  prioridade === 'fixo'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                FIXO
              </button>

              {/* NOVO */}
              <button
                type="button"
                onClick={() => setPrioridade('novo')}
                className={`flex-1 py-2 px-1 rounded-xl text-xs font-black transition-all cursor-pointer text-center ${
                  prioridade === 'novo'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                NOVO
              </button>

              {/* COTAÇÃO (Highlighted like in the screenshot with rounded golden-yellow pill) */}
              <button
                type="button"
                onClick={() => setPrioridade('cotacao')}
                className={`flex-1 py-2 px-1 rounded-xl text-xs font-black transition-all cursor-pointer text-center truncate ${
                  prioridade === 'cotacao'
                    ? 'bg-amber-400 text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                COTAÇ...
              </button>

              {/* URGENTE */}
              <button
                type="button"
                onClick={() => setPrioridade('urgente')}
                className={`flex-1 py-2 px-1 rounded-xl text-xs font-black transition-all cursor-pointer text-center ${
                  prioridade === 'urgente'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                URGENTE
              </button>
            </div>
          </div>

          {/* QUEM ESTÁ ADICIONANDO matching Screenshot */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Quem está adicionando
            </label>

            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
              {users.map((user) => {
                const isSelected = selectedUserId === user.id;
                const userColor = getUserColorHex(user.cor);

                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => setSelectedUserId(user.id)}
                    style={{
                      borderColor: userColor,
                      backgroundColor: isSelected ? userColor : `${userColor}15`,
                      color: isSelected ? '#FFFFFF' : userColor,
                      boxShadow: isSelected ? `0 0 0 2px #FFFFFF, 0 0 0 4px ${userColor}` : undefined,
                    }}
                    className={`w-10 h-10 rounded-full border-2 flex items-center justify-center font-black text-sm shrink-0 transition-all active:scale-95 cursor-pointer shadow-2xs ${
                      isSelected ? 'scale-105' : 'hover:scale-105'
                    }`}
                    title={`${user.nome} (${user.cargo})`}
                  >
                    {user.avatar || user.nome.charAt(0)}
                  </button>
                );
              })}

              {/* Plus (+) circle button matching Screenshot */}
              <button
                type="button"
                onClick={onOpenNewUser}
                className="w-10 h-10 rounded-full border-2 border-dashed border-slate-300 dark:border-slate-600 hover:border-blue-500 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center font-bold transition-all cursor-pointer shrink-0"
                title="Novo Colaborador"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2. CÓDIGO DE BARRAS matching Screenshot */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
              2. Código de Barras
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                value={codigoBarras}
                onChange={(e) => setCodigoBarras(e.target.value)}
                placeholder="Ex: 7891000100103"
                className="w-full px-4 py-3 bg-slate-50/90 focus:bg-white dark:bg-slate-800 dark:focus:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 focus:border-blue-500 text-sm font-semibold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden pr-11 transition-all"
              />
              <button
                type="button"
                onClick={handleScanBarcode}
                className="absolute right-3.5 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                title="Escanear Código de Barras"
              >
                <ScanBarcode className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 3. NOME DO PRODUTO matching Screenshot with blue border & icons */}
          <div className="relative">
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
              3. Nome do Produto <span className="text-rose-500">*</span>
            </label>
            <div className="relative flex items-center">
              <input
                ref={nameInputRef}
                type="text"
                required
                value={nome}
                onChange={(e) => {
                  setNome(capitalizeWords(e.target.value));
                  setSaveError(null);
                  setShowCatalogSuggestions(true);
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
                placeholder="Nome do produto ou código..."
                className="w-full pl-4 pr-16 py-3.5 bg-white dark:bg-slate-800 rounded-2xl border-2 border-blue-500 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 text-sm font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-hidden transition-all shadow-xs"
                autoFocus
              />

              {/* Barcode & Search Icons inside right side of input matching Screenshot */}
              <div className="absolute right-3.5 flex items-center gap-1.5 text-slate-400 dark:text-slate-500">
                <button
                  type="button"
                  onClick={handleScanBarcode}
                  className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer p-0.5"
                  title="Escanear Código de Barras com a Câmera"
                >
                  <BarcodeIcon className="w-4 h-4" />
                </button>
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500" />
              </div>
            </div>

            {/* Autocomplete suggestions dropdown matching card aesthetic */}
            {showCatalogSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-slate-700 shadow-xl z-20 max-h-48 overflow-y-auto p-1.5 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 px-2 py-0.5">
                  Sugestões da Base de Produtos:
                </p>
                {suggestions.map((sug) => (
                  <button
                    key={sug.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(sug)}
                    className="w-full text-left p-2 hover:bg-blue-50/80 dark:hover:bg-blue-950/50 rounded-2xl border border-slate-100 dark:border-slate-800 hover:border-blue-200 dark:hover:border-blue-700 text-xs flex items-center gap-2.5 transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center bg-slate-50 dark:bg-slate-800 shrink-0 text-slate-400 dark:text-slate-500">
                      <Camera className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-slate-900 dark:text-slate-100 block truncate">{sug.nome}</span>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.2 rounded">
                          {sug.marcaPadrao}
                        </span>
                        {sug.unidadePadrao && (
                          <span>({sug.unidadePadrao})</span>
                        )}
                      </div>
                    </div>
                    <span className="w-5 h-5 rounded-full border border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] flex items-center justify-center shrink-0">
                      O
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. QUANTIDADE matching Screenshot with unit selector and minus/plus */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                4. Quantidade
              </label>

              {/* Unit Dropdown matching "unidade(s) ⌄" */}
              <div className="relative inline-flex items-center">
                <select
                  value={unidade}
                  onChange={(e) => setUnidade(e.target.value)}
                  className="appearance-none bg-transparent pr-5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer focus:outline-hidden"
                >
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u} className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100">
                      {u}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-0 pointer-events-none" />
              </div>
            </div>

            {/* Stepper row: [ — ] [ 1 unidade ] [ + ] */}
            <div className="bg-slate-50/90 dark:bg-slate-800 rounded-2xl p-2 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
              {/* Minus Button */}
              <button
                type="button"
                onClick={handleQuantityDecrement}
                className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 flex items-center justify-center font-black text-lg transition-colors cursor-pointer shadow-2xs"
              >
                <Minus className="w-4 h-4" />
              </button>

              {/* Central Value */}
              <div className="flex items-baseline gap-2">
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
                  className="w-16 text-center text-2xl font-black text-blue-600 dark:text-blue-400 bg-transparent outline-hidden font-mono"
                />
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {unidade.replace(/\(.*?\)/g, '').trim()}
                </span>
              </div>

              {/* Plus Button matching Screenshot: solid blue circle with white plus */}
              <button
                type="button"
                onClick={handleQuantityIncrement}
                className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center font-black text-lg shadow-md shadow-blue-500/30 transition-transform active:scale-95 cursor-pointer"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 6. FOTO DO PRODUTO (Opcional) matching Screenshot */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
              6. Foto do Produto <span className="text-slate-400 dark:text-slate-500 font-normal">(Opcional)</span>
            </label>

            <div className="flex items-center justify-between p-2.5 bg-slate-50/90 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-3 min-w-0">
                {fotoUrl ? (
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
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
                        className="absolute top-0 right-0 p-0.5 bg-rose-600 text-white rounded-bl cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 pl-2 flex items-center gap-1.5">
                    {isProcessingPhoto ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                        <span className="text-blue-600 dark:text-blue-400">Comprimindo foto...</span>
                      </>
                    ) : (
                      'Nenhuma foto'
                    )}
                  </span>
                )}
                {(isUploadingPhoto || (fotoUrl && isProcessingPhoto)) && (
                  <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>{isUploadingPhoto ? 'Enviando para nuvem...' : 'Comprimindo...'}</span>
                  </span>
                )}
              </div>

              {/* Camera & Gallery buttons matching Screenshot */}
              <div className="flex items-center gap-2 shrink-0">
                {/* Hidden gallery file input */}
                <input
                  type="file"
                  ref={galleryInputRef}
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />

                {/* Hidden native device camera input fallback */}
                <input
                  type="file"
                  ref={cameraInputRef}
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileUpload}
                  className="hidden"
                />

                {/* Blue Camera Button - opens live camera viewfinder */}
                <button
                  type="button"
                  disabled={isUploadingPhoto || isProcessingPhoto}
                  onClick={() => setIsCameraOpen(true)}
                  className="w-10 h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center transition-colors cursor-pointer shadow-xs active:scale-95"
                  title="Tirar foto com a câmera"
                >
                  <Camera className="w-4 h-4" />
                </button>

                {/* Gallery Button */}
                <button
                  type="button"
                  disabled={isUploadingPhoto || isProcessingPhoto}
                  onClick={() => galleryInputRef.current?.click()}
                  className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer shadow-2xs active:scale-95"
                  title="Selecionar foto da galeria"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
              </div>
            </div>

            {photoError && (
              <div className="mt-2 p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl space-y-2 text-xs text-rose-800 dark:text-rose-200">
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

          {saveError && (
            <div className="p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1 leading-snug font-semibold">{saveError}</span>
            </div>
          )}

          {isEditingExisting ? (
            <div className="space-y-2.5 pt-1 pb-2">
              <button
                type="button"
                disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                onClick={() => handleSaveAction(false)}
                className="w-full py-4 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-black text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-500/25 active:scale-98 cursor-pointer"
              >
                {isUploadingPhoto ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Enviando foto para o Storage...</span>
                  </>
                ) : isSaving ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Salvando alteração...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-5 h-5 stroke-[2.5]" />
                    <span>Salvar Alteração</span>
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                  onClick={onClose}
                  className="py-2.5 px-3 rounded-2xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs flex items-center justify-center transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                  onClick={() => handleSaveAction(true)}
                  className="py-2.5 px-3 rounded-2xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Salvar e Atualizar Base</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Action Row: [ ≡+ Salvar na Lista ] [ 🗄️ Salvar na Base ] */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                  onClick={() => handleSaveAction(false)}
                  className="py-3 px-3 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                >
                  {isUploadingPhoto || isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ListPlus className="w-4 h-4" />
                  )}
                  <span>
                    {isUploadingPhoto ? 'Enviando...' : isSaving ? 'Salvando...' : 'Salvar na Lista'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                  onClick={() => handleSaveAction(true, true)}
                  className="py-3 px-3 rounded-2xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-600 dark:text-slate-300" />
                  ) : (
                    <Database className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                  )}
                  <span>{isSaving ? 'Salvando...' : 'Salvar na Base'}</span>
                </button>
              </div>

              {/* Bottom Primary Button matching Screenshot: [ ✔ Salvar na Lista e na Base de Dados ] */}
              <div className="pt-1 pb-2">
                <button
                  type="button"
                  disabled={isSaving || isUploadingPhoto || isProcessingPhoto}
                  onClick={() => handleSaveAction(true)}
                  className="w-full py-4 px-4 rounded-2xl bg-[#5984e8] hover:bg-blue-600 disabled:opacity-60 text-white font-black text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-500/25 active:scale-98 cursor-pointer"
                >
                  {isUploadingPhoto ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Enviando foto para o Storage...</span>
                    </>
                  ) : isSaving ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Salvando na Lista e na Base...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-5 h-5 stroke-[2.5]" />
                      <span>Salvar na Lista e na Base de Dados</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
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
    </div>
  );
};
