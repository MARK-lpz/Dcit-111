// Settings → Home page (admin): the guest home page, managed like content.
// Slideshow: the admin's own slides (photo, title, short text) first, in this order; rooms with a photo can follow.
// About us: title, story, address and up to 4 highlights. Facilities: shared areas. FAQ: up to 12 questions.
import { html, useState } from '../../lib/react.js';
import { Ic, Btn, Badge, useModal, ask } from '../../components/index.js';
import { money } from '../../lib/format.js';
import { act, siteUrl } from '../../lib/api.js';
import { mediaUrl, uploadPhoto, pickFile } from '../../lib/media.js';
import { FACILITIES } from '../../lib/amenities.js';

const MAX = 8;

export default function Showcase(c) {
  const sc = c.db.showcase || { rooms: true, slides: [], about: {} };
  const about = sc.about || {};
  const faq = sc.faq || [];
  const fac = sc.facilities || [];
  const slides = sc.slides || [];
  const [sm, node] = useModal();
  const [busy, setBusy] = useState(false);
  const roomsWithPhoto = c.db.rooms.filter(r => r.photo);

  const save = (next, msg) => act(c, 'PUT', '/showcase', { rooms: sc.rooms, slides, about, faq, facilities: fac, ...next }, msg);
  const setSlides = (list, msg) => save({ slides: list }, msg);

  // Picks and uploads a photo; resolves to its id (or null).
  const getPhoto = async () => {
    const f = await pickFile();
    if (!f) return null;
    setBusy(true);
    try {
      return await uploadPhoto(f);
    } catch (e) {
      c.say(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const textForm = (title, s, onSave) => sm({
    title,
    fields: [
      { k: 'title', l: 'Title', opt: 1, ph: 'e.g. A calm place to stay in the city' },
      { k: 'text', l: 'Short text', t: 'textarea', opt: 1, ph: 'One or two sentences guests see on the photo.' },
    ],
    init: { title: s.title || '', text: s.text || '' },
    extra: () => html`<img className="sc-prev" src=${mediaUrl(s.img)} alt=""/>`,
    onSave: async v => {
      const ok = await onSave({ ...s, title: String(v.title || '').trim(), text: String(v.text || '').trim() });
      if (ok) sm(null);
    },
  });

  const add = async () => {
    const img = await getPhoto();
    if (img) textForm('New slide', { img, show: true }, s => setSlides([...slides, s], 'Slide added to the guest page'));
  };
  const edit = s => textForm('Edit slide', s, x => setSlides(slides.map(y => (y.id === s.id ? x : y)), 'Slide updated'));
  const photo = async s => {
    const img = await getPhoto();
    if (img) setSlides(slides.map(y => (y.id === s.id ? { ...y, img } : y)), 'Photo changed');
  };
  const move = (i, d) => {
    const list = [...slides];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setSlides(list);
  };
  const toggle = s => ask(sm, {
    title: (s.show ? 'Hide' : 'Show') + ' this slide?',
    note: s.show ? 'Guests will no longer see it on the home page. You can show it again later.' : 'Guests will see it on the home page.',
    cta: s.show ? 'Hide slide' : 'Show slide',
  }, () => setSlides(slides.map(y => (y.id === s.id ? { ...y, show: !y.show } : y)), s.show ? 'Slide hidden' : 'Slide shown'));
  const editAbout = () => {
    const pts = about.points || [];
    const init = { title: about.title || '', text: about.text || '', address: about.address || '' };
    [0, 1, 2, 3].forEach(k => { init['t' + k] = (pts[k] || {}).t || ''; init['d' + k] = (pts[k] || {}).d || ''; });
    sm({
      title: 'Edit About us',
      note: 'Leave a field empty to show the standard wording. A blank line in the story starts a new paragraph.',
      wide: true,
      cols: ['About us', 'Highlights'],
      fields: [
        { k: 'title', l: 'Title', opt: 1, ph: 'Your home in the city', side: 'L' },
        { k: 'text', l: 'Our story', t: 'textarea', opt: 1, rows: 9, side: 'L', ph: 'Who you are, what guests can expect, what makes the place special.' },
        { k: 'address', l: 'Address', opt: 1, ph: 'Street, barangay, city', help: 'Shown with a link to Google Maps.', side: 'L' },
        ...[0, 1, 2, 3].flatMap(k => [
          { k: 't' + k, l: 'Highlight ' + (k + 1), opt: 1, side: 'R', row: 'h' + k, ph: ['Clean, quiet rooms', 'Fair prices', 'Easy reservation', 'Friendly front desk'][k] },
          { k: 'd' + k, l: 'Its text', opt: 1, side: 'R', row: 'h' + k },
        ]),
      ],
      init,
      onSave: async v => {
        const t = k => String(v[k] || '').trim();
        const next = {
          title: t('title'), text: t('text'), address: t('address'),
          points: [0, 1, 2, 3].map(k => ({ t: t('t' + k), d: t('d' + k) })).filter(p => p.t || p.d),
        };
        if (await save({ about: next }, 'About us saved')) sm(null);
      },
    });
  };

  const toggleFac = k => save({ facilities: fac.includes(k) ? fac.filter(x => x !== k) : [...fac, k] });

  const faqForm = (title, item, onSave) => sm({
    title,
    fields: [
      { k: 'q', l: 'Question', ph: 'e.g. Can I check in early?' },
      { k: 'a', l: 'Answer', t: 'textarea', ph: 'A short, friendly answer.' },
    ],
    init: { q: item.q || '', a: item.a || '' },
    onSave: async v => {
      const x = { q: String(v.q || '').trim(), a: String(v.a || '').trim() };
      if (!x.q || !x.a) return c.say('Write both the question and the answer');
      if (await onSave(x)) sm(null);
    },
  });
  const addFaq = () => faqForm('New question', {}, x => save({ faq: [...faq, x] }, 'Question added'));
  const editFaq = i => faqForm('Edit question', faq[i], x => save({ faq: faq.map((y, k) => (k === i ? x : y)) }, 'Question saved'));
  const moveFaq = (i, d) => {
    const list = [...faq];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    save({ faq: list });
  };
  const dropFaq = i => ask(sm, { title: 'Delete this question?', note: '“' + (faq[i] && faq[i].q) + '” is removed from the guest page.', cta: 'Delete' },
    () => save({ faq: faq.filter((_, k) => k !== i) }, 'Question removed'));

  const remove = s => sm({
    title: 'Delete this slide?',
    note: (s.title || 'Untitled slide') + ' will be removed from the guest page.',
    cta: 'Delete',
    onSave: () => {
      sm(null);
      setSlides(slides.filter(y => y.id !== s.id), 'Slide deleted');
    },
  });

  return html`<div className="sc-admin">
    <div className="card">
      <div className="pc-h">
        <span className="ap-i"><${Ic} n="monitor"/></span>
        <div>
          <h2>Slides</h2>
          <p className="note">Shown at the top of the guest page in this order, every 6 seconds. ${slides.length} of ${MAX} used.</p>
        </div>
        <div className="pc-a row">
          <a className="btn ghost" href=${siteUrl('')} target="_blank" rel="noopener"><${Ic} n="eye" s=${16}/> View guest page</a>
          <${Btn} onClick=${add} disabled=${busy || slides.length >= MAX}><${Ic} n="plus" s=${16}/> ${busy ? 'Uploading…' : 'Add slide'}<//>
        </div>
      </div>
      ${!slides.length && html`<p className="note sc-empty">No slides yet. Add a photo of the building, the lobby or the view.
        ${roomsWithPhoto.length ? ' Until then, guests see your room photos.' : ' Until then, guests see a plain welcome banner.'}</p>`}
      <ol className="sc-list">
        ${slides.map((s, i) => html`<li key=${s.id} className=${'sc-item' + (s.show ? '' : ' off')}>
          <img src=${mediaUrl(s.img)} alt=""/>
          <div className="sc-txt">
            <div className="row" style=${{ gap: 8 }}><b>${s.title || 'Untitled slide'}</b>${!s.show && html`<${Badge} t="Hidden"/>`}</div>
            <p className="note">${s.text || 'No text'}</p>
          </div>
          <div className="sc-act row">
            <button type="button" className="ibtn" aria-label="Move up" title="Move up" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
            <button type="button" className="ibtn" aria-label="Move down" title="Move down" disabled=${i === slides.length - 1} onClick=${() => move(i, 1)}>↓</button>
            <${Btn} c="ghost" onClick=${() => edit(s)}><${Ic} n="pen" s=${15}/> Text<//>
            <${Btn} c="ghost" disabled=${busy} onClick=${() => photo(s)}><${Ic} n="camera" s=${15}/> Photo<//>
            <${Btn} c="ghost" onClick=${() => toggle(s)}><${Ic} n=${s.show ? 'eyeOff' : 'eye'} s=${15}/> ${s.show ? 'Hide' : 'Show'}<//>
            <${Btn} c="ghost" onClick=${() => remove(s)}><${Ic} n="x" s=${15}/> Delete<//>
          </div>
        </li>`)}
      </ol>
    </div>

    <div className="card">
      <div className="pc-h">
        <span className="ap-i"><${Ic} n="doc"/></span>
        <div>
          <h2>About us</h2>
          <p className="note">The section under the slideshow: your story, address and highlights.</p>
        </div>
        <div className="pc-a"><${Btn} c="ghost" onClick=${editAbout}><${Ic} n="pen" s=${15}/> Edit<//></div>
      </div>
      <div className="sc-about">
        <b>${about.title || 'Your home in the city'}</b>${!about.title && html` <span className="hint">(standard wording)</span>`}
        <p className="note">${about.text || 'Standard story about the inn is shown until you write your own.'}</p>
        ${about.address && html`<p className="note"><${Ic} n="home" s=${14}/> ${about.address}</p>`}
        <p className="note">${(about.points || []).length ? about.points.map(p => p.t).filter(Boolean).join(' · ') : '4 standard highlights'}</p>
      </div>
    </div>

    <div className="card">
      <div className="pc-h">
        <span className="ap-i"><${Ic} n="home"/></span>
        <div>
          <h2>Facilities</h2>
          <p className="note">Shared areas of the inn, shown with icons on the guest home page. Tick what you have.</p>
        </div>
      </div>
      <div className="checks-g">
        ${FACILITIES.map(([k, l, ic]) => html`<label key=${k} className="chk">
          <input type="checkbox" checked=${fac.includes(k)} onChange=${() => toggleFac(k)}/>
          <span className="row" style=${{ gap: 6 }}><${Ic} n=${ic} s=${16}/>${l}</span>
        </label>`)}
      </div>
    </div>

    <div className="card">
      <div className="pc-h">
        <span className="ap-i"><${Ic} n="msg"/></span>
        <div>
          <h2>Frequently asked questions</h2>
          <p className="note">Answers guests often need: payment, curfew, pets, IDs, parking. ${faq.length} of 12.${!faq.length ? ' Until you add some, 3 standard questions are shown.' : ''}</p>
        </div>
        <div className="pc-a"><${Btn} onClick=${addFaq} disabled=${faq.length >= 12}><${Ic} n="plus" s=${15}/> Add question<//></div>
      </div>
      <ol className="sc-list">
        ${faq.map((x, i) => html`<li key=${i} className="sc-item faq-item">
          <div className="sc-txt"><b>${x.q}</b><p className="note">${x.a}</p></div>
          <div className="sc-act row">
            <button type="button" className="ibtn" aria-label="Move up" title="Move up" disabled=${i === 0} onClick=${() => moveFaq(i, -1)}>↑</button>
            <button type="button" className="ibtn" aria-label="Move down" title="Move down" disabled=${i === faq.length - 1} onClick=${() => moveFaq(i, 1)}>↓</button>
            <${Btn} c="ghost" onClick=${() => editFaq(i)}><${Ic} n="pen" s=${15}/> Edit<//>
            <${Btn} c="ghost" onClick=${() => dropFaq(i)}><${Ic} n="x" s=${15}/> Delete<//>
          </div>
        </li>`)}
      </ol>
    </div>

    <div className="card">
      <div className="pc-h">
        <span className="ap-i"><${Ic} n="bed"/></span>
        <div>
          <h2>Room photos</h2>
          <p className="note">Rooms with a photo can follow your slides, with their price, free beds and a Reserve button.</p>
        </div>
        <div className="pc-a">
          <${Btn} c="ghost" onClick=${() => c.go('rooms')}><${Ic} n="camera" s=${15}/> Add room photos<//>
        </div>
      </div>
      <label className="chk">
        <input type="checkbox" checked=${sc.rooms} onChange=${e => save({ rooms: e.target.checked }, e.target.checked ? 'Room photos are shown' : 'Room photos are hidden')}/>
        <span>Show rooms that have a photo in the slideshow</span>
      </label>
      ${roomsWithPhoto.length
        ? html`<div className="sc-rooms">${roomsWithPhoto.map(r => html`<figure key=${r.id}>
            <img src=${mediaUrl(r.photo)} alt=""/><figcaption><b>${r.name}</b> · ${money(r.rate)}/night</figcaption>
          </figure>`)}</div>`
        : html`<p className="note">No room has a photo yet. Add one in Room Management (the camera button).</p>`}
    </div>
    ${node}
  </div>`;
}
