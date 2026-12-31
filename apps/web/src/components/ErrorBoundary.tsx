import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { reportCrash } from '../lib/reportCrash';

type Props = {
  children: ReactNode;
  /** The page shown: going to another one clears the error. */
  page?: string;
};

/**
 * Instead of a blank window when a page fails to draw. The one inside `Layout` keeps the sidebar, so the
 * rest of the app still works; the one at the root catches everything else.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    reportCrash(error, info.componentStack);
  }

  override componentDidUpdate(before: Props) {
    if (this.state.failed && before.page !== this.props.page) this.setState({ failed: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-2 bg-background px-6 text-center"
      >
        <h1 className="text-base font-medium">Something went wrong on this page</h1>
        <p className="max-w-80 text-sm text-muted-foreground">
          What you saved is safe. Reload to try again, or go to another page.
        </p>
        <Button className="mt-2" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
}
