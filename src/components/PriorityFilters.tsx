import React, { useState, useRef, useEffect } from 'react';
import { Search, ScanBarcode, CheckSquare, Square, MinusSquare, Check, ChevronDown, Users, X, Layers, Lock } from 'lucide-react';
import { Priority, UserProfile, PurchaseList, SublistRecord } from '../types';
import { getUserColorHex } from '../utils';
import { getDaysRemaining } from '../services/sublistsService';
import { ListSelector } from './ListSelector';

interface PriorityFiltersProps {
  lists?: PurchaseList[];
  activeListId?: string;
  principalListId?: string;
  onSelectList?: (id: string) => void;
  onSetPrincipalList?: (id: string) => void;
  onManageLists?: () => void;
  onOpenSublists?: () => void;
  sublistsCount?: number;
  sublists?: SublistRecord[];
  activeSublistId?: string | null;
  onSelectSublist?: (sublistId: string | null) => void;
  searchTerm: string;
  onSearchChange: (val: string) => void;
  selectedPriority: Priority | 'total';
  onSelectPriority: (p: Priority | 'total') => void;
  priorityCounts: {
    total: number;
    fixo: number;
    novo: number;
    cotacao: number;
    urgente: number;
  };
  users: UserProfile[];
  selectedUserId: string | 'todos';
  onSelectUser: (id: string | 'todos') => void;
  currentUserId: string;
  onScanBarcode?: () => void;
  selectAllActive: boolean;
  visibleSelectedCount?: number;
  visibleCount?: number;
  onToggleSelectAll: () => void;
}

export const PriorityFilters: React.FC<PriorityFiltersProps> = ({
  lists,
  activeListId,
  principalListId,
  onSelectList,
  onSetPrincipalList,
  onManageLists,
  onOpenSublists,
  sublistsCount = 0,
  sublists = [],
  activeSublistId = null,
  onSelectSublist,
  searchTerm,
  onSearchChange,
  selectedPriority,
  onSelectPriority,
  priorityCounts,
  users,
  selectedUserId,
  onSelectUser,
  currentUserId,
  onScanBarcode,
  selectAllActive,
  visibleSelectedCount = 0,
  visibleCount = 0,
  onToggleSelectAll,
}) => {
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isSublistDropdownOpen, setIsSublistDropdownOpen] = useState(false);
  const userDropdownRef = useRef<HTMLDivElement>(null);
  const sublistDropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (userDropdownRef.current && !userDropdownRef.current.contains(event.target as Node)) {
        setIsUserDropdownOpen(false);
      }
      if (sublistDropdownRef.current && !sublistDropdownRef.current.contains(event.target as Node)) {
        setIsSublistDropdownOpen(false);
      }
    };
    if (isUserDropdownOpen || isSublistDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isUserDropdownOpen, isSublistDropdownOpen]);

  const selectedUser = selectedUserId !== 'todos' ? users.find((u) => u.id === selectedUserId) : null;
  const activeSublist = activeSublistId ? sublists.find((s) => s.id === activeSublistId) || null : null;
  const activeListObj = lists?.find((l) => l.id === activeListId);

  return (
    <div className="w-full px-3.5 sm:px-4 py-1.5 space-y-2">
      {/* Row 1: List Selector + Sublistas button */}
      {lists && activeListId && onSelectList && onManageLists && (
        <div className="flex items-center gap-2 w-full min-w-0 relative z-30">
          <ListSelector
            lists={lists}
            activeListId={activeListId}
            principalListId={principalListId}
            onSelectList={onSelectList}
            onSetPrincipalList={onSetPrincipalList}
            onManageLists={onManageLists}
          />
          {(onOpenSublists || onSelectSublist) && (
            <div className="relative shrink-0" ref={sublistDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setIsUserDropdownOpen(false);
                  setIsSublistDropdownOpen((prev) => !prev);
                }}
                className={`h-full min-h-[38px] px-2.5 sm:px-3 rounded-2xl border flex items-center gap-1.5 text-xs font-extrabold shadow-2xs transition-all cursor-pointer active:scale-[0.98] ${
                  activeSublist
                    ? 'bg-blue-100 border-blue-200 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/50 dark:border-blue-700/60 dark:text-blue-200 dark:hover:bg-blue-900/70'
                    : 'border-blue-200 dark:border-blue-800/80 bg-blue-50/90 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-300'
                }`}
                title="Escolher qual sublista exibir na Lista de Compras"
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap truncate max-w-[84px] sm:max-w-[120px]">
                  {activeSublist ? activeSublist.nome : 'Sublistas'}
                </span>
                {!activeSublist && sublistsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black leading-none">
                    {sublistsCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    isSublistDropdownOpen ? 'rotate-180' : ''
                  } text-blue-500 dark:text-blue-300`}
                />
              </button>

              {isSublistDropdownOpen && (
                <div className="absolute right-0 mt-1.5 w-64 sm:w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Exibir na Lista
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 truncate max-w-[120px]">
                      {activeListObj?.fabrica || ''}
                    </span>
                  </div>

                  <div className="p-1 space-y-0.5 max-h-64 overflow-y-auto">
                    {sublists.length === 0 ? (
                      <div className="px-3 py-3 text-center text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        Nenhuma sublista salva ainda.
                      </div>
                    ) : (
                      sublists.map((sub, subIdx) => {
                        const isSelected = activeSublistId === sub.id;
                        const isLatest = subIdx === 0;
                        const daysLeft = getDaysRemaining(sub.expiresAtIso);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              onSelectSublist?.(sub.id);
                              setIsSublistDropdownOpen(false);
                            }}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-200 font-bold'
                                : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : isLatest
                                ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400'
                                : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                            }`}>
                              {isLatest ? (
                                <Layers className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold leading-tight truncate flex items-center gap-1.5">
                                <span className="truncate">{sub.nome}</span>
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight truncate">
                                {sub.itemCount} produto{sub.itemCount === 1 ? '' : 's'} · {daysLeft}d restante{daysLeft === 1 ? '' : 's'}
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

                  {onOpenSublists && (
                    <div className="px-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsSublistDropdownOpen(false);
                          onOpenSublists();
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Gerenciar / Nova sublista</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Priority Badges Row: T(n), C(n), U(n), N(n), F(n) */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 no-scrollbar w-full min-w-0">
        {/* Total (T) */}
        <button
          onClick={() => onSelectPriority('total')}
          className={`flex-1 min-w-[50px] sm:min-w-[56px] py-1.5 px-1 sm:px-2 rounded-full text-xs font-bold transition-all text-center cursor-pointer shadow-2xs border ${
            selectedPriority === 'total'
              ? 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-500 ring-2 ring-slate-300/60 dark:ring-slate-500/40'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
          }`}
        >
          T <span className="font-semibold text-[11px] opacity-90">({priorityCounts.total})</span>
        </button>

        {/* Cotacao (C) */}
        <button
          onClick={() => onSelectPriority('cotacao')}
          className={`flex-1 min-w-[58px] py-1.5 px-2 rounded-full text-xs font-bold transition-all text-center cursor-pointer shadow-2xs border ${
            selectedPriority === 'cotacao'
              ? 'bg-amber-100 text-amber-800 border-amber-300 ring-2 ring-amber-200/80 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700 dark:ring-amber-800/50'
              : 'bg-white text-amber-700 border-slate-200 hover:bg-amber-50/70 dark:bg-slate-900 dark:text-amber-300 dark:border-slate-700 dark:hover:bg-amber-950/40'
          }`}
        >
          C <span className="font-semibold text-[11px] opacity-90">({priorityCounts.cotacao})</span>
        </button>

        {/* Urgente (U) */}
        <button
          onClick={() => onSelectPriority('urgente')}
          className={`flex-1 min-w-[58px] py-1.5 px-2 rounded-full text-xs font-bold transition-all text-center cursor-pointer shadow-2xs border ${
            selectedPriority === 'urgente'
              ? 'bg-rose-100 text-rose-800 border-rose-300 ring-2 ring-rose-200/80 dark:bg-rose-900/50 dark:text-rose-200 dark:border-rose-700 dark:ring-rose-800/50 animate-pulse'
              : 'bg-white text-rose-700 border-slate-200 hover:bg-rose-50/70 dark:bg-slate-900 dark:text-rose-300 dark:border-slate-700 dark:hover:bg-rose-950/40'
          }`}
        >
          U <span className="font-semibold text-[11px] opacity-90">({priorityCounts.urgente})</span>
        </button>

        {/* Novo (N) */}
        <button
          onClick={() => onSelectPriority('novo')}
          className={`flex-1 min-w-[58px] py-1.5 px-2 rounded-full text-xs font-bold transition-all text-center cursor-pointer shadow-2xs border ${
            selectedPriority === 'novo'
              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 ring-2 ring-emerald-200/80 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700 dark:ring-emerald-800/50'
              : 'bg-white text-emerald-700 border-slate-200 hover:bg-emerald-50/70 dark:bg-slate-900 dark:text-emerald-300 dark:border-slate-700 dark:hover:bg-emerald-950/40'
          }`}
        >
          N <span className="font-semibold text-[11px] opacity-90">({priorityCounts.novo})</span>
        </button>

        {/* Fixo (F) */}
        <button
          onClick={() => onSelectPriority('fixo')}
          className={`flex-1 min-w-[58px] py-1.5 px-2 rounded-full text-xs font-bold transition-all text-center cursor-pointer shadow-2xs border ${
            selectedPriority === 'fixo'
              ? 'bg-blue-100 text-blue-800 border-blue-300 ring-2 ring-blue-200/80 dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700 dark:ring-blue-800/50'
              : 'bg-white text-blue-700 border-slate-200 hover:bg-blue-50/70 dark:bg-slate-900 dark:text-blue-300 dark:border-slate-700 dark:hover:bg-blue-950/40'
          }`}
        >
          F <span className="font-semibold text-[11px] opacity-90">({priorityCounts.fixo})</span>
        </button>
      </div>

      {/* Row 2: Select all visible checkbox + User Dropdown + Search Bar */}
      <div className="flex items-center gap-2 w-full min-w-0 relative z-20">
        {(() => {
          const isAllSelected = visibleCount > 0 && visibleSelectedCount === visibleCount;
          const isPartial = visibleSelectedCount > 0 && visibleSelectedCount < visibleCount;
          return (
            <button
              type="button"
              onClick={onToggleSelectAll}
              disabled={visibleCount === 0}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-2xs disabled:opacity-40 ${
                isAllSelected || selectAllActive
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : isPartial
                  ? 'bg-blue-50 border-blue-400 text-blue-600 dark:bg-blue-950/60 dark:border-blue-600 dark:text-blue-400'
                  : 'border-slate-200 bg-white text-slate-500 hover:text-emerald-600 hover:border-emerald-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-emerald-400 dark:hover:border-emerald-700'
              }`}
              title={
                isAllSelected
                  ? 'Desmarcar todos os itens visíveis'
                  : `Selecionar todos os ${visibleCount} itens visíveis`
              }
            >
              {isAllSelected || selectAllActive ? (
                <CheckSquare className="w-4 h-4 text-white" />
              ) : isPartial ? (
                <MinusSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              ) : (
                <Square className="w-4 h-4 text-slate-400 dark:text-slate-500" />
              )}
            </button>
          );
        })()}

        {/* User Dropdown Selector */}
        <div className="relative shrink-0" ref={userDropdownRef}>
          <button
            type="button"
            onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
            className={`h-9 px-2.5 sm:px-3 rounded-xl border flex items-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-2xs select-none ${
              selectedUserId !== 'todos'
                ? 'bg-blue-50 border-blue-300 text-blue-900 hover:bg-blue-100/80 dark:bg-blue-950/60 dark:border-blue-700 dark:text-blue-200 dark:hover:bg-blue-900/60'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700/80 dark:hover:border-slate-600'
            }`}
            title="Filtrar por Usuário (Dropdown)"
          >
            {selectedUser ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  style={{
                    backgroundColor: getUserColorHex(selectedUser.cor),
                    color: '#FFFFFF',
                  }}
                  className="w-5 h-5 rounded-full flex items-center justify-center font-black text-[10px] shrink-0 shadow-2xs"
                >
                  {selectedUser.avatar || selectedUser.nome.charAt(0).toUpperCase()}
                </span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate max-w-[78px] sm:max-w-[140px]">
                  {selectedUser.nome}
                </span>
                <span
                  role="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectUser('todos');
                  }}
                  className="p-0.5 hover:bg-blue-200/80 dark:hover:bg-blue-800/80 rounded-full text-blue-600 dark:text-blue-300 transition-colors ml-0.5"
                  title="Limpar filtro de usuário"
                >
                  <X className="w-3 h-3" />
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  Usuários:
                </span>
              </div>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-200 ${
                isUserDropdownOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
              }`}
            />
          </button>

          {/* Floating Dropdown Menu */}
          {isUserDropdownOpen && (
            <div className="absolute left-0 mt-1.5 w-64 sm:w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Filtrar por Usuário
                </span>
                {selectedUserId !== 'todos' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectUser('todos');
                      setIsUserDropdownOpen(false);
                    }}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                  >
                    Ver Todos
                  </button>
                )}
              </div>

              <div className="p-1 space-y-0.5 max-h-64 overflow-y-auto">
                {/* Opção Todos */}
                <button
                  type="button"
                  onClick={() => {
                    onSelectUser('todos');
                    setIsUserDropdownOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    selectedUserId === 'todos'
                      ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/70 dark:text-blue-200 font-bold'
                      : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300 flex items-center justify-center font-bold text-xs shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold leading-tight">Todos os Usuários</div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">Exibir produtos criados por todos</div>
                  </div>
                  {selectedUserId === 'todos' && (
                    <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  )}
                </button>

                {/* Separador */}
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                {/* Lista de Usuários */}
                {users.map((user) => {
                  const isSelected = selectedUserId === user.id;
                  const isCurrent = user.id === currentUserId;
                  const userColor = getUserColorHex(user.cor);

                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => {
                        onSelectUser(isSelected ? 'todos' : user.id);
                        setIsUserDropdownOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 text-slate-900 dark:bg-blue-950/60 dark:text-slate-100 font-bold'
                          : 'hover:bg-slate-50 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div
                        style={{
                          borderColor: userColor,
                          backgroundColor: `${userColor}15`,
                          color: userColor,
                        }}
                        className="relative w-7 h-7 rounded-full border-2 flex items-center justify-center font-black text-xs shrink-0"
                      >
                        {user.avatar || user.nome.charAt(0).toUpperCase()}
                        {isCurrent && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-900" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold truncate text-slate-800 dark:text-slate-100">
                            {user.nome}
                          </span>
                          {isCurrent && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                              Você
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          {user.cargo || user.role}
                        </div>
                      </div>

                      {isSelected && (
                        <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Search Bar right in front of Usuários */}
        <div className="relative flex-1 min-w-0 flex items-center">
          <div className="absolute left-2.5 text-slate-400 dark:text-slate-500 pointer-events-none">
            <Search className="w-4 h-4" />
          </div>
          <input
            ref={searchInputRef}
            type="text"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Pesquisar..."
            className={`w-full h-9 pl-8 ${
              searchTerm && onScanBarcode
                ? 'pr-16'
                : searchTerm || onScanBarcode
                ? 'pr-9'
                : 'pr-3'
            } bg-slate-100 hover:bg-slate-100/90 focus:bg-white dark:bg-slate-800 dark:hover:bg-slate-800/90 dark:focus:bg-slate-900 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 rounded-xl border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-all outline-hidden font-medium truncate`}
          />
          {(searchTerm || onScanBarcode) && (
            <div className="absolute right-1.5 flex items-center gap-0.5">
              {onScanBarcode && (
                <button
                  type="button"
                  onClick={onScanBarcode}
                  className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 p-1 rounded-md transition-colors cursor-pointer"
                  title="Leitor de Código de Barras / QR"
                >
                  <ScanBarcode className="w-4 h-4" />
                </button>
              )}
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    searchInputRef.current?.focus();
                  }}
                  className="text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-200 dark:hover:bg-slate-700 p-1 rounded-full transition-colors cursor-pointer"
                  title="Limpar pesquisa"
                  aria-label="Limpar pesquisa"
                >
                  <X className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
