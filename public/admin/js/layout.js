// Shell behaviour: off-canvas sidebar below lg, Escape closes it, sign out.
import { $, toast } from './ui.js';

// A message left by the previous page (e.g. "Tour saved." before a redirect)
try {
  const flash = sessionStorage.getItem('flash');
  if (flash) {
    sessionStorage.removeItem('flash');
    toast(flash);
  }
} catch {
  // storage can be blocked: no message
}

const sidebar = $('#sidebar');
const backdrop = $('#backdrop');
const toggle = $('#menu-toggle');

const setOpen = (open) => {
  sidebar.classList.toggle('hidden', !open);
  sidebar.classList.toggle('flex', open);
  backdrop.classList.toggle('hidden', !open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
};

toggle.addEventListener('click', () =>
  setOpen(toggle.getAttribute('aria-expanded') !== 'true'),
);
backdrop.addEventListener('click', () => setOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    setOpen(false);
    toggle.focus();
  }
});

$('#logout').addEventListener('click', async () => {
  try {
    await fetch('/api/v1/users/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } finally {
    window.location.assign('/login');
  }
});
