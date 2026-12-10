// Share sheet / download helpers (small, loaded with the app).

export type ShareResult = 'shared' | 'downloaded' | 'cancelled';

/** iPad/iPhone: share sheet (-> "In GoodNotes öffnen"). Elsewhere: download. */
export async function shareOrDownload(files: File[], preferShare = true): Promise<ShareResult> {
  if (preferShare && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
      // fall through to download
    }
  }
  for (const f of files) download(f);
  return 'downloaded';
}

export function download(file: File | Blob, name?: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name ?? (file as File).name ?? 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const canShareFiles = () =>
  typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [new File(['x'], 'x.goodnotes')] });

export function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}
