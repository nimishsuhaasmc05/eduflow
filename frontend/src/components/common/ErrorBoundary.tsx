import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('EduFlow ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  handleGoDashboard = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.assign('/dashboard');
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen bg-[#F4EBDD] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] flex items-center justify-center p-6 font-sans"
        >
          <div className="w-full max-w-lg rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-8 shadow-xl space-y-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#E76F45]/15 dark:bg-[#E6A65D]/15 border border-[#E76F45]/30 dark:border-[#E6A65D]/30 text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#E76F45] dark:text-[#E6A65D]">
                Application Recovery
              </p>
              <h1 className="text-xl font-display font-extrabold tracking-tight">
                Something went wrong
              </h1>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                EduFlow encountered an unexpected interface error. Your learning progress and session remain safe.
              </p>
              {this.state.errorMessage && (
                <p className="mt-2 px-3 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] font-mono text-[11px] text-[#2D3632] dark:text-[#E5DCCD] break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] text-xs font-bold inline-flex items-center space-x-2 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Page</span>
              </button>
              <button
                type="button"
                onClick={this.handleGoDashboard}
                className="px-4 py-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#EFE3D0]/70 dark:bg-[#181B19] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-bold inline-flex items-center space-x-2 transition-colors"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Return to Dashboard</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
