import { normalizePostUrl } from './post-link.js';

const posts = new Map();

chrome.action.onClicked.addListener(tab => {
  const { windowId } = tab;
  const post = normalizePostUrl(tab.url) ?? normalizePostUrl(tab.pendingUrl);
  posts.set(windowId, post);

  // Open synchronously from the toolbar click so Chrome sees the user gesture.
  void chrome.sidePanel.open({ windowId }).catch(error => console.error(error.message));
  void chrome.runtime.sendMessage({ type: 'post-changed', windowId, post }).catch(() => {
    // A newly opened panel will request the post once it has mounted.
  });
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === 'get-post' && sender.url === chrome.runtime.getURL('index.html')) {
    respond({ post: posts.get(message.windowId) ?? null });
  }
});

chrome.windows.onRemoved.addListener(windowId => posts.delete(windowId));
