import type { NativeBookmarkResult } from '@/messaging/contracts';
import { Icon } from './ui/Icon';
import { buttonClass } from './ui/styles';

interface NativeBookmarkCardProps {
  cardId?: string;
  bookmark: NativeBookmarkResult;
  isOpening: boolean;
  onOpen: () => void;
}

export function NativeBookmarkCard({
  cardId,
  bookmark,
  isOpening,
  onOpen,
}: NativeBookmarkCardProps) {
  let domain = bookmark.url;
  try {
    domain = new URL(bookmark.url).hostname;
  } catch {
    // Chrome supplied the URL; showing it unchanged is the safest fallback.
  }

  return (
    <article id={cardId} className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white py-1.5 ps-3 pe-1.5">
      <Icon name="bookmark" className="size-5 shrink-0 text-blue-700" />
      <div className="min-w-0 flex-1 py-1">
        <h3 className="line-clamp-2 wrap-anywhere text-left text-sm font-semibold leading-snug text-slate-900" dir="auto">{bookmark.title}</h3>
        <p className="mt-0.5 truncate text-xs text-slate-600">{domain}</p>
      </div>
      <button type="button" className={buttonClass('quiet', 'shrink-0')} aria-label={isOpening ? undefined : 'Open Chrome bookmark'}
        disabled={isOpening} onClick={onOpen}>
        {isOpening ? 'Opening…' : 'Open'}
      </button>
    </article>
  );
}
