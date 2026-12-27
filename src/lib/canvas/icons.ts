/**
 * Small stroke-icon set for design pages (S8 polish). 24×24 viewBox, stroke-only paths drawn
 * with round caps — used by the board renderer (CanvasShapeLayer) and the SVG exporter.
 * Shape blocks with `shapeKind: 'icon'` and `canvasStyleExt.icon = <name>` draw here at
 * (x, y, width, height) in the stroke colour / width of the block.
 */

export const CANVAS_ICONS: Record<string, string[]> = {
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  'arrow-right': ['M5 12h13', 'M13 6l6 6-6 6'],
  'arrow-left': ['M19 12H6', 'M11 6l-6 6 6 6'],
  'arrow-up-right': ['M7 17L17 7', 'M8 7h9v9'],
  'chevron-right': ['M9 5l7 7-7 7'],
  'chevron-down': ['M6 9l6 6 6-6'],
  search: ['M18 11a7 7 0 11-14 0 7 7 0 0114 0z', 'M20.5 20.5L16 16'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  user: ['M4.5 20c0-3.4 3.4-5.5 7.5-5.5s7.5 2.1 7.5 5.5', 'M16 7.5a4 4 0 11-8 0 4 4 0 018 0z'],
  mail: ['M3.5 6.5h17v11h-17z', 'M3.5 7.5l8.5 6 8.5-6'],
  phone: ['M6 3.5h3.2l1.6 4.3-2 1.4a12 12 0 004.9 4.9l1.4-2 4.3 1.6V17a3 3 0 01-3 3A15 15 0 013.5 6.5a3 3 0 012.5-3z'],
  calendar: ['M4.5 6h15a1 1 0 011 1v12.5a1 1 0 01-1 1h-15a1 1 0 01-1-1V7a1 1 0 011-1z', 'M3.5 10.5h17', 'M8 3.5v4', 'M16 3.5v4'],
  clock: ['M21 12a9 9 0 11-18 0 9 9 0 0118 0z', 'M12 7.5V12l3 2'],
  'map-pin': ['M12 21.5s7-6.6 7-11.5a7 7 0 10-14 0c0 4.9 7 11.5 7 11.5z', 'M14.5 10a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z'],
  bell: ['M6 9.5a6 6 0 0112 0c0 4.5 2 5.5 2 5.5H4s2-1 2-5.5z', 'M10 19a2 2 0 004 0'],
  home: ['M4 11l8-7 8 7v8a1 1 0 01-1 1h-4.5v-6h-5v6H5a1 1 0 01-1-1z'],
  heart: ['M12 20.5s-7.5-4.8-7.5-10.5a4.2 4.2 0 017.5-2.5A4.2 4.2 0 0119.5 10c0 5.7-7.5 10.5-7.5 10.5z'],
  star: ['M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z'],
  play: ['M8 5.5v13l11-6.5z'],
  download: ['M12 4v11', 'M7.5 11l4.5 4.5 4.5-4.5', 'M5 20h14'],
  link: ['M10.5 13.5a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1', 'M13.5 10.5a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1'],
  bag: ['M5.5 8h13l1 12h-15z', 'M9 8V6a3 3 0 016 0v2'],
  message: ['M4 5h16v11H9l-5 4z'],
  edit: ['M4 20h4L19.5 8.5 16 5 4.5 16.5z', 'M13 7.5l4 4'],
  trash: ['M4.5 7h15', 'M9 7V4h6v3', 'M6.5 7l1 13h9l1-13'],
  image: ['M4.5 4.5h15a1 1 0 011 1v13a1 1 0 01-1 1h-15a1 1 0 01-1-1v-13a1 1 0 011-1z', 'M10 10a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z', 'M20.5 16l-5-5-8.5 8.5'],
  sparkle: ['M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z'],
};

export const CANVAS_ICON_NAMES = Object.keys(CANVAS_ICONS);

export function isCanvasIcon(name: string | null | undefined): name is string {
  return !!name && Object.prototype.hasOwnProperty.call(CANVAS_ICONS, name);
}

/** Path list for an icon name (falls back to a circle+dot placeholder for unknown names). */
export function iconPaths(name: string | null | undefined): string[] {
  if (name && CANVAS_ICONS[name]) return CANVAS_ICONS[name];
  return ['M4 12a8 8 0 1116 0 8 8 0 01-16 0z'];
}
