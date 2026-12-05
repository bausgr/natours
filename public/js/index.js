/* eslint-disable */
import '@babel/polyfill';
import { login, logout, resetPassword, signup } from './login';
import { displayMap } from './leaflet';
import { updateSettings } from './updateSettings';
import { bookTour } from './stripe';
import { initMyReviews } from './reviews';
import { showAlert } from './alert';

// DOM ELEMENTS
const leafletMap = document.getElementById('map');
const loginForm = document.querySelector('.form--login');
const logoutBtn = document.querySelector('.nav__el--logout');
const userDataForm = document.querySelector('.form-user-data');
const userPassordForm = document.querySelector('.form-user-password');
const bookBtn = document.getElementById('book-tour');
const signupForm = document.querySelector('.form--signup');
const resetForm = document.querySelector('.form--reset-password');

if (leafletMap) {
  const locations = JSON.parse(leafletMap.dataset.locations);
  displayMap(locations);
}

if (loginForm) {
  loginForm.addEventListener('submit', e => {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    login(email, password);
  });
}

if (signupForm) {
  signupForm.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.querySelector('.btn--signup');
    btn.disabled = true;
    btn.textContent = 'Creating...';
    await signup(
      document.getElementById('name').value,
      document.getElementById('email').value,
      document.getElementById('password').value,
      document.getElementById('password-confirm').value
    );
    btn.disabled = false;
    btn.textContent = 'Sign up';
  });
}

if (resetForm) {
  resetForm.addEventListener('submit', e => {
    e.preventDefault();
    const { token } = resetForm.dataset;
    const password = document.getElementById('password').value;
    const passwordConfirm = document.getElementById('password-confirm').value;
    resetPassword(token, password, passwordConfirm);
  });
}

if (logoutBtn) {
  logoutBtn.addEventListener('click', logout);
}

if (userDataForm) {
  userDataForm.addEventListener('submit', async e => {
    e.preventDefault();
    const form = new FormData();
    form.append('name', document.getElementById('name').value);
    form.append('email', document.getElementById('email').value);
    // needed only when the e-mail address changes
    form.append(
      'passwordCurrent',
      document.getElementById('email-password').value
    );
    form.append('photo', document.getElementById('photo').files[0]);

    await updateSettings(form, 'data');
    document.getElementById('email-password').value = '';
  });
}

if (userPassordForm) {
  userPassordForm.addEventListener('submit', async e => {
    e.preventDefault();
    document.querySelector('.btn--save-password').textContent = 'Updating...';
    const passwordCurrent = document.getElementById('password-current').value;
    const password = document.getElementById('password').value;
    const passwordConfirm = document.getElementById('password-confirm').value;

    await updateSettings(
      { passwordCurrent, password, passwordConfirm },
      'password'
    );

    document.getElementById('password-current').value = '';
    document.getElementById('password').value = '';
    document.getElementById('password-confirm').value = '';
    document.querySelector('.btn--save-password').textContent = 'Save password';
  });
}

if (bookBtn) {
  bookBtn.addEventListener('click', async e => {
    e.target.textContent = 'Processing...';
    // const tourId = e.target.dataset.tourId;
    const { tourId } = e.target.dataset;
    await bookTour(tourId);
  });
}

if (document.querySelector('.my-reviews')) {
  initMyReviews();
}

// Back from Stripe Checkout (the booking is created by the webhook)
if (new URLSearchParams(location.search).get('payment') === 'success') {
  showAlert(
    'success',
    'Payment received! Your booking appears below in a moment (reload if it is missing).'
  );
}
