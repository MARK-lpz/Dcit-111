// Profile (both roles, from the ⋮ menu): full-width header with the picture, then personal details and account security. Appearance is under Settings.
import { html, useRef } from '../../lib/react.js';
import { Ic, Page, Btn, Avatar, useModal } from '../../components/index.js';
import { cap, pwOk, parseT } from '../../lib/format.js';
import { api } from '../../lib/api.js';

// Shrinks a chosen photo to a 192×192 square JPEG (a few KB) so it can be saved with the account.
// The file is read as a data: URL because the page's security policy allows data: images but not blob: ones.
const toAvatar = file => new Promise((ok, no) => {
  const bad = () => no(new Error('That file is not a picture'));
  const rd = new FileReader();
  rd.onerror = bad;
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const n = 192, side = Math.min(img.width, img.height);
      const cv = document.createElement('canvas');
      cv.width = cv.height = n;
      cv.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
      ok(cv.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = bad;
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
});

// "March 2026" from the account's creation time.
const since = t => {
  const d = t && parseT(t);
  return d && !isNaN(d) ? d.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) : '–';
};

// One "label · value · button" row of a details card.
const Row = ({ l, v, children }) => html`<div className="kv"><span className="kv-l">${l}</span><span className="kv-v">${v}</span>
  <span className="kv-a">${children}</span></div>`;

const Head = ({ icon, title, sub, children }) => html`<div className="pc-h">
  <span className="ap-i"><${Ic} n=${icon}/></span>
  <div><h2>${title}</h2><p className="note">${sub}</p></div>
  <div className="pc-a">${children}</div>
</div>`;

export default function Account(c) {
  const me = c.user;
  const adm = me.role === 'admin';
  const [sm, node] = useModal();
  const file = useRef(null);

  const saveProfile = async body => {
    try {
      c.setMe(await api('PUT', '/auth/profile', { name: me.name, ...body }));
      return true;
    } catch (x) {
      c.say(x.message);
      return false;
    }
  };

  const pickPicture = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      if (await saveProfile({ avatar: await toAvatar(f) })) c.say('Picture updated');
    } catch (x) {
      c.say(x.message);
    }
  };

  const removePicture = async () => { if (await saveProfile({ avatar: '' })) c.say('Picture removed'); };

  const editDetails = () => sm({
    title: 'Edit personal details',
    note: adm ? 'Sign-in emails are changed in User Management.' : 'Ask the administrator to change your sign-in email.',
    fields: [
      { k: 'name', l: 'Full name', auto: 'name' },
      { k: 'phone', l: 'Mobile no.', t: 'tel', opt: 1, auto: 'tel', ph: '+63 9xx xxx xxxx' },
    ],
    init: { name: me.name || '', phone: me.phone || '' },
    onSave: async v => {
      if (await saveProfile({ name: String(v.name || '').trim(), phone: String(v.phone || '').trim() })) {
        sm(null);
        c.say('Personal details saved');
      }
    },
  });

  const changePassword = () => sm({
    title: 'Change password',
    fields: [
      { k: 'cur', l: 'Current password', t: 'password', auto: 'current-password' },
      { k: 'pw', l: 'New password', t: 'password', auto: 'new-password', help: 'At least 8 characters with a letter and a number.' },
      { k: 'pw2', l: 'Confirm new password', t: 'password', auto: 'new-password' },
    ],
    init: { cur: '', pw: '', pw2: '' },
    cta: 'Update password',
    onSave: async v => {
      if (v.pw !== v.pw2) return c.say('New passwords do not match');
      if (!pwOk(v.pw || '')) return c.say('New password needs 8+ characters with a letter and a number');
      try {
        await api('POST', '/auth/password', { current: v.cur, password: v.pw });
        sm(null);
        c.say('Password changed');
      } catch (x) {
        c.say(x.message);
      }
    },
  });

  return html`<${Page} title="Profile">
    <div className="card prof-h">
      <div className="prof-ban"/>
      <div className="prof-row">
        <div className="prof-av">
          <${Avatar} user=${me} className="avx"/>
          <button type="button" className="prof-cam" aria-label=${me.avatar ? 'Change picture' : 'Add a picture'}
            title=${me.avatar ? 'Change picture' : 'Add a picture'} onClick=${() => file.current && file.current.click()}>
            <${Ic} n="camera" s=${16}/>
          </button>
          <input ref=${file} type="file" accept="image/jpeg,image/png,image/webp" className="sr" tabIndex="-1" onChange=${pickPicture}/>
        </div>
        <div className="prof-id">
          <div className="prof-nm"><h2 className="prof-name">${me.name}</h2><span className="rbadge"><${Ic} n="shield" s=${14}/>${me.role}</span></div>
          <p className="prof-u">${me.username ? '@' + me.username : ''}${me.avatar
            ? html` · <button type="button" className="lnk" onClick=${removePicture}>Remove picture</button>`
            : html`<span className="prof-hint"> · Add a picture so the team knows it is you.</span>`}</p>
        </div>
        <div className="prof-since"><span>Member since</span><strong>${since(me.created)}</strong></div>
      </div>
    </div>

    <div className="grid two" style=${{ alignItems: 'start' }}>
      <div className="card">
        <${Head} icon="idcard" title="Personal details" sub="Your name and how to reach you.">
          <${Btn} c="ghost" onClick=${editDetails}><${Ic} n="pen" s=${15}/> Edit<//>
        <//>
        <${Row} l="Full name" v=${me.name}/>
        <${Row} l="Mobile no." v=${me.phone || html`<span className="kv-none">Not set</span>`}/>
        <${Row} l="Email" v=${me.email}/>
      </div>

      <div className="card">
        <${Head} icon="shield" title="Account & security" sub="Only you know your password."/>
        <${Row} l="Username" v=${me.username || '–'}>
          ${adm && html`<${Btn} c="ghost" onClick=${() => c.go('users')}><${Ic} n="users" s=${15}/> Open Accounts<//>`}
        <//>
        <${Row} l="Role" v=${cap(me.role)}/>
        <${Row} l="Password" v=${html`<span className="kv-pw" aria-label="hidden">••••••••</span>`}>
          <${Btn} c="ghost" onClick=${changePassword}><${Ic} n="key" s=${15}/> Change password<//>
        <//>
      </div>
    </div>
    ${node}
  <//>`;
}
