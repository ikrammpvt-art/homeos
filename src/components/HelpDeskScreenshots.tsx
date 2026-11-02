import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { prepareScreenshot, screenshotLink } from '../services/helpdeskService';
import { SCREENSHOTS_PER_MESSAGE, SCREENSHOT_WARNING, screenshotFileProblem } from '../utils/helpdesk';

export interface PendingShot { id: string; blob: Blob; preview: string }

/** Turns picked or pasted files into ready-to-upload screenshots, respecting the per-message limit. */
export async function addShots(files: File[], current: PendingShot[]): Promise<{ shots: PendingShot[]; problem: string }> {
  const shots = [...current];
  let problem = '';
  for (const file of files) {
    if (shots.length >= SCREENSHOTS_PER_MESSAGE) { problem = `You can add up to ${SCREENSHOTS_PER_MESSAGE} screenshots per message.`; break; }
    const bad = screenshotFileProblem(file);
    if (bad) { problem = bad; continue; }
    try {
      const blob = await prepareScreenshot(file);
      shots.push({ id: crypto.randomUUID(), blob, preview: URL.createObjectURL(blob) });
    } catch (err) {
      problem = err instanceof Error ? err.message : 'This picture could not be added.';
    }
  }
  return { shots, problem };
}

export const releaseShots = (shots: PendingShot[]) => shots.forEach(s => URL.revokeObjectURL(s.preview));

/** Pictures pasted with Ctrl+V anywhere in the form. */
export const pastedImages = (e: React.ClipboardEvent): File[] =>
  Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));

/** "Add screenshot" button, thumbnails with Remove, and the privacy warning. */
export const ScreenshotPicker: React.FC<{
  shots: PendingShot[];
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
  problem?: string;
}> = ({ shots, onAdd, onRemove, disabled, problem }) => {
  const input = useRef<HTMLInputElement | null>(null);
  const full = shots.length >= SCREENSHOTS_PER_MESSAGE;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={disabled || full} onClick={() => input.current?.click()}
          className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 cursor-pointer">
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
          Add screenshot
        </button>
        <span className="text-xs text-slate-600 dark:text-slate-400">or paste with Ctrl+V. Up to {SCREENSHOTS_PER_MESSAGE}.</span>
        <input ref={input} type="file" accept="image/*" multiple hidden
          onChange={e => { onAdd(Array.from(e.target.files || [])); e.target.value = ''; }} />
      </div>
      {shots.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Screenshots to send">
          {shots.map((s, i) => (
            <li key={s.id} className="relative">
              <img src={s.preview} alt={`Screenshot ${i + 1}`} className="w-24 h-24 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
              <button type="button" onClick={() => onRemove(s.id)} aria-label={`Remove screenshot ${i + 1}`}
                className="absolute -top-2 -right-2 w-11 h-11 flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 cursor-pointer">
                <span className="w-7 h-7 flex items-center justify-center rounded-full bg-slate-900 text-white border-2 border-white dark:border-slate-900"><X className="w-4 h-4" aria-hidden="true" /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shots.length > 0 && <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">{SCREENSHOT_WARNING}</p>}
      {problem && <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-400">{problem}</p>}
    </div>
  );
};

/** Thumbnails of screenshots already on a message. Links are fetched only when shown and expire in 5 minutes. */
export const MessageScreenshots: React.FC<{ paths: string[] }> = ({ paths }) => {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const key = paths.join('|');
  useEffect(() => {
    let alive = true;
    Promise.all(paths.map(async p => [p, await screenshotLink(p)] as const))
      .then(pairs => { if (alive) setLinks(Object.fromEntries(pairs)); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!paths.length) return null;
  if (failed) return <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Screenshots could not be loaded.</p>;
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Screenshots">
      {paths.map((p, i) => (
        <li key={p}>
          {links[p] ? (
            <a href={links[p]} target="_blank" rel="noopener noreferrer" className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
              <img src={links[p]} alt={`Screenshot ${i + 1}, opens full size`} className="w-24 h-24 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
            </a>
          ) : <span className="block w-24 h-24 rounded-lg bg-slate-100 dark:bg-slate-800" aria-label="Loading screenshot" />}
        </li>
      ))}
    </ul>
  );
};
