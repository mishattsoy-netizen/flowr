'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

interface Props {
  children: ReactNode
  /** Panel name shown in the calm fallback, e.g. "sidebar" / "chat". */
  label?: string
  /** Changing this value clears a caught error automatically (e.g. active page id). */
  resetKey?: string | number | null
  onReset?: () => void
}

interface State {
  error: Error | null
  attempt: number
}

/**
 * Per-panel React error boundary (Slice 5d.5/5d.7).
 * A render crash in one panel shows a small "Reload this panel" card instead of a white window.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[panel:${this.props.label ?? 'flowr'}] render failed:`, error, info.componentStack)
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private reset = () => {
    this.props.onReset?.()
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full min-h-[160px] w-full flex-col items-center justify-center gap-2 bg-[var(--surface-card)] p-6 text-center">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--tone-red-soft)] text-danger">
          <AlertTriangle className="h-4 w-4" strokeWidth={2} />
        </span>
        <p className="text-[14px] font-medium text-[var(--bone-100)]">Something went wrong in this panel</p>
        <p className="max-w-[360px] text-[12.5px] leading-relaxed text-[var(--bone-60)]">
          The rest of Flowr still works. Reload {this.props.label ? `the ${this.props.label}` : 'this panel'} to try again.
        </p>
        <p className="max-w-[360px] truncate text-[11px] text-[var(--bone-35)]" title={this.state.error.message}>
          {this.state.error.message}
        </p>
        <button
          type="button"
          onClick={this.reset}
          className="mt-1 flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bone-10)] px-3 text-[13px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
          Reload this panel
        </button>
      </div>
    )
  }
}
