import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { Sun, Moon, Laptop } from 'lucide-react';

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { themeMode, setThemeMode } = useTheme();

  return (
    <div 
      role="group" 
      aria-label="Theme selection" 
      className={`inline-flex items-center p-0.5 sm:p-1 rounded-xl bg-[#EFE3D0] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setThemeMode('light')}
        title="Light theme"
        aria-label="Switch to light theme"
        className={`p-1 sm:p-1.5 rounded-lg transition-all ${
          themeMode === 'light'
            ? 'bg-[#FAF6EE] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] shadow-sm'
            : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#FAF6EE]'
        }`}
      >
        <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => setThemeMode('dark')}
        title="Dark theme"
        aria-label="Switch to dark theme"
        className={`p-1 sm:p-1.5 rounded-lg transition-all ${
          themeMode === 'dark'
            ? 'bg-[#FAF6EE] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] shadow-sm'
            : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#FAF6EE]'
        }`}
      >
        <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => setThemeMode('system')}
        title="System theme"
        aria-label="Switch to system theme"
        className={`p-1 sm:p-1.5 rounded-lg transition-all ${
          themeMode === 'system'
            ? 'bg-[#FAF6EE] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] shadow-sm'
            : 'text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#FAF6EE]'
        }`}
      >
        <Laptop className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
      </button>
    </div>
  );
};
