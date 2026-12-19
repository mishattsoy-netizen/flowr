"use client";

import { useStore } from '@/data/store';

export function TodayOverviewWidget() {
  const _store = useStore(state => state);

  return (
    <div className="bg-[var(--bone-2)] group/widget px-5 pb-5 pt-4 border border-[var(--bone-10)] h-full flex flex-col">
      <h3 className="text-sm font-semibold mb-4 text-foreground">Today Overview</h3>
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
        Nothing scheduled for today.
      </div>
    </div>
  );
}
