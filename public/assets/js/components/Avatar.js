// Round avatar: the user's picture if they added one, otherwise their initials.
import { html } from '../lib/react.js';

export const initials = name => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export const Avatar = ({ user, className = '' }) => (user && user.avatar
  ? html`<img className=${'av avimg ' + className} src=${user.avatar} alt="" aria-hidden="true"/>`
  : html`<span className=${'av ' + className} aria-hidden="true">${initials(user && user.name)}</span>`);
