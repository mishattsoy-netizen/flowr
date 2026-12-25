import { markdownToDoc } from '@/lib/note-editor/codec';
import { docToEditorBlocks } from '@/lib/note-editor/legacy';
import type { NoteDoc } from '@/lib/note-editor/types';
import type { EditorBlock } from '@/data/store.types';

/** Trigger a client-side file download. */
export function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Legacy blocks for a saved markdown string (used by HTML / PDF export from menus). */
export function noteBlocksFromMarkdown(markdown: string): EditorBlock[] {
  return docToEditorBlocks(markdownToDoc(markdown));
}

function fileName(title: string, ext: string): string {
  return `${title || 'Untitled'}.${ext}`;
}

export function exportNoteMarkdown(title: string, markdown: string) {
  downloadFile(fileName(title, 'md'), markdown, 'text/markdown');
}

export function exportNoteText(title: string, markdown: string) {
  const plain = markdown
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1 ($2)')
    .replace(/<!--.*?-->/g, '')
    .trim();
  downloadFile(fileName(title, 'txt'), plain, 'text/plain');
}

export function exportNoteHtml(title: string, markdown: string) {
  const body = noteBlocksFromMarkdown(markdown)
    .map((b) => {
      if (b.type === 'text' && b.style === 'title') return `<h1>${b.content}</h1>`;
      if (b.type === 'text' && b.style === 'heading') return `<h2>${b.content}</h2>`;
      if (b.type === 'text' && b.style === 'subheading') return `<h3>${b.content}</h3>`;
      if (b.type === 'text') return `<p>${b.content}</p>`;
      if (b.type === 'bulletList') return `<p>• ${b.content}</p>`;
      if (b.type === 'numberedList') return `<p>1. ${b.content}</p>`;
      if (b.type === 'checklist') return `<p>${b.checked ? '☑' : '☐'} ${b.content}</p>`;
      if (b.type === 'quote') return `<blockquote>${b.content}</blockquote>`;
      if (b.type === 'divider') return '<hr />';
      return '';
    })
    .join('\n');
  downloadFile(
    fileName(title, 'html'),
    `<html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`,
    'text/html',
  );
}

export function exportNoteJson(title: string, markdown: string, doc?: NoteDoc | null) {
  downloadFile(
    fileName(title, 'json'),
    JSON.stringify({ title, markdown, doc: doc ?? markdownToDoc(markdown) }, null, 2),
    'application/json',
  );
}
