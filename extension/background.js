import { normalizePostUrl } from './post-link.js';

chrome.action.onClicked.addListener(tab => {
  const destination = new URL('https://xstream-v1.vercel.app/');
  const post = normalizePostUrl(tab.url ?? '');
  if (post) {
    destination.hash = new URLSearchParams({ post }).toString();
  }
  return chrome.tabs.create({ url: destination.href });
});
