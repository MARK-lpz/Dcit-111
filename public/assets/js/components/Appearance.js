// Appearance settings (Settings → Appearance): colour mode, compact view and text size, saved to the account.
import { html } from '../lib/react.js';
import { api } from '../lib/api.js';
import { Ic } from './Icon.js';

export const THEMES = [['system', 'System', 'monitor'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']];

const COLOR = [
  ['system', 'System', 'monitor', 'Follows your device: light by day, dark if the device is in dark mode.'],
  ['light', 'Light mode', 'sun', 'Brighter screens for daytime and well-lit counters.'],
  ['dark', 'Dark mode', 'moon', 'Easy on the eyes in a dim room and at night.'],
];
const DENSITY = [
  ['default', 'Default', 'Roomy rows and cards that are easy to tap.'],
  ['compact', 'Compact', 'Tighter rows and cards, so more fits on the screen.'],
];
const TEXT = [
  ['normal', 'Normal', 'The usual size.', 15],
  ['large', 'Large', 'Everything a step larger.', 18],
  ['xl', 'Extra large', 'Two steps larger, for reading from farther away.', 21],
];

// Small picture of a screen in light or dark colours (the "system" one is half and half).
const Preview = ({ mode }) => html`<span className=${'apv ' + mode} aria-hidden="true">
  <span className="apv-bar"/><span className="apv-line"/><span className="apv-line short"/>
</span>`;

const DensityPreview = ({ compact }) => html`<span className=${'apv dn' + (compact ? ' tight' : '')} aria-hidden="true">
  <span className="apv-bar"/>${[0, 1, 2, 3].slice(0, compact ? 4 : 3).map(i => html`<span key=${i} className="apv-line"/>`)}
</span>`;

// One selectable option card; `pressed` shows the check mark.
const Opt = ({ pressed, onClick, top, title, icon, text }) => html`<button type="button" className="opt" aria-pressed=${pressed} onClick=${onClick}>
  ${pressed && html`<span className="opt-ck"><${Ic} n="check" s=${14}/></span>`}
  ${top}
  <span className="opt-t">${icon && html`<${Ic} n=${icon} s=${16}/>`}${title}</span>
  <span className="opt-d">${text}</span>
</button>`;

export function Appearance({ c }) {
  const me = c.user;
  const now = { theme: me.theme || 'system', density: me.density || 'default', textsize: me.textsize || 'normal' };

  // Applied right away, then saved to the account (so it follows the user to any computer).
  const save = async (k, val) => {
    if (now[k] === val) return;
    const old = me;
    c.setMe({ ...me, [k]: val });
    try {
      c.setMe(await api('PUT', '/auth/profile', { name: me.name, [k]: val }));
      c.say('Appearance saved');
    } catch (e) {
      c.setMe(old);
      c.say(e.message);
    }
  };

  const card = (icon, title, sub, body) => html`<div className="card ap">
    <div className="ap-h"><span className="ap-i"><${Ic} n=${icon}/></span><div><h2>${title}</h2><p className="note">${sub}</p></div></div>
    ${body}
  </div>`;

  return html`<div className="aps">
    ${card('palette', 'Color preference', 'Applied right away and saved to your account, so it follows you to any computer.', html`<div className="opts">
      ${COLOR.map(([k, l, icon, d]) => html`<${Opt} key=${k} pressed=${now.theme === k} onClick=${() => save('theme', k)}
        top=${html`<${Preview} mode=${k}/>`} title=${l} icon=${icon} text=${d}/>`)}
    </div>`)}
    ${card('rows', 'Compact view', 'Spacing for tables, lists and cards. Saved to your account, like the color.', html`<div className="opts">
      ${DENSITY.map(([k, l, d]) => html`<${Opt} key=${k} pressed=${now.density === k} onClick=${() => save('density', k)}
        top=${html`<${DensityPreview} compact=${k === 'compact'}/>`} title=${l} text=${d}/>`)}
    </div>`)}
    ${card('text', 'Text size', 'How large everything is on every page. Saved to your account, like the color.', html`<div className="opts">
      ${TEXT.map(([k, l, d, px]) => html`<${Opt} key=${k} pressed=${now.textsize === k} onClick=${() => save('textsize', k)}
        top=${html`<span className="apv aa" aria-hidden="true" style=${{ fontSize: px }}>Aa</span>`} title=${l} text=${d}/>`)}
    </div>`)}
  </div>`;
}
