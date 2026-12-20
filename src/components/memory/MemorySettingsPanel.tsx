'use client';

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Tooltip } from '@/components/layout/Tooltip';
import { Popup, PopupButton } from '@/components/ui/popup';
import { Segmented, Select, Switch } from '@/components/settings/kit';
import { localClient, type LocalConfigState } from '@/data/localClient';
import { memoryClient, type MemoryStatusResponse } from '@/data/memoryClient';
import {
  MEMORY_BUDGET_PRESETS,
  MEMORY_BUDGET_PRESET_LABELS,
  MEMORY_PER_MEMORY_RANGE,
  MEMORY_TOKEN_RANGE,
  clampInt,
  clampMemoryBudget,
  type MemoryBudgetPreset,
} from '@/lib/memory/budget';
import type { MemorySettingsState } from '@/lib/memory/types';
import type { MemoryGroupDef } from '@/lib/memory/groups';
import { groupColor } from './memoryUi';

const SAVING_MODES: Array<{ value: MemorySettingsState['saving']; label: string; text: string; color: string }> = [
  { value: 'off', label: 'Off', color: '#94A3B8', text: 'Flowr never saves memories on its own. You can still add and edit them by hand.' },
  { value: 'low', label: 'Low', color: '#60A5FA', text: 'Only when you clearly tell Flowr to remember something — precise, rare, high confidence.' },
  { value: 'default', label: 'Default', color: '#4ADE80', text: 'Useful facts and preferences, reviewed every few turns. Skips small talk and pure task requests.' },
  { value: 'often', label: 'Often', color: '#FBBF24', text: 'After almost every turn where there is something to learn — builds the profile fastest.' },
];

const BUDGET_COLORS: Record<MemoryBudgetPreset, string> = {
  low: '#60A5FA',
  default: '#4ADE80',
  high: '#FBBF24',
  ultra: '#C084FC',
  custom: '#94A3B8',
};

const inputCls =
  'h-8 w-full rounded-[8px] bg-[var(--bone-6)] px-2.5 text-[12.5px] font-normal tabular-nums text-[var(--bone-100)] outline-none transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]';

function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--hover-bg)] disabled:pointer-events-none disabled:opacity-45"
    >
      <span className="min-w-0">
        <span className="block text-[14px] font-medium leading-snug text-[var(--bone-100)]">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</span>
      </span>
      <Switch checked={checked} />
    </button>
  );
}

export function MemorySettingsPanel({
  settings,
  status,
  groups,
  onClose,
  onChanged,
}: {
  settings: MemorySettingsState;
  status: MemoryStatusResponse | null;
  groups: MemoryGroupDef[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [draft, setDraft] = useState<MemorySettingsState>(settings);
  const [localConfig, setLocalConfig] = useState<LocalConfigState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [totalText, setTotalText] = useState(String(settings.total_tokens));
  const [perText, setPerText] = useState(String(settings.per_memory_tokens));
  const [groupName, setGroupName] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<MemoryGroupDef | null>(null);

  useEffect(() => {
    setDraft(settings);
    setTotalText(String(settings.total_tokens));
    setPerText(String(settings.per_memory_tokens));
  }, [settings]);

  useEffect(() => {
    void localClient.getConfig().then(setLocalConfig).catch(() => {});
  }, []);

  const patch = async (next: Partial<MemorySettingsState>) => {
    const merged = { ...draft, ...next };
    setDraft(merged);
    setError(null);
    try {
      await localClient.patchConfig({ memory: next });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save settings');
    }
  };

  const saving = SAVING_MODES.find((m) => m.value === draft.saving) ?? SAVING_MODES[2];

  const modelOptions = (() => {
    const opts: Array<{ value: string; label: string }> = [{ value: 'auto', label: 'Same as chat' }];
    const seen = new Set<string>();
    const add = (provider: string, model: string, prefix = '') => {
      if (!model) return;
      const value = `${provider}::${model}`;
      if (seen.has(value)) return;
      seen.add(value);
      const label = `${prefix}${provider === 'lmstudio' ? 'LM Studio' : provider === 'ollama' ? 'Ollama' : provider === 'openrouter' ? 'OpenRouter' : 'Gemini'} · ${model}`;
      opts.push({ value, label });
    };
    if (localConfig) {
      for (const m of localConfig.local?.ollama?.models ?? []) add('ollama', String(m));
      for (const m of localConfig.local?.lmstudio?.models ?? []) add('lmstudio', String(m));
      if (localConfig.model.provider === 'openrouter') add('openrouter', localConfig.model.model);
      if (localConfig.model.provider === 'gemini') add('gemini', localConfig.model.model);
    }
    if (draft.background_model !== 'auto') add(draft.background_model.provider, draft.background_model.model);
    return opts;
  })();

  const modelValue =
    draft.background_model === 'auto'
      ? 'auto'
      : `${draft.background_model.provider}::${draft.background_model.model}`;
  const modelLabel = modelOptions.find((o) => o.value === modelValue)?.label ?? 'Same as chat';

  const contextWindow = status?.model?.contextWindow ?? 8192;
  const previewTotal = draft.budget_preset === 'custom' ? clampInt(Number(totalText) || MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.max) : draft.total_tokens;
  const previewBudget = clampMemoryBudget(previewTotal, contextWindow, draft.per_memory_tokens);

  const applyPreset = (preset: MemoryBudgetPreset) => {
    if (preset === 'custom') {
      setDraft((d) => ({ ...d, budget_preset: 'custom' }));
      void patch({ budget_preset: 'custom' } as Partial<MemorySettingsState>);
      return;
    }
    const spec = MEMORY_BUDGET_PRESETS[preset];
    setTotalText(String(spec.total));
    setPerText(String(spec.perMemory));
    setError(null);
    setDraft((d) => ({ ...d, budget_preset: preset, total_tokens: spec.total, per_memory_tokens: spec.perMemory }));
    void localClient
      .patchConfig({ memory: { budget_preset: preset } })
      .then(onChanged)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not save budget'));
  };

  const saveCustom = () => {
    const total = clampInt(Number(totalText) || MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.min, MEMORY_TOKEN_RANGE.max);
    const per = clampInt(Number(perText) || MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.min, MEMORY_PER_MEMORY_RANGE.max);
    setTotalText(String(total));
    setPerText(String(per));
    setDraft((d) => ({ ...d, total_tokens: total, per_memory_tokens: per, budget_preset: 'custom' }));
    setError(null);
    void localClient
      .patchConfig({ memory: { budget_preset: 'custom', total_tokens: total, per_memory_tokens: per } })
      .then(onChanged)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not save budget'));
  };

  const addGroup = async () => {
    const name = groupName.trim();
    if (!name) return;
    setGroupBusy(true);
    setError(null);
    try {
      await memoryClient.addGroup(name);
      setGroupName('');
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add group');
    } finally {
      setGroupBusy(false);
    }
  };

  const removeGroup = async (g: MemoryGroupDef) => {
    setGroupBusy(true);
    setError(null);
    try {
      await memoryClient.removeGroup(g.id || g.name);
      setConfirmRemove(null);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove group');
    } finally {
      setGroupBusy(false);
    }
  };

  return (
    <Popup
      title="Memory settings"
      description="How Flowr learns, how much it remembers and which model reviews your conversations."
      onClose={onClose}
      width={690}
      bodyClassName="max-h-[58vh] space-y-4 overflow-y-auto pr-1"
      actions={
        <PopupButton variant="secondary" onClick={onClose}>
          Done
        </PopupButton>
      }
    >
      <section className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)]">
        <div className="px-4 py-3.5">
          <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Memory saving</div>
          <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{saving.text}</p>
          <div className="mt-3">
            <Segmented<MemorySettingsState['saving']>
              ariaLabel="Memory saving"
              value={draft.saving}
              onChange={(v) => void patch({ saving: v })}
              options={SAVING_MODES.map((m) => ({ value: m.value, label: m.label, color: m.color }))}
            />
          </div>
        </div>
        <ToggleRow
          title="Ask before saving"
          description="Flowr proposes new memories in Pending and waits for you to approve, edit or discard them."
          checked={draft.ask_before}
          onChange={(v) => void patch({ ask_before: v })}
          disabled={draft.saving === 'off'}
        />
        <ToggleRow
          title="Suggest related memories"
          description="When relevant: pull in memories that match the current message, not only Always included ones."
          checked={draft.suggest_related}
          onChange={(v) => void patch({ suggest_related: v })}
        />
      </section>

      <section className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)]">
        <div className="px-4 py-3.5">
          <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Background model</div>
          <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
            Reviews conversations after replies. Same as chat is free locally; a paid API model gets a tiny extra call per review (a few thousand input tokens).
          </p>
          <div className="mt-2.5">
            <Select
              value={modelValue}
              onChange={(v) => {
                if (v === 'auto') void patch({ background_model: 'auto' });
                else {
                  const [provider, ...rest] = v.split('::');
                  const model = rest.join('::');
                  void patch({ background_model: { provider: provider as MemorySettingsState['background_model'] extends infer T ? T extends { provider: infer P } ? P : never : never, model } });
                }
              }}
              options={modelOptions}
              ariaLabel="Background model"
              className="w-full"
            />
          </div>
          <div className="mt-1.5 text-[11.5px] font-normal text-[var(--bone-35)]">Current: {modelLabel}</div>
        </div>
      </section>

      <section className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)]">
        <div className="px-4 py-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Memory budget</div>
            <div className="text-[12px] font-medium tabular-nums text-[var(--bone-70)]">
              {fmt(previewBudget.effective)} tokens effective
            </div>
          </div>
          <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
            How much memory Flowr may add to a conversation. Presets set both the total and the per-memory size; Custom lets you type your own.
          </p>
          <div className="mt-3">
            <Segmented<MemoryBudgetPreset>
              ariaLabel="Memory budget preset"
              value={draft.budget_preset}
              onChange={applyPreset}
              options={MEMORY_BUDGET_PRESET_LABELS.map((o) => ({ ...o, color: BUDGET_COLORS[o.value] }))}
            />
          </div>
          {draft.budget_preset === 'custom' ? (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-normal text-[var(--bone-60)]">Total memory tokens</span>
                <input
                  aria-label="Total memory tokens"
                  type="number"
                  min={MEMORY_TOKEN_RANGE.min}
                  max={MEMORY_TOKEN_RANGE.max}
                  value={totalText}
                  onChange={(e) => setTotalText(e.target.value)}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-normal text-[var(--bone-60)]">Per memory tokens</span>
                <input
                  aria-label="Per memory tokens"
                  type="number"
                  min={MEMORY_PER_MEMORY_RANGE.min}
                  max={MEMORY_PER_MEMORY_RANGE.max}
                  value={perText}
                  onChange={(e) => setPerText(e.target.value)}
                  className={inputCls}
                />
              </label>
              <div className="col-span-2 flex justify-end">
                <button
                  type="button"
                  onClick={saveCustom}
                  className="inline-flex h-8 items-center justify-center rounded-[8px] bg-[var(--surface-nested-hover)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)]"
                >
                  Apply custom budget
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2.5 text-[12px] font-normal tabular-nums text-[var(--bone-60)]">
              {fmt(draft.total_tokens)} total · {fmt(draft.per_memory_tokens)} per memory
            </div>
          )}
          <div className="mt-2.5 rounded-[10px] bg-[var(--bone-3)] px-3 py-2 text-[11.5px] leading-[1.5] text-[var(--bone-60)]">
            {previewBudget.clamped ? (
              <>
                Clamped to <span className="font-medium text-[var(--bone-90)]">{fmt(previewBudget.effective)} tokens</span> on this{' '}
                {fmt(previewBudget.contextWindow)}-token model — Flowr keeps at least 60% of the window for instructions, history and the reply. Your setting stays saved.
              </>
            ) : (
              <>
                Fits this {fmt(previewBudget.contextWindow)}-token model. Flowr never uses more than 40% of a model&apos;s context window for memories ({fmt(previewBudget.safetyLimit)} tokens here); up to {fmt(previewBudget.coreLimit)} can be Always included.
              </>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-[16px] border border-[var(--bone-10)] bg-[var(--bone-2)]">
        <div className="px-4 py-3.5">
          <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">Groups</div>
          <p className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">
            Groups organise memories on this page. Removing a group moves its memories to Other.
          </p>
          <div className="mt-2 flex flex-col">
            {groups.map((g) => {
              const color = groupColor(g.name, groups);
              const isOther = g.id === 'other' || g.name.toLowerCase() === 'other';
              const confirming = confirmRemove?.id === g.id;
              if (confirming) {
                return (
                  <div key={g.id || g.name} className="flex min-h-9 items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-[var(--bone-80)]">
                      Remove “{g.name}”? Its memories move to Other.
                    </span>
                    <button
                      type="button"
                      disabled={groupBusy}
                      onClick={() => setConfirmRemove(null)}
                      className="inline-flex h-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-2.5 text-[12px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-40"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={groupBusy}
                      onClick={() => void removeGroup(g)}
                      className="inline-flex h-7 shrink-0 items-center justify-center rounded-[8px] bg-[#c2493f] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#cc554b] disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                );
              }
              return (
                <div key={g.id || g.name} className="group flex min-h-9 items-center gap-2.5 py-0.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-normal text-[var(--bone-80)]">{g.name}</span>
                  {isOther ? (
                    <span className="px-1 text-[11px] text-[var(--bone-35)]">Fallback</span>
                  ) : (
                    <Tooltip content={`Remove group ${g.name}`}>
                      <button
                        type="button"
                        aria-label={`Remove group ${g.name}`}
                        disabled={groupBusy}
                        onClick={() => setConfirmRemove(g)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--bone-50)] transition-colors hover:bg-[#E5484D]/10 hover:text-[#E0796F] disabled:opacity-35"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <input
              aria-label="New group name"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addGroup();
              }}
              placeholder="Add a group — e.g. Travel, Reading"
              maxLength={40}
              className={inputCls}
            />
            <button
              type="button"
              onClick={() => void addGroup()}
              disabled={groupBusy || !groupName.trim()}
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-10)] px-3 text-[12.5px] font-medium text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-15)] disabled:opacity-40"
            >
              Add group
            </button>
          </div>
        </div>
      </section>

      {error && <div className="px-1 text-[12px] leading-relaxed text-[#E0796F]">{error}</div>}
    </Popup>
  );
}
