// Staff portal entry ("/staff" or a staff.* host): mounts the staff app (sign-in, then the shell) into #root.
import { html } from './lib/react.js';
import App from './App.js';

ReactDOM.createRoot(document.getElementById('root')).render(html`<${App}/>`);
