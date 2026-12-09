export const PASSWORD_SETUP_PATH = '/ustaw-haslo';

export function createPasswordSetupLink(origin, username, code) {
  const url = new URL(PASSWORD_SETUP_PATH, origin);
  url.hash = new URLSearchParams({ login: username, kod: code }).toString();
  return url.href;
}

export function readPasswordSetupLink(location, history) {
  if (location.pathname !== PASSWORD_SETUP_PATH || !location.hash) return null;

  const params = new URLSearchParams(location.hash.slice(1));
  const username = params.get('login')?.trim();
  const code = params.get('kod');

  // Keep the credential out of the address bar and client-side monitoring.
  history.replaceState(history.state, '', location.pathname + location.search);

  return username && /^[a-f0-9]{32}$/i.test(code ?? '') ? { username, code } : null;
}
