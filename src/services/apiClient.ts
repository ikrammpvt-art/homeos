export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith('/api/')) return fetch(input, init);
  const headers = new Headers(init.headers);
  const token = localStorage.getItem('homoeo_jwt_token');
  if (token && !headers.has('Authorization') && !url.startsWith('/api/auth/')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}
