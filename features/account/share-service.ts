import type { AccountState } from '@/domain/account';
import { buildShareContent, shareableLinkCount } from '@/domain/shared-collections';
import type { LinkShelfDatabase } from '@/domain/schemas';
import type { AccountStore } from '@/storage/account-store';
import { AccountApiError } from './account-api';
import { CloudUnauthorizedError } from './cloud-api';
import type { ShareApi, SharedCollectionSummary } from './share-api';

export type ShareView =
  | { status: 'unavailable' }
  | { status: 'signed_out' }
  | {
    status: 'ready';
    entitled: boolean;
    shares: SharedCollectionSummary[];
    projects: Array<{ id: string; name: string; linkCount: number }>;
  };

export type ShareResult<T = object> =
  | ({ success: true; shares: ShareView } & T)
  | { success: false; shares?: ShareView; error: { message: string } };

export interface ShareServiceOptions {
  accounts: AccountStore;
  api: ShareApi | null;
  readDatabase: () => Promise<LinkShelfDatabase>;
  onUnauthorized: () => Promise<unknown>;
}

const FEATURE = 'shared_collections';

/** Publish projects as read-only public snapshots. Network access stays in the worker. */
export function createShareService({ accounts, api, readDatabase, onUnauthorized }: ShareServiceOptions) {
  type SignedIn = Extract<AccountState, { status: 'signed_in' }>;

  async function view(account: SignedIn): Promise<ShareView> {
    const [shares, database] = await Promise.all([api!.list(account.token), readDatabase()]);
    return {
      status: 'ready',
      entitled: account.profile.entitlements[FEATURE] === true,
      shares,
      projects: database.projects.map(project => ({ id: project.id, name: project.name, linkCount: shareableLinkCount(database, project.id) })),
    };
  }

  async function act<T extends object>(step: (account: SignedIn) => Promise<T>): Promise<ShareResult<T>> {
    if (!api) return { success: true, shares: { status: 'unavailable' } } as ShareResult<T>;
    const state = await accounts.get();
    if (state.status !== 'signed_in') return { success: true, shares: { status: 'signed_out' } } as ShareResult<T>;
    try {
      const result = await step(state);
      return { success: true, shares: await view(state), ...result } as ShareResult<T>;
    } catch (error) {
      if (error instanceof CloudUnauthorizedError) {
        await onUnauthorized().catch(() => undefined);
        return { success: false, shares: { status: 'signed_out' }, error: { message: error.message } };
      }
      const message = error instanceof AccountApiError || error instanceof Error ? error.message : 'LinkShelf could not complete this sharing action.';
      const shares = await view(state).catch(() => undefined);
      return { success: false, ...(shares ? { shares } : {}), error: { message } };
    }
  }

  return {
    state: () => act(async () => ({})),

    /** Share a project, or refresh its shared copy at the same link. */
    share: (input: { projectId: string; includeNotes: boolean; expiresInDays?: number | null }) =>
      act<{ shared: SharedCollectionSummary }>(async (account) => {
        const content = buildShareContent(await readDatabase(), input.projectId, input.includeNotes);
        if (!content) throw new Error('That project no longer exists.');
        if (content.items.length === 0) throw new Error('This project has no saved links to share.');
        const shared = await api!.share(account.token, { projectId: input.projectId, includeNotes: input.includeNotes, expiresInDays: input.expiresInDays, content });
        return { shared };
      }),

    stop: (id: string) => act(async (account) => {
      await api!.stop(account.token, id);
      return {};
    }),
  };
}

export type ShareService = ReturnType<typeof createShareService>;
