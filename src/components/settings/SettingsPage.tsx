"use client";

import { useStore } from '@/data/store';
import { TelegramConnector } from './TelegramConnector';
import { User, Monitor, Zap, Settings as SettingsIcon, Sparkles, FolderOpen, Sun, Moon, Trash2, RefreshCw } from 'lucide-react';
import { useEffect, useState, useCallback, type ComponentType } from 'react';
import { cn } from '@/lib/utils';
import ProfileSection from '@/components/profile/ProfileSection';
import UsagePanel from '@/components/settings/UsagePanel';
import { useAuth } from '@/components/AuthProvider';
import AISettingsSection from '@/components/settings/AISettingsSection';
import { useTheme } from '@/components/ThemeProvider';
import { SettingsTab } from '@/components/modals/SettingsModal';
import { Toggle } from '@/components/ui/Toggle';

export function ClearCacheButton() {
  const [cleared, setCleared] = useState(false);

  const handleClear = useCallback(() => {
    try {
      localStorage.removeItem('flowr-storage');
      setCleared(true);
      setTimeout(() => {
        window.location.reload();
      }, 1200);
    } catch (e) {
      console.error('[Settings] Failed to clear cache:', e);
    }
  }, []);

  return (
    <button
      onClick={handleClear}
      className={cn(
        "flex items-center gap-2 px-3 py-1.5 rounded-md text-[13px] font-medium transition-all shrink-0",
        cleared
          ? "bg-green-500/10 text-green-500"
          : "bg-[var(--bone-10)] hover:bg-[var(--bone-15)] text-bone-100"
      )}
    >
      {cleared ? (
        <>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          Refreshing...
        </>
      ) : (
        <>
          <Trash2 className="w-3.5 h-3.5" />
          Clear Cache
        </>
      )}
    </button>
  );
}

export function SettingsPage() {
  const { interfaceSize, setInterfaceSize, isChatTabVisible, setChatTabVisible, isChatNewNoteButtonVisible, setChatNewNoteButtonVisible, openModal, closeModal } = useStore();
  const { user } = useAuth();
  const { theme, setTheme, resolvedTheme } = useTheme();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const tabs: { id: SettingsTab; label: string; icon: ComponentType<{ className?: string, strokeWidth?: number }> }[] = [
    { id: 'general', label: 'General', icon: SettingsIcon },
    { id: 'account', label: 'Account', icon: User },
    { id: 'usage', label: 'Usage', icon: Zap },
    { id: 'ai', label: 'Flowr AI', icon: Sparkles },
    { id: 'connectors', label: 'Connectors', icon: FolderOpen },
  ];

  const inverseScale = interfaceSize === 'small' ? 1.142857 : interfaceSize === 'big' ? 0.888888 : 1;

  return (
    <div
      className="flex bg-background origin-top-left overflow-hidden"
      style={{
        transform: `scale(${inverseScale})`,
        width: `${100 / inverseScale}%`,
        height: `${100 / inverseScale}%`
      }}
    >
      {/* Sidebar */}
      <div className="w-[240px] flex-shrink-0 flex flex-col p-4">
        <div className="px-2 pt-2 pb-4">
          <div className="relative mb-4">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-bone-70">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
            </div>
            <input
              type="text"
              placeholder="Search settings..."
              className="w-full bg-[var(--bone-6)] border border-transparent hover:border-[var(--bone-12)] focus:border-[var(--brand-blue)] focus:shadow-[0_0_0_0.5px_var(--brand-blue)] rounded-md pl-9 pr-3 py-1.5 text-[13px] text-bone-100 placeholder:text-bone-70/50 outline-none transition-colors"
            />
          </div>
          <h2 className="text-[16px] font-medium tracking-tight text-bone-100">Settings</h2>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto scrollbar-none">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as SettingsTab)}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2 rounded-md group text-[14px]",
                  isActive
                    ? "bg-[var(--app-dark)] text-bone-100 font-medium"
                    : "text-bone-70 hover:text-bone-100 hover:bg-[var(--bone-5)]"
                )}
              >
                <Icon className={cn("w-[18px] h-[18px] shrink-0", isActive ? "text-bone-100" : "text-bone-70 group-hover:text-bone-100")} strokeWidth={1.5} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Content */}
      <div className={cn("flex-1 flex flex-col min-w-0 bg-[var(--app-panel)] border-l border-[var(--bone-10)] relative", activeTab === 'usage' ? 'overflow-hidden' : 'overflow-y-auto')}>
        <div className="flex-1 flex flex-col min-h-0 max-w-2xl w-full mx-auto px-12 py-10 pt-16">
          {activeTab === 'general' && (
            <div className="space-y-8">
              <section>
                <h3 className="text-[15px] font-semibold text-[var(--bone-100)]">Preferences</h3>
                <p className="text-[13px] text-[var(--bone-60)] mt-1">
                  Appearance and interface controls for this device.
                </p>

                <div className="mt-5 rounded-2xl bg-[var(--app-dark)] p-4 space-y-0">
                  {/* Appearance */}
                  <div className="flex items-center justify-between py-3 border-b border-[var(--bone-6)]">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Appearance</h4>
                    </div>
                    <div className="relative flex items-center p-[4px] bg-[var(--slider-track)] rounded-[10px] w-[140px]">
                      <div
                        className="absolute top-[4px] bottom-[4px] rounded-[7px] bg-[var(--slider-pill)] transition-all duration-300 ease-out shadow-[var(--slider-pill-shadow)]"
                        style={{
                          width: 'calc((100% - 8px) / 3)',
                          left: `calc(4px + (${(!isMounted || theme === 'system') ? 0 : (theme === 'light' ? 1 : 2)
                            } * (100% - 8px) / 3))`
                        }}
                      />
                      <button
                        onClick={() => setTheme('system')}
                        className={cn(
                          "relative z-10 flex-1 px-3 py-1.5 rounded-[7px] transition-colors flex items-center justify-center",
                          (!isMounted || theme === 'system') ? "text-bone-100" : "text-bone-70 hover:text-bone-100"
                        )}
                        title="System"
                      >
                        <Monitor className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                      <button
                        onClick={() => setTheme('light')}
                        className={cn(
                          "relative z-10 flex-1 px-3 py-1.5 rounded-[7px] transition-colors flex items-center justify-center",
                          (isMounted && theme === 'light') ? "text-bone-100" : "text-bone-70 hover:text-bone-100"
                        )}
                        title="Light"
                      >
                        <Sun className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                      <button
                        onClick={() => setTheme('dark')}
                        className={cn(
                          "relative z-10 flex-1 px-3 py-1.5 rounded-[7px] transition-colors flex items-center justify-center",
                          (isMounted && theme === 'dark') ? "text-bone-100" : "text-bone-70 hover:text-bone-100"
                        )}
                        title="Dark"
                      >
                        <Moon className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {/* Interface Scaling */}
                  <div className="flex items-center justify-between py-3">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Interface Scaling</h4>
                    </div>
                    <div className="relative flex items-center p-[4px] bg-[var(--slider-track)] rounded-[10px] w-[240px]">
                      <div
                        className="absolute top-[4px] bottom-[4px] rounded-[7px] bg-[var(--slider-pill)] transition-all duration-300 ease-out shadow-[var(--slider-pill-shadow)]"
                        style={{
                          width: 'calc((100% - 8px) / 3)',
                          left: `calc(4px + (${interfaceSize === 'small' ? 0 : interfaceSize === 'regular' ? 1 : 2
                            } * (100% - 8px) / 3))`
                        }}
                      />
                      {['small', 'regular', 'big'].map((size) => (
                        <button
                          key={size}
                          onClick={() => setInterfaceSize(size as 'small' | 'regular' | 'big')}
                          className={cn(
                            "relative z-10 flex-1 px-2 py-1.5 rounded-[7px] text-[13px] font-medium capitalize transition-colors text-center",
                            interfaceSize === size ? "text-bone-100" : "text-bone-70 hover:text-bone-100"
                          )}
                        >
                          {size === 'regular' ? 'Default' : size}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-6 px-4">
                  {/* Show Chat Tab & Page */}
                  <div className="flex items-center justify-between py-3 border-b border-[var(--bone-6)]">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Show Flowr AI & Chat</h4>
                      <p className="text-[13px] text-[var(--bone-60)] mt-0.5">Show or hide the Chat tab and AI page in navigation.</p>
                    </div>
                    <Toggle
                      checked={isChatTabVisible}
                      onChange={(checked) => setChatTabVisible(checked)}
                    />
                  </div>

                  {/* Chat Action Button */}
                  <div className="flex items-center justify-between py-3">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Chat 'New Note' Button</h4>
                      <p className="text-[13px] text-[var(--bone-60)] mt-0.5">Show the quick action button under AI messages.</p>
                    </div>
                    <Toggle
                      checked={isChatNewNoteButtonVisible}
                      onChange={(checked) => setChatNewNoteButtonVisible(checked)}
                    />
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'account' && (
            <div className="space-y-8">
              <section>
                <h3 className="text-[15px] font-semibold text-[var(--bone-100)]">Profile</h3>
                <p className="text-[13px] text-[var(--bone-60)] mt-1">Your identity on Flowr.</p>
                <div className="mt-5">
                  <ProfileSection />
                </div>
              </section>

              <section>
                <h3 className="text-[15px] font-semibold text-[var(--bone-100)]">Data</h3>
                <p className="text-[13px] text-[var(--bone-60)] mt-1">Local cache and irreversible workspace actions.</p>
                <div className="mt-4 rounded-2xl bg-[var(--bone-6)] p-4 space-y-0">
                  {/* Replay Onboarding Tour */}
                  <div className="flex items-center justify-between py-3 border-b border-[var(--bone-10)]">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Onboarding Tour</h4>
                      <p className="text-[13px] text-[var(--bone-60)] mt-0.5">Replay the guided walkthrough of Flowr.</p>
                    </div>
                    <button
                      onClick={() => {
                        useStore.getState().setOnboardingTourSeen(false);
                        closeModal();
                      }}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-md text-[13px] font-medium transition-all shrink-0 bg-[var(--bone-10)] hover:bg-[var(--bone-15)] text-bone-100"
                    >
                      Replay Tour
                    </button>
                  </div>

                  {/* Clear Local Cache */}
                  <div className="flex items-center justify-between py-3 border-b border-[var(--bone-10)]">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Local Cache</h4>
                    </div>
                    <ClearCacheButton />
                  </div>

                  {/* Delete All Data — danger row in secondary bone-6 card */}
                  <div className="flex items-center justify-between py-3">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Delete All Data</h4>
                      <p className="text-[13px] text-[var(--bone-60)] mt-0.5 max-w-sm">
                        Permanently removes all entities, tasks, conversations, shortcuts, and the entire workspace. Cannot be undone.
                      </p>
                    </div>
                    <button
                      onClick={() => openModal({ kind: 'deleteAllDataConfirm' })}
                      className="flex items-center gap-2 px-4 py-2 rounded-md text-[13px] font-medium bg-red-500/5 border border-red-500/10 text-red-400 hover:bg-red-500/10 hover:border-red-500/20 transition-all shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete Everything
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-3 border-t border-[var(--bone-10)] mt-3 pt-3">
                    <div>
                      <h4 className="text-[14px] font-medium text-bone-100">Delete Account</h4>
                      <p className="text-[13px] text-[var(--bone-60)] mt-0.5 max-w-sm">
                        Permanently deletes your account and all cloud data. Cannot be undone.
                      </p>
                    </div>
                    <button
                      onClick={() => openModal({ kind: 'deleteAccountConfirm' })}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-md text-[13px] font-medium transition-all shrink-0 bg-danger/10 hover:bg-danger/20 text-danger"
                    >
                      Delete Account
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'usage' && (
            <div className="py-2">
              <UsagePanel />
            </div>
          )}

          {activeTab === 'ai' && (
            <div className="space-y-12">
              <section>
                <h3 className="text-[15px] font-semibold text-bone-100 mb-6">Flowr AI</h3>
                <AISettingsSection />
              </section>
            </div>
          )}

          {activeTab === 'connectors' && (
            <div className="space-y-12">
              <section>
                <h3 className="text-[15px] font-semibold text-[var(--bone-100)]">Connectors</h3>
                <p className="text-[13px] text-[var(--bone-60)] mt-1">
                  Link external accounts and messaging services.
                </p>
                <div className="mt-5">
                  <TelegramConnector />
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
