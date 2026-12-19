// Status labels for the assistant activity chips.
// (Replaces the removed router pipeline's DEFAULT_STATUS_MESSAGES map.)
export const DEFAULT_STATUS_MESSAGES: Record<string, string> = {
  COMPACTION: 'Compacting...',
  THINKING: 'Thinking...',
  CLASSIFIER: 'Thinking...',
  REGULAR: 'Working...',
  COMPLEX: 'Working...',
  WEB_SEARCH: 'Searching the web...',
  RESEARCH: 'Researching...',
  CODING: 'Writing code...',
  IMAGE_GEN: 'Generating image...',
  VISION: 'Looking at the image...',
  ADVISOR: 'Advising...',
  AUDIO: 'Listening...',
  PRIMARY: 'Working...',
};
