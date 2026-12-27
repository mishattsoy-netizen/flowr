/**
 * Interactive Page presets (Visuals v2 step 2 + page art-direction upgrade): instant starter
 * templates built from the Flowr Page Kit (src/lib/pages/pageKit.ts) so a freshly clicked preset
 * looks like a designed page instead of a generic card grid. The agent refines it afterwards.
 */
import { flowrPresetHtml } from './flowrKit'

export function blankPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="flowr-empty" content="1">
<title>Untitled Interactive</title>
</head>
<body>
<main></main>
</body>
</html>
`
}

export function pageIsEmpty(code: string): boolean {
  return /<meta\s+name=["']flowr-empty["']/i.test(code || '')
}

export function pageTemplateName(code: string): string | null {
  const m = /<meta\s+name=["']flowr-template["'][^>]*content=["']([^"']+)["']/i.exec(code || '')
  return m ? m[1] : null
}

export interface PagePreset {
  id: 'dashboard' | 'calendar' | 'landing' | 'study' | 'blank'
  label: string
  description: string
  title: string
  code: string
}

function presetFromKit(id: 'dashboard' | 'calendar' | 'landing' | 'study', _style: string, _title: string): string {
  return flowrPresetHtml(id)
}

export const PAGE_PRESETS: PagePreset[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Flowr dashboard — figures, chart and daily checklist',
    title: 'Dashboard',
    code: presetFromKit('dashboard', 'terminal', 'Dashboard'),
  },
  {
    id: 'calendar',
    label: 'Calendar',
    description: 'Flowr calendar — week plan, checklist and focus note',
    title: 'Calendar',
    code: presetFromKit('calendar', 'paper', 'Calendar'),
  },
  {
    id: 'landing',
    label: 'Landing page',
    description: 'Flowr landing — hero, promises and local waitlist',
    title: 'Landing Page',
    code: presetFromKit('landing', 'brutal', 'Landing Page'),
  },
  {
    id: 'study',
    label: 'Study page',
    description: 'Flowr study page — notes, checklist and quick quiz',
    title: 'Study Page',
    code: presetFromKit('study', 'editorial', 'Study Page'),
  },
  {
    id: 'blank',
    label: 'Blank',
    description: 'Start from an empty canvas',
    title: 'Untitled Interactive',
    code: blankPageHtml(),
  },
]
