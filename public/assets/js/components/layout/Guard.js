// Error boundary around each staff page.
import { html } from '../../lib/react.js';

// Keeps one broken page from blanking the whole app.
export class Guard extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { console.error(err); }
  render() {
    if (!this.state.err) return this.props.children;
    return html`<main className="page"><div className="card">
      <h2>This page could not be shown</h2>
      <p className="note">${String(this.state.err.message || this.state.err)}</p>
      <button className="btn sm" onClick=${() => this.setState({ err: null })}>Try again</button>
    </div></main>`;
  }
}
