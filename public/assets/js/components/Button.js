// Small button used in page actions and table rows.
import { html } from '../lib/react.js';

export const Btn = ({ c = '', ...p }) => html`<button className=${'btn sm ' + c} ...${p}/>`;
