// Guest site entry ("/"): mounts the public guest website (Portal) into #root.
import { html } from './lib/react.js';
import Portal, { isStaffHash, goStaff } from './pages/guest/Portal.js';

// Old "#/staff" links now belong to the separate staff portal.
if (isStaffHash()) goStaff();
else ReactDOM.createRoot(document.getElementById('root')).render(html`<${Portal}/>`);
