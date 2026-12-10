import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Link } from '../lib/router'

/**
 * Catches a render error in the routed page so one bad field (e.g. an API value in an unexpected shape) shows a
 * friendly message instead of blanking the whole app. The header, footer and navigation keep working. Keyed by path
 * in App.tsx, so moving to another page starts fresh.
 */
export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to render', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="alert" role="alert" data-testid="page-error">
        <b>Something went wrong showing this page.</b> The rest of the app still works.
        <div className="row-actions" style={{ marginTop: 10 }}>
          <button className="btn solid" onClick={() => window.location.reload()}>Reload</button>
          <Link to="/indexes" className="btn">Back to indexes</Link>
        </div>
      </div>
    )
  }
}
