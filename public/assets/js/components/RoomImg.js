// Room illustration (SVG) with one of four colour gradients.
import { html } from '../lib/react.js';

export const GR = [['#93c5fd', '#1d4ed8'], ['#a7f3d0', '#047857'], ['#fde68a', '#b45309'], ['#fbcfe8', '#9d174d']];
export const RoomImg = ({ i = 0, priv }) => {
  const [a, b] = GR[i % 4];
  return html`<svg viewBox="0 0 320 170" width="100%" role="img" aria-label="Room illustration" style=${{ display: 'block' }}>
    <defs><linearGradient id=${'g' + i} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor=${a}/><stop offset="1" stopColor=${b}/></linearGradient></defs>
    <rect width="320" height="170" fill=${'url(#g' + i + ')'}/>
    <rect y="128" width="320" height="42" fill="rgba(0,0,0,.18)"/>
    ${(priv ? [100] : [30, 120, 210]).map(x => html`<g key=${x}>
      <rect x=${x} y="80" width="86" height="48" rx="6" fill="#fff" opacity=".92"/>
      <rect x=${x + 6} y="70" width="28" height="16" rx="6" fill="#fff"/>
      <rect x=${x} y="112" width="86" height="22" rx="4" fill="#fff" opacity=".6"/>
    </g>`)}
  </svg>`;
};
