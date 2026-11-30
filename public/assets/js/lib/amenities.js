// Room amenities: [key, label, icon]. Same keys as AMENITIES on the server.
export const AMEN = [
  ['ac', 'Air-conditioning', 'snow'],
  ['fan', 'Electric fan', 'fan'],
  ['wifi', 'Free Wi-Fi', 'wifi'],
  ['lockers', 'Personal lockers', 'lock'],
  ['privbath', 'Private bathroom', 'bath'],
  ['sharedbath', 'Shared bathroom', 'bath'],
  ['hotshower', 'Hot shower', 'shower'],
  ['tv', 'TV', 'monitor'],
  ['light', 'Reading lights', 'lamp'],
  ['desk', 'Work desk', 'desk'],
  ['towels', 'Towels & linens', 'towel'],
  ['parking', 'Parking', 'car'],
];

// A room's photos, first = cover (rooms saved before galleries only have "photo").
export const roomPhotos = r => (r && Array.isArray(r.photos) && r.photos.length ? r.photos : r && r.photo ? [r.photo] : []);

// Shared facilities of the inn (guest home page): [key, label, icon]. Same keys as FACILITIES on the server.
export const FACILITIES = [
  ['kitchen', 'Shared kitchen', 'pot'],
  ['laundry', 'Laundry area', 'washer'],
  ['lounge', 'Lounge', 'sofa'],
  ['rooftop', 'Rooftop / view deck', 'sun'],
  ['wifi', 'Wi-Fi everywhere', 'wifi'],
  ['cctv', 'CCTV, 24/7', 'camera'],
  ['desk24', '24-hour front desk', 'clock'],
  ['parking', 'Parking', 'car'],
  ['water', 'Free drinking water', 'drop'],
  ['study', 'Study area', 'book'],
];

export const BEDTYPES = ['Bunk beds', 'Single beds', 'Double bed', 'Queen bed'];

// Standard fees: "per hour", "per night"… ('once' has no suffix).
export const FEE_UNITS = [['once', 'One time'], ['hour', 'Per hour'], ['night', 'Per night'], ['person', 'Per person']];
export const feeUnit = u => ({ hour: ' / hour', night: ' / night', person: ' / person' }[u] || '');

// Quick facts for a room card or gallery: [[icon, text], ...].
export const roomFacts = r => {
  const f = [['user', 'Sleeps ' + r.beds]];
  if (r.bedtype) f.push(['bed', r.bedtype]);
  const am = r.amen || [];
  if (am.includes('privbath')) f.push(['bath', 'Private bath']);
  else if (am.includes('sharedbath')) f.push(['bath', 'Shared bath']);
  if (Number(r.size) > 0) f.push(['rows', Number(r.size) + ' m²']);
  return f;
};
