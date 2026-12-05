// Small UI helpers shared by the admin pages. No inline handlers anywhere.

// Escape a value before it goes into innerHTML (every API value must pass here).
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [
  ...root.querySelectorAll(selector),
];

export const debounce = (fn, ms = 300) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
};

const TONES = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/30',
  amber: 'bg-amber-50 text-amber-900 ring-amber-600/30',
  slate: 'bg-slate-100 text-slate-800 ring-slate-500/30',
  rose: 'bg-rose-50 text-rose-800 ring-rose-600/30',
  sky: 'bg-sky-50 text-sky-900 ring-sky-600/30',
};
export const badge = (text, tone = 'slate') =>
  `<span class="rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone] ?? TONES.slate}">${esc(text)}</span>`;

export const money = (n) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);

export const formatDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-GB') : '';

export const initials = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

// Toast in the #toast live region (role=status)
export const toast = (message, kind = 'success') => {
  const host = $('#toast');
  if (!host) return;
  const el = document.createElement('div');
  const colors =
    kind === 'error'
      ? 'bg-rose-700 text-white'
      : 'bg-slate-900 text-white';
  el.className = `rounded-lg px-4 py-3 text-sm shadow-lg ${colors}`;
  el.textContent = message;
  host.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 8000 : 4000);
};

// Promise<boolean>: a modal confirmation (native <dialog>: Escape = cancel,
// focus stays inside, and returns to the opener afterwards).
export const confirmDialog = ({
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Delete',
}) =>
  new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.innerHTML = `
      <div class="p-6">
        <h2 id="confirm-title" class="text-lg font-semibold">${esc(title)}</h2>
        <p class="mt-2 text-sm text-slate-700">${esc(message)}</p>
        <div class="mt-6 flex justify-end gap-3">
          <button type="button" data-cancel class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">Cancel</button>
          <button type="button" data-ok class="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800">${esc(confirmLabel)}</button>
        </div>
      </div>`;
    document.body.append(dialog);
    let result = false;
    $('[data-cancel]', dialog).addEventListener('click', () => dialog.close());
    $('[data-ok]', dialog).addEventListener('click', () => {
      result = true;
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.showModal();
    $('[data-cancel]', dialog).focus();
  });

// Pager: "1–20 of 57" + Previous / Next
export const renderPager = (el, { page, limit, total }, onPage) => {
  if (!el) return;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  const pages = Math.max(1, Math.ceil(total / limit));
  const btn =
    'rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:text-slate-500 disabled:hover:bg-white';
  el.innerHTML = `
    <p class="text-sm text-slate-600">${from}–${to} of ${total}</p>
    <div class="flex gap-2">
      <button type="button" data-page="${page - 1}" class="${btn}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
      <button type="button" data-page="${page + 1}" class="${btn}" ${page >= pages ? 'disabled' : ''}>Next</button>
    </div>`;
  el.querySelectorAll('button[data-page]').forEach((b) =>
    b.addEventListener('click', () => onPage(Number(b.dataset.page))),
  );
};

export const actionButtons = (id, label, { edit = true } = {}) => `
  <div class="flex justify-end">
    ${
      edit
        ? `<button type="button" data-action="edit" data-id="${esc(id)}" class="rounded-lg p-2.5 text-slate-700 hover:bg-slate-100" aria-label="Edit ${esc(label)}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>`
        : ''
    }
    <button type="button" data-action="delete" data-id="${esc(id)}" class="rounded-lg p-2.5 text-rose-700 hover:bg-rose-50" aria-label="Delete ${esc(label)}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
  </div>`;
