// Create / edit one tour (page: views/admin/tour-form.pug).
// The JSON save comes first; chosen images follow in a multipart PATCH (the
// server resizes them and checks that they really are images).
import { api, ApiError } from './api.js';
import { $, $$, confirmDialog, esc } from './ui.js';
import { downscale } from './image.js';

const form = $('#tour-form');
const tourId = form.dataset.tourId; // '' = new tour
// id of the saved tour: the page's id, or the one a first Save just created
let savedId = tourId;
const errorBox = $('#form-error');
// A new tour needs a cover name to be valid; the real image is uploaded right
// after it is saved. This one ships with the course data.
const PLACEHOLDER_COVER = 'tour-1-cover.jpg';

const INPUT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

//--------------------- stops ---------------------
const locations = $('#locations');
let stopCount = 0;

const addStop = (stop = {}) => {
  stopCount += 1;
  const n = stopCount;
  const [lng, lat] = stop.coordinates ?? ['', ''];
  const row = document.createElement('div');
  row.className =
    'grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_6rem_6rem_5rem_auto] sm:items-end';
  row.dataset.stop = '';
  const cell = (key, label, value, type = 'text', extra = '') =>
    `<div><label for="s${n}-${key}" class="mb-1 block text-sm font-medium">${label}</label><input id="s${n}-${key}" data-key="${key}" type="${type}" value="${esc(value ?? '')}" class="${INPUT}" ${extra}></div>`;
  row.innerHTML = `
    ${cell('address', 'Address', stop.address)}
    ${cell('description', 'Description', stop.description)}
    ${cell('lat', 'Latitude', lat, 'number', 'step="any"')}
    ${cell('lng', 'Longitude', lng, 'number', 'step="any"')}
    ${cell('day', 'Day', stop.day, 'number', 'min="0" step="1"')}
    <button type="button" data-remove class="rounded-lg p-2.5 text-rose-700 hover:bg-rose-50" aria-label="Remove stop"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>`;
  locations.append(row);
  renumberStops();
};

const renumberStops = () =>
  $$('[data-stop]', locations).forEach((row, i) =>
    $('[data-remove]', row).setAttribute('aria-label', `Remove stop ${i + 1}`),
  );

locations.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove]');
  if (!btn) return;
  btn.closest('[data-stop]').remove();
  renumberStops();
});
$('#add-location').addEventListener('click', () => addStop());

//--------------------- guides ---------------------
const guidesBox = $('#guides');
// Guides already on the tour that the checkbox list does not show (a role that
// changed, or beyond the first 100): kept on save instead of silently dropped.
let hiddenGuideIds = [];
const loadGuides = async (selected) => {
  // One request per role: the server's hpp middleware keeps only the LAST value
  // of a repeated query parameter, so role=guide&role=lead-guide lost the guides.
  const byRole = (role) =>
    api(`/users?${new URLSearchParams({ limit: '100', sort: 'name', role })}`);
  const [guideRes, leadRes] = await Promise.all([
    byRole('guide'),
    byRole('lead-guide'),
  ]);
  const guides = [...guideRes.data.data, ...leadRes.data.data].sort((x, y) =>
    String(x.name).localeCompare(String(y.name)),
  );
  hiddenGuideIds = selected.filter((id) => !guides.some((g) => g.id === id));
  $('#guides-empty').classList.toggle('hidden', guides.length > 0);
  guidesBox.innerHTML = guides
    .map(
      (g) => `<label class="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
        <input type="checkbox" name="guide" value="${esc(g.id)}" class="h-5 w-5 rounded border-slate-400" ${selected.includes(g.id) ? 'checked' : ''}>
        <span>${esc(g.name)} <span class="text-slate-600">(${esc(g.role)}${g.active ? '' : ', inactive'})</span></span>
      </label>`,
    )
    .join('');
};

//--------------------- fill (edit) ---------------------
const set = (name, value) => {
  const el = form.elements[name];
  if (el && value !== undefined && value !== null) el.value = value;
};

const fill = (t) => {
  ['name', 'duration', 'maxGroupSize', 'difficulty', 'price', 'priceDiscount', 'summary', 'description'].forEach(
    (k) => set(k, t[k]),
  );
  form.elements.secretTour.checked = Boolean(t.secretTour);
  set('startDates', (t.startDates ?? []).join('\n'));
  const start = t.startLocation ?? {};
  if (start.coordinates) {
    set('startLng', start.coordinates[0]);
    set('startLat', start.coordinates[1]);
    set('startAddress', start.address);
    set('startDescription', start.description);
  }
  (t.locations ?? []).forEach((l) => addStop(l));
};

//--------------------- save ---------------------
const num = (v) => (v === '' ? undefined : Number(v));

const buildBody = () => {
  const f = form.elements;
  const body = {
    name: f.name.value,
    duration: f.duration.value,
    maxGroupSize: f.maxGroupSize.value,
    difficulty: f.difficulty.value,
    price: f.price.value,
    priceDiscount: f.priceDiscount.value === '' ? null : f.priceDiscount.value,
    summary: f.summary.value,
    description: f.description.value.trim() === '' ? null : f.description.value,
    secretTour: f.secretTour.checked,
    startDates: f.startDates.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
    guides: [
      ...$$('input[name=guide]:checked', guidesBox).map((c) => c.value),
      ...hiddenGuideIds,
    ],
    locations: $$('[data-stop]', locations).map((row) => {
      const v = (key) => $(`[data-key=${key}]`, row).value;
      const stop = {
        coordinates: [num(v('lng')), num(v('lat'))],
        address: v('address') || null,
        description: v('description') || null,
      };
      const day = num(v('day'));
      if (day !== undefined) stop.day = day;
      return stop;
    }),
  };
  const lat = num(f.startLat.value);
  const lng = num(f.startLng.value);
  if (lat !== undefined && lng !== undefined) {
    body.startLocation = {
      coordinates: [lng, lat],
      address: f.startAddress.value || null,
      description: f.startDescription.value || null,
    };
  }
  if (!savedId) body.imageCover = PLACEHOLDER_COVER;
  return body;
};

const showError = (message) => {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
  errorBox.focus();
};

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.classList.add('hidden');
  const save = $('#save');
  save.disabled = true;
  try {
    // A tour that was created by an earlier click of Save (its images failed)
    // is updated now, never created a second time.
    const res = savedId
      ? await api(`/tours/${savedId}`, { method: 'PATCH', body: buildBody() })
      : await api('/tours', { method: 'POST', body: buildBody() });
    savedId = res.data.data.id;

    const cover = form.elements.imageCover.files[0];
    const gallery = [...form.elements.images.files];
    if (cover || gallery.length) {
      const data = new FormData();
      if (cover) data.append('imageCover', await downscale(cover));
      for (const file of gallery) data.append('images', await downscale(file));
      try {
        await api(`/tours/${savedId}`, { method: 'PATCH', body: data });
      } catch (err) {
        throw new ApiError(
          `The tour was saved, but the images were not: ${err.message} Choose the images again and save.`,
          err.status,
        );
      }
    }
    try {
      sessionStorage.setItem('flash', 'Tour saved.'); // shown by layout.js
    } catch {
      // storage can be blocked: the list simply opens without a message
    }
    window.location.assign('/admin/tours');
  } catch (err) {
    showError(err instanceof ApiError ? err.message : 'Something went wrong.');
    save.disabled = false;
  }
});

//--------------------- delete ---------------------
if (tourId) {
  const del = $('#delete-tour');
  del.classList.remove('hidden');
  del.classList.add('inline-flex');
  del.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete tour?',
      message:
        'The tour will be deleted permanently, together with its reviews and bookings. To hide it from the site, mark it as secret instead. This cannot be undone.',
    });
    if (!ok) return;
    try {
      await api(`/tours/${tourId}`, { method: 'DELETE' });
      window.location.assign('/admin/tours');
    } catch (err) {
      showError(err.message);
    }
  });
}

//--------------------- start ---------------------
try {
  if (tourId) {
    const { data } = await api(`/tours/${tourId}`);
    const tour = data.data;
    fill(tour);
    await loadGuides((tour.guides ?? []).map((g) => g.id));
  } else {
    await loadGuides([]);
  }
} catch (err) {
  showError(err.message);
}
