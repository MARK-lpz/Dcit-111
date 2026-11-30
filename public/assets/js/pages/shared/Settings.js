// Settings (opened from the ⋮ menu): Appearance for everyone; Backup and Hotel for the admin.
import { html, useState } from '../../lib/react.js';
import { Ic, Page, Appearance } from '../../components/index.js';
import Backup from '../admin/Backup.js';
import HotelSettings from '../admin/HotelSettings.js';
import Showcase from '../admin/Showcase.js';

const TABS = {
  appearance: ['Appearance', 'palette', 'How the system looks for you: colors, spacing and text size.'],
  backup: ['Backup & Restore', 'db', 'Keep a copy of the hotel data as a file, or bring one back · your password is asked every time.'],
  showcase: ['Home page', 'monitor', 'The guest home page: the slideshow at the top (your photos and room photos) and the About us section.'],
  hotel: ['Hotel', 'set', 'Hotel profile used on every screen, receipt and the guest page · employees are notified when it changes.'],
};

export default function Settings(c) {
  const adm = c.role === 'admin';
  const tabs = adm ? ['appearance', 'backup', 'showcase', 'hotel'] : ['appearance'];
  const [tab, setTab] = useState('appearance');
  const t = tabs.includes(tab) ? tab : 'appearance';

  return html`<${Page} title="Settings" sub=${TABS[t][2]}>
    ${tabs.length > 1 && html`<div className="tabs" role="group" aria-label="Settings sections">
      ${tabs.map(k => html`<button key=${k} type="button" aria-pressed=${t === k} onClick=${() => setTab(k)}>
        <span className="row" style=${{ gap: 6 }}><${Ic} n=${TABS[k][1]} s=${16}/>${TABS[k][0]}</span>
      </button>`)}
    </div>`}
    ${t === 'appearance' && html`<${Appearance} c=${c}/>`}
    ${t === 'backup' && html`<${Backup} ...${c}/>`}
    ${t === 'showcase' && html`<${Showcase} ...${c}/>`}
    ${t === 'hotel' && html`<${HotelSettings} ...${c}/>`}
  <//>`;
}
