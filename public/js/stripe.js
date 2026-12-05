/* eslint-disable */
import axios from 'axios';
import { showAlert } from './alert';
import { errorMessage } from './login';

// The server creates the Checkout session (price from the database) and
// answers with Stripe's hosted payment page URL; the browser just goes there.
// The booking itself is created later by the signed Stripe webhook.
export const bookTour = async tourId => {
  try {
    const res = await axios({
      method: 'POST',
      url: `/api/v1/bookings/checkout-session/${tourId}`
    });
    window.location.assign(res.data.session.url);
  } catch (err) {
    showAlert('error', errorMessage(err));
    const btn = document.getElementById('book-tour');
    if (btn) btn.textContent = 'Book tour now!';
  }
};
