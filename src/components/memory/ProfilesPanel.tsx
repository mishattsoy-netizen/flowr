'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Eye, RotateCcw, Trash2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/Skeleton';
import { Popup, PopupButton } from '@/components/ui/popup';
import { SearchField } from '@/components/ui/search-field';
import { Tooltip } from '@/components/layout/Tooltip';
import { vaultClient, type ProfileAction, type ProfileInfo } from '@/data/vaultClient';
import { readUiCache, writeUiCache } from '@/lib/ui/swrCache';

/** Shared cache key: MemoryPage reads it for the Profiles tab count. */
export const PROFILES_CACHE_KEY = 'profiles.list';

/**
 * Profiles panel — self-contained list of per-topic context dossiers.
 * Renders with no props: loads profiles from the vault, supports search, archive/restore,
 * view (body popup) and remove (danger confirm). Used by the Memory page.
 */

const ICON_BUTTON =
  'inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--bone-35)] transition-colors duration-150 ease-out ' +
  'hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] ' +
  'disabled:pointer-events-none disabled:opacity-50';

const SECONDARY_BUTTON =
  'inline-flex h-7 items-center justify-center gap-1.5 rounded-[8px] border border-[var(--bone-10)] bg-transparent px-2.5 text-[11.5px] font-medium leading-none text-[var(--bone-90)] ' +
  'transition-colors duration-150 ease-out hover:bg-[var(--hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] disabled:pointer-events-none disabled:opacity-50';

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-[5px] bg-[var(--bone-6)] px-1.5 text-[10.5px] font-medium uppercase leading-none tracking-[0.04em] text-[var(--bone-60)]">
      {children}
    </span>
  );
}

function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1">
      {tags.slice(0, 4).map((t) => (
        <span key={t} className="rounded-[5px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--bone-60)]">
          {t}
        </span>
      ))}
    </div>
  );
}

function formatProfileDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function matchesQuery(q: string, ...parts: Array<string | null | undefined>): boolean {
  if (!q) return true;
  return parts.filter(Boolean).join(' ').toLowerCase().includes(q);
}

function ProfileCard({
  profile,
  busy,
  onView,
  onArchive,
  onRemove,
}: {
  profile: ProfileInfo;
  busy: boolean;
  onView: () => void;
  onArchive: () => void;
  onRemove: () => void;
}) {
  const archived = profile.status === 'archived';
  const updated = formatProfileDate(profile.updated);
  return (
    <div
      className={cn(
        'flex flex-col rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4 transition-colors duration-150 ease-out hover:border-[var(--bone-15)]',
        archived && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[14px] font-medium leading-snug text-[var(--bone-100)]">{profile.name}</span>
            {archived ? <Badge>Archived</Badge> : null}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] leading-none text-[var(--bone-35)]">profiles/{profile.slug}</div>
        </div>
        <Tooltip content="Remove profile">
          <button
            type="button"
            aria-label={`Remove profile ${profile.name}`}
            disabled={busy}
            onClick={onRemove}
            className={ICON_BUTTON}
          >
            <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
          </button>
        </Tooltip>
      </div>
      <p className="mt-2.5 flex-1 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
        {profile.description || 'No description.'}
      </p>
      <TagList tags={profile.tags} />
      <div className="mt-3.5 flex items-center justify-between gap-2">
        <span className="text-[11px] leading-none text-[var(--bone-35)]">
          {updated ? `Updated ${updated}` : `${profile.chars.toLocaleString()} chars`}
        </span>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onView} className={SECONDARY_BUTTON}>
            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
            View
          </button>
          <button type="button" disabled={busy} onClick={onArchive} className={SECONDARY_BUTTON}>
            {archived ? <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />}
            {archived ? 'Restore' : 'Archive'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProfilesPanel({ query: externalQuery }: { query?: string } = {}) {
  const [query, setQuery] = useState('');
  // Paint the last known list immediately; the effect below refreshes it silently.
  const [profiles, setProfiles] = useState<ProfileInfo[] | null>(
    () => readUiCache<ProfileInfo[]>(PROFILES_CACHE_KEY),
  );
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState<string | null>(null);
  const [removingProfile, setRemovingProfile] = useState<ProfileInfo | null>(null);
  const [viewingProfile, setViewingProfile] = useState<ProfileInfo | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const p = await vaultClient.listProfiles();
        if (!alive) return;
        setProfiles(p.profiles);
        writeUiCache(PROFILES_CACHE_KEY, p.profiles);
        window.dispatchEvent(new CustomEvent('flowr:profiles-updated', { detail: p.profiles.length }));
        setProfileError(null);
      } catch (e) {
        if (!alive) return;
        setProfileError(e instanceof Error ? e.message : "Couldn't load profiles.");
        setProfiles([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // The Memory page's blue "New profile" button dispatches this event.
  useEffect(() => {
    const onNew = async () => {
      setProfileBusy('__new__');
      setProfileError(null);
      try {
        const res = await vaultClient.profileAction({ action: 'create', slug: 'new-profile' });
        setProfiles(res.profiles);
        writeUiCache(PROFILES_CACHE_KEY, res.profiles);
        window.dispatchEvent(new CustomEvent('flowr:profiles-updated', { detail: res.profiles.length }));
        const created = res.profiles.find((p) => p.slug === res.slug);
        if (created) setViewingProfile(created);
      } catch (e) {
        setProfileError(e instanceof Error ? e.message : 'Could not create a profile.');
      } finally {
        setProfileBusy(null);
      }
    };
    window.addEventListener('flowr:new-profile', onNew);
    return () => window.removeEventListener('flowr:new-profile', onNew);
  }, []);

  const runProfile = useCallback(async (slug: string, action: ProfileAction) => {
    setProfileBusy(slug);
    setProfileError(null);
    try {
      const res = await vaultClient.profileAction({ action, slug });
      setProfiles(res.profiles);
      writeUiCache(PROFILES_CACHE_KEY, res.profiles);
      window.dispatchEvent(new CustomEvent('flowr:profiles-updated', { detail: res.profiles.length }));
      return true;
    } catch (e) {
      setProfileError(e instanceof Error ? e.message : 'Something went wrong.');
      return false;
    } finally {
      setProfileBusy(null);
    }
  }, []);

  // The Memory page keeps one search bar in the header across all tabs and feeds it down here.
  const q = (externalQuery ?? query).trim().toLowerCase();

  const shownProfiles = useMemo(
    () => (profiles ?? []).filter((p) => matchesQuery(q, p.name, p.slug, p.description, p.status, ...p.tags)),
    [profiles, q],
  );

  const confirmRemoveProfile = useCallback(async () => {
    if (!removingProfile) return;
    const target = removingProfile;
    const done = await runProfile(target.slug, 'remove');
    if (done) setRemovingProfile(null);
  }, [removingProfile, runProfile]);

  return (
    <>
      <section className="mt-8">
        <div className="mb-3 flex items-baseline justify-between px-4">
          <div className="text-[17px] font-semibold text-[var(--bone-90)]">Profiles</div>
          <div className="text-[12px] text-[var(--bone-35)]">
            {(profiles ?? []).length} total · context for ongoing projects
          </div>
        </div>
        {externalQuery === undefined ? (
          <div className="mb-3 px-4">
            <SearchField
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search profiles…"
              aria-label="Search profiles"
              className="max-w-[280px]"
            />
          </div>
        ) : null}
        {profileError ? (
          <div role="alert" className="danger-soft mx-4 mb-3 inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
            {profileError}
          </div>
        ) : null}
        {profiles === null ? (
          <div className="grid grid-cols-2 gap-3" aria-busy="true" aria-label="Loading profiles">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-4"
              >
                <Skeleton className="h-4 w-1/2 rounded-[6px]" />
                <Skeleton className="mt-2 h-3 w-1/3 rounded-[6px]" />
                <Skeleton className="mt-3 h-3 w-full rounded-[6px]" />
                <Skeleton className="mt-1.5 h-3 w-4/5 rounded-[6px]" />
                <div className="mt-4 flex justify-end gap-1.5">
                  <Skeleton className="h-7 w-16 rounded-[8px]" />
                  <Skeleton className="h-7 w-20 rounded-[8px]" />
                </div>
              </div>
            ))}
          </div>
        ) : shownProfiles.length === 0 ? (
          <div className="mx-4 rounded-[16px] border border-dashed border-[var(--bone-12)] bg-[var(--bone-2)] px-5 py-5 text-[12.5px] leading-[1.55] text-[var(--bone-60)]">
            {q
              ? 'No profiles match this search.'
              : 'No profiles yet. When you start talking about a project, business, hobby, school subject or freelance job that will come back, Flowr keeps a context profile for it in profiles/ — then it remembers the details without bloating memory.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {shownProfiles.map((p) => (
              <ProfileCard
                key={p.slug}
                profile={p}
                busy={profileBusy !== null}
                onView={() => setViewingProfile(p)}
                onArchive={() => void runProfile(p.slug, p.status === 'archived' ? 'restore' : 'archive')}
                onRemove={() => setRemovingProfile(p)}
              />
            ))}
          </div>
        )}
      </section>

      {viewingProfile ? (
        <Popup
          icon={<Users strokeWidth={1.75} />}
          title={viewingProfile.name}
          description={
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] text-[var(--bone-35)]">profiles/{viewingProfile.slug}</span>
                {viewingProfile.status === 'archived' ? <Badge>Archived</Badge> : null}
                {formatProfileDate(viewingProfile.updated) ? (
                  <span className="text-[11px] text-[var(--bone-35)]">
                    Updated {formatProfileDate(viewingProfile.updated)}
                  </span>
                ) : null}
              </div>
              {viewingProfile.description ? (
                <p className="text-[12.5px] leading-[1.55] text-[var(--bone-60)]">{viewingProfile.description}</p>
              ) : null}
              <div className="max-h-[46vh] overflow-y-auto whitespace-pre-wrap rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-3.5 text-[12.5px] leading-[1.6] text-[var(--bone-90)]">
                {viewingProfile.body || 'This profile has no body yet.'}
              </div>
            </div>
          }
          actions={
            <PopupButton variant="primary" onClick={() => setViewingProfile(null)}>
              Close
            </PopupButton>
          }
          onClose={() => setViewingProfile(null)}
          width={620}
        />
      ) : null}

      {removingProfile ? (
        <Popup
          tone="danger"
          icon={<Trash2 strokeWidth={1.75} />}
          title={`Remove “${removingProfile.name}”?`}
          description={
            <>
              This deletes <span className="font-mono text-[12px]">profiles/{removingProfile.slug}</span> from your
              vault. Archive it instead if you might come back to this project.
            </>
          }
          actions={
            <>
              <PopupButton onClick={() => setRemovingProfile(null)} disabled={profileBusy !== null}>
                Cancel
              </PopupButton>
              <PopupButton variant="danger" onClick={() => void confirmRemoveProfile()} disabled={profileBusy !== null}>
                {profileBusy ? 'Removing…' : 'Remove'}
              </PopupButton>
            </>
          }
          onClose={() => setRemovingProfile(null)}
          width={440}
        />
      ) : null}
    </>
  );
}
