// Page frame: action buttons above the page content. The title is not shown on screen (the sidebar
// already says where you are); it stays for screen readers and is printed on printouts. `sub` is no longer shown.
import { html, kids } from '../lib/react.js';

export const Page = ({ title, children, actions }) => html`<main className="page">
  <h1 className="pt">${title}</h1>
  ${actions && html`<div className="ph noprint"><div className="row">${kids(actions)}</div></div>`}
  ${kids(children)}
</main>`;
