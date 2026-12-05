// fetch wrapper for /api/v1/admin. Same origin, so the browser sends the jwt
// cookie and an Origin header, which the server's CSRF check accepts.
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// body: a JSON object, or a FormData (file uploads)
export const api = async (path, { method = 'GET', body } = {}) => {
  const options = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) {
    options.body = body; // the browser sets the multipart boundary
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`/api/v1/admin${path}`, options);
  if (res.status === 401) {
    window.location.assign('/login');
    throw new ApiError('Please sign in again.', 401);
  }
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      json.message || 'Something went wrong. Please try again.',
      res.status,
    );
  }
  return json;
};

// [{ value, label }] for a <select>, from a list endpoint (max 100 rows)
export const loadOptions = async (path, labelOf, query = '') => {
  const res = await api(`${path}?limit=100&${query}`);
  return res.data.data.map((item) => ({
    value: item.id,
    label: labelOf(item),
  }));
};
