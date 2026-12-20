import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CDPSession } from '@playwright/test';
import { chromium, expect, test } from '@playwright/test';

const extensionPath = fileURLToPath(new URL('../dist-extension', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
const post = 'https://x.com/example/status/42';
const sourceUrl = post + '/video/1?s=20';
const video = readFileSync(new URL('./fixtures/preview.mp4', import.meta.url));
const audio = Buffer.from('ID3 test audio');
const mp3 = { quality: '320kbps', url: 'mp3:' + post };
const bestVideo = { quality: '720p', url: 'https://video.twimg.com/second.mp4' };
const smallVideo = { quality: '360p', url: 'https://video.twimg.com/second-360.mp4' };
const first = { id: 'first', title: 'First clip', options: [bestVideo] };
const second = { id: 'second', title: 'Second clip', playlistIndex: 3, options: [bestVideo, smallVideo, mp3] };

// Playwright does not expose the Chrome side panel as a Page. Attach to its own DevTools target.
async function connectPanel(cdp: CDPSession, targetId: string, onRequest: (request: PanelRequest) => void) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  let sequence = 0;
  const pending = new Map<number, (message: PanelMessage) => void>();
  cdp.on('Target.receivedMessageFromTarget', event => {
    if (event.sessionId !== sessionId) return;
    const message: PanelMessage = JSON.parse(event.message);
    if (message.id !== undefined) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
    if (message.method === 'Fetch.requestPaused') onRequest(message.params);
  });

  const send = async (method: string, params: object = {}) => {
    const id = ++sequence;
    const response = new Promise<PanelMessage>(resolve => pending.set(id, resolve));
    await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
    const message = await response;
    if (message.error) throw new Error(message.error.message);
    return message.result;
  };

  const evaluate = async (expression: string) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, userGesture: true,
    });
    if (exceptionDetails) throw new Error(result.description);
    return result.value;
  };
  return { send, evaluate };
}

interface PanelRequest {
  requestId: string;
  request: { url: string; method: string; postData?: string; headers: Record<string, string> };
}

interface PanelMessage {
  id?: number;
  method?: string;
  params?: PanelRequest;
  error?: { message: string };
  result?: { result: { value: unknown; description?: string }; exceptionDetails?: object };
}

test('the Chrome side panel prefills, previews, renames and saves the selected clip', async ({ browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The extension runs in desktop Chrome.');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [
      '--disable-extensions-except=' + extensionPath,
      '--load-extension=' + extensionPath,
      '--enable-unsafe-extension-debugging',
      '--host-resolver-rules=MAP ' + new URL(manifest.host_permissions[0]).hostname + ' ~NOTFOUND',
    ],
  });
  const downloadsPath = await mkdtemp(path.join(tmpdir(), 'xstream-downloads-'));
  let finishNavigation: () => void;
  const navigationHeld = new Promise<void>(resolve => { finishNavigation = resolve; });

  try {
    await context.route(sourceUrl, async route => {
      await navigationHeld;
      await route.fulfill({ contentType: 'text/html', body: '<title>X post</title>' });
    });
    const source = context.pages()[0];
    await source.bringToFront();
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const extensionId = await worker.evaluate(() => new URL(self.location.href).hostname);
    const cdp = await context.browser().newBrowserCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadsPath, eventsEnabled: true });
    const sourceTab = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos
      .find(target => target.url === source.url());
    expect(sourceTab).toBeDefined();

    // Hold the response so the toolbar is clicked before Chrome commits the X URL.
    const requestStarted = source.waitForRequest(sourceUrl);
    const navigation = source.goto(sourceUrl).catch(error => error);
    await requestStarted;
    expect(source.url()).toBe('about:blank');
    await cdp.send('Extensions.triggerAction', { id: extensionId, targetId: sourceTab.targetId });

    const panelUrl = 'chrome-extension://' + extensionId + '/index.html';
    let panelTargetId: string | undefined;
    await expect.poll(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'page' }] });
      panelTargetId = targetInfos.find(target => target.url === panelUrl)?.targetId;
      return panelTargetId;
    }).toBeTruthy();

    const mediaRequests: URL[] = [];
    const extractions: string[] = [];
    let checks = 0;
    let failedRequest: unknown;
    const panel = await connectPanel(cdp, panelTargetId, event => {
      void serve(event).catch(error => { failedRequest = error; });
    });
    await panel.send('Fetch.enable', { patterns: [{ urlPattern: manifest.host_permissions[0] }] });
    await panel.send('Page.reload');

    async function serve({ requestId, request }: PanelRequest) {
      const url = new URL(request.url);
      let body: Buffer;
      let status = 200;
      const headers: Record<string, string> = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type',
        'Content-Type': 'application/json',
      };
      if (request.method === 'OPTIONS') {
        headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
        body = Buffer.alloc(0);
      } else if (url.pathname === '/health') {
        checks += 1;
        status = checks === 1 ? 503 : 200;
        body = Buffer.from(JSON.stringify({ status: 'ok', service: 'xstream-backend' }));
      } else if (url.pathname === '/api/video') {
        extractions.push(request.postData ?? '');
        body = Buffer.from(JSON.stringify({ ...first, clips: [first, second] }));
      } else {
        mediaRequests.push(url);
        if (url.pathname === '/api/preview') {
          headers['Content-Type'] = 'video/mp4';
          const range = Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'range')?.[1];
          const bounds = range?.match(/^bytes=(\d+)-(\d*)$/);
          const start = bounds ? Number(bounds[1]) : 0;
          const end = bounds?.[2] ? Math.min(Number(bounds[2]), video.length - 1) : video.length - 1;
          headers['Accept-Ranges'] = 'bytes';
          if (bounds) {
            status = 206;
            headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + video.length;
          }
          body = video.subarray(start, end + 1);
        } else if (url.searchParams.get('url')?.startsWith('mp3:')) {
          headers['Content-Type'] = 'audio/mpeg';
          body = audio;
        } else {
          headers['Content-Type'] = 'video/mp4';
          headers['Content-Disposition'] = 'attachment; filename="Panel demo.mp4"';
          body = video;
        }
      }
      await panel.send('Fetch.fulfillRequest', {
        requestId, responseCode: status, body: body.toString('base64'),
        responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
      });
    }

    const suggestedNames = new Map<string, string>();
    const completed: Array<{ guid: string; state: string }> = [];
    cdp.on('Browser.downloadWillBegin', ({ guid, suggestedFilename }) => suggestedNames.set(guid, suggestedFilename));
    cdp.on('Browser.downloadProgress', event => {
      if (event.state !== 'inProgress') completed.push(event);
    });

    await expect.poll(() => panel.evaluate('document.querySelector("#post")?.value')).toBe(post);
    expect(source.url()).toBe('about:blank');
    finishNavigation();
    expect(await navigation).not.toBeInstanceOf(Error);
    expect(source.url()).toBe(sourceUrl);
    expect(context.pages()).toEqual([source]);
    expect(extractions).toEqual([]);
    await panel.evaluate('document.querySelector("button[type=submit]").click()');
    await expect.poll(() => panel.evaluate('document.querySelector("form [role=status]")?.textContent'))
      .toBe('Connecting to the downloader…');
    await expect.poll(() => panel.evaluate('document.querySelector("#clip")?.options.length'), { timeout: 14_000 }).toBe(2);
    expect(checks).toBe(2);
    expect(extractions.map(value => JSON.parse(value))).toEqual([{ url: post, include_mp3: true }]);

    await panel.evaluate(`(() => {
      const clip = document.querySelector('#clip');
      clip.value = '1';
      clip.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await expect.poll(() => panel.evaluate('document.querySelector("section h2")?.textContent')).toBe('Second clip');
    expect(mediaRequests).toEqual([]);
    await panel.evaluate(`document.querySelector('[aria-label="Play preview"]').click()`);
    await expect.poll(() => panel.evaluate('document.querySelector("video")?.readyState ?? 0')).toBeGreaterThan(1);
    await panel.evaluate(`(() => {
      const player = document.querySelector('video');
      player.pause();
      player.currentTime = 2.5;
    })()`);
    await expect.poll(() => panel.evaluate(`(() => {
      const player = document.querySelector('video');
      return !player.seeking && Math.abs(player.currentTime - 2.5) < 0.1;
    })()`)).toBe(true);
    expect(mediaRequests[0].searchParams.get('url')).toBe(bestVideo.url);

    await panel.evaluate(`(() => {
      document.querySelectorAll('summary').forEach(summary => summary.click());
      const field = document.querySelector('details input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Panel demo');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await panel.evaluate(`Array.from(document.querySelectorAll('a')).find(link => link.textContent.includes('360p')).click()`);
    await expect.poll(() => completed.length).toBe(1);
    expect(completed[0].state).toBe('completed');
    expect(suggestedNames.get(completed[0].guid)).toBe('Panel demo.mp4');
    expect(await readFile(path.join(downloadsPath, 'Panel demo.mp4'))).toEqual(video);
    expect(Object.fromEntries(mediaRequests.find(url => url.searchParams.get('url') === smallVideo.url).searchParams)).toEqual({
      url: smallVideo.url, post_url: post, clip_id: second.id, quality: smallVideo.quality, filename: 'Panel demo',
    });

    await panel.evaluate(`Array.from(document.querySelectorAll('button')).find(button => button.textContent.includes('Download MP3')).click()`);
    await expect.poll(() => completed.length).toBe(2);
    expect(completed[1].state).toBe('completed');
    expect(suggestedNames.get(completed[1].guid)).toBe('Panel demo.mp3');
    expect(await readFile(path.join(downloadsPath, 'Panel demo.mp3'))).toEqual(audio);
    expect(Object.fromEntries(mediaRequests.find(url => url.searchParams.get('url') === mp3.url).searchParams)).toEqual({
      url: mp3.url, clip_id: second.id, clip_index: '3',
    });
    expect(failedRequest).toBeUndefined();
    expect(context.pages()).toEqual([source]);
    expect(source.url()).toBe(sourceUrl);
  } finally {
    finishNavigation();
    await context.close();
    await rm(downloadsPath, { recursive: true, force: true });
  }
});
