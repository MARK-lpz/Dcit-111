// Settings → Backup tab (admin only): Backup & Restore — download, restore or reset the data.
import { html, useState, useRef } from '../../lib/react.js';
import { Ic, Btn, useModal } from '../../components/index.js';
import { today, fmtDT } from '../../lib/format.js';
import { downloadJSON } from '../../lib/files.js';
import { act, api } from '../../lib/api.js';

const PW = { k: 'password', l: 'Your admin password', t: 'password', auto: 'current-password' };
const NAMES = {
  rooms: 'Rooms', tenants: 'Tenants', allocs: 'Stays', bills: 'Bills', maint: 'Maintenance',
  ann: 'Announcements', res: 'Reservations', inq: 'Inquiries', creq: 'Charge requests',
};

export default function Backup(c) {
  const [sm, node] = useModal();
  const [file, setFile] = useState(null); // {name, data}
  const input = useRef(null);

  const download = () => sm({
    title: 'Download backup',
    note: 'Enter your password to export all hotel data (accounts are not included).',
    fields: [PW],
    cta: 'Download',
    onSave: async v => {
      try {
        const data = await api('POST', '/backup', { password: v.password });
        downloadJSON('tuluyan-backup-' + today() + '.json', data);
        sm(null);
        c.say('Backup downloaded');
        c.refresh();
      } catch (e) {
        c.say(e.message);
      }
    },
  });

  const pickFile = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return c.say('That file is too large to be a backup');
    const r = new FileReader();
    r.onload = () => {
      let data;
      try { data = JSON.parse(r.result); } catch { return c.say('That file is not a valid backup (not JSON)'); }
      if (!data || typeof data !== 'object' || !data.collections || typeof data.collections !== 'object') {
        return c.say('That file is not a Tuluyan Inn backup');
      }
      setFile({ name: f.name, data });
    };
    r.onerror = () => c.say('Could not read that file');
    r.readAsText(f);
  };

  const restore = () => sm({
    title: 'Replace all current data?',
    note: 'Every room, tenant, stay, bill, request and announcement is replaced with the contents of ' + file.name +
      '. User accounts are kept. Employees are notified. This cannot be undone, so download a backup first if unsure.',
    fields: [PW],
    cta: 'Replace data',
    danger: true,
    onSave: async v => {
      if (await act(c, 'POST', '/restore', { password: v.password, backup: file.data }, 'Backup restored')) {
        sm(null);
        setFile(null);
      }
    },
  });

  const reset = () => sm({
    title: 'Reset to demo data?',
    note: 'All current hotel data is replaced with the demo rooms, tenants and stays. Employees are notified.',
    fields: [PW],
    cta: 'Reset data',
    danger: true,
    onSave: async v => { if (await act(c, 'POST', '/reset', { password: v.password }, 'Demo data restored')) sm(null); },
  });

  const counts = file && Object.entries(file.data.collections)
    .filter(([k, v]) => NAMES[k] && Array.isArray(v))
    .map(([k, v]) => NAMES[k] + ': ' + v.length);

  return html`<div>
    <div className="grid two" style=${{ alignItems: 'start' }}>
      <div className="card">
        <h2>Download a backup</h2>
        <p className="note">Saves rooms, tenants, stays, bills, maintenance, announcements, reservations, inquiries and settings
          as <span className="mono">tuluyan-backup-${today()}.json</span>. Accounts and passwords are not included.</p>
        <${Btn} onClick=${download}><${Ic} n="download" s=${16}/> Download backup<//>
      </div>

      <div className="card">
        <h2>Restore from a file</h2>
        <p className="note">Choose a backup file you downloaded before. You can check what is in it before anything is replaced.</p>
        <input ref=${input} type="file" accept=".json,application/json" className="sr" id="bk-file" onChange=${pickFile}/>
        <${Btn} c="ghost" onClick=${() => input.current && input.current.click()}><${Ic} n="upload" s=${16}/> Choose backup file<//>
        ${file && html`<div className="filebox">
          <strong>${file.name}</strong>
          <span className="hint">${file.data.created ? 'Created ' + fmtDT(file.data.created) : 'Older backup (no date)'}
            ${file.data.version ? ' · version ' + file.data.version : ''}</span>
          <span className="hint">${counts.join(' · ') || 'No data found in this file'}</span>
          <div className="row" style=${{ marginTop: 8 }}>
            <${Btn} c="red" onClick=${restore}>Restore this backup<//>
            <${Btn} c="ghost" onClick=${() => setFile(null)}>Cancel<//>
          </div>
        </div>`}
      </div>
    </div>

    <div className="card">
      <h2>Reset demo data</h2>
      <p className="note">For practice and presentations: replaces everything with fresh sample data.</p>
      <${Btn} c="ghost" onClick=${reset}>Reset to demo data<//>
    </div>
    ${node}
  </div>`;
}
