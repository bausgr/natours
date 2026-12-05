import { crudPage } from './crud.js';
import { loadOptions } from './api.js';
import { actionButtons, badge, esc, formatDate, money } from './ui.js';

let tourOptions = [];
let userOptions = [];

crudPage({
  endpoint: '/bookings',
  singular: 'booking',
  label: (b) => `${b.tour?.name ?? 'tour'} for ${b.user?.name ?? 'user'}`,
  init: async () => {
    [tourOptions, userOptions] = await Promise.all([
      loadOptions('/tours', (t) => t.name, 'fields=name&sort=name'),
      loadOptions('/users', (u) => `${u.name} (${u.email})`, 'sort=name'),
    ]);
  },
  row: (b) => `
    <tr>
      <td class="px-5 py-3 font-medium">${esc(b.tour?.name ?? '')}</td>
      <td class="px-5 py-3"><p>${esc(b.user?.name ?? '')}</p><p class="text-slate-600">${esc(b.user?.email ?? '')}</p></td>
      <td class="px-5 py-3">${money(b.price)}</td>
      <td class="px-5 py-3">${b.paid ? badge('Paid', 'green') : badge('Unpaid', 'amber')}</td>
      <td class="px-5 py-3">${formatDate(b.createdAt)}</td>
      <td class="px-5 py-3">${actionButtons(b.id, 'booking')}</td>
    </tr>`,
  fields: () => [
    { name: 'tour', label: 'Tour', type: 'select', options: tourOptions, required: true, edit: false },
    { name: 'user', label: 'User', type: 'select', options: userOptions, required: true, edit: false },
    { name: 'tourName', label: 'Tour', type: 'static', create: false, value: (b) => b.tour?.name },
    { name: 'userName', label: 'User', type: 'static', create: false, value: (b) => b.user?.name },
    { name: 'price', label: 'Price ($)', type: 'number', step: '0.01', min: 0, required: true },
    { name: 'paid', label: 'Paid', type: 'checkbox', default: true },
  ],
});
