// Server calls: api() (fetch wrapper) and act() (calls the API, reloads the data, shows a message).
// Tiny fetch wrapper: sends the staff login token with every staff request.
// The guest website calls /public/... endpoints, which need no token.

// Site root, worked out from this file's own URL (<base>/assets/js/lib/api.js), so the guest site,
// the staff portal and the API also work when the app lives in a subfolder (e.g. Apache /tuluyan-inn/public/).
const BASE = new URL('../../../', import.meta.url);
const API = BASE.pathname.replace(/\/$/, '') + '/api';

// Absolute URL of a page of this site, e.g. siteUrl('staff') for the staff portal.
export const siteUrl = p => new URL(p || '', BASE).href;

let token = null;
try { token = sessionStorage.getItem('ti-token'); } catch {}

let onAuthError = () => {};

export const getToken = () => token;

export const setToken = t => {
  token = t;
  try {
    if (t) sessionStorage.setItem('ti-token', t);
    else sessionStorage.removeItem('ti-token');
  } catch {}
};

export const setAuthHandler = f => { onAuthError = f; };

const isPublic = path => path === '/public' || path.startsWith('/public/');

export async function api(method, path, body) {
  const pub = isPublic(path);
  let r;
  try {
    r = await fetch(API + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && !pub ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  let d = {};
  try { d = await r.json(); } catch {}
  // A 401 from a staff endpoint means the session ended; public endpoints never sign anyone out.
  if (r.status === 401 && token && !pub) onAuthError();
  if (!r.ok) {
    const e = new Error(d.error || 'Request failed (' + r.status + ')');
    e.status = r.status;
    throw e;
  }
  return d;
}

/* ------------------------------------------------------------------ */
/* Server actions                                                      */
/* ------------------------------------------------------------------ */

// Calls the API, reloads everything, then shows okMsg. Returns the API result, or null on error.
export async function act(c, method, path, body, okMsg) {
  try {
    const r = await api(method, path, body);
    await c.refresh();
    const m = typeof okMsg === 'function' ? okMsg(r) : okMsg;
    if (m) c.say(m);
    return r;
  } catch (e) {
    c.say(e.message);
    return null;
  }
}
