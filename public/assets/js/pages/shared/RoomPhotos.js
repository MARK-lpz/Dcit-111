// Room Management (admin): a room's photos for the guest page gallery. Up to 6; the first one is the cover
// on the room card. Every change is saved right away.
import { html, useState, useEffect } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { act } from '../../lib/api.js';
import { mediaUrl, uploadPhoto, pickFiles } from '../../lib/media.js';
import { roomPhotos } from '../../lib/amenities.js';

const MAX = 6;

export default function RoomPhotos({ c, id, onClose }) {
  const r = c.db.rooms.find(x => x.id === id);
  const list = roomPhotos(r);
  const [busy, setBusy] = useState('');
  const [drop, setDrop] = useState(-1); // photo waiting for "Remove this photo?" confirmation

  useEffect(() => {
    const k = e => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [busy]);

  if (!r) return null;
  const save = (photos, msg) => act(c, 'PUT', '/rooms/' + r.id, { photos }, msg);

  const add = async () => {
    const files = await pickFiles(MAX - list.length);
    if (!files.length) return;
    const ids = [];
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        ids.push(await uploadPhoto(files[i]));
      }
    } catch (e) {
      c.say(e.message);
    } finally {
      setBusy('');
    }
    if (ids.length) await save([...list, ...ids], ids.length + ' photo' + (ids.length > 1 ? 's' : '') + ' added to ' + r.name);
  };
  const move = (i, d) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    save(next);
  };
  const cover = i => save([list[i], ...list.filter((_, k) => k !== i)], 'Cover photo changed');
  const remove = i => setDrop(i);
  const removeNow = async () => { const i = drop; setDrop(-1); await save(list.filter((_, k) => k !== i), 'Photo removed'); };

  return html`<div className="ov" onClick=${() => !busy && onClose()}>
    <div className="modal rp-modal" role="dialog" aria-modal="true" aria-label=${'Photos of ' + r.name} onClick=${e => e.stopPropagation()}>
      <div className="row between">
        <h2 style=${{ margin: 0 }}>Photos of ${r.name}</h2>
        <button type="button" className="ibtn" aria-label="Close" onClick=${onClose} disabled=${!!busy}><${Ic} n="x"/></button>
      </div>
      <p className="note">Guests see these when they open the room on the guest page. The first photo is the cover. ${list.length} of ${MAX}.</p>
      ${list.length
        ? html`<ol className="rp-grid">
            ${list.map((p, i) => html`<li key=${p}>
              <img src=${mediaUrl(p)} alt=${'Photo ' + (i + 1)}/>
              ${i === 0 && html`<span className="rp-cover">Cover</span>`}
              <div className="rp-act">
                <button type="button" className="ibtn" aria-label="Move left" title="Move left" disabled=${i === 0} onClick=${() => move(i, -1)}>←</button>
                <button type="button" className="ibtn" aria-label="Move right" title="Move right" disabled=${i === list.length - 1} onClick=${() => move(i, 1)}>→</button>
                ${i > 0 && html`<button type="button" className="ibtn" aria-label="Make cover" title="Make cover" onClick=${() => cover(i)}><${Ic} n="image" s=${16}/></button>`}
                <button type="button" className="ibtn" aria-label="Remove photo" title="Remove photo" onClick=${() => remove(i)}><${Ic} n="x" s=${16}/></button>
              </div>
            </li>`)}
          </ol>`
        : html`<div className="rp-empty"><${Ic} n="camera" s=${28}/><p>No photos yet. Add the beds, the bathroom and the view.</p></div>`}
      ${drop >= 0 && drop < list.length && html`<div className="rp-ask" role="alertdialog" aria-label="Remove photo">
        <img src=${mediaUrl(list[drop])} alt=""/>
        <span><b>Remove photo ${drop + 1}?</b> Guests will no longer see it${drop === 0 && list.length > 1 ? '; the next photo becomes the cover' : ''}.</span>
        <button type="button" className="btn ghost sm" onClick=${() => setDrop(-1)}>Keep</button>
        <button type="button" className="btn red sm" onClick=${removeNow}>Remove</button>
      </div>`}
      <div className="row end" style=${{ marginTop: 14 }}>
        <span className="hint" role="status">${busy}</span>
        <button type="button" className="btn ghost" onClick=${onClose} disabled=${!!busy}>Done</button>
        <button type="button" className="btn" onClick=${add} disabled=${!!busy || list.length >= MAX}><${Ic} n="plus" s=${16}/> Add photos</button>
      </div>
    </div>
  </div>`;
}
