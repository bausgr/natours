// Tours are edited on their own page (tour-form.js); this is the list.
import { crudPage } from './crud.js';
import { badge, esc, money } from './ui.js';

const DIFF_TONE = { easy: 'green', medium: 'amber', difficult: 'rose' };

crudPage({
  endpoint: '/tours',
  singular: 'tour',
  label: (t) => t.name,
  deleteMessage: (t) =>
    `"${t.name}" will be deleted permanently, together with its reviews and bookings. To hide it from the site, mark it as secret instead. This cannot be undone.`,
  row: (t) => `
    <tr>
      <td class="px-5 py-3">
        <p class="font-medium">${esc(t.name)}</p>
        <p class="text-slate-600">${esc(t.duration)} days · up to ${esc(t.maxGroupSize)} people</p>
      </td>
      <td class="px-5 py-3">${badge(t.difficulty, DIFF_TONE[t.difficulty])}</td>
      <td class="px-5 py-3">${money(t.price)}${t.priceDiscount ? `<span class="block text-slate-600">discount ${money(t.priceDiscount)}</span>` : ''}</td>
      <td class="px-5 py-3">${esc(t.ratingsAverage)} <span class="text-slate-600">(${esc(t.ratingsQuantity)})</span></td>
      <td class="px-5 py-3">${t.secretTour ? badge('Secret', 'slate') : badge('Public', 'green')}</td>
      <td class="px-5 py-3">
        <div class="flex justify-end">
          <a href="/admin/tours/${encodeURIComponent(t.id)}/edit" class="rounded-lg p-2.5 text-slate-700 hover:bg-slate-100" aria-label="Edit ${esc(t.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i></a>
          <button type="button" data-action="delete" data-id="${esc(t.id)}" class="rounded-lg p-2.5 text-rose-700 hover:bg-rose-50" aria-label="Delete ${esc(t.name)}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
        </div>
      </td>
    </tr>`,
});
