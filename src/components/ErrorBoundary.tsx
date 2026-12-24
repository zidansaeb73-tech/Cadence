import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while syncing your data.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) {
        message = parsed.error.includes('Quota exceeded')
          ? 'Daily cloud sync quota reached. Quota resets at midnight Pacific.'
          : 'Unable to sync with the cloud right now. Please refresh and try again.';
      }
    } catch {
      if (error.message.includes('Quota exceeded')) {
        message = 'Daily cloud sync quota reached. Quota resets at midnight Pacific.';
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#F7F7F6] dark:bg-[#0C0E13] px-4">
          <div className="max-w-sm w-full bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl p-6 text-center space-y-3">
            <h1 className="text-base font-semibold text-[#18181B] dark:text-[#F4F4F5]">
              Cadence couldn&apos;t finish loading
            </h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-lg bg-[#18181B] dark:bg-[#3F5E78] text-white text-xs font-medium cursor-pointer"
            >
              Reload Cadence
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
