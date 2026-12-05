import { crudPage } from './crud.js';
import { loadOptions } from './api.js';
import { actionButtons, esc } from './ui.js';

let tourOptions = [];
let userOptions = [];
const nameOf = (options, id) =>
  options.find((o) => o.value === id)?.label ?? id;

const excerpt = (text, n = 90) =>
  text.length > n ? `${text.slice(0, n)}…` : text;

crudPage({
  endpoint: '/reviews',
  singular: 'review',
  label: (r) => excerpt(r.review, 40),
  deleteMessage: () =>
    "This review will be deleted permanently and the tour's rating is recalculated. This cannot be undone.",
  init: async () => {
    [tourOptions, userOptions] = await Promise.all([
      loadOptions('/tours', (t) => t.name, 'fields=name&sort=name'),
      loadOptions('/users', (u) => `${u.name} (${u.email})`, 'sort=name'),
    ]);
  },
  row: (r) => `
    <tr>
      <td class="max-w-md px-5 py-3">${esc(excerpt(r.review))}</td>
      <td class="px-5 py-3 font-medium">${esc(nameOf(tourOptions, r.tour))}</td>
      <td class="px-5 py-3">${esc(r.user?.name ?? '')}</td>
      <td class="px-5 py-3">${r.rating ?? '–'}</td>
      <td class="px-5 py-3">${actionButtons(r.id, 'review')}</td>
    </tr>`,
  fields: () => [
    {
      name: 'tour',
      label: 'Tour',
      type: 'select',
      options: tourOptions,
      required: true,
      create: true,
      edit: false,
    },
    {
      name: 'user',
      label: 'Author',
      type: 'select',
      options: userOptions,
      required: true,
      edit: false,
    },
    {
      name: 'tourName',
      label: 'Tour',
      type: 'static',
      create: false,
      value: (r) => nameOf(tourOptions, r.tour),
    },
    {
      name: 'userName',
      label: 'Author',
      type: 'static',
      create: false,
      value: (r) => r.user?.name,
    },
    { name: 'review', label: 'Review', type: 'textarea', required: true },
    {
      name: 'rating',
      label: 'Rating (1–5)',
      type: 'number',
      step: '0.1',
      min: 1,
      max: 5,
    },
  ],
});
