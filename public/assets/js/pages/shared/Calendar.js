// Occupancy Calendar (both roles): every bed by day, with each stay as a bar.
// Pick a day to see who stays that night; click a bar or a name for the guest and the actions this role may do.
// The dashboard's "Occupancy · next 7 nights" strip opens this page on the date that was clicked.
import { html, useState, useEffect } from '../../lib/react.js';
import { Page, useModal } from '../../components/index.js';
import { today } from '../../lib/format.js';
import { StayCalendar, useBedSheet } from './BedBoard.js';

export default function Calendar(c) {
  const [sm, node] = useModal();
  const [pick, sheet] = useBedSheet(c, sm);
  const [start] = useState(() => (c.sel && c.sel.calendar) || today());
  useEffect(() => { if (c.sel) c.setSel(''); }, []);
  const adm = c.role === 'admin';

  return html`<${Page} title="Occupancy Calendar"
    sub=${adm
      ? 'Who has which unit, day by day. Reserved stays come from allocations and approved reservations; check-ins and check-outs by your staff show up right away.'
      : 'Who has which unit, day by day. Click a guest to check them in or out, collect, or request a charge.'}>
    <${StayCalendar} c=${c} pick=${pick} initial=${start}/>
    ${sheet}${node}
  <//>`;
}
