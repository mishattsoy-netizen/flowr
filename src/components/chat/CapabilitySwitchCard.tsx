'use client';

import { PRESET_META, type AgentPresetId, type CapabilityRequest } from '@/lib/agent/presets';
import { cn } from '@/lib/utils';

/**
 * In-chat card shown when the agent asked for a capability the current chat preset
 * does not have (`request_capability`). One click switches this chat to a preset
 * that enables it; the user can then retry their request.
 */
export function CapabilitySwitchCard({
  request,
  onSwitch,
}: {
  request: CapabilityRequest;
  onSwitch: (preset: AgentPresetId) => void;
}) {
  return (
    <div className="w-fit max-w-full rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-card)] px-3.5 py-3">
      <p className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">{request.hint}</p>
      <p className="mt-1 text-[12.5px] font-normal leading-snug text-[var(--bone-60)]">
        Switch this chat&apos;s agent, then send your request again.
      </p>
      {request.switch.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {request.switch.map((id, i) => (
            <button
              key={id}
              type="button"
              onClick={() => onSwitch(id)}
              className={cn(
                'flex h-8 items-center justify-center rounded-[8px] px-3 text-[13px] font-medium transition-colors',
                i === request.switch.length - 1 ? 'btn-pop bg-[var(--brand-blue)] text-white hover:brightness-110' : 'bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]',
              )}
            >
              Switch this chat to {PRESET_META[id].label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
