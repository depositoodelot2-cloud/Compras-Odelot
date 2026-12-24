import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Shield,
  X,
  FileSpreadsheet,
  Package,
  Truck,
  Users,
  UserPlus,
  UserCheck,
  LogOut,
  Power,
  Edit2,
  Trash2,
  Check,
  Plus,
  KeyRound,
  Download,
  Upload,
  ExternalLink,
  Phone,
  Mail,
  Copy,
  Camera,
  Image as ImageIcon,
  ScanBarcode,
  MoreVertical,
  Search,
  Edit3,
  ChevronDown,
  RefreshCw,
  Eye,
  EyeOff,
  ZoomIn,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Database,
  Layers,
  ArrowLeft,
  Archive
} from 'lucide-react';
import { UserProfile, Supplier, PurchaseList, ProductItem, CatalogProduct, Priority, SublistRecord, SublistItemRecord } from '../types';
import { subscribeToSublists } from '../services/sublistsService';
import {
  CATALOG_PAGE_SIZE,
  filterCatalogItems,
  sortCatalogItems,
  findCatalogDuplicatesByBarcode,
  type DuplicateBarcodeMatch,
} from '../services/catalogPaginationService';
import { USER_AVATAR_COLORS, getUserColorHex, capitalizeWords, normalizeSearchText, matchesTokenizedSearch } from '../utils';
import { CameraModal } from './CameraModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ImageZoomModal } from './ImageZoomModal';
import { DuplicateBarcodeModal } from './DuplicateBarcodeModal';
import { compressImageToBlob } from '../utils/imageUtils';
import {
  syncAllLocalToFirestore,
  exportFirestoreBackup,
  uploadImageBlobToStorage,
  uploadImageWithFallback,
  isStorageBucketUnavailableError,
  isStoragePermissionError,
  translateStorageError,
  isBase64ImageUrl,
  isBlobImageUrl,
} from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';

interface AdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserProfile[];
  currentUser: UserProfile;
  onSwitchUser: (user: UserProfile) => void;
  onSaveUser: (user: UserProfile) => void;
  onDeleteUser: (userId: string) => void;
  suppliers: Supplier[];
  onSaveSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplierId: string) => void;
  activeList: PurchaseList;
  lists?: PurchaseList[];
  activeSublist?: SublistRecord | null;
  activeSublistItems?: SublistItemRecord[];
  products: ProductItem[];
  catalog: CatalogProduct[];
  catalogTotalCount?: number | null;
  catalogHasMore?: boolean;
  catalogIsLoadingInitial?: boolean;
  catalogIsLoadingMore?: boolean;
  catalogIsLoadingAll?: boolean;
  onLoadMoreCatalog?: () => void | Promise<void>;
  onEnsureAllCatalogLoaded?: () => Promise<CatalogProduct[]>;
  onImportProducts: (imported: Partial<ProductItem>[]) => void;
  initialTab?: 'usuarios' | 'fornecedores' | 'planilhas' | 'catalogo';
  initialUserToEdit?: UserProfile | null;
  initialSupplierToEdit?: Supplier | null;
  onAddFromCatalog?: (
    item: CatalogProduct,
    quantidade?: number,
    prioridade?: Priority,
    targetListId?: string,
    targetSublist?: SublistRecord | null
  ) => void | Promise<boolean>;
  onSaveCatalogItem?: (item: Omit<CatalogProduct, 'id'> & { id?: string }) => void | Promise<void>;
  onDeleteCatalogItem?: (id: string) => void;
  onOpenClearCache?: () => void;
  onUpdateMigratedPhoto?: (
    target: 'products' | 'catalog',
    id: string,
    fotoUrl: string
  ) => void | Promise<void>;
  embeddedCatalogMode?: boolean;
}

type AdminTab = 'usuarios' | 'fornecedores' | 'planilhas' | 'catalogo';

export const AdminModal: React.FC<AdminModalProps> = ({
  isOpen,
  onClose,
  users,
  currentUser,
  onSwitchUser,
  onSaveUser,
  onDeleteUser,
  onOpenClearCache,
  suppliers,
  onSaveSupplier,
  onDeleteSupplier,
  activeList,
  activeSublist,
  activeSublistItems = [],
  lists = [],
  products,
  catalog,
  catalogTotalCount = null,
  catalogHasMore = false,
  catalogIsLoadingInitial = false,
  catalogIsLoadingMore = false,
  catalogIsLoadingAll = false,
  onLoadMoreCatalog,
  onEnsureAllCatalogLoaded,
  onImportProducts,
  initialTab,
  initialUserToEdit,
  initialSupplierToEdit,
  onAddFromCatalog,
  onSaveCatalogItem,
  onDeleteCatalogItem,
  onUpdateMigratedPhoto,
  embeddedCatalogMode = false,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(embeddedCatalogMode ? 'catalogo' : (initialTab || 'usuarios'));
  const [showNewUserForm, setShowNewUserForm] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [newUserName, setNewUserName] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserSenha, setNewUserSenha] = useState('123');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'comprador' | 'estoquista'>('admin');
  const [newUserCargo, setNewUserCargo] = useState('Gerente');
  const [newUserCor, setNewUserCor] = useState('#F97316');
  const [newUserAtivo, setNewUserAtivo] = useState(true);
  const [showSwitchDropdown, setShowSwitchDropdown] = useState(false);
  const [switchToastMessage, setSwitchToastMessage] = useState<string | null>(null);

  // Supplier state
  const [showNewSupplierForm, setShowNewSupplierForm] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierEmail, setNewSupplierEmail] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [newSupplierContact, setNewSupplierContact] = useState('');
  const [newSupplierSenha, setNewSupplierSenha] = useState('');
  const [showSupplierPassword, setShowSupplierPassword] = useState(true);
  const [copiedSupplierPassword, setCopiedSupplierPassword] = useState(false);
  const [copiedSupplierCardId, setCopiedSupplierCardId] = useState<string | null>(null);

  // Helper to generate a random password for supplier
  const generateRandomPassword = (name?: string) => {
    const cleanPrefix = name
      ? name
          .trim()
          .split(' ')[0]
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '')
      : 'forn';
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    return `${cleanPrefix || 'forn'}#${randomNum}`;
  };

  // Catalog tab state
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showCatalogForm, setShowCatalogForm] = useState(false);
  const [editingCatalogItem, setEditingCatalogItem] = useState<CatalogProduct | null>(null);
  const [catalogNome, setCatalogNome] = useState('');
  const [catalogCodigoBarras, setCatalogCodigoBarras] = useState('');
  const [catalogMarca, setCatalogMarca] = useState('');
  const [catalogUnidade, setCatalogUnidade] = useState('UN');
  const [catalogPrioridade, setCatalogPrioridade] = useState<Priority>('cotacao');
  const [catalogFotoUrl, setCatalogFotoUrl] = useState('');
  const [catalogPendingPhotoBlob, setCatalogPendingPhotoBlob] = useState<Blob | null>(null);
  const [isProcessingCatalogPhoto, setIsProcessingCatalogPhoto] = useState(false);
  const [isUploadingCatalogPhoto, setIsUploadingCatalogPhoto] = useState(false);
  const [catalogPhotoError, setCatalogPhotoError] = useState<string | null>(null);
  const draftCatalogIdRef = useRef<string>('');
  const catalogPreviewObjectUrlRef = useRef<string | null>(null);
  const [isCatalogCameraOpen, setIsCatalogCameraOpen] = useState(false);
  const [isCatalogBarcodeScannerOpen, setIsCatalogBarcodeScannerOpen] = useState(false);
  const [isSearchBarcodeScannerOpen, setIsSearchBarcodeScannerOpen] = useState(false);
  const [activeCatalogMenuId, setActiveCatalogMenuId] = useState<string | null>(null);
  const [catalogMenuUpwards, setCatalogMenuUpwards] = useState(false);
  const [addedCatalogIds, setAddedCatalogIds] = useState<Record<string, boolean>>({});
  const [zoomedCatalogProduct, setZoomedCatalogProduct] = useState<CatalogProduct | null>(null);
  const [isCheckingCatalogBarcode, setIsCheckingCatalogBarcode] = useState(false);
  const [duplicateBarcodeMatches, setDuplicateBarcodeMatches] = useState<DuplicateBarcodeMatch[]>([]);
  const [duplicateBarcodeValue, setDuplicateBarcodeValue] = useState('');
  const [duplicateDialogReason, setDuplicateDialogReason] = useState<'barcode' | 'name'>('barcode');
  const [showCatalogNameSuggestions, setShowCatalogNameSuggestions] = useState(false);
  const [catalogItemToDelete, setCatalogItemToDelete] = useState<CatalogProduct | null>(null);

  const normalizedCatalogNameQuery = normalizeSearchText(catalogNome);
  const catalogNameSuggestions = useMemo(() => {
    if (!showCatalogForm || !normalizedCatalogNameQuery) return [];
    return (catalog || []).filter((c) => {
      if (editingCatalogItem && c.id === editingCatalogItem.id) return false;
      return matchesTokenizedSearch(catalogNome, [c.nome, c.codigoBarras]);
    });
  }, [showCatalogForm, normalizedCatalogNameQuery, catalogNome, catalog, editingCatalogItem]);

  useEffect(() => {
    if (!showCatalogForm || !normalizedCatalogNameQuery || !onEnsureAllCatalogLoaded) return;
    const timer = setTimeout(() => {
      void onEnsureAllCatalogLoaded();
    }, 300);
    return () => clearTimeout(timer);
  }, [showCatalogForm, normalizedCatalogNameQuery, onEnsureAllCatalogLoaded]);

  const revokeCatalogPreviewUrl = () => {
    if (catalogPreviewObjectUrlRef.current && catalogPreviewObjectUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(catalogPreviewObjectUrlRef.current);
      } catch {}
    }
    catalogPreviewObjectUrlRef.current = null;
  };

  useEffect(() => {
    return () => {
      revokeCatalogPreviewUrl();
    };
  }, []);

  // Listas disponíveis e controle de dropdown ao clicar no botão (+) do card de produto
  const availableLists = lists && lists.length > 0 ? lists : activeList ? [activeList] : [];
  const [addToListDropdownItemId, setAddToListDropdownItemId] = useState<string | null>(null);
  const [selectedTargetListId, setSelectedTargetListId] = useState<string | null>(null);
  const [selectedTargetSublistId, setSelectedTargetSublistId] = useState<string>('');
  const [sublistsByListId, setSublistsByListId] = useState<Record<string, SublistRecord[]>>({});
  const [loadingSublistsForListId, setLoadingSublistsForListId] = useState<string | null>(null);
  const [isConfirmingSublistAdd, setIsConfirmingSublistAdd] = useState(false);
  const [addToListUpwards, setAddToListUpwards] = useState(false);
  const [addedListFeedback, setAddedListFeedback] = useState<Record<string, string>>({});
  const [catalogToastMessage, setCatalogToastMessage] = useState<string | null>(null);
  const catalogScrollContainerRef = useRef<HTMLDivElement>(null);
  const catalogLoadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const [catalogSearchVisibleCount, setCatalogSearchVisibleCount] = useState<number>(CATALOG_PAGE_SIZE);
  const searchEnsureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Carrega as sublistas ativas da lista selecionada no popover "+" do Catálogo
  useEffect(() => {
    if (!addToListDropdownItemId || !selectedTargetListId) return;
    setLoadingSublistsForListId(selectedTargetListId);
    let didReceive = false;
    const unsubscribe = subscribeToSublists(selectedTargetListId, (items) => {
      didReceive = true;
      setSublistsByListId((prev) => ({ ...prev, [selectedTargetListId]: items }));
      setSelectedTargetSublistId((prev) => {
        const latestEditableId = items[0]?.id || '';
        if (prev && latestEditableId && prev === latestEditableId) return prev;
        return latestEditableId;
      });
      setLoadingSublistsForListId((curr) => (curr === selectedTargetListId ? null : curr));
    });
    const fallbackTimer = setTimeout(() => {
      if (!didReceive) {
        setLoadingSublistsForListId((curr) => (curr === selectedTargetListId ? null : curr));
      }
    }, 1500);
    return () => {
      clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [addToListDropdownItemId, selectedTargetListId]);

  // Fecha dropdowns de listas e opções ao clicar em qualquer lugar fora
  useEffect(() => {
    if (!addToListDropdownItemId && !activeCatalogMenuId) return;
    const handleGlobalClick = () => {
      setAddToListDropdownItemId(null);
      setSelectedTargetListId(null);
      setSelectedTargetSublistId('');
      setActiveCatalogMenuId(null);
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [addToListDropdownItemId, activeCatalogMenuId]);

  // Import text
  const [csvText, setCsvText] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);
  const [userToDeleteId, setUserToDeleteId] = useState<string | null>(null);
  const [supplierToDeleteId, setSupplierToDeleteId] = useState<string | null>(null);
  const [isSyncingFirebase, setIsSyncingFirebase] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    type: 'success' | 'error' | 'permission';
    message: string;
  } | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [migrationState, setMigrationState] = useState<{
    running: boolean;
    current: number;
    total: number;
    migratedProducts: number;
    migratedCatalog: number;
    failedCount: number;
    currentItemName: string;
    errorMessage: string | null;
    errorType?: 'bucket-missing' | 'permission' | 'other' | null;
    completedMessage: string | null;
  }>({
    running: false,
    current: 0,
    total: 0,
    migratedProducts: 0,
    migratedCatalog: 0,
    failedCount: 0,
    currentItemName: '',
    errorMessage: null,
    errorType: null,
    completedMessage: null,
  });
  const [copiedStorageRules, setCopiedStorageRules] = useState(false);

  const firebaseProjectId = (firebaseConfig as any).projectId || '';
  const firebaseStorageConsoleUrl = firebaseProjectId
    ? `https://console.firebase.google.com/project/${firebaseProjectId}/storage`
    : 'https://console.firebase.google.com/';
  const firebaseStorageRulesUrl = firebaseProjectId
    ? `https://console.firebase.google.com/project/${firebaseProjectId}/storage/rules`
    : 'https://console.firebase.google.com/';

  const STORAGE_RULES_CONTENT = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    function isAuthorizedUser() {
      return request.auth != null;
    }

    function isValidImageUpload() {
      return request.resource != null
        && request.resource.size <= 2 * 1024 * 1024
        && request.resource.contentType.matches('image/.*');
    }

    match /produtos/{fileName} {
      allow read: if isAuthorizedUser();
      allow create, update: if isAuthorizedUser() && isValidImageUpload();
      allow delete: if isAuthorizedUser();
    }

    match /catalogo/{fileName} {
      allow read: if isAuthorizedUser();
      allow create, update: if isAuthorizedUser() && isValidImageUpload();
      allow delete: if isAuthorizedUser();
    }

    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}`;

  const handleCopyStorageRules = async () => {
    try {
      await navigator.clipboard.writeText(STORAGE_RULES_CONTENT);
      setCopiedStorageRules(true);
      setTimeout(() => setCopiedStorageRules(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = STORAGE_RULES_CONTENT;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopiedStorageRules(true);
        setTimeout(() => setCopiedStorageRules(false), 2500);
      } catch {}
      document.body.removeChild(textarea);
    }
  };

  const legacyBase64Products = (products || []).filter((p) => isBase64ImageUrl(p.fotoUrl));
  const legacyBase64Catalog = (catalog || []).filter((c) => isBase64ImageUrl(c.fotoUrl));
  const totalLegacyPhotos = legacyBase64Products.length + legacyBase64Catalog.length;

  const handleMigrateLegacyPhotos = async () => {
    if (migrationState.running) return;
    let sourceCatalog = catalog || [];
    if (catalogHasMore && onEnsureAllCatalogLoaded) {
      sourceCatalog = await onEnsureAllCatalogLoaded();
    }
    const productsToMigrate = (products || []).filter((p) => isBase64ImageUrl(p.fotoUrl));
    const catalogToMigrate = sourceCatalog.filter((c) => isBase64ImageUrl(c.fotoUrl));
    const total = productsToMigrate.length + catalogToMigrate.length;

    if (total === 0) {
      setMigrationState({
        running: false,
        current: 0,
        total: 0,
        migratedProducts: 0,
        migratedCatalog: 0,
        failedCount: 0,
        currentItemName: '',
        errorMessage: null,
        completedMessage: 'Todas as fotos já estão no Firebase Storage (nenhuma foto em base64 encontrada).',
      });
      return;
    }

    setMigrationState({
      running: true,
      current: 0,
      total,
      migratedProducts: 0,
      migratedCatalog: 0,
      failedCount: 0,
      currentItemName: '',
      errorMessage: null,
      completedMessage: null,
    });

    let current = 0;
    let migratedProducts = 0;
    let migratedCatalog = 0;
    let failedCount = 0;
    let fatalError: string | null = null;
    let fatalErrorType: 'bucket-missing' | 'permission' | 'other' | null = null;

    for (const prod of productsToMigrate) {
      current++;
      setMigrationState((prev) => ({
        ...prev,
        current,
        currentItemName: prod.nome,
      }));
      let previewToRevoke: string | null = null;
      try {
        const compressed = await compressImageToBlob(prod.fotoUrl as string, 800, 800, 0.7);
        previewToRevoke = compressed.previewUrl;
        const downloadUrl = await uploadImageBlobToStorage(`produtos/${prod.id}.webp`, compressed.blob);
        if (onUpdateMigratedPhoto) {
          await onUpdateMigratedPhoto('products', prod.id, downloadUrl);
        }
        migratedProducts++;
      } catch (err: any) {
        failedCount++;
        if (isStorageBucketUnavailableError(err) || isStoragePermissionError(err)) {
          fatalError = translateStorageError(err);
          fatalErrorType = isStorageBucketUnavailableError(err) ? 'bucket-missing' : 'permission';
          break;
        }
        console.warn(`Falha ao migrar foto do produto ${prod.nome}:`, err);
      } finally {
        if (previewToRevoke && previewToRevoke.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(previewToRevoke);
          } catch {}
        }
      }
      setMigrationState((prev) => ({
        ...prev,
        migratedProducts,
        failedCount,
      }));
    }

    if (!fatalError) {
      for (const cat of catalogToMigrate) {
        current++;
        setMigrationState((prev) => ({
          ...prev,
          current,
          currentItemName: `${cat.nome} (Catálogo)`,
        }));
        let previewToRevoke: string | null = null;
        try {
          const compressed = await compressImageToBlob(cat.fotoUrl as string, 800, 800, 0.7);
          previewToRevoke = compressed.previewUrl;
          const downloadUrl = await uploadImageBlobToStorage(`catalogo/${cat.id}.webp`, compressed.blob);
          if (onUpdateMigratedPhoto) {
            await onUpdateMigratedPhoto('catalog', cat.id, downloadUrl);
          }
          migratedCatalog++;
        } catch (err: any) {
          failedCount++;
          if (isStorageBucketUnavailableError(err) || isStoragePermissionError(err)) {
            fatalError = translateStorageError(err);
            fatalErrorType = isStorageBucketUnavailableError(err) ? 'bucket-missing' : 'permission';
            break;
          }
          console.warn(`Falha ao migrar foto do catálogo ${cat.nome}:`, err);
        } finally {
          if (previewToRevoke && previewToRevoke.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(previewToRevoke);
            } catch {}
          }
        }
        setMigrationState((prev) => ({
          ...prev,
          migratedCatalog,
          failedCount,
        }));
      }
    }

    setMigrationState({
      running: false,
      current,
      total,
      migratedProducts,
      migratedCatalog,
      failedCount,
      currentItemName: '',
      errorMessage: fatalError,
      errorType: fatalErrorType,
      completedMessage: fatalError
        ? null
        : `Migração concluída: ${migratedProducts} foto(s) de produtos e ${migratedCatalog} do catálogo enviadas ao Firebase Storage${
            failedCount > 0 ? ` (${failedCount} com erro)` : ''
          }.`,
    });
  };

  const handleForceSyncFirebase = async () => {
    setIsSyncingFirebase(true);
    setSyncStatus(null);
    try {
      const result = await syncAllLocalToFirestore();
      if (result.success) {
        setSyncStatus({
          type: 'success',
          message: `Sincronizado! ${result.count} registro(s) enviados ao Firebase com sucesso.`
        });
      } else if (result.isPermissionError) {
        setSyncStatus({
          type: 'permission',
          message: 'Permissões insuficientes no Firestore (Regras de Segurança bloqueadas).'
        });
      } else {
        setSyncStatus({
          type: 'error',
          message: result.error || 'Erro ao sincronizar com o Firebase.'
        });
      }
    } catch {
      setSyncStatus({
        type: 'error',
        message: 'Falha de conexão com o Firebase.'
      });
    } finally {
      setIsSyncingFirebase(false);
    }
  };

  const copyFirestoreRulesToClipboard = () => {
    const rules = `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} {\n      allow read, write: if true;\n    }\n  }\n}`;
    navigator.clipboard.writeText(rules);
    setCopiedRules(true);
    setTimeout(() => setCopiedRules(false), 3000);
  };

  const catalogPriorityCounts = {
    fixo: (catalog || []).filter((c) => (c.prioridadePadrao || 'cotacao') === 'fixo').length,
    novo: (catalog || []).filter((c) => c.prioridadePadrao === 'novo').length,
    cotacao: (catalog || []).filter((c) => (c.prioridadePadrao || 'cotacao') === 'cotacao').length,
    urgente: (catalog || []).filter((c) => c.prioridadePadrao === 'urgente').length,
  };

  useEffect(() => {
    if (!isOpen) return;
    if (embeddedCatalogMode) {
      setActiveTab('catalogo');
      return;
    }
    if (initialTab) setActiveTab(initialTab);
    if (initialUserToEdit) {
      setActiveTab('usuarios');
      setEditingUser(initialUserToEdit);
      setNewUserName(initialUserToEdit.nome);
      setNewUserUsername(
        initialUserToEdit.username ||
        initialUserToEdit.email.split('@')[0] ||
        initialUserToEdit.nome.toLowerCase().replace(/\s+/g, '')
      );
      setNewUserSenha(initialUserToEdit.senha || '123');
      setNewUserRole(initialUserToEdit.role);
      setNewUserCargo(initialUserToEdit.cargo || 'Comprador');
      setNewUserCor(getUserColorHex(initialUserToEdit.cor));
      setNewUserAtivo(initialUserToEdit.ativo !== false);
      setShowNewUserForm(true);
      setShowSwitchDropdown(false);
    } else if (initialSupplierToEdit) {
      setActiveTab('fornecedores');
      setEditingSupplier(initialSupplierToEdit);
      setNewSupplierName(initialSupplierToEdit.nome);
      setNewSupplierEmail(initialSupplierToEdit.email);
      setNewSupplierPhone(initialSupplierToEdit.telefone);
      setNewSupplierContact(initialSupplierToEdit.contatoNome);
      setShowNewSupplierForm(true);
    }
  }, [isOpen, embeddedCatalogMode, initialTab, initialUserToEdit, initialSupplierToEdit]);

  const trimmedCatalogSearch = catalogSearch.trim();
  const isCatalogSearching = trimmedCatalogSearch.length > 0;

  // Reset search pagination and scroll top strictly when the search query changes
  useEffect(() => {
    setCatalogSearchVisibleCount(CATALOG_PAGE_SIZE);
    if (catalogScrollContainerRef.current) {
      catalogScrollContainerRef.current.scrollTop = 0;
    }
  }, [trimmedCatalogSearch]);

  // When searching while more pages remain in Firestore, load remaining docs ONCE (debounced).
  useEffect(() => {
    if (searchEnsureTimerRef.current) {
      clearTimeout(searchEnsureTimerRef.current);
      searchEnsureTimerRef.current = null;
    }
    if (isCatalogSearching && catalogHasMore && onEnsureAllCatalogLoaded) {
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
  }, [trimmedCatalogSearch, catalogHasMore, onEnsureAllCatalogLoaded, isCatalogSearching]);

  const filteredSortedCatalog = useMemo(() => {
    const filtered = isCatalogSearching
      ? filterCatalogItems(catalog || [], trimmedCatalogSearch)
      : catalog || [];
    return sortCatalogItems(filtered);
  }, [catalog, isCatalogSearching, trimmedCatalogSearch]);

  const visibleCatalogItems = useMemo(() => {
    if (isCatalogSearching) {
      return filteredSortedCatalog.slice(0, catalogSearchVisibleCount);
    }
    return filteredSortedCatalog;
  }, [filteredSortedCatalog, isCatalogSearching, catalogSearchVisibleCount]);

  const hasMoreVisibleCatalog = isCatalogSearching
    ? filteredSortedCatalog.length > catalogSearchVisibleCount || catalogHasMore
    : catalogHasMore;

  // Automatic Infinite Scroll observer for Catálogo de Produtos
  useEffect(() => {
    if (!isOpen || activeTab !== 'catalogo') return;
    const sentinel = catalogLoadMoreSentinelRef.current;
    const root = catalogScrollContainerRef.current;
    if (!sentinel || !root || !hasMoreVisibleCatalog) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (isCatalogSearching) {
          if (filteredSortedCatalog.length > catalogSearchVisibleCount) {
            setCatalogSearchVisibleCount((prev) => prev + CATALOG_PAGE_SIZE);
          } else if (catalogHasMore && onEnsureAllCatalogLoaded && !catalogIsLoadingAll) {
            void onEnsureAllCatalogLoaded();
          }
        } else if (catalogHasMore && onLoadMoreCatalog && !catalogIsLoadingMore && !catalogIsLoadingInitial) {
          void onLoadMoreCatalog();
        }
      },
      {
        root,
        rootMargin: '260px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [
    isOpen,
    activeTab,
    hasMoreVisibleCatalog,
    isCatalogSearching,
    filteredSortedCatalog.length,
    catalogSearchVisibleCount,
    catalogHasMore,
    onLoadMoreCatalog,
    onEnsureAllCatalogLoaded,
    catalogIsLoadingMore,
    catalogIsLoadingInitial,
    catalogIsLoadingAll,
  ]);

  if (!isOpen) return null;

  const handleOpenNewUser = () => {
    const usedColors = users.map((u) => getUserColorHex(u.cor).toLowerCase());
    const nextColor =
      USER_AVATAR_COLORS.find((c) => !usedColors.includes(c.toLowerCase())) ||
      USER_AVATAR_COLORS[users.length % USER_AVATAR_COLORS.length];

    setEditingUser(null);
    setNewUserName('');
    setNewUserUsername('');
    setNewUserSenha('123');
    setNewUserRole('comprador');
    setNewUserCargo('Comprador');
    setNewUserCor(nextColor);
    setNewUserAtivo(true);
    setShowNewUserForm(true);
    setShowSwitchDropdown(false);
  };

  const handleOpenEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setNewUserName(u.nome);
    setNewUserUsername(
      u.username || u.email.split('@')[0] || u.nome.toLowerCase().replace(/\s+/g, '')
    );
    setNewUserSenha(u.senha || '123');
    setNewUserRole(u.role);
    setNewUserCargo(u.cargo || 'Comprador');
    setNewUserCor(getUserColorHex(u.cor));
    setNewUserAtivo(u.ativo !== false);
    setShowNewUserForm(true);
    setShowSwitchDropdown(false);
  };

  const handleSaveUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim()) return;

    const usernameClean =
      newUserUsername.trim() ||
      newUserName.trim().toLowerCase().replace(/\s+/g, '');
    const emailClean = `${usernameClean}@empresa.com.br`;
    const initial = newUserName.trim().charAt(0).toUpperCase();
    const positionClean = newUserCargo.trim() || 'Colaborador';
    const isRoleAdmin =
      positionClean.toLowerCase().includes('admin') ||
      positionClean.toLowerCase().includes('gerente') ||
      positionClean.toLowerCase().includes('diretor') ||
      newUserRole === 'admin';
    const isRoleEstoquista = positionClean.toLowerCase().includes('estoqu');
    const derivedRole: 'admin' | 'comprador' | 'estoquista' = isRoleAdmin
      ? 'admin'
      : isRoleEstoquista
      ? 'estoquista'
      : 'comprador';

    const finalEmail =
      editingUser && editingUser.email && !editingUser.email.endsWith('@empresa.com.br')
        ? editingUser.email
        : (editingUser?.email || emailClean);

    if (editingUser) {
      const updatedUser: UserProfile = {
        ...editingUser,
        nome: newUserName.trim(),
        cargo: positionClean,
        role: derivedRole,
        email: finalEmail,
        username: usernameClean,
        senha: newUserSenha.trim() || '123',
        cor: newUserCor,
        avatar: initial,
        ativo: newUserAtivo,
      };
      onSaveUser(updatedUser);
      if (
        currentUser &&
        (currentUser.id === updatedUser.id ||
          (currentUser.email && updatedUser.email && currentUser.email.toLowerCase() === updatedUser.email.toLowerCase()))
      ) {
        onSwitchUser(updatedUser);
      }
    } else {
      const newUser: UserProfile = {
        id: `user-${Date.now()}`,
        nome: newUserName.trim(),
        cargo: positionClean,
        role: derivedRole,
        avatar: initial,
        cor: newUserCor,
        email: emailClean,
        username: usernameClean,
        senha: newUserSenha.trim() || '123',
        ativo: newUserAtivo,
      };
      onSaveUser(newUser);
    }

    setEditingUser(null);
    setNewUserName('');
    setNewUserUsername('');
    setNewUserSenha('123');
    setShowNewUserForm(false);
  };

  const handleOpenNewSupplier = () => {
    setEditingSupplier(null);
    setNewSupplierName('');
    setNewSupplierEmail('');
    setNewSupplierPhone('');
    setNewSupplierContact('');
    setNewSupplierSenha(generateRandomPassword('forn'));
    setShowSupplierPassword(true);
    setCopiedSupplierPassword(false);
    setShowNewSupplierForm(true);
  };

  const handleOpenEditSupplier = (s: Supplier) => {
    setEditingSupplier(s);
    setNewSupplierName(s.nome);
    setNewSupplierEmail(s.email);
    setNewSupplierPhone(s.telefone);
    setNewSupplierContact(s.contatoNome);
    setNewSupplierSenha(s.senha || generateRandomPassword(s.nome));
    setShowSupplierPassword(true);
    setCopiedSupplierPassword(false);
    setShowNewSupplierForm(true);
  };

  const handleSaveSupplierSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupplierName.trim()) return;

    const finalSenha =
      newSupplierSenha.trim() ||
      editingSupplier?.senha ||
      generateRandomPassword(newSupplierName);

    if (editingSupplier) {
      const updatedSupplier: Supplier = {
        ...editingSupplier,
        nome: newSupplierName.trim(),
        email: newSupplierEmail.trim() || editingSupplier.email,
        telefone: newSupplierPhone.trim() || editingSupplier.telefone,
        contatoNome: newSupplierContact.trim() || editingSupplier.contatoNome,
        senha: finalSenha,
      };
      onSaveSupplier(updatedSupplier);
    } else {
      const newSupplier: Supplier = {
        id: `forn-${Date.now()}`,
        nome: newSupplierName.trim(),
        email: newSupplierEmail.trim() || `${newSupplierName.toLowerCase().replace(/\s+/g, '')}@cotacao.com.br`,
        telefone: newSupplierPhone.trim() || '31999998888',
        contatoNome: newSupplierContact.trim() || 'Vendedor Comercial',
        listasIds: [activeList?.id || ''],
        tokenAcesso: `tok-${Math.random().toString(36).substring(2, 9)}`,
        senha: finalSenha,
        ativo: true,
      };
      onSaveSupplier(newSupplier);
    }

    setEditingSupplier(null);
    setNewSupplierName('');
    setNewSupplierEmail('');
    setNewSupplierPhone('');
    setNewSupplierContact('');
    setNewSupplierSenha('');
    setShowNewSupplierForm(false);
  };

  const handleExportCSV = () => {
    const listProducts = products.filter((p) => p.listaId === activeList?.id);
    const headers = 'Produto,Marca,Quantidade,Unidade,Prioridade,Solicitante,Status\n';
    const rows = listProducts
      .map(
        (p) =>
          `"${p.nome.replace(/"/g, '""')}","${p.marca}","${p.quantidade}","${p.unidade}","${p.prioridade}","${p.criadoPor?.nome}","${p.status}"`
      )
      .join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lista_compras_${(activeList?.fabrica || 'geral').toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFirestoreBackup = async () => {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    setBackupStatus(null);
    try {
      const backup = await exportFirestoreBackup();
      const jsonString = JSON.stringify(backup, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_catalogo_${(backup.projectId || 'app').toLowerCase()}_${timestamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setBackupStatus({
        type: 'success',
        message: `Backup exportado com sucesso! ${backup.counts.catalog} produto(s) do Catálogo lido(s) do Firestore.`,
      });
    } catch (err: any) {
      let friendlyMsg = err?.message || 'Não foi possível ler os dados do Firestore para gerar o backup.';
      try {
        const parsed = JSON.parse(friendlyMsg);
        if (parsed?.error) {
          friendlyMsg = `Permissão negada ao ler "${parsed.path || 'Firestore'}": ${parsed.error}`;
        }
      } catch {}
      setBackupStatus({
        type: 'error',
        message: friendlyMsg,
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportCSV = () => {
    if (!csvText.trim()) return;
    const lines = csvText.split('\n');
    const newItems: Partial<ProductItem>[] = [];

    lines.forEach((line) => {
      const parts = line.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (parts.length >= 1 && parts[0] && parts[0].toLowerCase() !== 'produto') {
        const nome = capitalizeWords(parts[0]);
        const marca = parts[1] || activeList?.fabrica || 'Geral';
        const quantidade = parseFloat(parts[2]) || 1;
        const unidade = parts[3] || 'UN';
        const prioridadeStr = (parts[4] || 'fixo').toLowerCase();
        const prioridade = ['fixo', 'novo', 'cotacao', 'urgente'].includes(prioridadeStr)
          ? (prioridadeStr as any)
          : 'fixo';

        newItems.push({
          listaId: activeList?.id || '',
          nome,
          marca,
          quantidade,
          unidade,
          prioridade,
          status: 'pendente',
        });
      }
    });

    if (newItems.length > 0) {
      onImportProducts(newItems);
      setCsvText('');
      alert(`${newItems.length} produtos importados com sucesso para ${activeList?.nome || 'a lista'}!`);
    }
  };

  const handleOpenNewCatalog = () => {
    revokeCatalogPreviewUrl();
    draftCatalogIdRef.current = `cat-${Date.now()}`;
    setEditingCatalogItem(null);
    setCatalogNome('');
    setCatalogCodigoBarras('');
    setCatalogMarca(activeList?.fabrica || 'Geral');
    setCatalogUnidade('UN');
    setCatalogPrioridade('cotacao');
    setCatalogFotoUrl('');
    setCatalogPendingPhotoBlob(null);
    setCatalogPhotoError(null);
    setIsProcessingCatalogPhoto(false);
    setIsUploadingCatalogPhoto(false);
    setShowCatalogNameSuggestions(false);
    setShowCatalogForm(true);
  };

  const handleOpenEditCatalog = (item: CatalogProduct) => {
    revokeCatalogPreviewUrl();
    draftCatalogIdRef.current = item.id;
    setEditingCatalogItem(item);
    setCatalogNome(item.nome);
    setCatalogCodigoBarras(item.codigoBarras || '');
    setCatalogMarca(item.marcaPadrao);
    setCatalogUnidade(item.unidadePadrao || 'UN');
    setCatalogPrioridade(item.prioridadePadrao || 'cotacao');
    setCatalogFotoUrl(item.fotoUrl || '');
    setCatalogPendingPhotoBlob(null);
    setCatalogPhotoError(null);
    setIsProcessingCatalogPhoto(false);
    setIsUploadingCatalogPhoto(false);
    setShowCatalogNameSuggestions(false);
    setShowCatalogForm(true);
  };

  const performSaveCatalog = async (skipBarcodeCheck = false) => {
    if (!catalogNome.trim() || isUploadingCatalogPhoto || isProcessingCatalogPhoto || isCheckingCatalogBarcode) return;

    const cleanBarcode = catalogCodigoBarras.trim();
    if (!editingCatalogItem && !skipBarcodeCheck) {
      setIsCheckingCatalogBarcode(true);
      try {
        if (cleanBarcode) {
          const barcodeMatches = await findCatalogDuplicatesByBarcode(cleanBarcode, catalog);
          if (barcodeMatches.length > 0) {
            setDuplicateDialogReason('barcode');
            setDuplicateBarcodeValue(cleanBarcode);
            setDuplicateBarcodeMatches(barcodeMatches);
            return;
          }
        }
        const normalizedTargetName = normalizeSearchText(catalogNome);
        if (normalizedTargetName) {
          const allCatalog = onEnsureAllCatalogLoaded
            ? await onEnsureAllCatalogLoaded()
            : catalog;
          const nameMatches = (allCatalog || [])
            .filter((c) => normalizeSearchText(c.nome) === normalizedTargetName)
            .slice(0, 5)
            .map<DuplicateBarcodeMatch>((c) => ({
              id: c.id,
              nome: c.nome,
              codigoBarras: String(c.codigoBarras || '').trim(),
              fotoUrl: c.fotoUrl,
              sublabel: [c.marcaPadrao, c.unidadePadrao].filter(Boolean).join(' • ') || undefined,
              source: 'catalogo',
            }));
          if (nameMatches.length > 0) {
            setDuplicateDialogReason('name');
            setDuplicateBarcodeValue('');
            setDuplicateBarcodeMatches(nameMatches);
            return;
          }
        }
      } finally {
        setIsCheckingCatalogBarcode(false);
      }
    }

    const savedName = capitalizeWords(catalogNome.trim());
    const wasEdit = !!editingCatalogItem;
    const itemId = editingCatalogItem?.id || draftCatalogIdRef.current || `cat-${Date.now()}`;
    let finalFotoUrl = catalogFotoUrl;

    setCatalogPhotoError(null);

    if (catalogPendingPhotoBlob) {
      setIsUploadingCatalogPhoto(true);
      try {
        const uploadResult = await uploadImageWithFallback(`catalogo/${itemId}.webp`, catalogPendingPhotoBlob);
        finalFotoUrl = uploadResult.url;
      } catch (err: any) {
        setCatalogPhotoError(translateStorageError(err));
        setIsUploadingCatalogPhoto(false);
        return;
      }
      setIsUploadingCatalogPhoto(false);
    }

    const safeFotoUrl = isBlobImageUrl(finalFotoUrl) ? '' : (finalFotoUrl || '');

    if (onSaveCatalogItem) {
      await onSaveCatalogItem({
        id: itemId,
        nome: savedName,
        marcaPadrao: catalogMarca.trim() || activeList?.fabrica || 'Geral',
        unidadePadrao: catalogUnidade,
        fabricaSugerida: catalogMarca.trim() || activeList?.fabrica || 'Geral',
        prioridadePadrao: catalogPrioridade,
        fotoUrl: safeFotoUrl,
        codigoBarras: catalogCodigoBarras.trim() || undefined,
      });
    }

    revokeCatalogPreviewUrl();
    setCatalogPendingPhotoBlob(null);
    setEditingCatalogItem(null);
    setShowCatalogForm(false);
    setCatalogNome('');
    setCatalogCodigoBarras('');
    setCatalogToastMessage(
      wasEdit
        ? `Item "${savedName}" alterado na base com sucesso!`
        : `Item "${savedName}" cadastrado na base com sucesso!`
    );
    setTimeout(() => {
      setCatalogToastMessage(null);
    }, 3000);
  };

  const handleSaveCatalogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performSaveCatalog(false);
  };

  const isAddingToListRef = useRef<Record<string, boolean>>({});

  const handleAddToList = async (
    item: CatalogProduct,
    list: PurchaseList,
    targetSublist?: SublistRecord | null
  ) => {
    if (!onAddFromCatalog || !list?.id) return;

    // Guard against rapid duplicate clicks (within 1.5s)
    if (isAddingToListRef.current[item.id]) return;
    isAddingToListRef.current[item.id] = true;

    try {
      const listName = list.fabrica || list.nome || 'Lista';
      const destinationLabel = targetSublist
        ? `sublista "${targetSublist.nome}"`
        : `lista "${listName}"`;

      // Only block duplicate check against main list when adding to the main list
      if (!targetSublist) {
        const isAlreadyInList = products.some((p) => {
          if (p.listaId !== list.id || p.status === 'comprado') return false;
          const matchName = p.nome && item.nome && p.nome.trim().toLowerCase() === item.nome.trim().toLowerCase();
          const matchBarcode = Boolean(
            item.codigoBarras && item.codigoBarras.trim() &&
            p.codigoBarras && p.codigoBarras.trim() &&
            item.codigoBarras.trim() === p.codigoBarras.trim()
          );
          return Boolean(matchName || matchBarcode);
        });

        if (isAlreadyInList) {
          setCatalogToastMessage(`"${item.nome}" já está incluído na lista "${listName}"!`);
          setTimeout(() => {
            setCatalogToastMessage(null);
          }, 3000);
          return;
        }
      }

      const parsedQty = parseFloat(item.unidadePadrao);
      const qty = !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : 1;
      const added = await onAddFromCatalog(
        item,
        qty,
        item.prioridadePadrao || 'cotacao',
        list.id,
        targetSublist ?? null
      );
      if (added === false) {
        setCatalogToastMessage('Não foi possível adicionar o item: selecione uma lista válida.');
        setTimeout(() => {
          setCatalogToastMessage(null);
        }, 3500);
        return;
      }

      setAddedCatalogIds((prev) => ({ ...prev, [item.id]: true }));
      setAddedListFeedback((prev) => ({
        ...prev,
        [item.id]: targetSublist ? targetSublist.nome : listName,
      }));
      setCatalogToastMessage(`"${item.nome}" incluído na ${destinationLabel}!`);
      setTimeout(() => {
        setAddedCatalogIds((prev) => ({ ...prev, [item.id]: false }));
        setAddedListFeedback((prev) => {
          const copy = { ...prev };
          delete copy[item.id];
          return copy;
        });
      }, 2500);
      setTimeout(() => {
        setCatalogToastMessage(null);
      }, 3500);
    } finally {
      setTimeout(() => {
        delete isAddingToListRef.current[item.id];
      }, 600);
    }
  };

  const handleQuickAdd = (item: CatalogProduct) => {
    const targetList = activeList || availableLists[0];
    if (targetList) {
      handleAddToList(item, targetList);
    }
  };

  return (
    <div
      className={
        embeddedCatalogMode
          ? 'flex-1 flex flex-col min-h-0 w-full overflow-hidden bg-slate-50 dark:bg-slate-950'
          : 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200'
      }
    >
      <div
        className={
          embeddedCatalogMode
            ? 'flex-1 flex flex-col min-h-0 w-full max-w-3xl mx-auto overflow-hidden'
            : 'bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh] transition-colors'
        }
      >
        {embeddedCatalogMode ? (
          <div className="px-4 sm:px-6 pt-4 pb-2.5 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900 z-20">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Package className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight truncate">
                  Catálogo de Produtos
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Base de dados dos Produtos.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Header - compact layout to prioritize screen space */}
            <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 relative">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </div>

                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 leading-tight truncate">
                  Configurações
                </h2>
              </div>

              <button
                onClick={onClose}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0 ml-2"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* System Modules Cards - compact version */}
            <div className="px-5 py-2.5 bg-slate-50/60 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-3 gap-2">
                {/* Google Sheets / Planilhas */}
                <button
                  onClick={() => setActiveTab('planilhas')}
                  className={`py-2 px-1.5 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    activeTab === 'planilhas'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 ring-2 ring-emerald-400/30 text-emerald-800 dark:text-emerald-300 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-1">
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold truncate max-w-full">Planilhas</span>
                </button>

                {/* Fornecedores */}
                <button
                  onClick={() => setActiveTab('fornecedores')}
                  className={`py-2 px-1.5 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    activeTab === 'fornecedores'
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 ring-2 ring-indigo-400/30 text-indigo-800 dark:text-indigo-300 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="w-6 h-6 rounded-lg bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-400 flex items-center justify-center mb-1">
                    <Truck className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold truncate max-w-full">Fornecedores</span>
                </button>

                {/* Usuários */}
                <button
                  onClick={() => setActiveTab('usuarios')}
                  className={`py-2 px-1.5 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    activeTab === 'usuarios'
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 ring-2 ring-blue-400/30 text-blue-800 dark:text-blue-300 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="w-6 h-6 rounded-lg bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-1">
                    <Users className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold truncate max-w-full">Usuários</span>
                </button>
              </div>
            </div>

            {/* Tab Controls Bar */}
            {activeTab !== 'usuarios' && (
              <div className="px-5 py-3 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-2">
                  {activeTab === 'fornecedores' && (
                    <button
                      onClick={handleOpenNewSupplier}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Novo Fornecedor</span>
                    </button>
                  )}
                </div>

                <button
                  onClick={onClose}
                  className="flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair do Admin</span>
                </button>
              </div>
            )}
          </>
        )}

        {/* Tab Contents */}
        <div
          className={
            activeTab === 'catalogo'
              ? 'flex-1 flex flex-col min-h-0 overflow-hidden'
              : 'p-5 overflow-y-auto space-y-4 flex-1'
          }
        >
          {/* TAB: USUÁRIOS */}
          {activeTab === 'usuarios' && (
            <div className="space-y-3.5">
              {/* Header Navigation matching image.png */}
              <div className="flex items-center justify-center gap-2 sm:gap-3 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewUserForm(false);
                    setEditingUser(null);
                    setShowSwitchDropdown(false);
                  }}
                  className={`px-3 sm:px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    !showNewUserForm && !showSwitchDropdown
                      ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 ring-1 ring-blue-300 dark:ring-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Usuários</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenNewUser}
                  className={`px-3 sm:px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    showNewUserForm && !editingUser
                      ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 ring-1 ring-blue-300 dark:ring-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ Novo</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSwitchDropdown(!showSwitchDropdown)}
                  className={`px-3 sm:px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    showSwitchDropdown
                      ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 ring-1 ring-blue-300 dark:ring-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Trocar...</span>
                </button>
              </div>

              {/* Quick Switch Dropdown */}
              {showSwitchDropdown && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2 mb-2 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-extrabold uppercase text-slate-600 dark:text-slate-300 tracking-wide">
                      Alternar Usuário Ativo
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowSwitchDropdown(false)}
                      className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {users.map((u) => {
                      const isCurrent = u.id === currentUser?.id;
                      const colorHex = getUserColorHex(u.cor);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onSwitchUser(u);
                            setShowSwitchDropdown(false);
                            setSwitchToastMessage(`Você agora está operando como ${u.nome}!`);
                            setTimeout(() => setSwitchToastMessage(null), 3500);
                          }}
                          className={`w-full p-2.5 rounded-xl flex items-center justify-between text-left transition-all cursor-pointer ${
                            isCurrent
                              ? 'bg-blue-50/80 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70'
                              : 'hover:bg-white dark:hover:bg-slate-800 bg-white/70 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              style={{ backgroundColor: colorHex }}
                              className="w-8 h-8 rounded-full text-white font-black text-xs flex items-center justify-center shrink-0 shadow-2xs"
                            >
                              {u.avatar || u.nome.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block truncate">
                                {u.nome}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                                {u.cargo} • @{u.username || u.email.split('@')[0]}
                              </span>
                            </div>
                          </div>
                          {isCurrent ? (
                            <span className="text-[10px] font-bold text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/70 px-2 py-0.5 rounded-full">
                              Ativo
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                              Entrar →
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Form matching image.png */}
              {showNewUserForm ? (
                <form
                  onSubmit={handleSaveUserSubmit}
                  className="space-y-4 pt-1 animate-in fade-in duration-150"
                >
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                    {editingUser ? 'Editar Usuário' : 'Novo Usuário'}
                  </h3>

                  {/* NOME COMPLETO * */}
                  <div>
                    <label className="text-[10px] sm:text-[11px] font-extrabold uppercase text-slate-700 dark:text-slate-300 tracking-wide block mb-1">
                      NOME COMPLETO <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Anacleto (Gerente)"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:border-blue-500 outline-hidden transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-2xs"
                    />
                  </div>

                  {/* USUÁRIO DE ACESSO * */}
                  <div>
                    <label className="text-[10px] sm:text-[11px] font-extrabold uppercase text-slate-700 dark:text-slate-300 tracking-wide block mb-1">
                      USUÁRIO DE ACESSO <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: admin"
                      value={newUserUsername}
                      onChange={(e) => setNewUserUsername(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:border-blue-500 outline-hidden transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-2xs"
                    />
                  </div>

                  {/* SENHA DE ACESSO */}
                  <div>
                    <label className="text-[10px] sm:text-[11px] font-extrabold uppercase text-slate-700 dark:text-slate-300 tracking-wide block mb-1">
                      SENHA DE ACESSO
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 123"
                      value={newUserSenha}
                      onChange={(e) => setNewUserSenha(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:border-blue-500 outline-hidden transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-2xs"
                    />
                  </div>

                  {/* TIPO DE CONTA (POSIÇÃO) */}
                  <div>
                    <label className="text-[10px] sm:text-[11px] font-extrabold uppercase text-slate-700 dark:text-slate-300 tracking-wide block mb-1">
                      TIPO DE CONTA (POSIÇÃO)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Gerente, Comprador, Estoquista, Almoxarife..."
                      value={newUserCargo}
                      onChange={(e) => setNewUserCargo(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:border-blue-500 outline-hidden transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-2xs"
                    />
                  </div>

                  {/* COR DO AVATAR / IDENTIFICADOR */}
                  <div>
                    <label className="text-[10px] sm:text-[11px] font-extrabold uppercase text-slate-700 dark:text-slate-300 tracking-wide block mb-2">
                      COR DO AVATAR / IDENTIFICADOR
                    </label>
                    <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap pt-0.5">
                      {USER_AVATAR_COLORS.map((colorHex) => {
                        const isSelected =
                          newUserCor.toLowerCase() === colorHex.toLowerCase();
                        return (
                          <button
                            key={colorHex}
                            type="button"
                            onClick={() => setNewUserCor(colorHex)}
                            style={{ backgroundColor: colorHex }}
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full transition-all cursor-pointer relative ${
                              isSelected
                                ? 'ring-3 ring-slate-800 dark:ring-white ring-offset-2 dark:ring-offset-slate-900 scale-110 shadow-xs'
                                : 'hover:scale-105 opacity-90 hover:opacity-100 shadow-2xs'
                            }`}
                            title={`Selecionar cor ${colorHex}`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Checkbox Usuário Ativo */}
                  <div className="pt-1">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={newUserAtivo}
                        onChange={(e) => setNewUserAtivo(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300 leading-snug">
                        Usuário ativo (pode adicionar e gerenciar produtos na loja)
                      </span>
                    </label>
                  </div>

                  {/* Action Buttons: Cancelar / Salvar Usuário */}
                  <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewUserForm(false);
                        setEditingUser(null);
                      }}
                      className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-4 py-2 cursor-pointer transition-colors"
                    >
                      Cancelar
                    </button>

                    <button
                      type="submit"
                      className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-md hover:shadow-lg cursor-pointer"
                    >
                      Salvar Usuário
                    </button>
                  </div>
                </form>
              ) : (
                /* User Cards List - with distinct user color */
                <div className="space-y-2">
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                      Colaboradores Cadastrados ({users.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenNewUser}
                      className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Usuário</span>
                    </button>
                  </div>

                  {/* Banner de Confirmação de Troca de Usuário */}
                  {switchToastMessage && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in duration-150">
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 stroke-[3] shrink-0" />
                      <span>{switchToastMessage}</span>
                    </div>
                  )}

                  {users.map((u) => {
                    const isCurrent = u.id === currentUser?.id;
                    const colorHex = getUserColorHex(u.cor);

                    return (
                      <div
                        key={u.id}
                        className={`p-2.5 sm:p-3 bg-white dark:bg-slate-900 rounded-xl border shadow-2xs transition-all space-y-2 ${
                          isCurrent
                            ? 'border-blue-400 dark:border-blue-600 ring-2 ring-blue-500/20'
                            : 'border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700'
                        }`}
                      >
                        {/* Top: Avatar & User Info */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          {/* Avatar Circle with user color */}
                          <div
                            style={{ backgroundColor: colorHex }}
                            className="w-8 h-8 rounded-full text-white font-black text-xs flex items-center justify-center shrink-0 shadow-2xs"
                          >
                            {u.avatar || u.nome.charAt(0)}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {u.nome}
                              </span>
                              {u.role === 'admin' && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-black bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 leading-none">
                                  Admin
                                </span>
                              )}
                              {isCurrent && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 leading-none">
                                  Você
                                </span>
                              )}
                              {u.ativo === false && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 leading-none">
                                  Inativo
                                </span>
                              )}
                            </div>

                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              @{u.username || u.email.split('@')[0]} • {u.cargo}
                            </p>
                          </div>
                        </div>

                        {/* Bottom: Action Buttons */}
                        <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                          {/* Botão EDITAR: somente o ícone do lápis */}
                          <button
                            type="button"
                            onClick={() => handleOpenEditUser(u)}
                            className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 flex items-center justify-center border border-blue-200/80 dark:border-blue-800/60 cursor-pointer shadow-2xs transition-colors"
                            title="Editar dados deste usuário"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Botão Entrar ou Indicador Conectado */}
                          {isCurrent ? (
                            <div className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-black flex items-center gap-1 shadow-2xs">
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 stroke-[3]" />
                              <span>Conectado</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onSwitchUser(u);
                                setSwitchToastMessage(`Você agora está conectado como ${u.nome} (${u.cargo || u.role})!`);
                                setTimeout(() => setSwitchToastMessage(null), 3500);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-600 dark:hover:bg-blue-600 hover:text-white text-xs font-bold cursor-pointer transition-colors shadow-2xs flex items-center gap-1"
                              title="Alternar para este usuário"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Entrar</span>
                            </button>
                          )}

                          {/* Botão Power / Ativar ou Desativar */}
                          <button
                            type="button"
                            onClick={() => {
                              onSaveUser({
                                ...u,
                                ativo: !u.ativo,
                              });
                            }}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                              u.ativo !== false
                                ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                            title={
                              u.ativo !== false
                                ? 'Usuário Ativo (Clique para desativar)'
                                : 'Usuário Inativo (Clique para ativar)'
                            }
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>

                          {/* Botão Excluir */}
                          {users.length > 1 && !isCurrent && (
                            userToDeleteId === u.id ? (
                              <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 px-1.5 py-0.5 rounded-lg animate-in fade-in duration-150">
                                <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">Excluir?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteUser(u.id);
                                    setUserToDeleteId(null);
                                  }}
                                  className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold cursor-pointer"
                                >
                                  Sim
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setUserToDeleteId(null)}
                                  className="px-1.5 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded text-[10px] font-bold cursor-pointer"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setUserToDeleteId(u.id)}
                                className="w-7 h-7 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer transition-colors"
                                title="Excluir Usuário"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: FORNECEDORES */}
          {activeTab === 'fornecedores' && (
            <div className="space-y-3">
              {showNewSupplierForm && (
                <form
                  onSubmit={handleSaveSupplierSubmit}
                  className="p-4 bg-indigo-50/70 dark:bg-indigo-950/40 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-black uppercase text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                      <Edit2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>{editingSupplier ? 'Editar Fornecedor' : 'Cadastrar Novo Fornecedor / Fábrica'}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewSupplierForm(false);
                        setEditingSupplier(null);
                      }}
                      className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold"
                    >
                      Cancelar
                    </button>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Razão Social / Nome Fantasia
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Tigre Distribuidor Nordeste"
                      value={newSupplierName}
                      onChange={(e) => setNewSupplierName(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        E-mail de Acesso
                      </label>
                      <input
                        type="email"
                        placeholder="vendas@fornecedor.com.br"
                        value={newSupplierEmail}
                        onChange={(e) => setNewSupplierEmail(e.target.value)}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        WhatsApp / Telefone
                      </label>
                      <input
                        type="text"
                        placeholder="31999998888"
                        value={newSupplierPhone}
                        onChange={(e) => setNewSupplierPhone(e.target.value)}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Nome do Representante / Vendedor
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Roberto Vendas"
                      value={newSupplierContact}
                      onChange={(e) => setNewSupplierContact(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden"
                    />
                  </div>

                  {/* ÁREA DE GERAR / DEFINIR SENHA DO FORNECEDOR */}
                  <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/60 rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                        <label className="text-[11px] font-extrabold uppercase text-indigo-900 dark:text-indigo-200 tracking-wide">
                          Senha de Acesso do Fornecedor
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const generated = generateRandomPassword(newSupplierName);
                          setNewSupplierSenha(generated);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                        title="Gerar nova senha para este fornecedor"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Gerar Senha</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showSupplierPassword ? 'text' : 'password'}
                          required
                          placeholder="Digite ou clique em Gerar Senha..."
                          value={newSupplierSenha}
                          onChange={(e) => setNewSupplierSenha(e.target.value)}
                          className="w-full pl-3 pr-8 py-2 bg-white dark:bg-slate-900 rounded-xl border border-indigo-200 dark:border-indigo-800/70 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 outline-hidden focus:border-indigo-500 shadow-2xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSupplierPassword(!showSupplierPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-0.5"
                          title={showSupplierPassword ? 'Ocultar senha' : 'Ver senha'}
                        >
                          {showSupplierPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (!newSupplierSenha) return;
                          navigator.clipboard.writeText(newSupplierSenha);
                          setCopiedSupplierPassword(true);
                          setTimeout(() => setCopiedSupplierPassword(false), 2000);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 border transition-colors cursor-pointer shadow-2xs shrink-0 ${
                          copiedSupplierPassword
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700 hover:bg-indigo-50 dark:hover:bg-slate-700'
                        }`}
                        title="Copiar senha do fornecedor"
                      >
                        {copiedSupplierPassword ? (
                          <>
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                            <span>Copiada!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                    </div>

                    <p className="text-[10.5px] text-indigo-800/80 dark:text-indigo-300/80 leading-snug">
                      • Esta senha é exclusiva deste fornecedor para acessar a cotação e preencher os preços.
                    </p>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>{editingSupplier ? 'Salvar Alterações do Fornecedor' : 'Salvar Fornecedor'}</span>
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {suppliers.map((s) => (
                  <div
                    key={s.id}
                    className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-all flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{s.nome}</h4>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                          Ativo
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Contato: {s.contatoNome} • {s.email}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        WhatsApp: {s.telefone}
                      </p>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <KeyRound className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                          Senha:
                          <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-100 dark:border-indigo-800/60 text-[11px]">
                            {s.senha || 'forn#2026'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(s.senha || 'forn#2026');
                            setCopiedSupplierCardId(s.id);
                            setTimeout(() => setCopiedSupplierCardId(null), 2000);
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                          title="Copiar senha"
                        >
                          {copiedSupplierCardId === s.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[3]" />
                              <span className="text-emerald-700 dark:text-emerald-300">Copiada</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Botão EDITAR FORNECEDOR */}
                      <button
                        onClick={() => handleOpenEditSupplier(s)}
                        className="px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-bold flex items-center gap-1 border border-indigo-200 dark:border-indigo-800/60 cursor-pointer shadow-2xs"
                        title="Editar fornecedor"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>

                      {supplierToDeleteId === s.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 px-1.5 py-0.5 rounded-lg animate-in fade-in duration-150">
                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">Excluir?</span>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSupplier(s.id);
                              setSupplierToDeleteId(null);
                            }}
                            className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold cursor-pointer"
                          >
                            Sim
                          </button>
                          <button
                            type="button"
                            onClick={() => setSupplierToDeleteId(null)}
                            className="px-1.5 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded text-[10px] font-bold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSupplierToDeleteId(s.id)}
                          className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: PLANILHAS & EXPORTAÇÃO */}
          {activeTab === 'planilhas' && (
            <div className="space-y-4">
              {/* Informações de Conexão e Sessão */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300">
                    Sessão Admin Ativa
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-1.5 shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Firebase: {(firebaseConfig as any).projectId || 'Conectado'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleForceSyncFirebase}
                  disabled={isSyncingFirebase}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs flex items-center gap-1.5"
                  title="Sincronizar com Firebase (enviar todos os dados salvos)"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingFirebase ? 'animate-spin' : ''}`} />
                  <span>{isSyncingFirebase ? 'Sincronizando...' : 'Sincronizar'}</span>
                </button>
              </div>

              {syncStatus && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium animate-in fade-in flex flex-col gap-1.5 ${
                    syncStatus.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
                      : syncStatus.type === 'permission'
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700/70 text-amber-900 dark:text-amber-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold">
                      {syncStatus.type === 'success' && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                      <span>{syncStatus.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSyncStatus(null)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs cursor-pointer p-0.5"
                    >
                      ✕
                    </button>
                  </div>

                  {syncStatus.type === 'permission' && (
                    <div className="pt-1.5 border-t border-amber-200/80 dark:border-amber-800/60 text-[11px] leading-relaxed space-y-1.5">
                      <p>
                        Para autorizar gravação no seu Firestore, acesse a aba <strong>Regras (Rules)</strong> no Firebase Console e publique:
                      </p>
                      <pre className="p-2 bg-slate-900 dark:bg-slate-950 text-emerald-400 rounded-lg text-[10px] font-mono overflow-x-auto select-all border border-slate-800">
                        {`rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} {\n      allow read, write: if true;\n    }\n  }\n}`}
                      </pre>
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={copyFirestoreRulesToClipboard}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[10.5px] cursor-pointer transition-colors shadow-2xs"
                        >
                          {copiedRules ? '✓ Regras Copiadas!' : 'Copiar Regras'}
                        </button>
                        <a
                          href={`https://console.firebase.google.com/project/${(firebaseConfig as any).projectId || 'app-compra-8cae5'}/firestore/rules`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-lg text-[10.5px] cursor-pointer transition-colors inline-flex items-center gap-1"
                        >
                          <span>Abrir Firebase Console</span>
                          <ExternalLink className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Migração de Fotos Antigas (Base64 -> Firebase Storage) */}
              <div className="p-4 bg-blue-50/70 dark:bg-blue-950/40 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-black text-blue-950 dark:text-blue-200 uppercase flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Fotos no Firebase Storage</span>
                  </h4>
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-100 dark:bg-blue-900/70 text-blue-800 dark:text-blue-200 rounded-full">
                    {totalLegacyPhotos > 0
                      ? `${totalLegacyPhotos} foto(s) em base64 pendente(s)`
                      : 'Tudo migrado'}
                  </span>
                </div>

                <p className="text-[11px] text-blue-900/80 dark:text-blue-300/90 leading-relaxed">
                  Converta fotos antigas salvas em base64 ({legacyBase64Products.length} produtos e {legacyBase64Catalog.length} itens do catálogo) para arquivos otimizados WebP no Firebase Storage.
                </p>

                {migrationState.running && migrationState.total > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-blue-800 dark:text-blue-300">
                      <span className="truncate pr-2">
                        Migrando: {migrationState.currentItemName || '...'}
                      </span>
                      <span className="shrink-0 font-mono">
                        {migrationState.current}/{migrationState.total} (
                        {Math.round((migrationState.current / migrationState.total) * 100)}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-blue-200 dark:bg-blue-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-200"
                        style={{
                          width: `${Math.min(100, Math.round((migrationState.current / migrationState.total) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {migrationState.errorMessage && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 rounded-xl space-y-2.5 text-[11px] text-rose-800 dark:text-rose-200">
                    <div className="flex items-start gap-2 font-medium">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <span className="flex-1 leading-snug">{migrationState.errorMessage}</span>
                    </div>
                    {(migrationState.errorType === 'bucket-missing' || migrationState.errorType === 'permission') && (
                      <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/60 space-y-2">
                        <ol className="list-decimal list-inside space-y-1 text-[10.5px] text-rose-900/90 dark:text-rose-200/90 leading-snug">
                          {migrationState.errorType === 'bucket-missing' && (
                            <li>
                              Abra o Firebase Storage do projeto <strong>{firebaseProjectId}</strong> e clique em <strong>Começar / Get Started</strong> para criar o bucket.
                            </li>
                          )}
                          <li>
                            Na aba <strong>Regras (Rules)</strong>, cole as regras do projeto e clique em <strong>Publicar</strong>.
                          </li>
                          <li>
                            Volte aqui e clique novamente em <strong>Migrar fotos antigas</strong>.
                          </li>
                        </ol>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <a
                            href={migrationState.errorType === 'permission' ? firebaseStorageRulesUrl : firebaseStorageConsoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors shadow-2xs"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>
                              {migrationState.errorType === 'permission'
                                ? 'Abrir Regras do Storage'
                                : 'Ativar no Firebase Console'}
                            </span>
                          </a>
                          <button
                            type="button"
                            onClick={handleCopyStorageRules}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            {copiedStorageRules ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>Regras copiadas!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copiar storage.rules</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {migrationState.completedMessage && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 rounded-xl flex items-start gap-2 text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold">
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span className="flex-1 leading-snug">{migrationState.completedMessage}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleMigrateLegacyPhotos}
                  disabled={migrationState.running}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  {migrationState.running ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        Migrando fotos antigas ({migrationState.current}/{migrationState.total})...
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Migrar fotos antigas</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-4 bg-emerald-50/80 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/60">
                <h4 className="text-xs font-black text-emerald-900 dark:text-emerald-200 uppercase mb-1">
                  Exportar Lista Atual ({activeList?.nome || 'Lista Atual'})
                </h4>
                <p className="text-xs text-emerald-800 dark:text-emerald-300/90 mb-3">
                  Baixe a lista de produtos com prioridades, quantidades e marcas para abrir no Excel ou Google Planilhas.
                </p>
                <button
                  onClick={handleExportCSV}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>Baixar Planilha CSV</span>
                </button>
              </div>

              {/* Exportar Backup do Catálogo JSON (Somente Leitura do Firestore) */}
              <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/40 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-black text-indigo-950 dark:text-indigo-200 uppercase flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Backup do Catálogo (JSON)</span>
                  </h4>
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-100 dark:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200 rounded-full">
                    Somente leitura
                  </span>
                </div>
                <p className="text-[11px] text-indigo-900/80 dark:text-indigo-300/90 leading-relaxed">
                  Lê diretamente o Firestore sem alterar nenhum dado e baixa um arquivo JSON somente com todos os produtos cadastrados na aba Catálogo, mantendo todos os campos e IDs.
                </p>

                {backupStatus && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                      backupStatus.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 font-semibold'
                        : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-300 font-medium'
                    }`}
                  >
                    {backupStatus.type === 'success' ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <span className="flex-1 leading-snug">{backupStatus.message}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleExportFirestoreBackup}
                  disabled={isExportingBackup}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
                >
                  {isExportingBackup ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Lendo Firestore...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>Exportar backup</span>
                    </>
                  )}
                </button>
              </div>

              {/* Import Area */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase">
                  Importar Produtos em Lote
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cole linhas no formato: <br />
                  <code className="text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/70 px-1 py-0.5 rounded font-mono">
                    Nome do Produto, Marca, Quantidade, Unidade, Prioridade(fixo/novo/cotacao/urgente)
                  </code>
                </p>
                <textarea
                  rows={4}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="Tubo 50mm, Tigre, 20, BARRA, fixo&#10;Luva Soldável 50mm, Tigre, 40, UN, urgente"
                  className="w-full p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden"
                />
                <button
                  onClick={handleImportCSV}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importar para {activeList?.fabrica || 'a Lista'}</span>
                </button>
              </div>

              {/* Clear Cache & Products Option */}
              <div className="p-4 bg-amber-50/70 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-amber-900 dark:text-amber-200 uppercase flex items-center gap-1.5">
                    <Trash2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    Limpeza de Cache & Zerar Produtos
                  </h4>
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 dark:bg-amber-900/70 text-amber-800 dark:text-amber-200 rounded-full">
                    {products.length} produtos
                  </span>
                </div>
                <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                  Esvazie todos os produtos e cotações para iniciar um novo lançamento limpo, mantendo seus fornecedores, listas e usuários intactos.
                </p>
                {onOpenClearCache && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenClearCache();
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar Cache & Iniciar Produtos Limpos</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB: CATÁLOGO */}
          {activeTab === 'catalogo' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* Top Fixed Area (Search + + Novo + Toast + Summary) - NUNCA ROLA */}
              <div
                className={`shrink-0 z-20 space-y-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 shadow-2xs ${
                  embeddedCatalogMode ? 'px-4 sm:px-6 pt-1 pb-2.5' : 'px-5 pt-3 pb-2.5'
                }`}
              >
                {/* Search & New Item Button */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Buscar na base de produtos..."
                      className={`w-full pl-9 ${catalogSearch ? 'pr-[68px]' : 'pr-10'} py-2 bg-slate-100 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800/90 rounded-2xl text-xs font-semibold text-slate-900 dark:text-slate-100 border border-transparent focus:border-blue-400 dark:focus:border-blue-500 outline-hidden transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500`}
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => setIsSearchBarcodeScannerOpen(true)}
                        className="text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 p-1 rounded-lg transition-colors cursor-pointer"
                        title="Buscar por Código de Barras com a Câmera"
                      >
                        <ScanBarcode className="w-4 h-4" />
                      </button>
                      {catalogSearch && (
                        <button
                          type="button"
                          onClick={(e) => {
                            const input = e.currentTarget.closest('.relative')?.querySelector('input');
                            setCatalogSearch('');
                            input?.focus();
                          }}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 p-1 rounded-full transition-colors cursor-pointer"
                          title="Limpar busca"
                          aria-label="Limpar busca"
                        >
                          <X className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenNewCatalog}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-2xs"
                    title="Cadastrar Novo Item na Base"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Novo</span>
                  </button>
                </div>

                {/* Toast message de inclusão de produto em lista */}
                {catalogToastMessage && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in duration-150 shadow-2xs">
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 stroke-[3] shrink-0" />
                    <span className="truncate">{catalogToastMessage}</span>
                  </div>
                )}

                {/* Header subtitle */}
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium px-0.5">
                  <span className="truncate">
                    Produtos ({catalogTotalCount !== null ? catalogTotalCount : catalog.length} itens)
                    {isCatalogSearching && !catalogIsLoadingAll && (
                      <span className="text-blue-600 dark:text-blue-400 font-semibold">
                        {' '}· {filteredSortedCatalog.length} encontrado{filteredSortedCatalog.length === 1 ? '' : 's'}
                      </span>
                    )}
                    {' '}• Lista:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {activeList?.fabrica || activeList?.nome || 'Principal'}
                      {activeSublist ? ` · ${activeSublist.nome}` : ''}
                    </strong>
                  </span>
                  {catalogIsLoadingAll && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Buscando tudo...</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Scrollable Product Cards List - APENAS ESTA ÁREA ROLA */}
              <div
                ref={catalogScrollContainerRef}
                className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
                  embeddedCatalogMode ? 'px-3.5 sm:px-6 pt-3 pb-24' : 'px-5 pt-3 pb-5'
                }`}
              >
                {catalogIsLoadingInitial && catalog.length === 0 ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
                    <span className="text-xs font-bold">Carregando produtos...</span>
                  </div>
                ) : visibleCatalogItems.length === 0 ? (
                  <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400 font-medium space-y-2">
                    {catalogIsLoadingAll ? (
                      <div className="flex flex-col items-center gap-2">
                        <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
                        <span>Pesquisando em todos os produtos da base...</span>
                      </div>
                    ) : (
                      <p>
                        {isCatalogSearching
                          ? `Nenhum produto encontrado para "${trimmedCatalogSearch}".`
                          : 'Nenhum produto cadastrado na base permanente.'}
                      </p>
                    )}
                  </div>
                ) : (
                <div className="space-y-2 pl-1.5 pt-0.5">
                {visibleCatalogItems.map((item, idx) => {
                    const isAdded = !!addedCatalogIds[item.id];

                    // Identifica se este produto do catálogo está presente em alguma lista ativa (ou na sublista ativa)
                    const matchesCatalogItem = (p: { nome?: string; codigoBarras?: string; status?: string }) => {
                      if (p.status === 'comprado') return false;
                      const matchByName =
                        p.nome && item.nome && p.nome.trim().toLowerCase() === item.nome.trim().toLowerCase();
                      const matchByBarcode =
                        item.codigoBarras &&
                        item.codigoBarras.trim() &&
                        p.codigoBarras &&
                        p.codigoBarras.trim() &&
                        item.codigoBarras.trim() === p.codigoBarras.trim();
                      return Boolean(matchByName || matchByBarcode);
                    };

                    const matchingProducts = products.filter(
                      (p) => (!activeSublist || p.listaId !== activeList?.id) && matchesCatalogItem(p)
                    );
                    const isInActiveSublist = Boolean(
                      activeSublist && activeSublistItems.some(matchesCatalogItem)
                    );

                    const otherListNames = Array.from(
                      new Set(
                        matchingProducts
                          .map((p) => {
                            const found = (availableLists || []).find((l) => l.id === p.listaId && l.ativa !== false);
                            return found ? (found.fabrica || found.nome) : null;
                          })
                          .filter(Boolean) as string[]
                      )
                    );

                    const inListNames = isInActiveSublist && activeSublist
                      ? [`${activeList?.fabrica || activeList?.nome || 'Lista'} · ${activeSublist.nome}`, ...otherListNames]
                      : otherListNames;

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
                          className="absolute -top-1.5 -left-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 ring-2 ring-white dark:ring-slate-900 text-[9.5px] font-black tabular-nums leading-none flex items-center justify-center shadow-2xs pointer-events-none select-none"
                          aria-hidden="true"
                        >
                          {idx + 1}
                        </span>

                        {/* 1. Nome do produto iniciando no início e indo até o final do card */}
                        <h3
                          onClick={() => handleOpenEditCatalog(item)}
                          className="w-full font-extrabold text-[13px] sm:text-sm leading-snug tracking-tight hover:text-blue-700 dark:hover:text-blue-400 transition-colors text-slate-900 dark:text-slate-100 cursor-pointer break-words"
                          title="Clique para editar este item na base permanente"
                        >
                          {item.nome}
                        </h3>

                        {/* 2. Linha inferior: Imagem + Badges à esquerda e botões (+) / opções à direita */}
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {/* Thumbnail / Photo square */}
                            <div
                              onClick={() => {
                                if (item.fotoUrl) {
                                  setZoomedCatalogProduct(item);
                                }
                              }}
                              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center shrink-0 overflow-hidden relative group transition-colors ${
                                item.fotoUrl
                                  ? 'cursor-zoom-in hover:border-blue-400 bg-slate-50 dark:bg-slate-800'
                                  : 'bg-slate-50/50 dark:bg-slate-800/60'
                              }`}
                              title={
                                item.fotoUrl
                                  ? 'Clique na foto para visualizar (1x)'
                                  : 'Sem foto cadastrada'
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
                                  <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-0.5">
                                    Foto
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Badges de lista e código de barras ao lado da imagem */}
                            <div
                              className="min-w-0 flex-1 cursor-pointer flex flex-col gap-1"
                              onClick={() => handleOpenEditCatalog(item)}
                              title="Clique para editar este item na base permanente"
                            >
                              {inListNames.length > 0 && (
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-blue-50/90 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60 leading-none shadow-2xs max-w-full"
                                    title={`Presente na lista: ${inListNames.join(', ')}`}
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
                                    <span className="text-slate-500 dark:text-slate-400 font-semibold text-[10px]">
                                      {inListNames.length > 1 ? 'Listas:' : 'Lista:'}
                                    </span>
                                    <span className="font-extrabold text-blue-900 dark:text-blue-200 truncate">
                                      {inListNames.join(', ')}
                                    </span>
                                  </span>
                                </div>
                              )}

                              {item.codigoBarras && item.codigoBarras.trim() && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 px-1.5 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700 leading-none transition-colors"
                                    title={`Código de Barras: ${item.codigoBarras}`}
                                  >
                                    <ScanBarcode className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                                    <span>{item.codigoBarras}</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 3. Action Buttons: (+) Button with Dropdown of Lists + 3-dots */}
                          <div className="relative shrink-0 flex items-center gap-1">
                            {/* Botão com o sinal de mais (+) que abre dropdown com as listas existentes */}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveCatalogMenuId(null);
                                  if (addToListDropdownItemId === item.id) {
                                    setAddToListDropdownItemId(null);
                                    setSelectedTargetListId(null);
                                    setSelectedTargetSublistId('');
                                  } else {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setAddToListUpwards(window.innerHeight - rect.bottom < 250);
                                    setAddToListDropdownItemId(item.id);
                                    setSelectedTargetListId(null);
                                    setSelectedTargetSublistId('');
                                  }
                                }}
                                className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95 ${
                                  isAdded
                                    ? 'bg-emerald-600 text-white shadow-emerald-500/20'
                                    : addToListDropdownItemId === item.id
                                    ? 'bg-blue-600 text-white ring-2 ring-blue-300 shadow-md'
                                    : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-600 dark:hover:bg-blue-600 hover:text-white border border-blue-200/80 dark:border-blue-800/60 hover:border-blue-600'
                                }`}
                                title={
                                  isAdded
                                    ? `Adicionado à ${addedListFeedback[item.id] || 'lista'}!`
                                    : `Escolher em qual lista incluir "${item.nome}"`
                                }
                              >
                                {isAdded ? (
                                  <Check className="w-4 h-4 stroke-[3]" />
                                ) : (
                                  <Plus className="w-4 h-4 stroke-[2.8]" />
                                )}
                              </button>

                              {/* Dropdown com os nomes das listas existentes + etapa de seleção de sublista */}
                              {addToListDropdownItemId === item.id && (() => {
                                const targetListObj = selectedTargetListId
                                  ? availableLists.find((l) => l.id === selectedTargetListId) || null
                                  : null;
                                const listSublists = selectedTargetListId
                                  ? (sublistsByListId[selectedTargetListId] || [])
                                  : [];
                                const isLoadingSublists = Boolean(
                                  selectedTargetListId && loadingSublistsForListId === selectedTargetListId && listSublists.length === 0
                                );

                                return (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className={`absolute right-0 z-50 w-60 sm:w-68 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 animate-in fade-in zoom-in-95 duration-150 ${
                                      addToListUpwards
                                        ? 'bottom-full mb-1.5 origin-bottom-right'
                                        : 'top-full mt-1.5 origin-top-right'
                                    }`}
                                  >
                                    {!targetListObj ? (
                                      <>
                                        <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-800/80 rounded-t-2xl">
                                          <div className="flex items-center gap-1.5">
                                            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                              Incluir na Lista:
                                            </span>
                                          </div>
                                          <span className="text-[10px] font-bold text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/70 px-1.5 py-0.5 rounded-md border border-blue-200/60 dark:border-blue-800/60">
                                            {availableLists.length} {availableLists.length === 1 ? 'lista' : 'listas'}
                                          </span>
                                        </div>

                                        <div className="p-1 max-h-52 overflow-y-auto space-y-0.5">
                                          {availableLists.length === 0 ? (
                                            <div className="p-3 text-center text-xs text-slate-400 dark:text-slate-500">
                                              Nenhuma lista cadastrada no momento
                                            </div>
                                          ) : (
                                            availableLists.map((l) => {
                                              const isProductInThisList =
                                                activeSublist && l.id === activeList?.id
                                                  ? isInActiveSublist
                                                  : matchingProducts.some((p) => p.listaId === l.id);
                                              const listTitle = l.fabrica || l.nome || 'Lista';
                                              return (
                                                <button
                                                  key={l.id}
                                                  type="button"
                                                  onClick={() => {
                                                    const cachedSubs = sublistsByListId[l.id] || [];
                                                    setSelectedTargetListId(l.id);
                                                    const defaultSub = cachedSubs[0]?.id || '';
                                                    setSelectedTargetSublistId(defaultSub);
                                                  }}
                                                  className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer group hover:bg-blue-50/80 dark:hover:bg-blue-950/60 text-slate-700 dark:text-slate-200 hover:text-blue-900 dark:hover:text-blue-200 border border-transparent hover:border-blue-100 dark:hover:border-blue-800/60"
                                                >
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <div className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 group-hover:bg-blue-500 shrink-0" />
                                                    <span className="truncate">{listTitle}</span>
                                                  </div>
                                                  <div className="flex items-center gap-1.5 shrink-0">
                                                    {isProductInThisList && (
                                                      <span className="text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/60 px-1.5 py-0.5 rounded-md">
                                                        Na lista
                                                      </span>
                                                    )}
                                                    <ChevronDown className="w-3.5 h-3.5 -rotate-90 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0" />
                                                  </div>
                                                </button>
                                              );
                                            })
                                          )}
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 bg-slate-50/80 dark:bg-slate-800/80 rounded-t-2xl">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSelectedTargetListId(null);
                                              setSelectedTargetSublistId('');
                                            }}
                                            className="w-6 h-6 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                            title="Voltar para listas"
                                          >
                                            <ArrowLeft className="w-3.5 h-3.5" />
                                          </button>
                                          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate flex-1">
                                            {targetListObj.fabrica || targetListObj.nome || 'Lista'}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setAddToListDropdownItemId(null);
                                              setSelectedTargetListId(null);
                                              setSelectedTargetSublistId('');
                                            }}
                                            className="w-6 h-6 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                            title="Fechar"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>

                                        <div className="p-2.5 space-y-2.5">
                                          <div>
                                            <label className="flex items-center justify-between gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                              <span className="flex items-center gap-1">
                                                <Layers className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                                                Sublista:
                                              </span>
                                              {isLoadingSublists && (
                                                <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                                              )}
                                            </label>
                                            <div className="relative">
                                              <select
                                                value={selectedTargetSublistId}
                                                onChange={(e) => setSelectedTargetSublistId(e.target.value)}
                                                className="w-full appearance-none pl-2.5 pr-7 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 outline-hidden cursor-pointer"
                                              >
                                                {listSublists.map((sub, subIdx) => (
                                                  <option
                                                    key={sub.id}
                                                    value={sub.id}
                                                    disabled={subIdx > 0}
                                                    className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100"
                                                  >
                                                    {sub.nome}{sub.itemCount > 0 ? ` (${sub.itemCount})` : ''}{subIdx > 0 ? ' — somente leitura' : ''}
                                                  </option>
                                                ))}
                                                <option
                                                  value=""
                                                  className="bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100"
                                                >
                                                  Lista principal
                                                </option>
                                              </select>
                                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            </div>
                                            {!isLoadingSublists && listSublists.length === 0 && (
                                              <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                                                Nenhuma sublista ativa. Será incluído na lista principal.
                                              </p>
                                            )}
                                          </div>

                                          <button
                                            type="button"
                                            disabled={isConfirmingSublistAdd}
                                            onClick={async () => {
                                              const chosenSublist = selectedTargetSublistId
                                                ? listSublists.find((s) => s.id === selectedTargetSublistId) || null
                                                : null;
                                              if (chosenSublist && listSublists[0]?.id && chosenSublist.id !== listSublists[0].id) {
                                                setCatalogToastMessage('Apenas a última sublista criada pode ser editada.');
                                                setTimeout(() => setCatalogToastMessage(null), 3500);
                                                return;
                                              }
                                              setIsConfirmingSublistAdd(true);
                                              try {
                                                await handleAddToList(item, targetListObj, chosenSublist);
                                                setAddToListDropdownItemId(null);
                                                setSelectedTargetListId(null);
                                                setSelectedTargetSublistId('');
                                              } finally {
                                                setIsConfirmingSublistAdd(false);
                                              }
                                            }}
                                            className="w-full min-h-[36px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-98"
                                          >
                                            {isConfirmingSublistAdd ? (
                                              <>
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                <span>Adicionando...</span>
                                              </>
                                            ) : (
                                              <>
                                                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                                <span>
                                                  {selectedTargetSublistId ? 'Adicionar na Sublista' : 'Adicionar na Lista'}
                                                </span>
                                              </>
                                            )}
                                          </button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* 3-dots menu button */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAddToListDropdownItemId(null);
                                if (activeCatalogMenuId === item.id) {
                                  setActiveCatalogMenuId(null);
                                } else {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setCatalogMenuUpwards(window.innerHeight - rect.bottom < 200);
                                  setActiveCatalogMenuId(item.id);
                                }
                              }}
                              className="w-8 h-8 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                              title="Opções do item"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {/* Dropdown Options */}
                            {activeCatalogMenuId === item.id && (
                              <div
                                className={`absolute right-0 z-50 w-48 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 animate-in fade-in zoom-in-95 duration-150 max-h-[min(260px,75vh)] overflow-y-auto ${
                                  catalogMenuUpwards
                                    ? 'bottom-full mb-1 origin-bottom-right'
                                    : 'top-full mt-1 origin-top-right'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveCatalogMenuId(null);
                                    handleQuickAdd(item);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                  <span>Adicionar à {activeList?.fabrica || 'Lista'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveCatalogMenuId(null);
                                    handleOpenEditCatalog(item);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                                  <span>Editar Item na Base</span>
                                </button>

                                {onDeleteCatalogItem && (
                                  <>
                                    <div className="border-t border-slate-100 dark:border-slate-800 my-1"></div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveCatalogMenuId(null);
                                        setCatalogItemToDelete(item);
                                      }}
                                      className="w-full px-3 py-1.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                      <span>Excluir da Base</span>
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

                {/* Infinite Scroll Sentinel / Discreet Loading & End Indicator */}
                {!catalogIsLoadingInitial && visibleCatalogItems.length > 0 && (
                  <div
                    ref={catalogLoadMoreSentinelRef}
                    className="py-4 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400"
                  >
                    {catalogIsLoadingMore || catalogIsLoadingAll ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                        <span>
                          {catalogIsLoadingAll
                            ? 'Buscando em toda a base...'
                            : 'Carregando mais produtos...'}
                        </span>
                      </>
                    ) : hasMoreVisibleCatalog ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (isCatalogSearching) {
                            if (filteredSortedCatalog.length > catalogSearchVisibleCount) {
                              setCatalogSearchVisibleCount((prev) => prev + CATALOG_PAGE_SIZE);
                            } else if (onEnsureAllCatalogLoaded) {
                              void onEnsureAllCatalogLoaded();
                            }
                          } else if (onLoadMoreCatalog) {
                            void onLoadMoreCatalog();
                          }
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shadow-2xs"
                      >
                        Carregar mais produtos
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        {isCatalogSearching
                          ? `${filteredSortedCatalog.length} resultado${filteredSortedCatalog.length === 1 ? '' : 's'} exibido${filteredSortedCatalog.length === 1 ? '' : 's'}`
                          : `Todos os ${visibleCatalogItems.length} produtos carregados`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {!embeddedCatalogMode && (
          <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-slate-800 dark:bg-slate-700 text-white font-bold text-xs hover:bg-slate-900 dark:hover:bg-slate-600 transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
      </div>

      {/* Tela Modal de Cadastro / Edição de Item da Base */}
      {showCatalogForm && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowCatalogForm(false);
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-[390px] rounded-none sm:rounded-2xl shadow-2xl border-y sm:border border-slate-200/80 dark:border-slate-800 overflow-hidden flex flex-col max-h-[95vh] animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" />
                </div>
                <h3 className="text-[15px] font-bold text-slate-900 dark:text-slate-100 truncate">
                  {editingCatalogItem ? 'Editar Produto na Base' : 'Novo Produto na Base'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCatalogForm(false)}
                className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveCatalogSubmit} className="flex-1 flex flex-col overflow-hidden">
              <div className="px-5 py-5 space-y-4 overflow-y-auto flex-1">
                {/* Nome do produto */}
                <div className="relative">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-1.5">
                    Nome do produto *
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="Ex: Cola PVC 75g Krona"
                      value={catalogNome}
                      onChange={(e) => {
                        setCatalogNome(capitalizeWords(e.target.value));
                        setShowCatalogNameSuggestions(true);
                      }}
                      onFocus={() => setShowCatalogNameSuggestions(true)}
                      onBlur={() => {
                        setTimeout(() => setShowCatalogNameSuggestions(false), 160);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setShowCatalogNameSuggestions(false);
                        }
                      }}
                      className={`w-full pl-3.5 ${catalogNome ? 'pr-10' : 'pr-3.5'} py-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden transition-all`}
                    />
                    {catalogNome && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCatalogNome('');
                          setShowCatalogNameSuggestions(false);
                        }}
                        className="absolute right-2 p-1 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors cursor-pointer flex items-center justify-center"
                        title="Limpar nome"
                        aria-label="Limpar nome"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Autocomplete de produtos já cadastrados na base (evita duplicidade) */}
                  {showCatalogNameSuggestions && catalogNameSuggestions.length > 0 && (
                    <div className="mt-2 bg-white dark:bg-slate-900 rounded-xl border border-blue-200 dark:border-slate-700 shadow-lg max-h-[380px] overflow-y-auto p-1.5 space-y-1">
                      <p className="text-[10px] font-bold text-amber-700 dark:text-amber-400 px-2 py-0.5">
                        Já cadastrados na Base ({catalogNameSuggestions.length}) — toque para abrir:
                      </p>
                      {catalogNameSuggestions.slice(0, 30).map((sug) => (
                        <button
                          key={sug.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleOpenEditCatalog(sug)}
                          className="w-full text-left px-2.5 py-2 hover:bg-blue-50/80 dark:hover:bg-blue-950/50 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-blue-200 dark:hover:border-blue-700 text-xs flex flex-col gap-1 transition-all cursor-pointer"
                        >
                          <span className="text-[11.5px] font-bold text-slate-900 dark:text-slate-100 leading-snug break-words block">
                            {sug.nome}
                          </span>
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center bg-slate-50 dark:bg-slate-800 shrink-0 text-slate-400 dark:text-slate-500 overflow-hidden">
                              {sug.fotoUrl ? (
                                <img
                                  src={sug.fotoUrl}
                                  alt={sug.nome}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 min-w-0 flex-1 truncate">
                              {sug.codigoBarras && (
                                <span className="font-mono font-medium">{sug.codigoBarras}</span>
                              )}
                              {sug.codigoBarras && sug.marcaPadrao && <span aria-hidden="true">·</span>}
                              {sug.marcaPadrao && (
                                <span className="font-semibold text-blue-600 dark:text-blue-400 truncate">
                                  {sug.marcaPadrao}
                                </span>
                              )}
                            </div>
                            <span
                              className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0 flex items-center justify-center"
                              title="Editar"
                              aria-label="Editar"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Código de barras (EAN) */}
                <div>
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-1.5">
                    Código de barras (EAN)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      placeholder="Ex: 7897801380681"
                      value={catalogCodigoBarras}
                      onChange={(e) => setCatalogCodigoBarras(e.target.value)}
                      className="w-full pl-3.5 pr-11 py-2.5 bg-slate-50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 rounded-xl border border-slate-200/90 dark:border-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-hidden transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setIsCatalogBarcodeScannerOpen(true)}
                      className="absolute right-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors cursor-pointer p-1.5 rounded-lg"
                      title="Ler Código de Barras com a Câmera"
                    >
                      <ScanBarcode className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Imagem do produto */}
                <div>
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-2">
                    Imagem do produto
                  </label>
                  <div className="flex items-center gap-2.5">
                    {catalogFotoUrl ? (
                      <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0">
                        <img
                          src={catalogFotoUrl}
                          alt="Foto do produto"
                          className="w-full h-full object-cover"
                        />
                        {isUploadingCatalogPhoto && (
                          <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center">
                            <Loader2 className="w-4 h-4 text-white animate-spin" />
                          </div>
                        )}
                        {!isUploadingCatalogPhoto && (
                          <button
                            type="button"
                            onClick={() => {
                              revokeCatalogPreviewUrl();
                              setCatalogPendingPhotoBlob(null);
                              setCatalogPhotoError(null);
                              setCatalogFotoUrl('');
                            }}
                            className="absolute top-0 right-0 p-1 bg-rose-600 hover:bg-rose-700 text-white rounded-bl-lg transition-colors cursor-pointer"
                            title="Remover foto"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400 shrink-0">
                        {isProcessingCatalogPhoto ? (
                          <Loader2 className="w-5 h-5 text-blue-600 dark:text-blue-400 animate-spin" />
                        ) : (
                          <Archive className="w-6 h-6" />
                        )}
                      </div>
                    )}

                    <label
                      className={`w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center transition-colors shrink-0 ${(isUploadingCatalogPhoto || isProcessingCatalogPhoto) ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}
                      title="Enviar imagem da galeria"
                    >
                      <Upload className="w-4.5 h-4.5" />
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingCatalogPhoto || isProcessingCatalogPhoto}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setCatalogPhotoError(null);
                            setIsProcessingCatalogPhoto(true);
                            try {
                              const compressed = await compressImageToBlob(file, 800, 800, 0.7);
                              revokeCatalogPreviewUrl();
                              catalogPreviewObjectUrlRef.current = compressed.previewUrl;
                              setCatalogFotoUrl(compressed.previewUrl);
                              setCatalogPendingPhotoBlob(compressed.blob);
                            } catch (err: any) {
                              console.warn('Erro ao processar imagem do catálogo:', err);
                              setCatalogPhotoError(err?.message || 'Não foi possível processar a imagem selecionada.');
                            } finally {
                              setIsProcessingCatalogPhoto(false);
                            }
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      disabled={isUploadingCatalogPhoto || isProcessingCatalogPhoto}
                      onClick={() => setIsCatalogCameraOpen(true)}
                      className="w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 disabled:opacity-50 text-blue-600 dark:text-blue-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="Tirar foto com a câmera"
                    >
                      <Camera className="w-4.5 h-4.5" />
                    </button>
                  </div>

                  {catalogPhotoError && (
                    <div className="mt-2.5 p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <span className="flex-1 leading-snug font-medium">{catalogPhotoError}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  disabled={isUploadingCatalogPhoto}
                  onClick={() => setShowCatalogForm(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isUploadingCatalogPhoto || isProcessingCatalogPhoto || isCheckingCatalogBarcode}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  {isCheckingCatalogBarcode ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verificando...</span>
                    </>
                  ) : isUploadingCatalogPhoto ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Salvar Produto</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Camera Capture Modal for Catalog */}
      <CameraModal
        isOpen={isCatalogCameraOpen}
        onClose={() => setIsCatalogCameraOpen(false)}
        onCapture={(previewUrl, blob) => {
          revokeCatalogPreviewUrl();
          if (previewUrl.startsWith('blob:')) {
            catalogPreviewObjectUrlRef.current = previewUrl;
          }
          setCatalogFotoUrl(previewUrl);
          setCatalogPendingPhotoBlob(blob || null);
          setCatalogPhotoError(null);
        }}
        title={catalogNome.trim() ? `Foto de: ${catalogNome}` : 'Tirar Foto para a Base'}
      />

      {/* Barcode Scanner Modal for Catalog Form */}
      <BarcodeScannerModal
        isOpen={isCatalogBarcodeScannerOpen}
        onClose={() => setIsCatalogBarcodeScannerOpen(false)}
        onScan={(code) => {
          setCatalogCodigoBarras(code.trim());
          setIsCatalogBarcodeScannerOpen(false);
        }}
        title="Código de Barras da Base"
        subtitle="Aponte para o código de barras ou QR Code do produto"
      />

      {/* Barcode Scanner Modal for Searching Catalog */}
      <BarcodeScannerModal
        isOpen={isSearchBarcodeScannerOpen}
        onClose={() => setIsSearchBarcodeScannerOpen(false)}
        onScan={(code) => {
          setCatalogSearch(code.trim());
          setIsSearchBarcodeScannerOpen(false);
        }}
        title="Buscar por Código de Barras"
        subtitle="Aponte para o código de barras para localizar o item na base"
      />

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

      {/* Aviso de Código de Barras ou Produto já cadastrado */}
      <DuplicateBarcodeModal
        isOpen={duplicateBarcodeMatches.length > 0}
        barcode={duplicateBarcodeValue}
        matches={duplicateBarcodeMatches}
        title={duplicateDialogReason === 'name' ? 'Produto já cadastrado' : undefined}
        message={
          duplicateDialogReason === 'name'
            ? duplicateBarcodeMatches.length > 1
              ? 'Encontramos produtos já cadastrados com este nome na base:'
              : 'Encontramos um produto já cadastrado com este nome na base:'
            : undefined
        }
        onCancel={() => {
          setDuplicateBarcodeMatches([]);
          setDuplicateBarcodeValue('');
        }}
        onConfirmSave={() => {
          setDuplicateBarcodeMatches([]);
          setDuplicateBarcodeValue('');
          void performSaveCatalog(true);
        }}
      />

      {/* Modal de Confirmação de Exclusão da Base */}
      {catalogItemToDelete && onDeleteCatalogItem && (
        <div
          className="fixed inset-0 z-[80] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setCatalogItemToDelete(null)}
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
                  Excluir produto da base?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed break-words">
                  Tem certeza que deseja excluir{' '}
                  <strong className="text-slate-900 dark:text-slate-100">"{catalogItemToDelete.nome}"</strong>{' '}
                  da Base de Produtos? Esta ação não pode ser desfeita.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
              {catalogItemToDelete.fotoUrl ? (
                <img
                  src={catalogItemToDelete.fotoUrl}
                  alt={catalogItemToDelete.nome}
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                />
              ) : (
                <div className="w-11 h-11 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400 dark:text-slate-500 shrink-0 bg-white dark:bg-slate-900">
                  <Package className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 break-words leading-snug">
                  {catalogItemToDelete.nome}
                </p>
                {catalogItemToDelete.codigoBarras && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {catalogItemToDelete.codigoBarras}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const itemToDelete = catalogItemToDelete;
                  setCatalogItemToDelete(null);
                  onDeleteCatalogItem(itemToDelete.id);
                  setCatalogToastMessage(`"${itemToDelete.nome}" excluído da base.`);
                  setTimeout(() => setCatalogToastMessage(null), 3000);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-98 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Sim, Excluir da Base</span>
              </button>

              <button
                type="button"
                onClick={() => setCatalogItemToDelete(null)}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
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
