const postHost = /^(?:(?:www|m|mobile)\.)?(?:x\.com|twitter\.com)$/;
const postPath = /^\/(?:(i\/web|[a-z0-9_]+)\/status|statuses)\/(\d{1,20})(?:\/(?:video|photo)\/\d+)?\/?$/i;

// The unpacked extension and the website use the same validation and canonical URL.
export function normalizePostUrl(value) {
  if (typeof value !== 'string') return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    !postHost.test(url.hostname) ||
    url.username || url.password || url.port
  ) {
    return null;
  }

  const match = url.pathname.match(postPath);
  return match ? 'https://x.com/' + (match[1] ?? 'i/web') + '/status/' + match[2] : null;
}
