// Figure card (Stat) and horizontal percentage bars (Bars).
import { html } from '../lib/react.js';

export const Stat = ({ l, v, children }) => html`<div className="card stat" style=${{ marginBottom: 0 }}>
  <div className="l">${l}</div><div className="v mono">${v}</div>${children}
</div>`;

// items: [{l: label, p: percent, t: text}]
export const Bars = ({ items }) => items.map(i => html`<div className="hb" key=${i.l}>
  <span>${i.l}</span>
  <div className="bar" style=${{ margin: 0 }}><i style=${{ width: Math.max(0, Math.min(100, i.p || 0)) + '%' }}/></div>
  <b className="mono">${i.t}</b>
</div>`);
