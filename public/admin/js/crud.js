// Generic list + create/edit dialog + delete for one admin entity.
//
// Page contract (see views/admin/*.pug): #rows (tbody), #pager, #empty,
// #list-error, optional #new-btn and #form-dialog (<dialog>), filter controls
// marked data-filter="<query param>" (the search box is data-filter="q").
//
// cfg: { endpoint, singular, defaultLimit?, row(item)→html, label(item)→string,
//   fields?: [...] | () => [...]   (omit for entities edited on their own page),
//   init?: async () => void        (load select options, once),
//   toBody?(body, mode, item),     (adjust the JSON before it is sent),
//   deleteMessage?(item) }
// field: { name, label, type: text|email|password|number|textarea|select|
//   checkbox|file|static, required?, options?, help?, create?: false,
//   edit?: false, value?(item), step?, min?, max?, autocomplete? }
import { api, ApiError } from './api.js';
import {
  $,
  $$,
  confirmDialog,
  debounce,
  esc,
  renderPager,
  toast,
} from './ui.js';

const INPUT =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-500';

const fieldHtml = (f, item, mode) => {
  const id = `f-${f.name}`;
  const raw = f.value ? f.value(item) : item?.[f.name];
  const value = raw ?? '';
  const required = f.required && mode === 'create' ? ' required' : '';
  const label = `<label for="${id}" class="mb-1 block text-sm font-medium">${esc(f.label)}${f.required ? ' <span class="text-rose-700" aria-hidden="true">*</span>' : ''}</label>`;
  const help = f.help
    ? `<p id="${id}-help" class="mt-1 text-sm text-slate-600">${esc(f.help)}</p>`
    : '';
  const describedBy = f.help ? ` aria-describedby="${id}-help"` : '';
  let control;
  switch (f.type) {
    case 'textarea':
      control = `<textarea id="${id}" name="${f.name}" rows="3" class="${INPUT}"${required}${describedBy}>${esc(value)}</textarea>`;
      break;
    case 'select':
      control = `<select id="${id}" name="${f.name}" class="${INPUT}"${required}${describedBy}>${f.options
        .map(
          (o) =>
            `<option value="${esc(o.value)}"${String(o.value) === String(value) ? ' selected' : ''}>${esc(o.label)}</option>`,
        )
        .join('')}</select>`;
      break;
    case 'checkbox':
      return `<div class="flex items-center gap-2"><input id="${id}" name="${f.name}" type="checkbox" class="h-5 w-5 rounded border-slate-400 text-brand-700"${value === true || (value === '' && f.default) ? ' checked' : ''}${describedBy}><label for="${id}" class="text-sm font-medium">${esc(f.label)}</label></div>${help}`;
    case 'file':
      control = `<input id="${id}" name="${f.name}" type="file" accept="image/*" class="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-medium"${describedBy}>`;
      break;
    case 'static':
      control = `<p id="${id}" class="rounded-lg bg-slate-100 px-3 py-2 text-sm">${esc(value)}</p>`;
      break;
    default: {
      const extra = [
        f.step ? ` step="${f.step}"` : '',
        f.min !== undefined ? ` min="${f.min}"` : '',
        f.max !== undefined ? ` max="${f.max}"` : '',
        f.autocomplete ? ` autocomplete="${f.autocomplete}"` : '',
      ].join('');
      control = `<input id="${id}" name="${f.name}" type="${f.type}" value="${esc(value)}" class="${INPUT}"${required}${extra}${describedBy}>`;
    }
  }
  return `<div>${label}${control}${help}</div>`;
};

export const crudPage = (cfg) => {
  const state = { page: 1, limit: cfg.defaultLimit ?? 20, total: 0, items: [] };
  const rows = $('#rows');
  const dialog = $('#form-dialog');
  const empty = $('#empty');
  const listError = $('#list-error');

  const fieldsNow = () =>
    typeof cfg.fields === 'function' ? cfg.fields() : (cfg.fields ?? []);

  //--------------------- list ---------------------
  const params = () => {
    const p = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
    });
    $$('[data-filter]').forEach((el) => {
      if (el.value !== '') p.set(el.dataset.filter, el.value);
    });
    return p;
  };

  const load = async () => {
    try {
      const res = await api(`${cfg.endpoint}?${params()}`);
      state.items = res.data.data;
      state.total = res.total;
      // The last page vanished (deleted its last row): step back
      if (!state.items.length && state.page > 1) {
        state.page -= 1;
        return load();
      }
      listError.classList.add('hidden');
      rows.innerHTML = state.items.map((item) => cfg.row(item)).join('');
      empty.classList.toggle('hidden', state.items.length > 0);
      renderPager($('#pager'), state, (page) => {
        state.page = page;
        load();
      });
    } catch (err) {
      listError.textContent = err.message;
      listError.classList.remove('hidden');
    }
  };

  const find = (id) => state.items.find((i) => i.id === id);

  //--------------------- dialog ---------------------
  const openForm = (item) => {
    const mode = item ? 'edit' : 'create';
    const fields = fieldsNow().filter((f) => f[mode] !== false);
    const title = `${item ? 'Edit' : 'New'} ${cfg.singular}`;
    dialog.innerHTML = `
      <div class="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h2 id="dialog-title" class="text-lg font-semibold">${esc(title)}</h2>
        <button type="button" data-close class="rounded-lg p-2.5 text-slate-700 hover:bg-slate-100" aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </div>
      <form class="max-h-[75vh] space-y-4 overflow-y-auto px-6 py-5" novalidate>
        <div id="form-error" role="alert" tabindex="-1" class="hidden rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900"></div>
        ${fields.map((f) => fieldHtml(f, item, mode)).join('')}
        <div class="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button type="button" data-close class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">Cancel</button>
          <button type="submit" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">${item ? 'Save changes' : `Create ${esc(cfg.singular)}`}</button>
        </div>
      </form>`;
    dialog.setAttribute('aria-labelledby', 'dialog-title');
    $$('[data-close]', dialog).forEach((b) =>
      b.addEventListener('click', () => dialog.close()),
    );
    const form = $('form', dialog);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(form, fields, item, mode);
    });
    dialog.showModal();
  };

  const collect = (form, fields) => {
    const body = {};
    const files = [];
    fields.forEach((f) => {
      const el = form.elements[f.name];
      if (!el || f.type === 'static') return;
      if (f.type === 'checkbox') body[f.name] = el.checked;
      else if (f.type === 'file') {
        if (el.files[0]) files.push({ name: f.name, file: el.files[0] });
      } else if (el.value !== '') body[f.name] = el.value;
    });
    return { body, files };
  };

  const submit = async (form, fields, item, mode) => {
    const errorBox = $('#form-error', form);
    const submitBtn = $('button[type=submit]', form);
    errorBox.classList.add('hidden');
    submitBtn.disabled = true;
    try {
      let { body, files } = collect(form, fields);
      if (cfg.toBody) body = cfg.toBody(body, mode, item) ?? body;
      const saved = item
        ? await api(`${cfg.endpoint}/${item.id}`, { method: 'PATCH', body })
        : await api(cfg.endpoint, { method: 'POST', body });
      const id = saved.data.data.id;
      // Photos go in a second, multipart request (JSON can't carry files)
      try {
        for (const { name, file } of files) {
          const data = new FormData();
          data.append(name, file);
          await api(`${cfg.endpoint}/${id}`, { method: 'PATCH', body: data });
        }
      } catch (err) {
        // The data is already saved: say so, and show it in the list
        await load();
        throw new ApiError(
          `The ${cfg.singular} was saved, but the file was not: ${err.message}`,
          err.status,
        );
      }
      dialog.close();
      toast(`${cfg.singular} ${item ? 'saved' : 'created'}.`);
      await load();
    } catch (err) {
      errorBox.textContent =
        err instanceof ApiError ? err.message : 'Something went wrong.';
      errorBox.classList.remove('hidden');
      errorBox.focus();
    } finally {
      submitBtn.disabled = false;
    }
  };

  //--------------------- delete ---------------------
  const remove = async (item) => {
    const ok = await confirmDialog({
      title: `Delete ${cfg.singular}?`,
      message:
        cfg.deleteMessage?.(item) ??
        `"${cfg.label(item)}" will be deleted permanently. This cannot be undone.`,
    });
    if (!ok) return;
    try {
      await api(`${cfg.endpoint}/${item.id}`, { method: 'DELETE' });
      toast(`${cfg.singular} deleted.`);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  //--------------------- wiring ---------------------
  rows.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const item = find(btn.dataset.id);
    if (!item) return;
    if (btn.dataset.action === 'edit' && dialog) openForm(item);
    if (btn.dataset.action === 'delete') remove(item);
  });
  const newBtn = $('#new-btn');
  if (newBtn && dialog && cfg.fields) {
    newBtn.addEventListener('click', () => openForm(null));
  }
  const reload = () => {
    state.page = 1;
    load();
  };
  $$('[data-filter]').forEach((el) =>
    el.addEventListener(
      el.tagName === 'INPUT' ? 'input' : 'change',
      el.tagName === 'INPUT' ? debounce(reload) : reload,
    ),
  );

  (async () => {
    try {
      await cfg.init?.();
    } catch (err) {
      toast(err.message, 'error');
    }
    await load();
  })();
};
