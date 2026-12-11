import React from 'react';
import { Settings, LogOut, Sun, Moon } from 'lucide-react';
import { UserProfile } from '../types';

interface HeaderProps {
  currentUser: UserProfile;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenAdmin: () => void;
  onSwitchUser: () => void;
  onOpenClearCache?: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  theme,
  onToggleTheme,
  onOpenAdmin,
  onSwitchUser,
}) => {
  const isDark = theme === 'dark';

  return (
    <header className="w-full px-3.5 sm:px-4 pt-4 sm:pt-5 pb-2 sm:pb-3">
      <div className="flex items-center justify-between gap-2 w-full">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight truncate">
            Lista de Compras
          </h1>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block shrink-0" />
            <span className="text-[10.5px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              {currentUser.nome} ({currentUser.cargo})
            </span>
          </div>
        </div>

        {/* Action icons */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-amber-400 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shadow-2xs cursor-pointer"
            title={isDark ? 'Mudar para Tema Claro' : 'Mudar para Tema Escuro'}
            aria-label={isDark ? 'Mudar para Tema Claro' : 'Mudar para Tema Escuro'}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenAdmin}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shadow-2xs cursor-pointer"
            title="Configurações e Parâmetros"
            aria-label="Configurações e Parâmetros"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onSwitchUser}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 flex items-center justify-center hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors shadow-2xs cursor-pointer"
            title="Trocar Usuário ou Sair"
            aria-label="Trocar Usuário ou Sair"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
