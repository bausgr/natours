import { api } from './api.js';
import { $, badge, esc, money } from './ui.js';

const set = (id, html) => {
  $(`#${id}`).innerHTML = html;
};

const none = (cols) =>
  `<tr><td colspan="${cols}" class="px-5 py-4 text-slate-600">Nothing yet.</td></tr>`;

try {
  const { data: s } = await api('/stats');

  set('tours-value', esc(s.tours));
  set('tours-note', `${esc(s.secretTours)} secret`);
  set('users-value', esc(s.users));
  set('users-note', `${esc(s.inactiveUsers)} inactive`);
  set('reviews-value', esc(s.reviews));
  set(
    'reviews-note',
    s.averageRating === null
      ? 'No ratings yet'
      : `Average rating ${esc(s.averageRating)}`,
  );
  set('revenue-value', esc(money(s.revenue)));
  set('revenue-note', `${esc(s.bookings)} bookings`);

  set(
    'recent-bookings',
    s.recentBookings.length
      ? s.recentBookings
          .map(
            (b) => `<tr>
              <td class="px-5 py-3 font-medium">${esc(b.tour.name)}</td>
              <td class="px-5 py-3">${esc(b.user.name)}</td>
              <td class="px-5 py-3">${esc(money(b.price))}</td>
              <td class="px-5 py-3">${b.paid ? badge('Paid', 'green') : badge('Unpaid', 'amber')}</td>
            </tr>`,
          )
          .join('')
      : none(4),
  );

  set(
    'top-tours',
    s.topTours
      .map(
        (t) => `<li class="flex items-center justify-between px-5 py-3">
          <span class="font-medium">${esc(t.name)}</span>
          <span class="text-slate-700"><i class="fa-solid fa-star text-amber-500" aria-hidden="true"></i> ${esc(t.ratingsAverage)} <span class="text-slate-600">(${esc(t.ratingsQuantity)})</span></span>
        </li>`,
      )
      .join(''),
  );

  set(
    'recent-reviews',
    s.recentReviews.length
      ? s.recentReviews
          .map(
            (r) => `<li class="px-5 py-3">
              <p class="font-medium">${esc(r.user.name)} <span class="font-normal text-slate-600">on ${esc(r.tour.name)}${r.rating ? ` · ${esc(r.rating)}/5` : ''}</span></p>
              <p class="mt-1 text-slate-700">${esc(r.review)}</p>
            </li>`,
          )
          .join('')
      : '<li class="px-5 py-4 text-slate-600">Nothing yet.</li>',
  );
} catch (err) {
  const box = $('#stats-error');
  box.textContent = err.message;
  box.classList.remove('hidden');
}
