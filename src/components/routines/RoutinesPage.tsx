'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { SearchField } from '@/components/ui/search-field';
import { RoutinesPanel } from './RoutinesPanel';

/** Top-level Routines page — scheduled prompts Flowr runs on its own. */
export function RoutinesPage() {
  const [query, setQuery] = useState('');
  const [createNonce, setCreateNonce] = useState(0);

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <div className="flowr-settings-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1080px] px-10 py-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.01em] text-[var(--bone-100)]">Routines</h1>
              <p className="mt-1.5 text-[13.5px] leading-[1.5] text-[var(--bone-60)]">Scheduled prompts Flowr runs on its own — every hour, every morning, or at a set time.</p>
            </div>
          </header>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <SearchField
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search routines…"
              aria-label="Search routines"
              className="min-w-0 flex-1"
            />
            <button
              type="button"
              onClick={() => setCreateNonce((n) => n + 1)}
              className="btn-pop inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[8px] bg-[var(--brand-blue)] px-2.5 text-[13.5px] font-medium text-white transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              New routine
            </button>
          </div>

          <RoutinesPanel query={query} createNonce={createNonce} />
        </div>
      </div>
    </div>
  );
}

export default RoutinesPage;
