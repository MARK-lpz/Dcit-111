// Logo screen shown when the page is reloaded while still signed in (like the Facebook and Instagram apps),
// also when the sidebar logo is clicked. The letters of TULUYAN INN rise one after another while a thin line
// underneath fills as the data loads; when the data is in, the line completes and the screen fades out.
import { html } from '../../lib/react.js';

const NAME = 'TULUYAN INN';

export function Splash({ leaving = false }) {
  return html`<div className=${'splash' + (leaving ? ' is-leaving' : '')} role="status" aria-label="Loading Tuluyan Inn">
    <div className="sp-in">
      <div className="sp-name" aria-hidden="true">
        ${[...NAME].map((ch, i) => html`<span key=${i} className=${i > 7 ? 'p' : undefined} style=${{ animationDelay: i * 45 + 'ms' }}>${ch === ' ' ? ' ' : ch}</span>`)}
      </div>
      <div className="sp-bar" aria-hidden="true"><i></i></div>
      <span className="sp-sub">HOSTEL MANAGEMENT SYSTEM</span>
    </div>
  </div>`;
}
