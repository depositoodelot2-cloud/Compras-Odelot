export type Priority = 'fixo' | 'novo' | 'cotacao' | 'urgente';

export interface UserProfile {
  id: string;
  nome: string;
  cargo: string;
  role: 'admin' | 'comprador' | 'estoquista';
  avatar: string;
  cor: string;
  email: string;
  ativo: boolean;
  username?: string;
  senha?: string;
}

export interface PurchaseList {
  id: string;
  nome: string;
  fabrica: string;
  descricao?: string;
  fornecedoresIds: string[];
  criadoPor: string;
  criadoEm: string;
  ativa: boolean;
  isPrincipal?: boolean;
}

export interface SelectedSupplierAllocation {
  supplierId: string;
  supplierName?: string;
  price?: number;
  quantidadeCompra?: number;
  escolhidoEm?: string;
  escolhidoPor?: {
    id: string;
    nome: string;
  };
}

export interface ProductItem {
  id: string;
  listaId: string;
  nome: string;
  marca: string;
  unidade: string;
  quantidade: number;
  prioridade: Priority;
  criadoPor: {
    id: string;
    nome: string;
    cargo: string;
    avatar: string;
    cor: string;
  };
  criadoEm: string;
  status: 'pendente' | 'comprado';
  observacao?: string;
  codigoBarras?: string;
  fotoUrl?: string;
  fornecedorEscolhidoId?: string;
  fornecedorEscolhidoNome?: string;
  isManualSelection?: boolean;
  manualSelectionTimestamp?: string;
  manualSelectionPrice?: number;
  manualSelectionUser?: {
    id: string;
    nome: string;
  };
  quantidadePedido?: number;
  fornecedoresSelecionados?: SelectedSupplierAllocation[];
}

export interface DisputeManualSelection {
  id: string;
  productId: string;
  listaId: string;
  fornecedorEscolhidoId: string;
  fornecedorEscolhidoNome?: string;
  precoNoMomento?: number;
  fornecedoresSelecionados?: SelectedSupplierAllocation[];
  escolhidoEm: string;
  escolhidoPor: {
    id: string;
    nome: string;
  };
  ativo: boolean;
}

export interface Supplier {
  id: string;
  nome: string;
  email: string;
  telefone: string;
  contatoNome: string;
  listasIds: string[];
  tokenAcesso: string;
  ativo: boolean;
  senha?: string;
}

export interface QuoteItemResponse {
  precoUnitario: number;
  quantidade: number;
  ma: string; // Margem ou Marca/Modelo oferecido
  observacao?: string;
}

export interface SupplierQuote {
  id: string;
  listaId: string;
  fornecedorId: string;
  itens: Record<string, QuoteItemResponse>;
  status: 'pendente' | 'respondido';
  preenchidoPor?: 'fornecedor' | 'empresa';
  prazoEntrega?: string;
  condicoesPagamento?: string;
  frete?: string;
  observacoesGerais?: string;
  atualizadoEm?: string;
}

export interface CatalogProduct {
  id: string;
  nome: string;
  marcaPadrao: string;
  unidadePadrao: string;
  fabricaSugerida: string;
  prioridadePadrao: Priority;
  codigoBarras?: string;
  fotoUrl?: string;
}

export interface SublistRecord {
  id: string;
  parentListId: string;
  parentListNome: string;
  parentListFabrica: string;
  nome: string;
  itemCount: number;
  incluirComprados?: boolean;
  criadoPor: {
    id: string;
    nome: string;
    cargo?: string;
    avatar?: string;
    cor?: string;
  };
  ownerUid?: string;
  criadoEm: string; // ISO string
  expiresAtIso: string; // ISO string (+45 days)
}

export interface SublistItemRecord extends Omit<ProductItem, 'listaId'> {
  sublistId: string;
  parentListId: string;
  originalProductId: string;
  expiresAtIso: string; // ISO string (+45 days)
}
