import { fileURLToPath } from 'node:url';
import { chromium, expect, test } from '@playwright/test';

const extensionPath = fileURLToPath(new URL('../extension', import.meta.url));
const post = 'https://x.com/example/status/42';
const sourceUrl = post + '/video/1?s=20';

test('the Chrome toolbar action opens a prefilled XStream page', async ({ baseURL, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The extension runs in desktop Chrome.');

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [
      '--disable-extensions-except=' + extensionPath,
      '--load-extension=' + extensionPath,
      '--enable-unsafe-extension-debugging',
      '--host-resolver-rules=MAP xstream-v1.vercel.app ~NOTFOUND',
    ],
  });

  try {
    await context.route(/^https:\/\//, route => route.abort());
    await context.route('https://x.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>X post</title>' }));

    const source = context.pages()[0];
    await source.goto(sourceUrl);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = await worker.evaluate(localOrigin => {
      const { tabs } = (globalThis as unknown as {
        chrome: { tabs: { create: (options: { url: string }) => Promise<unknown> } };
      }).chrome;
      const createTab = tabs.create.bind(tabs);
      tabs.create = options => {
        // The first navigation of an extension-created tab can precede route interception.
        const destination = new URL(options.url);
        if (destination.origin !== 'https://xstream-v1.vercel.app') {
          throw new Error('Unexpected XStream origin: ' + destination.origin);
        }
        return createTab({ ...options, url: localOrigin + destination.pathname + destination.search + destination.hash });
      };
      return new URL(self.location.href).hostname;
    }, baseURL);
    await context.route('**/health', route => route.fulfill({ json: { status: 'ok', service: 'xstream-backend' } }));
    const cdp = await context.browser().newBrowserCDPSession();
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const sourceTab = targetInfos.find(target => target.url === source.url());
    expect(sourceTab).toBeDefined();

    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      cdp.send('Extensions.triggerAction', { id: extensionId, targetId: sourceTab.targetId }),
    ]);
    await expect(opened).toHaveURL(baseURL + '/#' + new URLSearchParams({ post }).toString());
    await expect(opened.getByRole('textbox', { name: 'X post link' })).toHaveValue(post);
  } finally {
    await context.close();
  }
});
