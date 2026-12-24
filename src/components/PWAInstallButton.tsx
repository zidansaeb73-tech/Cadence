import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={isIOS && !isInstallable ? 'Add Cadence to iPhone Home Screen' : 'Install Cadence app'}
        title={isIOS && !isInstallable ? 'Add to Home Screen' : 'Install app'}
        data-testid="pwa-install-btn"
        className="h-10 w-10 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#D4D4D8] hover:text-[#18181B] dark:hover:text-white hover:bg-[#F7F7F6] dark:hover:bg-[#1E222D] transition-all duration-150 active:scale-95 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3F5E78]"
      >
        <Download className="w-4 h-4" />
      </button>

      {showIOSGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add Cadence to iPhone Home Screen"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
            className="cadence-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#18181B]/45 dark:bg-black/65 backdrop-blur-[1.5px]"
          >
            <div className="cadence-sheet-in sm:cadence-modal-in w-full sm:max-w-sm bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-0">
              <div className="sm:hidden w-9 h-1 bg-[#D4D4D8] dark:bg-[#32394A] rounded-full mx-auto mt-2.5" />
              <div className="px-5 pt-4 pb-3 border-b border-[#F0F0EE] dark:border-[#20242F] flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                  Add to Home Screen
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-3.5 text-[14px] text-[#3F3F46] dark:text-[#D4D4D8]">
                <div className="flex items-start gap-3">
                  <span className="h-8 w-8 rounded-lg bg-[#F4F4F3] dark:bg-[#1B1F2A] inline-flex items-center justify-center text-[#3F5E78] dark:text-[#8FB4D4] shrink-0">
                    <Share className="w-4 h-4" />
                  </span>
                  <p className="pt-1 leading-snug">
                    Tap the <strong className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">Share</strong> button in Safari&apos;s toolbar.
                  </p>
                </div>

                <div className="flex items-start gap-3">
                  <span className="h-8 w-8 rounded-lg bg-[#F4F4F3] dark:bg-[#1B1F2A] inline-flex items-center justify-center text-[#3F5E78] dark:text-[#8FB4D4] shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </span>
                  <p className="pt-1 leading-snug">
                    Scroll down and tap <strong className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">Add to Home Screen</strong>, then <strong className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">Add</strong>.
                  </p>
                </div>
              </div>

              <div className="px-5 pt-1 pb-2 sm:pb-4">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full h-11 sm:h-9 rounded-lg bg-[#18181B] dark:bg-[#3F5E78] text-white text-sm font-medium hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
