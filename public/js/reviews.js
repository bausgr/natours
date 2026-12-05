/* eslint-disable */
import axios from 'axios';
import { showAlert } from './alert';
import { errorMessage } from './login';

// Create, edit and delete reviews on the My reviews page.
// All checks (ownership, booked tour, validation) are done by the API.
const send = async (method, url, data, okMessage) => {
  try {
    await axios({ method, url, data });
    showAlert('success', okMessage);
    window.setTimeout(() => location.reload(), 800);
  } catch (err) {
    showAlert('error', errorMessage(err));
  }
};

const values = form => {
  const rating = Number(form.elements.rating.value);
  return { review: form.elements.review.value, rating };
};

export const initMyReviews = () => {
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    const card = e.target.closest('.my-review[data-review-id]');
    if (!btn || !card) return;
    const view = card.querySelector('.my-review__view');
    const form = card.querySelector('.my-review__form');
    const { action } = btn.dataset;
    if (action === 'edit' || action === 'cancel') {
      const editing = action === 'edit';
      view.hidden = editing;
      form.hidden = !editing;
    } else if (action === 'delete') {
      if (confirm('Delete this review?')) {
        send(
          'DELETE',
          `/api/v1/reviews/${card.dataset.reviewId}`,
          undefined,
          'Review deleted'
        );
      }
    }
  });

  document.addEventListener('submit', e => {
    const form = e.target.closest('.my-review__form');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.form === 'new') {
      send(
        'POST',
        '/api/v1/reviews',
        { tour: form.dataset.tourId, ...values(form) },
        'Review saved'
      );
    } else {
      const { reviewId } = form.closest('.my-review').dataset;
      send('PATCH', `/api/v1/reviews/${reviewId}`, values(form), 'Review updated');
    }
  });
};
