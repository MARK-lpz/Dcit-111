// Photos for the guest showcase and the rooms: shrink in the browser, upload, and build the image address.
import { api, siteUrl } from './api.js';

// Address of an uploaded photo (served by GET /api/public/media/{id}); '' when there is none.
export const mediaUrl = id => (id ? siteUrl('api/public/media/' + encodeURIComponent(id)) : '');

// Reads a picture and returns a JPEG data: URL no bigger than max × max pixels (keeps the shape, no cropping).
// Read as a data: URL because the page's security policy allows data: images but not blob: ones.
export const shrinkPhoto = (file, max = 1600) => new Promise((ok, no) => {
  const bad = () => no(new Error('That file is not a picture'));
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return bad();
  const rd = new FileReader();
  rd.onerror = bad;
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k);
      cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      ok(cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = bad;
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
});

// Shrinks and uploads a picture; resolves to the new photo id.
export const uploadPhoto = async file => (await api('POST', '/media', { data: await shrinkPhoto(file) })).id;

// Opens the file picker for several pictures; resolves to the chosen files (at most max; [] if cancelled).
export const pickFiles = max => new Promise(ok => {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = () => ok([...(inp.files || [])].slice(0, max));
  inp.click();
});

// Opens the file picker and resolves to the chosen file (or null if cancelled).
export const pickFile = () => new Promise(ok => {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = () => ok((inp.files && inp.files[0]) || null);
  inp.click();
});
