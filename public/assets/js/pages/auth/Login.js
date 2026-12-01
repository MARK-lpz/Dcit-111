// Staff sign-in screen (admin and employee) and the "Forgot password?" request to the administrator.
// Layout: one centred column: the inn's name and "Staff portal" on top, a thin line, then the form.
// Nothing else on the page.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { api } from '../../lib/api.js';

// A label above an input; `end` is an optional button inside the input's right edge.
function Field({ id, label, end, children }) {
  return html`<div className="af">
    <label className="af-l" htmlFor=${id}>${label}</label>
    <div className=${'af-in' + (end ? ' has-end' : '')}>${children}${end}</div>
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
      <h1>Reset password</h1>
      <p className="auth-sub">The admin gets your request and gives you a new password.</p>
      <${Field} id="fp-user" label="Username or email">
        <input id="fp-user" ref=${whoRef} type="text" required autoComplete="username" autoCapitalize="off" autoCorrect="off"
          spellCheck=${false} maxLength="120" value=${who}
          aria-invalid=${err ? true : undefined} aria-describedby="fp-err" onChange=${e => setWho(e.target.value)}/>
      <//>
      <p className="auth-err" id="fp-err" role="alert">${err}</p>
      <button className="auth-btn" disabled=${busy}>${busy ? 'Sending…' : 'Send request'}</button>
      <p className="auth-foot"><button type="button" className="af-link" onClick=${back}>Back to sign in</button></p>
    </form>`;
  } else if (mode === 'sent') {
    panel = html`<div className="auth-form">
      <h1 ref=${sentRef} tabIndex="-1">Request sent</h1>
      <p className="auth-sub" role="status">The admin will reset your password and give you the new one.</p>
      <button type="button" className="auth-btn" onClick=${back}>Back to sign in</button>
    </div>`;
  } else {
    const eye = html`<button type="button" className="af-eye" aria-label="Show password" aria-pressed=${show}
      title=${show ? 'Hide password' : 'Show password'} onClick=${() => setShow(!show)}>
      <${Ic} n=${show ? 'eyeOff' : 'eye'} s=${18}/>
    </button>`;
    panel = html`<form className="auth-form" onSubmit=${signIn}>
      <h1>Staff sign in</h1>
      <p className="auth-sub">Use the account your admin gave you.</p>
      ${note && html`<p className="auth-note" role="status">${note}</p>`}

      <${Field} id="li-user" label="Username">
        <input id="li-user" ref=${userRef} type="text" name="username" required autoComplete="username" autoCapitalize="off"
          autoCorrect="off" spellCheck=${false} maxLength="120"
          aria-describedby="li-err" value=${login} onChange=${e => setLogin(e.target.value)}/>
      <//>
      <${Field} id="li-pw" label="Password" end=${eye}>
        <input id="li-pw" type=${show ? 'text' : 'password'} name="password" required autoComplete="current-password"
          aria-describedby="li-err" value=${pw} onChange=${e => setPw(e.target.value)}/>
      <//>

      <p className="auth-err" id="li-err" role="alert">${err}</p>
      <button className="auth-btn" disabled=${busy}>${busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="auth-foot"><button type="button" className="af-link" onClick=${openForgot}>Forgot password?</button></p>
    </form>`;
  }

  return html`<main className="auth">
    <div className="auth-col">
      <header className="auth-top">
        <div className="auth-mark">${hotel}</div>
        <p className="auth-tag">Staff portal</p>
      </header>
      ${panel}
    </div>
  </main>`;
}
