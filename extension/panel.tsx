/// <reference types="chrome" />
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '../components/Button';
import { DownloadCard } from '../components/DownloadCard';
import { fetchTweetMetadata, waitForBackend } from '../services/api';
import type { VideoClip } from '../types';
import { normalizePostUrl } from './post-link.js';
import './panel.css';

function Panel() {
  const [post, setPost] = useState<string | null>();

  useEffect(() => {
    let active = true;
    let windowId: number | undefined;
    let receivedUpdate = false;
    const onMessage = (message: { type: string; windowId: number; post: string | null }) => {
      if (message.type === 'post-changed' && windowId === message.windowId) {
        receivedUpdate = true;
        setPost(message.post);
      }
    };
    chrome.runtime.onMessage.addListener(onMessage);
    void (async () => {
      try {
        const current = await chrome.windows.getCurrent();
        windowId = current.id;
        const currentPost = await chrome.runtime.sendMessage({ type: 'get-post', windowId });
        if (active && !receivedUpdate) setPost(currentPost?.post ?? null);
      } catch {
        if (active && !receivedUpdate) setPost(null);
      }
    })();
    void waitForBackend().catch(() => {
      // The form reports backend startup failures when the user requests a video.
    });

    return () => {
      active = false;
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, []);

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <header className="glass-card panel-brand flex w-fit max-w-full items-center gap-2 py-2 pl-2 pr-4">
        <img src="icons/xstream-32.png" alt="" width={28} height={28} />
        <h1 className="text-lg font-bold">XStream</h1>
      </header>
      {post === undefined ? <p role="status">Opening XStream…</p> : <Downloader key={post} initialPost={post} />}
    </main>
  );
}

function Downloader({ initialPost }: { initialPost: string | null }) {
  const [input, setInput] = useState(initialPost ?? '');
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'extracting'>('idle');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ post: string; clips: VideoClip[] }>();
  const [clipIndex, setClipIndex] = useState(0);
  const fullSite = new URL('https://xstream-v1.vercel.app/');
  const inputPost = normalizePostUrl(input.trim());
  if (inputPost) fullSite.hash = new URLSearchParams({ post: inputPost }).toString();

  const findVideo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase !== 'idle') return;
    setError('');
    if (!inputPost) {
      setError('Enter a valid X or Twitter post link.');
      return;
    }

    setResult(undefined);
    setClipIndex(0);
    setPhase('connecting');
    try {
      await waitForBackend();
      setPhase('extracting');
      const data = await fetchTweetMetadata(inputPost);
      setResult({ post: inputPost, clips: data.clips?.length ? data.clips : [data] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not find the video. Try again.');
    } finally {
      setPhase('idle');
    }
  };

  const clip = result?.clips[clipIndex];
  return (
    <>
      <form onSubmit={findVideo} className="glass-card space-y-3 p-3">
        <label htmlFor="post" className="block text-sm font-semibold">X post link</label>
        <input
          id="post"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste an X post link"
          value={input}
          onChange={event => setInput(event.target.value)}
          disabled={phase !== 'idle'}
          className="panel-field min-h-11 w-full rounded-full border px-4 text-sm placeholder:text-slate-600 focus-visible:outline-slate-900"
        />
        <Button type="submit" fullWidth isLoading={phase !== 'idle'} className="panel-action">Find video</Button>
        {phase !== 'idle' && (
          <p role="status" className="text-sm text-slate-600">
            {phase === 'connecting' ? 'Connecting to the downloader…' : 'Finding video…'}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </form>

      {result && clip && (
        <div className="panel-results space-y-3">
          {result.clips.length > 1 && (
            <div className="glass-card panel-clip flex items-center gap-3 p-2">
              <label htmlFor="clip" className="pl-1 text-sm font-semibold">Clip</label>
              <select id="clip" value={clipIndex} onChange={event => setClipIndex(Number(event.target.value))}
                className="panel-field min-h-10 min-w-0 flex-1 rounded-full border px-3 text-sm focus-visible:outline-slate-900">
                {result.clips.map((item, index) => <option key={item.id} value={index}>Clip {index + 1} of {result.clips.length}</option>)}
              </select>
            </div>
          )}
          <DownloadCard key={`${clipIndex}:${clip.id}`} data={clip} postUrl={result.post}
            clipNumber={result.clips.length > 1 ? clipIndex + 1 : undefined} focusOnMount={false} />
        </div>
      )}

      <footer className="space-y-2 text-xs leading-relaxed text-slate-600">
        <a href={fullSite.href} target="_blank" rel="noreferrer" className="font-semibold text-slate-800 underline underline-offset-2">Open full site</a>
        <p>Use XStream for media you own or have permission to save.</p>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Panel />);
