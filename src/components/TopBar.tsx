import { Moon, Sun } from 'lucide-react';
import type { NavSection } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarUserInfo {
  email?: string | null;
}

interface TopBarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  user: TopBarUserInfo | null;
  needsAuth: boolean;
  isLoggingIn: boolean;
  isDark: boolean;
  onToggleDark: () => void;
  onLogin: () => void;
  onLogout: () => void;
}

export function TopBar({
  activeSection,
  onSelectSection,
  user,
  needsAuth,
  isLoggingIn,
  isDark,
  onToggleDark,
  onLogin,
  onLogout,
}: TopBarProps) {
  const isCanvasActive = activeSection === 'canvas';
  const keepDarkSafeAreaStrip =
    !isDark &&
    typeof window !== 'undefined' &&
    ((window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches) &&
    (window as Window & { __cadenceLaunchStatusBar?: string })
      .__cadenceLaunchStatusBar === 'black-translucent';

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#13161E]/95 backdrop-blur-md border-b border-[#E5E5E3] dark:border-[#232734] pt-[env(safe-area-inset-top)]">
      {keepDarkSafeAreaStrip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-[env(safe-area-inset-top)] bg-[#13161E] z-40"
        />
      )}
      <div className="max-w-[1620px] mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 xl:px-8 h-14 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Cadence Home Button */}
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={() => onSelectSection('overview')}
            aria-label="Cadence home"
            aria-current={activeSection === 'overview' ? 'page' : undefined}
            title={isCanvasActive ? 'Back to Cadence home' : 'Cadence'}
            className="text-[17px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78] rounded"
          >
            Cadence
          </button>
        </div>

        {/* Right: Quiet Canvas link next to Install, Dark Mode + Google Auth */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectSection('canvas')}
            aria-current={isCanvasActive ? 'page' : undefined}
            className={`h-10 sm:h-9 px-3 inline-flex items-center justify-center rounded-lg border text-xs font-medium transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78] ${
              isCanvasActive
                ? 'bg-[#18181B] dark:bg-[#3F5E78] border-[#18181B] dark:border-[#3F5E78] text-white'
                : 'border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-white hover:bg-[#F7F7F6] dark:hover:bg-[#1E222D]'
            }`}
          >
            Canvas
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            className="h-10 w-10 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#D4D4D8] hover:text-[#18181B] dark:hover:text-white hover:bg-[#F7F7F6] dark:hover:bg-[#1E222D] transition-all duration-150 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78]"
          >
            {isDark ? <Sun className="w-4 h-4 cadence-check-pop" /> : <Moon className="w-4 h-4 cadence-check-pop" />}
          </button>

          {!user ? (
            <button
              type="button"
              onClick={onLogin}
              disabled={isLoggingIn}
              className="gsi-material-button"
              aria-label="Sign in with Google"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? (
                    'Signing in...'
                  ) : (
                    <>
                      <span className="hidden sm:inline">Sign in with Google</span>
                      <span className="sm:hidden">Sign in</span>
                    </>
                  )}
                </span>
              </div>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {needsAuth && (
                <button
                  type="button"
                  onClick={onLogin}
                  disabled={isLoggingIn}
                  className="h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] bg-[#F2F6FA] dark:bg-[#19222E] border border-[#D4E0EC] dark:border-[#2C3E52] rounded-lg hover:bg-[#E7EFF7] dark:hover:bg-[#202C3B] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78]"
                  title="Reconnect Google Calendar & Tasks"
                >
                  {isLoggingIn ? (
                    'Connecting...'
                  ) : (
                    <>
                      <span className="hidden sm:inline">Reconnect Calendar</span>
                      <span className="sm:hidden">Sync</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="h-10 sm:h-9 px-3 sm:px-3.5 max-w-[132px] sm:max-w-none truncate text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8] bg-[#F7F7F6] dark:bg-[#1B1F2A] border border-[#E4E4E7] dark:border-[#2A2F3D] rounded-lg hover:bg-[#EFEFED] dark:hover:bg-[#242937] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78]"
                title={`Signed in as ${user.email ?? 'Google Account'}`}
              >
                <span className="hidden sm:inline">Sign out · {user.email?.split('@')[0] ?? 'Google'}</span>
                <span className="sm:hidden">Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
