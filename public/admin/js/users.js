import { crudPage } from './crud.js';
import { actionButtons, badge, esc } from './ui.js';

const ROLE_TONE = { admin: 'rose', 'lead-guide': 'sky', guide: 'sky', user: 'slate' };
const ROLES = ['user', 'guide', 'lead-guide', 'admin'].map((r) => ({
  value: r,
  label: r,
}));

crudPage({
  endpoint: '/users',
  singular: 'user',
  label: (u) => u.name,
  deleteMessage: (u) =>
    `"${u.name}" will be deleted permanently, together with their reviews and bookings. To keep the data, deactivate the user instead. This cannot be undone.`,
  row: (u) => `
    <tr>
      <td class="px-5 py-3">
        <div class="flex items-center gap-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
            <img src="/img/users/${esc(u.photo)}" alt="" class="h-full w-full object-cover" loading="lazy" width="36" height="36">
          </span>
          <div class="min-w-0"><p class="truncate font-medium">${esc(u.name)}</p><p class="truncate text-slate-600">${esc(u.email)}</p></div>
        </div>
      </td>
      <td class="px-5 py-3">${badge(u.role, ROLE_TONE[u.role])}</td>
      <td class="px-5 py-3">${u.active ? badge('Active', 'green') : badge('Inactive', 'slate')}</td>
      <td class="px-5 py-3">${actionButtons(u.id, u.name)}</td>
    </tr>`,
  fields: () => [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'off' },
    { name: 'role', label: 'Role', type: 'select', options: ROLES },
    { name: 'active', label: 'Active (can sign in)', type: 'checkbox', default: true },
    {
      name: 'password',
      label: 'Password',
      type: 'password',
      required: true,
      autocomplete: 'new-password',
      help: 'At least 8 characters. When editing, leave empty to keep the current password.',
    },
    {
      name: 'passwordConfirm',
      label: 'Confirm password',
      type: 'password',
      required: true,
      autocomplete: 'new-password',
    },
    { name: 'photo', label: 'Photo', type: 'file', create: false },
  ],
});
