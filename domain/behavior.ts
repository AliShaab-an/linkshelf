import { z } from 'zod';

/** What a click on the LinkShelf toolbar icon does. */
export const ToolbarActionSchema = z.enum(['popup', 'sidebar', 'manager', 'park-tab', 'park-window']);
export type ToolbarAction = z.infer<typeof ToolbarActionSchema>;

export const AddressDisplaySchema = z.enum(['none', 'domain', 'full']);
export type AddressDisplay = z.infer<typeof AddressDisplaySchema>;

export const CopyFormatSchema = z.enum(['rich', 'title-url', 'url', 'markdown']);
export type CopyFormat = z.infer<typeof CopyFormatSchema>;

export const BEHAVIOR_STORAGE_KEY = 'linkshelfBehavior';

/**
 * How LinkShelf behaves in this browser. Kept under its own key, apart from the library: these choices
 * depend on the computer, so they are not synced, exported or backed up. Each field falls back to its
 * default on its own, so one unreadable value never resets the others.
 */
export const BehaviorSchema = z.object({
  toolbarAction: ToolbarActionSchema.catch('popup'),
  /** Items in the menu shown when right-clicking a web page. The toolbar icon always has its own menu. */
  pageMenu: z.boolean().catch(true),
  /** What one-click parking does with a page that is already saved. */
  duplicates: z.enum(['skip', 'park']).catch('skip'),
  startup: z.enum(['nothing', 'manager']).catch('nothing'),
  openLink: z.enum(['switch', 'stay']).catch('switch'),
  openGroup: z.enum(['current', 'new-window']).catch('current'),
  addressDisplay: AddressDisplaySchema.catch('domain'),
  copyFormat: CopyFormatSchema.catch('title-url'),
});
export type Behavior = z.infer<typeof BehaviorSchema>;

export const DEFAULT_BEHAVIOR: Behavior = BehaviorSchema.parse({});

export function parseBehavior(value: unknown): Behavior {
  const parsed = BehaviorSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_BEHAVIOR;
}

/** An address without the parts nobody reads: the scheme, `www.` and a final slash. */
export function readableUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
}

/** The line under a link's title, or an empty string when the person chose to show only titles. */
export function addressLine(link: { url: string; domain: string }, display: AddressDisplay): string {
  if (display === 'none') return '';
  return display === 'full' ? readableUrl(link.url) : link.domain;
}
