import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAffective } from '../../context/AffectiveContext';
import { ThemeToggle } from './ThemeToggle';
import { BrainCircuit, ShieldCheck, LogOut, Menu, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { resolveMediaUrl } from '../../utils/media';

interface NavbarProps {
  onToggleMobileMenu?: () => void;
  isMobileMenuOpen?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ onToggleMobileMenu, isMobileMenuOpen }) => {
  const { user, logout } = useAuth();
  const { metrics, isMonitoring } = useAffective();
  const navigate = useNavigate();

  const getStatusBadge = () => {
    switch (metrics.primary_state) {
      case 'CONFUSION': return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30';
      case 'DISTRACTION': return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30';
      case 'BOREDOM': return 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/30';
      case 'HIGH_COGNITIVE_LOAD': return 'bg-[#E76F45]/10 text-[#C6532D] dark:text-[#E6A65D] border-[#E76F45]/30';
      default: return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    }
  };

  return (
    <nav className="h-16 border-b border-[#E2D5C1] dark:border-[#2C312E] bg-[#FAF6EE]/92 dark:bg-[#121413]/92 backdrop-blur-xl px-3 sm:px-6 flex items-center justify-between gap-2 sticky top-0 z-40 font-sans transition-all duration-200 shadow-[0_2px_16px_-6px_rgba(37,59,53,0.1)] dark:shadow-none">
      {/* Brand Logo & Mobile Toggle */}
      <div className="flex items-center space-x-2 sm:space-x-3.5 min-w-0 shrink-0">
        {user && onToggleMobileMenu && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="p-2 -ml-1 rounded-xl text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] md:hidden transition-colors interactive-btn"
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        )}
        <Link to="/" className="flex items-center space-x-2 sm:space-x-3 group hover-lift">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-[#E76F45] to-[#D45B32] flex items-center justify-center text-white font-extrabold text-sm shadow-sm shadow-[#E76F45]/25 transition-transform group-hover:scale-105 shrink-0">
            <BrainCircuit className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
          </div>
          <div>
            <span className="font-display font-extrabold text-base sm:text-lg tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">
              Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span>
            </span>
          </div>
        </Link>
      </div>

      {/* Center Vision Telemetry Instrumentation Indicator */}
      {isMonitoring && (
        <div className="hidden md:flex items-center space-x-3 bg-[#EFE3D0] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] rounded-full px-4 py-1.5 font-mono text-[11px] shadow-sm">
          <div className="flex items-center space-x-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#E76F45] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#E76F45] dark:bg-[#E6A65D]"></span>
            </span>
            <span className="text-[#5C6660] dark:text-[#A39B8E] font-bold tracking-wider">TELEMETRY:</span>
            <span className="text-[#253B35] dark:text-[#E6A65D] font-bold">{metrics.fps} FPS</span>
          </div>
          <div className="h-3 w-[1px] bg-[#D5C5AE] dark:bg-[#2C312E]"></div>
          <div className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold transition-all duration-300 ${getStatusBadge()}`}>
            {metrics.primary_state} ({metrics.attention !== null ? `ATTENTION: ${(metrics.attention * 100).toFixed(0)}%` : 'UNAVAILABLE'})
          </div>
        </div>
      )}

      {/* Right Controls */}
      <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
        <ThemeToggle />

        {user ? (
          <div className="flex items-center space-x-3">
            <Link
              to="/profile"
              className="flex items-center space-x-3 px-2 py-1 rounded-xl hover:bg-[#EFE3D0] dark:hover:bg-[#242825] group cursor-pointer transition-all hover-lift"
              title="View Profile"
            >
              <div className="text-right hidden sm:block">
                <div className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors">
                  {user.full_name}
                </div>
                <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-mono capitalize flex items-center justify-end space-x-1">
                  <ShieldCheck className="w-3 h-3 text-[#253B35] dark:text-[#E6A65D]" />
                  <span>{user.role} Portal</span>
                </div>
              </div>

              {resolveMediaUrl(user.avatar_url) ? (
                <img
                  src={resolveMediaUrl(user.avatar_url)!}
                  alt={user.full_name}
                  className="w-8 h-8 rounded-full object-cover border-2 border-[#D5C5AE] dark:border-[#2C312E] group-hover:border-[#E76F45] transition-all shadow-sm"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#253B35] to-[#E76F45] text-[#FAF6EE] font-mono font-bold flex items-center justify-center text-xs group-hover:shadow-md group-hover:shadow-[#E76F45]/25 transition-all">
                  {user.full_name.charAt(0)}
                </div>
              )}
            </Link>

            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="p-2 rounded-xl text-[#5C6660] dark:text-[#A39B8E] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors interactive-btn"
              title="Sign Out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="flex items-center space-x-2">
            <Link
              to="/login"
              className="text-xs font-mono font-bold text-[#2D3632] dark:text-[#E5DCCD] hover:text-[#E76F45] dark:hover:text-[#F4EBDD] px-3.5 py-2 rounded-xl hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-all interactive-btn"
            >
              SIGN IN
            </Link>
            <Link
              to="/register"
              className="text-xs font-mono font-bold text-[#FAF6EE] bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] dark:text-[#121413] px-4 py-2 rounded-xl transition-all shadow-sm shadow-[#253B35]/20 interactive-btn hover-lift"
            >
              GET STARTED
            </Link>
          </div>
        )}
      </div>
    </nav>
  );
};
