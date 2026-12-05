/* eslint-disable */
export const showAlert = (type, msg) => {
  hideAlert();
  // Built as DOM nodes with textContent: a message is never parsed as HTML.
  // role="alert" makes screen readers announce it.
  const el = document.createElement('div');
  el.className = `alert alert--${type === 'success' ? 'success' : 'error'}`;
  el.setAttribute('role', 'alert');
  el.textContent = String(msg);
  document.body.prepend(el);
  window.setTimeout(hideAlert, 5000);
};

export const hideAlert = () => {
  const el = document.querySelector('.alert');
  if (el) el.parentElement.removeChild(el);
};
