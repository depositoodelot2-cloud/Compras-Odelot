import React from 'react';
import { ShoppingBag, CircleDollarSign, Package, BarChart3 } from 'lucide-react';

export type AppTab = 'lista' | 'cotacoes' | 'catalogo' | 'dashboard';

interface BottomNavProps {
  currentTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  quotesBadgeCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onSelectTab,
}) => {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800 shadow-lg">
      <div className="w-full max-w-xl mx-auto flex items-center justify-around h-16 px-1.5 sm:px-6">
        {/* Tab 1: LISTA */}
        <button
          type="button"
          onClick={() => onSelectTab('lista')}
          className={`flex-1 flex flex-col items-center justify-center py-1 transition-all cursor-pointer whitespace-nowrap shrink-0 min-w-0 ${
            currentTab === 'lista'
              ? 'text-blue-600 dark:text-blue-400 font-extrabold'
              : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 font-bold'
          }`}
        >
          <div className="relative">
            <ShoppingBag className="w-5 h-5 mb-0.5" />
          </div>
          <span className="text-[10.5px] sm:text-[11px] tracking-wide uppercase">Lista</span>
          {currentTab === 'lista' && (
            <span className="w-8 h-1 rounded-full bg-blue-600 dark:bg-blue-400 mt-0.5" />
          )}
        </button>

        {/* Tab 2: COTAÇÕES */}
        <button
          type="button"
          onClick={() => onSelectTab('cotacoes')}
          className={`flex-1 flex flex-col items-center justify-center py-1 transition-all cursor-pointer whitespace-nowrap shrink-0 min-w-0 ${
            currentTab === 'cotacoes'
              ? 'text-blue-600 dark:text-blue-400 font-extrabold'
              : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 font-bold'
          }`}
        >
          <div className="relative">
            <CircleDollarSign className="w-5 h-5 mb-0.5" />
          </div>
          <span className="text-[10.5px] sm:text-[11px] tracking-wide uppercase">Cotações</span>
          {currentTab === 'cotacoes' && (
            <span className="w-10 h-1 rounded-full bg-blue-600 dark:bg-blue-400 mt-0.5" />
          )}
        </button>

        {/* Tab 3: CATÁLOGO */}
        <button
          type="button"
          onClick={() => onSelectTab('catalogo')}
          className={`flex-1 flex flex-col items-center justify-center py-1 transition-all cursor-pointer whitespace-nowrap shrink-0 min-w-0 ${
            currentTab === 'catalogo'
              ? 'text-blue-600 dark:text-blue-400 font-extrabold'
              : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 font-bold'
          }`}
        >
          <div className="relative">
            <Package className="w-5 h-5 mb-0.5" />
          </div>
          <span className="text-[10.5px] sm:text-[11px] tracking-wide uppercase">Produtos</span>
          {currentTab === 'catalogo' && (
            <span className="w-10 h-1 rounded-full bg-blue-600 dark:bg-blue-400 mt-0.5" />
          )}
        </button>

        {/* Tab 4: DASHBOARD */}
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className={`flex-1 flex flex-col items-center justify-center py-1 transition-all cursor-pointer whitespace-nowrap shrink-0 min-w-0 ${
            currentTab === 'dashboard'
              ? 'text-blue-600 dark:text-blue-400 font-extrabold'
              : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 font-bold'
          }`}
        >
          <div className="relative">
            <BarChart3 className="w-5 h-5 mb-0.5" />
          </div>
          <span className="text-[10.5px] sm:text-[11px] tracking-wide uppercase">Dashboard</span>
          {currentTab === 'dashboard' && (
            <span className="w-10 h-1 rounded-full bg-blue-600 dark:bg-blue-400 mt-0.5" />
          )}
        </button>
      </div>
    </nav>
  );
};
