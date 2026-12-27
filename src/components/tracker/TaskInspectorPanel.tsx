'use client';

import { useStore, generateId, generateTaskId, TaskAttachment, AppTask } from '@/data/store';
import type { SubTask } from '@/data/store.types';
import { X, Plus, Trash2, CheckSquare, Flag, Folder, Check, Loader, Tag, FileText, ChevronDown, Calendar, Paperclip, File, FileAudio, FileImage, FileVideo, Loader2, CircleDashed, SquarePen, Copy, ExternalLink, SignalLow, SignalMedium, SignalHigh } from 'lucide-react';
import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { NotionDateTimePicker } from '@/components/ui/notion-datetime-picker';
import { isTaskOverdue } from '@/lib/task-overdue';
import { getEntityIcon } from '@/data/icons';
import { TAG_SWATCHES } from '@/lib/palette';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from '@/components/layout/Tooltip';
import { isDesktop } from '@/lib/env';
import { useAnchoredPopup } from '@/lib/ui/useAnchoredPopup';
// Cloud auth and Supabase Storage uploads were removed in the fork; local asset
// uploads arrive with the vault API (Slice 2).
const useAuth = () => ({ user: { id: 'local' } as any });
const createSupabaseBrowserClient = (): any => ({
  storage: {
    from: () => ({
      upload: async () => ({ error: new Error('Local attachments are not wired yet') }),
      getPublicUrl: () => ({ data: { publicUrl: '' } }),
    }),
  },
});

const parseLocalDate = (dateStr: string) => {
  if (!dateStr) return undefined;
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const formatLocalDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const COLORS = [...TAG_SWATCHES];

function SubtaskTextEditor({ sub, onEdit }: { sub: { id: string; text: string; completed: boolean }; onEdit: (id: string, text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(sub.text);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const autoResize = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    const lineHeight = 20;
    el.style.height = Math.min(el.scrollHeight, lineHeight * 4) + 'px';
  };

  useEffect(() => {
    if (editing && textareaRef.current) {
      const el = textareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
      autoResize(el);
    }
  }, [editing]);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed) onEdit(sub.id, trimmed);
    else setValue(sub.text);
    setEditing(false);
  };

  const baseClass = cn(
    "text-sm flex-1 min-w-0 bg-transparent outline-none border-none p-0 m-0 resize-none overflow-hidden leading-[1.4] block w-full",
    sub.completed ? "text-[var(--bone-40)] line-through" : "text-[var(--bone-90)]"
  );

  if (editing) {
    return (
      <textarea
        ref={textareaRef}
        value={value}
        rows={1}
        onChange={e => { setValue(e.target.value); autoResize(e.target); }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); }
          if (e.key === 'Escape') { setValue(sub.text); setEditing(false); }
        }}
        className={baseClass}
        style={{ lineHeight: '1.4' }}
      />
    );
  }

  return (
    <span
      onDoubleClick={() => { setValue(sub.text); setEditing(true); }}
      className={cn("text-sm flex-1 min-w-0 cursor-text break-words", sub.completed ? "text-[var(--bone-40)] line-through" : "text-[var(--bone-90)]")}
    >
      {sub.text}
    </span>
  );
}

function TaskPanelContent({ taskId, closePanel, isActive, setSyncState }: { taskId: string; closePanel: () => void; isActive: boolean; setSyncState: (s: 'idle' | 'saving' | 'saved' | 'error') => void }) {
  const { user } = useAuth();
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const tasks = useStore(s => s.tasks);
  const entities = useStore(s => s.entities);
  const addTask = useStore(s => s.addTask);
  const updateTask = useStore(s => s.updateTask);
  const deleteTask = useStore(s => s.deleteTask);
  const openModal = useStore(s => s.openModal);
  const taskPanelPresets = useStore(s => s.taskPanelPresets);

  const activeTask = useMemo(() => tasks.find(t => t.id === taskId), [taskId, tasks]);
  const isEditing = !!activeTask;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState<string | undefined>(undefined);
  const [endDate, setEndDate] = useState<string | undefined>(undefined);
  const [includeTime, setIncludeTime] = useState(false);
  const [reminder, setReminder] = useState<string | undefined>(undefined);
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | null>(null);
  const [color, setColor] = useState('');
  const [entityId, setEntityId] = useState<string | null>(null);
  const [subtasks, setSubtasks] = useState<SubTask[]>([]);
  const [completed, setCompleted] = useState(false);
  const [status, setStatus] = useState<'todo' | 'in-progress' | 'done'>('todo');
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [tag, setTag] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState(false);

  const allTags = useMemo(() => {
    return Array.from(new Set(
      tasks
        .filter(t => t.tag && t.tag.trim() && t.tag.toLowerCase() !== 'none')
        .map(t => t.tag!.trim())
    ));
  }, [tasks]);

  const filteredTags = useMemo(() => {
    const query = tag.trim().toLowerCase();
    if (!query) return allTags;
    return allTags.filter(t => t.toLowerCase().includes(query));
  }, [tag, allTags]);

  // Tag suggestions: portaled to document.body so the inspector panel's overflow-hidden edge and
  // the bottom of a short window can't clip the list (it flips above the input when needed).
  const tagFieldRef = useRef<HTMLDivElement>(null);
  const tagPopup = useAnchoredPopup({
    open: isTagDropdownOpen && filteredTags.length > 0,
    anchor: tagFieldRef,
    matchAnchorWidth: true,
    height: 160,
    prefer: 'below',
    align: 'start',
    gap: 4,
  });

  const [isDragActive, setIsDragActive] = useState(false);
  const dragCounterRef = useRef(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const yesterdayStr = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return d.toISOString().split('T')[0];
  }, []);

  const lastActiveTaskRef = useRef<any>(null);
  const prevTaskIdRef = useRef<string | null>(null);
  const createdDraftRef = useRef<string | null>(null);

  // Auto-focus title input when a new task is created
  useEffect(() => {
    if (!activeTask) {
      const timer = setTimeout(() => {
        titleInputRef.current?.focus();
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [taskId, activeTask]);

  // Synchronously update states during render if the active task changes or we switch tasks
  if (taskId !== prevTaskIdRef.current) {
    prevTaskIdRef.current = taskId;
    lastActiveTaskRef.current = activeTask;
    createdDraftRef.current = null;
    
    if (activeTask) {
      setTitle(activeTask.title || '');
      setDescription(activeTask.description || activeTask.note || '');
      setDueDate(activeTask.dueDate);
      setEndDate(activeTask.endDate);
      setIncludeTime(activeTask.includeTime || false);
      setReminder(activeTask.reminder);
      setPriority(activeTask.priority || null);
      setColor(activeTask.color || '');
      setEntityId(activeTask.entityId || null);
      setSubtasks(activeTask.subtasks || []);
      setCompleted(activeTask.completed || false);
      setStatus(activeTask.status || 'todo');
      setAttachments(activeTask.attachments || []);
      setTag(activeTask.tag || '');
    } else {
      setTitle('');
      setDescription('');
      setDueDate(taskPanelPresets?.dueDate);
      setEndDate(taskPanelPresets?.endDate);
      setIncludeTime(taskPanelPresets?.includeTime || false);
      setReminder(taskPanelPresets?.reminder);
      setPriority(taskPanelPresets?.priority || null);
      setColor(taskPanelPresets?.color || '');
      setEntityId(taskPanelPresets?.entityId || null);
      setSubtasks(taskPanelPresets?.subtasks || []);
      setCompleted(taskPanelPresets?.completed || false);
      setStatus(taskPanelPresets?.status || 'todo');
      setAttachments([]);
      setTag(taskPanelPresets?.tag || '');
    }
  } else if (activeTask && activeTask !== lastActiveTaskRef.current) {
    lastActiveTaskRef.current = activeTask;
    
    if (activeTask.title !== title) setTitle(activeTask.title || '');
    const desc = activeTask.description || activeTask.note || '';
    if (desc !== description) setDescription(desc);
    if (activeTask.dueDate !== dueDate) setDueDate(activeTask.dueDate);
    if (activeTask.endDate !== endDate) setEndDate(activeTask.endDate);
    if ((activeTask.includeTime || false) !== includeTime) setIncludeTime(activeTask.includeTime || false);
    if (activeTask.reminder !== reminder) setReminder(activeTask.reminder);
    if (activeTask.priority !== priority) setPriority(activeTask.priority || null);
    if ((activeTask.color || '') !== color) setColor(activeTask.color || '');
    if ((activeTask.entityId || null) !== entityId) setEntityId(activeTask.entityId || null);
    if (JSON.stringify(activeTask.subtasks || []) !== JSON.stringify(subtasks)) setSubtasks(activeTask.subtasks || []);
    if ((activeTask.completed || false) !== completed) setCompleted(activeTask.completed || false);
    if ((activeTask.status || 'todo') !== status) setStatus(activeTask.status || 'todo');
    if (JSON.stringify(activeTask.attachments || []) !== JSON.stringify(attachments)) setAttachments(activeTask.attachments || []);
    if ((activeTask.tag || '') !== tag) setTag(activeTask.tag || '');
  } else if (!activeTask && lastActiveTaskRef.current !== null) {
    lastActiveTaskRef.current = null;
    setTitle('');
    setDescription('');
    setDueDate(taskPanelPresets?.dueDate);
    setEndDate(taskPanelPresets?.endDate);
    setIncludeTime(taskPanelPresets?.includeTime || false);
    setReminder(taskPanelPresets?.reminder);
    setPriority(taskPanelPresets?.priority || null);
    setColor(taskPanelPresets?.color || '');
    setEntityId(taskPanelPresets?.entityId || null);
    setSubtasks(taskPanelPresets?.subtasks || []);
    setCompleted(taskPanelPresets?.completed || false);
    setStatus(taskPanelPresets?.status || 'todo');
    setAttachments([]);
    setTag(taskPanelPresets?.tag || '');
  }

  // Automatically update status and completed when dueDate changes to todayStr
  const prevDueDateRef = useRef<string | undefined>(dueDate);
  useEffect(() => {
    if (dueDate !== prevDueDateRef.current) {
      if (dueDate === todayStr) {
        setCompleted(false);
        setStatus('todo');
      }
      prevDueDateRef.current = dueDate;
    }
  }, [dueDate, todayStr]);

  const displayStatus = useMemo<'todo' | 'in-progress' | 'done' | 'today' | 'overdue'>(() => {
    if (completed) return 'done';
    if (status === 'in-progress') return 'in-progress';
    if (dueDate && dueDate < todayStr) return 'overdue';
    if (dueDate === todayStr) return 'today';
    return 'todo';
  }, [completed, status, dueDate, todayStr]);

  const folders = useMemo(() => {
    return entities.filter(e => e.type === 'folder' && !e.parentId);
  }, [entities]);

  const processFiles = async (files: FileList | File[]) => {
    setIsUploading(true);
    for (const file of Array.from(files)) {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const base64Url = ev.target?.result as string;
        let type: 'image' | 'audio' | 'video' | 'file' | 'pdf' = 'file';
        if (file.type.startsWith('image/')) type = 'image';
        if (file.type.startsWith('audio/')) type = 'audio';
        if (file.type.startsWith('video/')) type = 'video';
        if (file.type === 'application/pdf' || file.type === 'application/x-pdf' || file.name.toLowerCase().endsWith('.pdf')) type = 'pdf';

        const tempId = Math.random().toString(36).slice(2);
        
        let name = file.name;
        if (name === 'image.png') {
          name = `pasted-image-${Date.now()}.png`;
        }

        // Add a temporary uploading object
        setAttachments(prev => [...prev, { type, url: base64Url, name, uploading: true, tempId }]);

        try {
          // Upload directly to Supabase Storage under the user's own session
          // (RLS-protected — spec §5c), same as the chat attachment path.
          // A server route can't do this reliably: on desktop it has no
          // service-role key and silently falls back to that machine's local
          // disk, which is why task attachments were invisible cross-device.
          if (!user) throw new Error('Not signed in — cannot upload attachment.')
          const ext = name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'bin'
          const storagePath = `${user.id}/${Date.now()}-${tempId}.${ext}`
          const { error: uploadError } = await supabase.storage
            .from('user_uploads')
            .upload(storagePath, file, { contentType: file.type || undefined, upsert: false })

          if (uploadError) throw uploadError

          const { data: pub } = supabase.storage.from('user_uploads').getPublicUrl(storagePath)
          setAttachments(prev => prev.map(att =>
            att.tempId === tempId
              ? { type, url: pub.publicUrl, name }
              : att
          ));
        } catch (err) {
          console.error('Attachment upload error:', err);
          setAttachments(prev => prev.filter(att => att.tempId !== tempId));
        }
      };
      reader.readAsDataURL(file);
    }
    setIsUploading(false);
  };

  const processFilesRef = useRef(processFiles);
  useEffect(() => {
    processFilesRef.current = processFiles;
  }, [processFiles]);

  useEffect(() => {
    if (!isActive || taskId === '__placeholder__') {
      setIsDragActive(false);
      dragCounterRef.current = 0;
      return;
    }

    const handlePaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const files: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) {
            files.push(file);
          }
        }
      }

      if (files.length > 0) {
        e.preventDefault();
        await processFilesRef.current(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [isActive, taskId]);

  const handleDrag = (e: React.DragEvent) => {
    if (!isActive || taskId === '__placeholder__') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      if (e.type === "dragenter") {
        dragCounterRef.current++;
      }
      setIsDragActive(true);
    } else if (e.type === "dragleave") {
      dragCounterRef.current--;
      if (dragCounterRef.current === 0) {
        setIsDragActive(false);
      }
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!isActive || taskId === '__placeholder__') return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    dragCounterRef.current = 0;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processFilesRef.current(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) await processFiles(e.target.files);
  };

  const handleRemoveAttachment = (url: string) => {
    setAttachments(prev => prev.filter(att => att.url !== url));
  };

  const handleViewAttachment = (att: TaskAttachment) => {
    if (att.uploading) return;
    openModal({
      kind: 'mediaViewer',
      url: att.url,
      mediaType: att.type,
      title: att.name
    });
  };

  useEffect(() => {
    if (taskId === '__placeholder__') return;
    const t = title.trim();
    if (!t) return;

    const existing = tasks.find(x => x.id === taskId);
    if (existing) {
      const hasChanged = 
        existing.title !== t ||
        (existing.description || existing.note || '') !== description.trim() ||
        (existing.dueDate || '') !== (dueDate || '') ||
        (existing.endDate || '') !== (endDate || '') ||
        (existing.includeTime || false) !== includeTime ||
        (existing.reminder || '') !== (reminder || '') ||
        (existing.priority || null) !== priority ||
        (existing.color || '') !== color ||
        (existing.entityId || null) !== entityId ||
        JSON.stringify(existing.subtasks || []) !== JSON.stringify(subtasks) ||
        existing.completed !== completed ||
        existing.status !== (completed ? 'done' : status) ||
        JSON.stringify(existing.attachments || []) !== JSON.stringify(attachments) ||
        (existing.tag || '') !== tag.trim();

      if (hasChanged) {
        setSyncState('saving');
        updateTask(taskId, {
          title: t,
          description: description.trim(),
          note: description.trim(),
          dueDate: dueDate || undefined,
          endDate: endDate || undefined,
          includeTime,
          reminder: reminder || undefined,
          priority: priority || undefined,
          color: color || undefined,
          entityId: entityId || undefined,
          subtasks,
          completed,
          status: completed ? 'done' : status,
          attachments,
          tag: tag.trim() || undefined,
        })
          .then(({ error }) => setSyncState(error ? 'error' : 'saved'))
          .catch(() => setSyncState('error'));
      }
    } else {
      // Never create the same draft twice if the effect re-runs while the store catches up.
      if (createdDraftRef.current === taskId) return;
      createdDraftRef.current = taskId;
      setSyncState('saving');
      addTask({
        id: taskId,
        title: t,
        completed,
        status: completed ? 'done' : status,
        description: description.trim(),
        note: description.trim(),
        dueDate: dueDate || undefined,
        endDate: endDate || undefined,
        includeTime,
        reminder: reminder || undefined,
        priority: priority || undefined,
        color: color || undefined,
        entityId: entityId || undefined,
        subtasks,
        createdAt: Date.now(),
        attachments,
        tag: tag.trim() || undefined,
      })
        .then(({ error }) => setSyncState(error ? 'error' : 'saved'))
        .catch(() => setSyncState('error'));
    }
  }, [
    taskId,
    title,
    description,
    dueDate,
    endDate,
    includeTime,
    reminder,
    priority,
    color,
    entityId,
    subtasks,
    completed,
    status,
    attachments,
    tag,
    tasks,
    updateTask,
    addTask,
    setSyncState
  ]);

  const handleDelete = () => {
    if (isEditing && taskId) {
      deleteTask(taskId);
      closePanel();
    }
  };

  const togglePriority = (val: 'low' | 'medium' | 'high') => {
    setPriority(prev => prev === val ? null : val);
  };

  const handleAddSubtask = () => {
    if (!newSubtaskText.trim()) return;
    setSubtasks([...subtasks, { id: generateId(), text: newSubtaskText.trim(), completed: false }]);
    setNewSubtaskText('');
  };

  const toggleSubtask = (id: string) => {
    setSubtasks(subtasks.map(s => s.id === id ? { ...s, completed: !s.completed } : s));
  };

  const removeSubtask = (id: string) => {
    setSubtasks(subtasks.filter(s => s.id !== id));
  };

  return (
    <div 
      className="flex flex-col h-full relative"
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={handleDrop}
    >
      {isDragActive && (
        <div
          className="pointer-events-none absolute inset-0 z-[999] m-2 flex flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-[var(--brand-blue)] backdrop-blur-[6px]"
          style={{ backgroundColor: 'color-mix(in srgb, var(--app-background) 90%, transparent)' }}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--tone-blue-soft)] text-[var(--brand-blue)]">
            <Paperclip className="h-5 w-5" strokeWidth={2} />
          </div>
          <div className="text-[13.5px] font-medium text-[var(--bone-100)]">Drop to attach files</div>
          <div className="text-[12px] text-[var(--bone-50)]">Images, audio, video, PDF or files</div>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-6 pt-5 pb-6 space-y-6 scrollbar-thin">
        {/* Title & Color Dot Picker */}
        <div className="flex items-start gap-2.5">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="mt-[5px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[var(--bone-30)] transition-opacity duration-150 hover:opacity-85 focus:outline-none cursor-pointer"
                style={{
                  backgroundColor: color || 'transparent',
                }}
              >
                {!color && <CircleDashed className="w-4 h-4 shrink-0" />}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[170px] p-0 bg-transparent border-none shadow-none z-[202]" align="start">
              <div data-popup-state="open" data-popup-motion="down-left" className="flowr-menu flex flex-col gap-[2px] min-w-[176px]">
                <button onClick={() => setColor('')} className="flowr-menu-item">
                  <CircleDashed strokeWidth={2} />
                  <span className="flex-1">None</span>
                  {!color && <Check className="flowr-menu-check" strokeWidth={2.4} />}
                </button>
                <div className="grid grid-cols-4 gap-2 px-2.5 pb-2 pt-1.5 place-items-center">
                  {COLORS.slice(0, 8).map(c => (
                    <button
                      key={c}
                      onClick={() => setColor(color === c ? '' : c)}
                      className={cn(
                        "w-6 h-6 rounded-full transition-all cursor-pointer flex items-center justify-center",
                        color === c ? "scale-110 ring-1 ring-[var(--bone-70)] ring-offset-2 ring-offset-[var(--color-panel)]" : "opacity-55 hover:opacity-100"
                      )}
                      style={{ backgroundColor: c }}
                      title={c}
                    >
                      {color === c && <Check className="w-3 h-3 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]" />}
                    </button>
                  ))}
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <input
            ref={titleInputRef}
            type="text"
            placeholder="Task Title..."
            value={title}
            onChange={e => setTitle(e.target.value)}
            className={cn(
              "min-w-0 flex-1 border-none bg-transparent text-[19px] font-medium leading-snug tracking-[-0.01em] text-[var(--bone-100)] outline-none placeholder-[var(--bone-30)]",
              completed && "line-through text-[var(--bone-40)]"
            )}
            autoFocus
          />
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-[92px_1fr] items-center gap-x-3 gap-y-1.5 border-b border-[var(--bone-6)] pb-5">
          {/* Status */}
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--bone-50)]">
            <Loader className="w-3 h-3 opacity-60" />
            Status
          </div>
          <div className="min-w-0 w-full">
            <Popover>
              <PopoverTrigger asChild>
                <button className={cn(
                  "flex h-8 w-full items-center justify-between rounded-[8px] border-none pl-3.5 pr-2.5 text-[12.5px] font-medium cursor-pointer",
                  displayStatus === 'done' ? "bg-[var(--tone-green-soft)] text-emerald-400" :
                  displayStatus === 'in-progress' ? "bg-[var(--tone-amber-soft)] text-amber-400" :
                  displayStatus === 'today' ? "bg-[var(--tone-purple-soft)] text-violet-400" :
                  displayStatus === 'overdue' ? "bg-[var(--tone-red-soft)] text-red-400" :
                  "bg-[var(--tone-blue-soft)] text-blue-400"
                )}>
                  <div className="flex items-center gap-2">
                    <span className={cn("h-1.5 w-1.5 rounded-full shrink-0",
                      displayStatus === 'done' ? "bg-emerald-500" :
                      displayStatus === 'in-progress' ? "bg-amber-500" :
                      displayStatus === 'today' ? "bg-violet-500" :
                      displayStatus === 'overdue' ? "bg-red-500" : "bg-blue-500"
                    )} />
                    <span>
                      {displayStatus === 'done' ? 'Done' :
                       displayStatus === 'in-progress' ? 'In Progress' :
                       displayStatus === 'today' ? 'Today' :
                       displayStatus === 'overdue' ? 'Overdue' : 'To Do'}
                    </span>
                  </div>
                  <ChevronDown className="w-3 h-3 opacity-60 shrink-0 transition-none" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-[176px] p-0 bg-transparent border-none shadow-none z-[202]" align="start">
                <div data-popup-state="open" data-popup-motion="down-left" className="flowr-menu flex flex-col gap-[2px] min-w-[176px]">
                  {[
                    { id: 'todo' as const, label: 'To Do', color: 'bg-blue-500', onClick: () => { setCompleted(false); setStatus('todo'); setDueDate(''); } },
                    { id: 'in-progress' as const, label: 'In progress', color: 'bg-amber-500', onClick: () => { setCompleted(false); setStatus('in-progress'); } },
                    { id: 'today' as const, label: 'Today', color: 'bg-violet-500', onClick: () => { setCompleted(false); setStatus('todo'); setDueDate(todayStr); } },
                    { id: 'overdue' as const, label: 'Overdue', color: 'bg-red-500', onClick: () => { setCompleted(false); setStatus('todo'); setDueDate(yesterdayStr); } },
                    { id: 'done' as const, label: 'Done', color: 'bg-emerald-500', onClick: () => { setCompleted(true); } },
                  ].map(opt => {
                    const isActive = opt.id === displayStatus;
                    return (
                      <button key={opt.id} onClick={opt.onClick} className="flowr-menu-item">
                        <span className={cn("w-2 h-2 rounded-full shrink-0", opt.color)} />
                        <span className="flex-1">{opt.label}</span>
                        {isActive && <Check className="flowr-menu-check" strokeWidth={2.4} />}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Priority */}
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--bone-50)]">
            <Flag className="w-3 h-3 opacity-60" /> Priority
          </div>
          <div className="flex w-full gap-1.5">
            {(['low', 'medium', 'high'] as const).map(p => {
              const PIcon = p === 'high' ? SignalHigh : p === 'medium' ? SignalMedium : SignalLow;
              return (
                <button key={p} onClick={() => togglePriority(p)}
                  aria-pressed={priority === p}
                  className={cn("flex h-8 flex-auto items-center justify-center gap-1.5 rounded-[8px] border-none px-2 text-[12.5px] font-medium capitalize transition-colors cursor-pointer focus:outline-none",
                    priority === p
                      ? p === 'high' ? "bg-[var(--tone-red-soft)] text-red-400" :
                        p === 'medium' ? "bg-[var(--tone-amber-soft)] text-amber-400" : "bg-[var(--tone-blue-soft)] text-blue-400"
                      : "bg-[var(--bone-5)] text-[var(--bone-50)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-90)] focus:bg-[var(--bone-10)] focus:text-[var(--bone-100)]"
                  )}
                >
                  <PIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  {p}
                </button>
              );
            })}
          </div>

          {/* Due Date */}
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--bone-50)]">
            <Calendar className="w-3 h-3 opacity-60" /> Due Date
          </div>
          <div className="min-w-0 w-full">
            <NotionDateTimePicker
              startDate={dueDate}
              setStartDate={setDueDate}
              endDate={endDate}
              setEndDate={setEndDate}
              includeTime={includeTime}
              setIncludeTime={setIncludeTime}
              reminder={reminder}
              setReminder={setReminder}
              isOverdue={isTaskOverdue({ completed, dueDate, endDate })}
            />
          </div>

          {/* Workspace Assignment */}
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--bone-50)]">
            <Folder className="w-3 h-3 opacity-60" /> Folder
          </div>
          <div className="relative min-w-0 w-full">
            <Popover>
              <PopoverTrigger asChild>
                {(() => {
                  const ws = entityId ? entities.find(w => w.id === entityId) : null;
                  if (ws) {
                    const WsIcon = getEntityIcon(ws.icon);
                    return (
                      <button className="flex h-8 w-full items-center rounded-[8px] bg-[var(--bone-5)] pl-2.5 pr-8 text-[12.5px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)] outline-none cursor-pointer text-left">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <WsIcon className="w-3 h-3 opacity-60 shrink-0 text-[var(--bone-100)]" />
                          <span className="truncate font-medium">{ws.title}</span>
                        </div>
                      </button>
                    );
                  }
                  return (
                    <button className="flex h-8 w-full items-center justify-start rounded-[8px] bg-[var(--bone-5)] px-2.5 text-[12.5px] font-medium text-[var(--bone-35)] transition-colors hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)] outline-none cursor-pointer">
                      <span className="font-medium">None</span>
                    </button>
                  );
                })()}
              </PopoverTrigger>
              <PopoverContent className="w-[196px] p-0 bg-transparent border-none shadow-none z-[202]" align="start">
                <div data-popup-state="open" data-popup-motion="down-left" className="flowr-menu flex max-h-[260px] min-w-[196px] flex-col gap-[2px] overflow-y-auto">
                  <button onClick={() => { setEntityId(null); }} className="flowr-menu-item">
                    <span className="flex-1">None</span>
                    {!entityId && <Check className="flowr-menu-check" strokeWidth={2.4} />}
                  </button>
                  {folders.map(w => {
                    const WsIcon = getEntityIcon(w.icon);
                    const on = entityId === w.id;
                    return (
                      <button key={w.id} onClick={() => { setEntityId(w.id); }} className="flowr-menu-item">
                        <WsIcon strokeWidth={2} />
                        <span className="flex-1 truncate">{w.title}</span>
                        {on && <Check className="flowr-menu-check" strokeWidth={2.4} />}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
            {entityId && entities.some(w => w.id === entityId) && (
              <span
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setEntityId(null);
                }}
                className="absolute right-1 top-1/2 z-20 flex h-6 w-6 shrink-0 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[6px] text-[var(--bone-40)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                <X className="h-3 w-3" strokeWidth={2.2} />
              </span>
            )}
          </div>

          {/* Custom Tag */}
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--bone-50)]">
            <Tag className="w-3 h-3 opacity-60" /> Custom Tag
          </div>
          <div ref={tagFieldRef} className="relative min-w-0 w-full">
            <input
              type="text"
              placeholder="Tag..."
              value={tag}
              onChange={e => {
                setTag(e.target.value);
                setIsTagDropdownOpen(true);
              }}
              onFocus={() => setIsTagDropdownOpen(true)}
              onBlur={() => {
                // Short delay so dropdown option click triggers before it closes
                setTimeout(() => setIsTagDropdownOpen(false), 150);
              }}
              className="h-8 w-full rounded-[8px] border-none bg-[var(--bone-5)] pl-2.5 pr-8 text-[12.5px] font-medium text-[var(--bone-90)] outline-none transition-colors placeholder:font-normal placeholder:text-[var(--bone-35)] hover:bg-[var(--bone-10)] focus:bg-[var(--bone-10)]"
            />
            {tag && (
              <span
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setTag('');
                }}
                className="absolute right-1 top-1/2 z-20 flex h-6 w-6 shrink-0 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[6px] text-[var(--bone-40)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]"
              >
                <X className="h-3 w-3" strokeWidth={2.2} />
              </span>
            )}
            {isTagDropdownOpen && filteredTags.length > 0 && typeof document !== 'undefined' ? createPortal(
              <div
                ref={tagPopup.ref}
                data-flowr-popup="tag-suggestions"
                data-popup-state="open"
                data-popup-motion={tagPopup.side === 'above' ? 'up' : 'drop'}
                className="flowr-menu fixed z-[300] flex flex-col gap-[2px] overflow-y-auto"
                style={tagPopup.style}
              >
                {filteredTags.map(t => (
                  <button
                    key={t}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); }}
                    onClick={() => { setTag(t); setIsTagDropdownOpen(false); }}
                    className="flowr-menu-item"
                  >
                    <span className="flex-1 truncate">{t}</span>
                    {tag === t && <Check className="flowr-menu-check" strokeWidth={2.4} />}
                  </button>
                ))}
              </div>,
              document.body,
            ) : null}
          </div>
        </div>

        {/* Description */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--bone-50)]">
            <FileText className="w-3.5 h-3.5 opacity-60" /> Description
          </div>
          <div className="min-h-[108px] rounded-[10px] bg-[var(--bone-5)] p-3 transition-colors focus-within:bg-[var(--bone-6)] hover:bg-[var(--bone-6)]">
            <textarea
              placeholder="Write description or notes..."
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="min-h-[84px] w-full resize-none border-none bg-transparent text-[13.5px] leading-[1.6] text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-30)] scrollbar-thin"
            />
          </div>
        </div>

        {/* Subtasks */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--bone-50)]">
            <CheckSquare className="w-3.5 h-3.5 opacity-40" /> Subtasks
          </div>
          {subtasks.length > 0 && (
            <div className="space-y-2 max-h-[150px] overflow-y-auto pr-1 scrollbar-thin">
              {subtasks.map(sub => (
                <div key={sub.id} className="group flex items-center gap-2.5">
                  <button onClick={() => toggleSubtask(sub.id)}
                    className="mt-[2px] flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--bone-30)] bg-[var(--bone-6)] transition-colors cursor-pointer hover:border-[var(--bone-70)]">
                    {sub.completed && <Check className="w-[10px] h-[10px] text-[var(--bone-100)] stroke-[3px]" />}
                  </button>
                  <SubtaskTextEditor
                    sub={sub}
                    onEdit={(id, newText) => setSubtasks(prev => prev.map(s => s.id === id ? { ...s, text: newText } : s))}
                  />
                  <button onClick={() => removeSubtask(sub.id)}
                    aria-label="Delete subtask"
                    className="danger-soft mt-0 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] opacity-0 transition-opacity cursor-pointer group-hover:opacity-100 focus-visible:opacity-100">
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2 items-stretch">
            <div className="flex-1 bg-[var(--bone-5)] hover:bg-[var(--bone-10)] focus-within:bg-[var(--bone-10)] transition-colors rounded-[8px] px-2.5 flex items-center" style={{ minHeight: '32px' }}>
              <input type="text" placeholder="Add new subtask..." value={newSubtaskText}
                onChange={e => setNewSubtaskText(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddSubtask()}
                className="w-full bg-transparent text-[12.5px] font-medium text-[var(--bone-90)] outline-none placeholder:font-normal placeholder:text-[var(--bone-35)]" />
            </div>
            <button onClick={handleAddSubtask}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bone-5)] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] focus:bg-[var(--bone-10)] focus:text-[var(--bone-100)] outline-none cursor-pointer"
              style={{ minHeight: '32px' }}>
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Attachments Section */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-[var(--bone-50)]">
            <div className="flex items-center gap-2">
              <Paperclip className="w-3.5 h-3.5 opacity-60" /> Attachments
            </div>
            {attachments.length > 0 && (
              <span className="text-[10px] text-[var(--bone-30)] font-medium">
                {attachments.length} file{attachments.length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {/* List of attachments */}
          {attachments.length > 0 && (
            <div className="grid grid-cols-2 gap-2 max-h-[220px] overflow-y-auto pr-1 scrollbar-thin">
              {attachments.map((att, idx) => {
                const isImage = att.type === 'image';
                const AttachmentIcon = att.type === 'pdf' ? FileText :
                                       att.type === 'audio' ? FileAudio :
                                       att.type === 'video' ? FileVideo :
                                       att.type === 'image' ? FileImage : File;
                return (
                  <div key={idx} className="group relative flex items-center gap-2.5 p-2 rounded-[8px] bg-[var(--bone-6)] hover:bg-[var(--bone-10)] border border-[var(--bone-6)] transition-all cursor-pointer overflow-hidden h-14"
                    onClick={() => handleViewAttachment(att)}>
                    {isImage && !att.uploading ? (
                      <div className="w-10 h-10 rounded-[6px] overflow-hidden bg-black shrink-0 relative">
                        <img src={att.url} alt={att.name} className="w-full h-full object-cover" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-[6px] bg-[var(--bone-10)] flex items-center justify-center shrink-0">
                        {att.uploading ? (
                          <Loader2 className="w-4 h-4 text-[var(--bone-50)] animate-spin" />
                        ) : (
                          <AttachmentIcon className="w-4 h-4 text-[var(--bone-60)]" />
                        )}
                      </div>
                    )}
                    
                    <div className="flex-1 min-w-0 pr-6">
                      <div className="text-xs text-[var(--bone-90)] font-medium truncate leading-tight">{att.name}</div>
                      <div className="text-[10px] text-[var(--bone-40)] capitalize leading-normal">
                        {att.uploading ? 'Uploading...' : att.type}
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveAttachment(att.url);
                      }}
                      className="danger-soft absolute top-1/2 -translate-y-1/2 right-2 w-6 h-6 flex items-center justify-center rounded-[6px] transition-all opacity-0 group-hover:opacity-30 hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Upload Button Box */}
          <div className="relative">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              multiple
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--bone-15)] text-[12.5px] font-medium text-[var(--bone-50)] transition-colors cursor-pointer hover:border-[var(--bone-70)] hover:bg-[var(--bone-5)] hover:text-[var(--bone-100)]"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading files...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Attach media or files</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between border-t border-[var(--bone-6)] bg-sidebar p-4">
        {isEditing ? (
          <button onClick={handleDelete}
            className="btn-danger flex h-10 items-center gap-1.5 rounded-[var(--radius-regular)] px-4 text-sm font-semibold transition-colors cursor-pointer">
            <Trash2 strokeWidth={2.5} className="h-4 w-4 shrink-0" />
            <span>Delete</span>
          </button>
        ) : <div />}
        <div className="flex items-center gap-2">
          {!completed && (
            <button onClick={() => { setCompleted(true); setStatus('done'); }}
              className="btn-pop flex h-10 items-center gap-1.5 rounded-[var(--radius-regular)] bg-[var(--brand-blue)] px-4 text-sm font-semibold text-white transition-all hover:brightness-110 cursor-pointer">
              <Check strokeWidth={2.5} className="h-4 w-4 shrink-0" />
              <span>Complete</span>
            </button>
          )}
          <button onClick={closePanel}
            className="h-10 rounded-[var(--radius-regular)] border border-[var(--bone-15)] bg-[var(--bone-6)] px-4 text-sm font-semibold text-[var(--bone-100)] transition-colors hover:bg-[var(--bone-12)] cursor-pointer">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function TaskInspectorPanel() {
  const activeTaskId = useStore(s => s.activeTaskId);
  const closeTaskPanel = useStore(s => s.closeTaskPanel);
  const activeEntityId = useStore(s => s.activeEntityId);
  const openTaskPanel = useStore(s => s.openTaskPanel);
  const tasks = useStore(s => s.tasks);
  const activeTabId = useStore(s => s.activeTabId);
  const addTab = useStore(s => s.addTab);

  const activeTask = useMemo(() => tasks.find(t => t.id === activeTaskId), [activeTaskId, tasks]);

  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const lastEntityIdRef = useRef(activeEntityId);
  const isTransitioningToTrackerRef = useRef(false);

  useEffect(() => {
    if (activeEntityId !== lastEntityIdRef.current) {
      lastEntityIdRef.current = activeEntityId;
      if (isTransitioningToTrackerRef.current) {
        isTransitioningToTrackerRef.current = false;
        return;
      }
      if (activeTaskId) {
        closeTaskPanel();
      }
    }
  }, [activeEntityId, activeTaskId, closeTaskPanel]);

  useEffect(() => {
    setSyncState('idle');
  }, [activeTaskId]);

  const formattedCreatedAt = useMemo(() => {
    if (!activeTask || !activeTask.createdAt) return '';
    const date = new Date(activeTask.createdAt);
    return `Created ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }, [activeTask]);

  const handleDuplicate = () => {
    if (!activeTask) return;
    const newTaskId = generateTaskId();
    const presets: Partial<AppTask> = {
      dueDate: activeTask.dueDate,
      userDueDate: activeTask.userDueDate,
      // @ts-ignore
      dueTime: (activeTask as any).dueTime,
      priority: activeTask.priority,
      color: activeTask.color,
      tag: activeTask.tag,
      status: activeTask.status,
      completed: false,
      subtasks: activeTask.subtasks?.map(s => ({ ...s, id: generateId(), completed: false })),
    };
    openTaskPanel(newTaskId, presets);
  };

  // Keep last non-null taskId so TaskPanelContent stays mounted across opens.
  // This turns re-opens into cheap updates instead of expensive full mounts.
  // Never return null — the wrapper must always be in the DOM so the first
  // open doesn't trigger a mount during the transition (that blocks the thread).
  const stableTaskIdRef = useRef<string | null>(null);
  if (activeTaskId) stableTaskIdRef.current = activeTaskId;
  const stableTaskId = stableTaskIdRef.current;

  const isDesktopEnv = isDesktop();
  const headerHeight = isDesktopEnv ? 38 : 42;

  return (
    <div className="h-full w-full flex flex-col bg-sidebar overflow-hidden">
      {/* Panel Header */}
      <div 
        className="flex shrink-0 items-center justify-between border-b border-[var(--bone-6)] px-4"
        style={{ height: headerHeight }}
      >
        {/* Left side: Creation timestamp & Sync status */}
        <div className="flex min-w-0 items-center gap-2 select-none text-[12px] tracking-normal">
          {formattedCreatedAt && (
            <span className="text-[var(--bone-35)]">{formattedCreatedAt}</span>
          )}
          {syncState === 'saving' && (
            <span className="flex items-center gap-1 text-[var(--bone-50)]">
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
              Saving…
            </span>
          )}
          {syncState === 'saved' && (
            <span className="flex items-center gap-1 text-[var(--bone-35)]">
              <Check className="h-3 w-3 shrink-0" />
              Saved
            </span>
          )}
          {syncState === 'error' && (
            <span className="flex items-center gap-1 text-red-400">
              <X className="h-3 w-3 shrink-0" />
              Couldn’t save
            </span>
          )}
        </div>

        {/* Right side: Actions */}
        <div className="flex shrink-0 items-center gap-0.5">
          {activeTabId !== 'tracker' && (
            <Tooltip content="Open in tracker" position="bottom" delay={400}>
              <button 
                onClick={() => {
                  isTransitioningToTrackerRef.current = true;
                  addTab('tracker');
                }}
                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-50)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </Tooltip>
          )}
          {activeTask && (
            <Tooltip content="Duplicate task" position="bottom" delay={400}>
              <button 
                onClick={handleDuplicate}
                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-50)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </Tooltip>
          )}
          <Tooltip content="New task" position="bottom" delay={400}>
            <button 
              onClick={() => {
                const newTaskId = generateTaskId();
                openTaskPanel(newTaskId);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-50)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer"
            >
              <SquarePen className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          </Tooltip>
          <Tooltip content="Close panel" position="bottom" delay={400}>
            <button onClick={closeTaskPanel}
              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--bone-50)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] cursor-pointer">
              <X className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Task Form — always mounted so first open doesn't pay a mount cost mid-transition.
          '__placeholder__' resolves to no task (empty state) until a real id is set. */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <TaskPanelContent 
          taskId={stableTaskId || '__placeholder__'} 
          closePanel={closeTaskPanel} 
          isActive={!!activeTaskId}
          setSyncState={setSyncState}
        />
      </div>
    </div>
  );
}