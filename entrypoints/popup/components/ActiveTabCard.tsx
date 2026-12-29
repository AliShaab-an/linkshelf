import { LinkFavicon } from '@/entrypoints/sidepanel/components/SavedLinkCard';

interface ActiveTabCardProps {
  title: string;
  domain: string;
  faviconUrl?: string;
  isEligible: boolean;
}

export function ActiveTabCard({ title, domain, faviconUrl, isEligible }: ActiveTabCardProps) {
  return (
    <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
      {isEligible && <span className="mt-0.5"><LinkFavicon link={{ domain, faviconUrl }} /></span>}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 wrap-anywhere text-left text-sm font-semibold leading-snug" dir="auto" title={title}>{title}</p>
        {isEligible
          ? <p className="mt-0.5 truncate text-xs text-slate-600" title={domain}>{domain}</p>
          : <p className="mt-1 text-sm text-slate-600">Chrome doesn’t allow LinkShelf to park this page. Open a website, or use the sidebar for your saved links.</p>}
      </div>
    </div>
  );
}
