// Guest page: a chat-style message box for the front desk, plus other ways to reach the inn.
// The "chat" is one message: the guest picks a topic (optional), writes, and the front desk replies by phone or email.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic, Page } from '../../components/index.js';
import { fmtTime, telHref } from '../../lib/format.js';
import { api } from '../../lib/api.js';
import { contactOk } from './Reserve.js';

// [topic, icon, front desk reply, example for the message box, optional link [label, hash]]
export const TOPICS = [
  ['Rates & payment', 'card', 'Tell us the room and your dates and we will send the total. We accept cash and GCash.',
    'e.g. How much is one unit for 2 weeks?'],
  ['Booking', 'key', 'Ask about dates and free units. You can also reserve right away online.',
    'e.g. Are 2 units free on Dec 12?', ['Reserve a unit', 'reserve']],
  ['Long stay', 'clock', 'We have monthly rates. Tell us your move-in date and how long you plan to stay.',
    'e.g. I need a unit for 3 months starting January.'],
  ['Facilities', 'wifi', 'Ask us anything about the rooms, Wi-Fi, kitchen or laundry.',
    'e.g. Can guests use the kitchen?', ['See the rooms', 'rooms']],
  ['Other', 'msg', 'Sure, go ahead and write your message below.', 'Type your message…'],
];

const EMPTY = { name: '', contact: '', msg: '' };
const MAX = 1000;
const now = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// One line in the thread: from the inn (left, with the avatar) or from the guest (right).
const Bubble = ({ me, who, children }) => html`<li className=${'cb ' + (me ? 'cb-me' : 'cb-inn')}>
  ${!me && html`<span className="cb-av" aria-hidden="true">${who}</span>`}
  <div className="cb-tx">${children}</div>
</li>`;

export default function Contact({ pub }) {
  const s = pub.settings;
  const hotel = s.name || 'Tuluyan Inn';
  const initial = hotel.trim().charAt(0).toUpperCase() || 'T';
  const about = (pub.showcase && pub.showcase.about) || {};
  const map = about.address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(about.address);

  const [topic, setTopic] = useState('');
  const [v, setV] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(null); // { ...message, at, replied }
  const msgRef = useRef(null);
  const endRef = useRef(null);
  const t = TOPICS.find(x => x[0] === topic);

  const set = k => e => {
    const x = e.target.value;
    setV(o => ({ ...o, [k]: x }));
  };

  const pick = name => {
    setTopic(o => (o === name ? '' : name));
    setErr('');
    if (msgRef.current) msgRef.current.focus({ preventScroll: true });
  };

  // The inn "types" for a moment, then confirms.
  useEffect(() => {
    if (!sent || sent.replied) return;
    const id = setTimeout(() => setSent(o => o && { ...o, replied: true }), 900);
    return () => clearTimeout(id);
  }, [sent]);

  // Keep the newest line in view inside the thread.
  useEffect(() => {
    const el = endRef.current;
    if (el && el.parentElement) el.parentElement.scrollTop = el.parentElement.scrollHeight;
  }, [topic, sent]);

  const submit = async e => {
    if (e) e.preventDefault();
    if (busy) return;
    const body = { name: v.name.trim(), contact: v.contact.trim(), topic, msg: v.msg.trim() };
    if (body.name.length < 2) return setErr('Enter your name so we know who we are talking to.');
    if (!contactOk(body.contact)) return setErr('Enter a valid phone number or email so we can reply.');
    if (body.msg.length < 5) return setErr('Write a short message (at least 5 characters).');
    setErr('');
    setBusy(true);
    try {
      await api('POST', '/public/inq', body);
      setSent({ ...body, at: now(), replied: false });
      setV(o => ({ ...o, msg: '' }));
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  const again = () => {
    setSent(null);
    setTopic('');
    setTimeout(() => msgRef.current && msgRef.current.focus(), 0);
  };

  // Ctrl+Enter (or ⌘+Enter) sends; Enter alone starts a new line.
  const keys = e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e);
  };

  const ways = [
    s.msgr && { href: s.msgr, ic: 'msgr', h: 'Messenger', sub: 'Chat with us', ext: true, main: true },
    s.fb && { href: s.fb, ic: 'fb', h: 'Facebook', sub: 'Visit our page', ext: true },
    s.phone && { href: telHref(s.phone), ic: 'phone', h: 'Call', sub: s.phone },
    s.email && { href: 'mailto:' + s.email, ic: 'mail', h: 'Email', sub: s.email },
  ].filter(Boolean);

  return html`<${Page} title="Contact us" sub="Send the front desk a message. They are notified right away and reply by phone or email.">
    <div className="contact-grid">
      <section className="chat card" aria-label="Message the front desk">
        <header className="chat-top">
          <span className="cb-av lg" aria-hidden="true">${initial}</span>
          <div>
            <strong>${hotel} front desk</strong>
            <span className="chat-sub"><i className="dot-on" aria-hidden="true"></i> Replies by phone or email</span>
          </div>
        </header>

        <ol className="chat-log" aria-live="polite">
          <${Bubble} who=${initial}>Hi! Welcome to ${hotel}. What can we help you with?<//>
          <li className="cb-chips" role="group" aria-label="Pick a topic (optional)">
            ${TOPICS.map(x => html`<button key=${x[0]} type="button" className="chip-q" aria-pressed=${topic === x[0]}
              disabled=${!!sent} onClick=${() => pick(x[0])}><${Ic} n=${x[1]} s=${15}/>${x[0]}</button>`)}
          </li>
          ${t && html`<${Bubble} me>${t[0]}<//>`}
          ${t && html`<${Bubble} who=${initial}>${t[2]}
            ${t[4] && html` <a href=${'#/' + t[4][1]}>${t[4][0]} →</a>`}<//>`}
          ${sent && html`<${Bubble} me>
            <span className="cb-msg">${sent.msg}</span>
            <span className="cb-meta">${sent.name} · ${sent.contact} · ${sent.at}</span><//>`}
          ${sent && !sent.replied && html`<li className="cb cb-inn"><span className="cb-av" aria-hidden="true">${initial}</span>
            <div className="cb-tx typing" aria-label="The front desk is typing"><i></i><i></i><i></i></div></li>`}
          ${sent && sent.replied && html`<${Bubble} who=${initial}>
            <span role="status"><b>Thanks, ${sent.name.split(' ')[0]}!</b> The front desk got your message and will reply to <b>${sent.contact}</b>.</span>
            ${s.msgr && html`<span className="cb-meta">Need a faster answer? <a href=${s.msgr} target="_blank" rel="noopener">Message us on Messenger</a>.</span>`}<//>`}
          <li ref=${endRef} aria-hidden="true"></li>
        </ol>

        ${sent
          ? html`<div className="chat-done">
              <button type="button" className="btn ghost" onClick=${again} disabled=${!sent.replied}><${Ic} n="msg" s=${16}/> Send another message</button>
            </div>`
          : html`<form className="chat-form" onSubmit=${submit} noValidate>
              <div className="chat-who">
                <label>Your name<input required autoComplete="name" maxLength="80" value=${v.name} onChange=${set('name')}/></label>
                <label>Reply to (phone or email)
                  <input required autoComplete="email" maxLength="120" placeholder="0917 123 4567 or you@email.com"
                    value=${v.contact} onChange=${set('contact')}/>
                </label>
              </div>
              ${err && html`<p className="err" role="alert">${err}</p>`}
              <div className="chat-box">
                <textarea ref=${msgRef} required maxLength=${MAX} rows="3" aria-label="Message"
                  placeholder=${t ? t[3] : 'Type your message…'} value=${v.msg} onChange=${set('msg')} onKeyDown=${keys}/>
                <button className="chat-send" disabled=${busy} aria-label="Send message" title="Send (Ctrl + Enter)">
                  ${busy ? '…' : html`<${Ic} n="arrow" s=${20}/>`}
                </button>
              </div>
              <div className="chat-foot"><span>Ctrl + Enter to send</span><span>${v.msg.length} / ${MAX}</span></div>
            </form>`}
      </section>

      <aside className="reach">
        ${ways.length > 0 && html`<div className="card">
          <h2>Other ways to reach us</h2>
          <div className="ways">
            ${ways.map(w => html`<a key=${w.h} className=${'way' + (w.main ? ' main' : '')} href=${w.href}
              target=${w.ext ? '_blank' : undefined} rel=${w.ext ? 'noopener' : undefined}>
              <span className="way-ic"><${Ic} n=${w.ic} s=${20}/></span>
              <span><b>${w.h}</b><small>${w.sub}</small></span>
            </a>`)}
          </div>
        </div>`}

        ${(about.address || s.cin || s.cout) && html`<div className="card visit">
          <h2>Visit us</h2>
          ${about.address && html`<p className="visit-addr"><${Ic} n="home" s=${18}/><span>${about.address}</span></p>`}
          ${map && html`<a className="btn ghost" href=${map} target="_blank" rel="noopener"><${Ic} n="search" s=${16}/> Open in Google Maps</a>`}
          ${(s.cin || s.cout) && html`<dl className="visit-times">
            ${s.cin && html`<div><dt>Check-in</dt><dd>from ${fmtTime(s.cin)}</dd></div>`}
            ${s.cout && html`<div><dt>Check-out</dt><dd>until ${fmtTime(s.cout)}</dd></div>`}
          </dl>`}
        </div>`}

        <p className="hint reach-note">Already reserved? <a href="#/status">Check your status</a> with your reference number.</p>
      </aside>
    </div>
  <//>`;
}
