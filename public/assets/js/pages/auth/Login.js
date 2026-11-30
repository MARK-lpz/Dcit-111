// Staff sign-in screen (admin and employee) and the "Forgot Password?" request to the administrator.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { api } from '../../lib/api.js';

const FEATURES = [
  ['key', 'Allocation, check-in and check-out'],
  ['card', 'Billing, payments and reports'],
  ['bell', 'Live notices between admin and front desk'],
];

// Uppercase label above an input with a leading icon; `end` is an optional button inside the right edge.
function Field({ id, label, icon, end, children }) {
  return html`<div className="af">
    <label className="af-l" htmlFor=${id}>${label}</label>
    <div className=${'af-in' + (end ? ' has-end' : '')}>
      <span className="af-ic"><${Ic} n=${icon}/></span>
      ${children}
      ${end}
    </div>
  </div>`;
}

// Staff sign-in. Guests never sign in: they use the separate guest site.
// mode: 'in' (sign-in form), 'forgot' (ask the admin for a reset) or 'sent' (request sent).
export default function Login({ onLogin, note }) {
  const [mode, setMode] = useState('in');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState('');
  const [pw, setPw] = useState('');
  const [who, setWho] = useState('');
  const [show, setShow] = useState(false);
  const [hotel, setHotel] = useState('Tuluyan Inn');
  const userRef = useRef(null);
  const whoRef = useRef(null);
  const sentRef = useRef(null);
  const mounted = useRef(false);

  useEffect(() => {
    api('GET', '/public').then(p => p.settings && p.settings.name && setHotel(p.settings.name)).catch(() => {});
  }, []);

  // Move focus into the panel that just opened (not on first load, so phones do not pop the keyboard).
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    const el = { in: userRef, forgot: whoRef, sent: sentRef }[mode].current;
    if (el) el.focus();
  }, [mode]);

  const signIn = async e => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      // `login` is a username or an email; the server works out which.
      onLogin(await api('POST', '/auth/login', { login: login.trim(), password: pw }));
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };

  const openForgot = () => {
    setErr('');
    setWho(login.trim());
    setMode('forgot');
  };
  const back = () => {
    setErr('');
    setMode('in');
  };

  // The server answers the same whether or not the account exists, so this never reveals usernames.
  const send = async e => {
    e.preventDefault();
    if (busy) return;
    const v = who.trim();
    if (!v) return setErr('Enter your username or email.');
    setErr('');
    setBusy(true);
    try {
      await api('POST', '/auth/forgot', { login: v });
      setMode('sent');
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  };

  let panel;
  if (mode === 'forgot') {
    panel = html`<form className="auth-form" onSubmit=${send} noValidate>
      <h1>Forgot password?</h1>
      <p className="auth-sub">Enter your username or email. The administrator gets your request and resets your password.</p>
      <${Field} id="fp-user" label="Username or email" icon="user">
        <input id="fp-user" ref=${whoRef} type="text" required autoComplete="username" autoCapitalize="off" autoCorrect="off"
          spellCheck=${false} maxLength="120" placeholder="Enter your username or email" value=${who}
          aria-invalid=${err ? true : undefined} aria-describedby="fp-err" onChange=${e => setWho(e.target.value)}/>
      <//>
      <p className="auth-err" id="fp-err" role="alert">${err}</p>
      <button className="auth-btn" disabled=${busy}>
        <span>${busy ? 'Sending…' : 'Send request'}</span>${!busy && html`<${Ic} n="arrow"/>`}
      </button>
      <button type="button" className="auth-ghost" onClick=${back}>Cancel</button>
    </form>`;
  } else if (mode === 'sent') {
    panel = html`<div className="auth-form">
      <h1 ref=${sentRef} tabIndex="-1">Request sent</h1>
      <p className="auth-ok" role="status"><${Ic} n="check"/>
        <span>Request sent. The administrator will reset your password and give you the new one.</span></p>
      <button type="button" className="auth-btn" onClick=${back}><span>Back to login</span></button>
    </div>`;
  } else {
    const eye = html`<button type="button" className="af-eye" aria-label="Show password" aria-pressed=${show}
      title=${show ? 'Hide password' : 'Show password'} onClick=${() => setShow(!show)}>
      <${Ic} n=${show ? 'eyeOff' : 'eye'}/>
    </button>`;
    panel = html`<form className="auth-form" onSubmit=${signIn}>
      <h1>Welcome back</h1>
      <p className="auth-sub">Sign in with your staff account.</p>
      ${note && html`<p className="auth-note" role="status"><${Ic} n="bell" s=${16}/>${note}</p>`}

      <${Field} id="li-user" label="Username" icon="user">
        <input id="li-user" ref=${userRef} type="text" name="username" required autoComplete="username" autoCapitalize="off"
          autoCorrect="off" spellCheck=${false} maxLength="120" placeholder="Enter your Username"
          aria-describedby="li-err" value=${login} onChange=${e => setLogin(e.target.value)}/>
      <//>
      <${Field} id="li-pw" label="Password" icon="lock" end=${eye}>
        <input id="li-pw" type=${show ? 'text' : 'password'} name="password" required autoComplete="current-password"
          placeholder="Enter your password" aria-describedby="li-err" value=${pw} onChange=${e => setPw(e.target.value)}/>
      <//>
      <div className="af-row">
        <button type="button" className="af-link" onClick=${openForgot}>Forgot Password?</button>
      </div>

      <p className="auth-err" id="li-err" role="alert">${err}</p>
      <button className="auth-btn" disabled=${busy}>
        <span>${busy ? 'Signing in…' : 'Login'}</span>${!busy && html`<${Ic} n="arrow"/>`}
      </button>
    </form>`;
  }

  return html`<div className="auth">
    <aside className="auth-brand">
      <div className="logo">TULUYAN <b>INN</b><small>HOTEL MANAGEMENT SYSTEM</small></div>
      <div>
        <h2>${hotel}<br/><span>staff portal</span></h2>
        <p>For the admin and front-desk employees. Each account only sees the tools its role allows.</p>
        <ul>${FEATURES.map(([icon, text]) => html`<li key=${icon}><span><${Ic} n=${icon} s=${18}/></span>${text}</li>`)}</ul>
      </div>
      <p className="auth-legal">Authorised staff only.</p>
    </aside>

    <main className="auth-main">
      <div className="auth-box">
        <div className="logo auth-mlogo">TULUYAN <b>INN</b><small>STAFF PORTAL</small></div>
        ${panel}
      </div>
    </main>
  </div>`;
}
