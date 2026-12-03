import React, { useEffect } from 'react';
import { NavLink, useNavigate, Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { useAuth } from '../../context/AuthContext';
import { CountUp } from './ReactBitsPrimitives';
import {
  LayoutDashboard, BookOpen, Compass, Trophy, BarChart3, Settings,
  LogOut, Video, Users, UserCheck, X, BrainCircuit, Gamepad2
} from 'lucide-react';

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen = false, onCloseMobile }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const role = user?.role || 'student';

  const studentLinks = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/personalization-hub', label: 'Personalization Hub', icon: BrainCircuit },
    { to: '/live', label: 'Online Classes', icon: Video },
    { to: '/explore', label: 'Explore Courses', icon: Compass },
    { to: '/library', label: 'Digital Library', icon: BookOpen },
    { to: '/play-zone', label: 'Play Zone', icon: Gamepad2 },
    { to: '/leaderboard', label: 'Leaderboard & XP', icon: Trophy },
    { to: '/analytics', label: 'Cognitive Reports', icon: BarChart3 },
    { to: '/profile', label: 'Student Profile', icon: Settings },
  ];

  const teacherLinks = [
    { to: '/dashboard', label: 'Teacher Portal', icon: LayoutDashboard },
    { to: '/live', label: 'Online Classes', icon: Video },
    { to: '/explore', label: 'Course Catalog', icon: Compass },
    { to: '/analytics', label: 'Affective Heatmaps', icon: BarChart3 },
    { to: '/profile', label: 'Profile Settings', icon: Settings }
  ];

  const adminLinks = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/admin/users', label: 'User Management', icon: Users },
    { to: '/admin/teachers', label: 'Teacher Management', icon: UserCheck },
    { to: '/admin/students', label: 'Student Management', icon: Compass },
    { to: '/admin/courses', label: 'Course Management', icon: BookOpen },
    { to: '/admin/live-classes', label: 'Live Classes', icon: Video },
    { to: '/admin/system', label: 'System Monitoring', icon: BarChart3 },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: Settings },
    { to: '/admin/settings', label: 'System Settings', icon: Settings },
    { to: '/profile', label: 'My Profile', icon: Settings }
  ];

  const links = role === 'admin' ? adminLinks : role === 'teacher' ? teacherLinks : studentLinks;

  // Close mobile drawer on Escape key press
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  // Lock body scroll on mobile when drawer is active
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  const handleLinkClick = () => {
    if (onCloseMobile) {
      onCloseMobile();
    }
  };

  const handleSignOut = () => {
    if (onCloseMobile) {
      onCloseMobile();
    }
    logout();
    navigate('/login');
  };

  const renderNavContent = (navLayoutId: string) => (
    <>
      <div className="space-y-3">
        <div className="px-3 text-[11px] font-mono font-bold tracking-wider text-[#5C6660] dark:text-[#A39B8E] uppercase">
          Navigation Menu
        </div>
        <nav className="space-y-1.5">
          {links.map((link) => {
            const Icon = link.icon;
            return (
              <NavLink
                key={link.to}
                to={link.to}
                onClick={handleLinkClick}
                className={({ isActive }) =>
                  `relative flex items-center space-x-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors duration-200 ${
                    isActive
                      ? 'text-[#FAF6EE] dark:text-[#E6A65D]'
                      : 'text-[#2D3632]/80 dark:text-[#E5DCCD]/75 hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#1C1F1D] border border-transparent'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId={navLayoutId}
                        aria-hidden="true"
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 380, damping: 30 }
                        }
                        className="absolute inset-0 rounded-xl bg-[#253B35] border border-[#253B35] dark:bg-[#E76F45]/15 dark:border-[#E76F45]/35 shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 w-4 h-4 flex-shrink-0" />
                    <span className="relative z-10 truncate">{link.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Gamification / XP Widget & Action Block */}
      <div className="space-y-3 pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
        {role === 'student' && user && (
          <div className="bg-[#EFE3D0]/75 dark:bg-[#1C1F1D] rounded-2xl p-4 border border-[#D5C5AE]/80 dark:border-[#2C312E] space-y-2.5 shadow-[0_4px_18px_-10px_rgba(37,59,53,0.16)] dark:shadow-sm hover-lift">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#2D3632] dark:text-[#A39B8E]">Learning Streak</span>
              <span className="font-bold text-[#E76F45] dark:text-[#E6A65D] flex items-center space-x-1 font-mono">
                <CountUp to={user.streak_days ?? 0} suffix=" Days" />
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-[#5C6660] dark:text-[#A39B8E] font-mono">
              <span>Total XP</span>
              <span className="text-[#253B35] dark:text-[#E6A65D] font-bold">
                <CountUp to={user.total_xp ?? 0} suffix=" XP" />
              </span>
            </div>
            <div className="w-full bg-[#E2D5C1] dark:bg-[#121413] h-2 rounded-full overflow-hidden p-0.5 border border-[#D5C5AE]/60 dark:border-[#2C312E]">
              <div
                className="bg-gradient-to-r from-[#E76F45] via-[#F0835A] to-[#D9A441] h-full rounded-full shadow-sm shadow-[#E76F45]/30 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((((user.total_xp ?? 0) % 500) / 500) * 100))}%` }}
              ></div>
            </div>
          </div>
        )}

        <button
          onClick={handleSignOut}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E] text-xs font-bold text-[#5C6660] dark:text-[#A39B8E] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:border-rose-200 dark:hover:border-rose-900/40 transition-all flex items-center space-x-2 interactive-btn"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* 1. Desktop & Tablet Static Sidebar */}
      <aside className="hidden md:flex w-64 border-r border-[#E2D5C1] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#121413] flex-col p-4 space-y-6 shadow-sm transition-all duration-200 shrink-0">
        {renderNavContent('sidebar-active-pill-desktop')}
      </aside>

      {/* 2. Mobile Responsive Overlay Drawer (< 768px) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          {/* Backdrop overlay */}
          <div
            className="fixed inset-0 bg-[#121413]/65 backdrop-blur-sm animate-fade-in transition-opacity"
            onClick={onCloseMobile}
            aria-hidden="true"
          />

          {/* Off-canvas Sheet Drawer */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation menu"
            className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-[#FAF6EE] dark:bg-[#121413] border-r border-[#E2D5C1] dark:border-[#2C312E] p-4 flex flex-col justify-between shadow-2xl overflow-y-auto animate-modal-enter font-sans z-50"
          >
            <div className="space-y-4">
              {/* Header with Brand Logo and Close Button */}
              <div className="flex items-center justify-between pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                <Link to="/" onClick={handleLinkClick} className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#E76F45] to-[#D45B32] flex items-center justify-center text-white font-extrabold text-xs shadow-sm shadow-[#E76F45]/25">
                    <BrainCircuit className="w-4 h-4 text-white" />
                  </div>
                  <span className="font-display font-extrabold text-base tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">
                    Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span>
                  </span>
                </Link>

                <button
                  type="button"
                  onClick={onCloseMobile}
                  className="p-1.5 rounded-xl text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors interactive-btn"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Navigation Items */}
              {renderNavContent('sidebar-active-pill-mobile')}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
