export function isDesktop(): boolean {
  if (typeof window === 'undefined') {
    // Server-side: true only for the dedicated Electron-forked Next server
    // (see electron/main.js, which sets FLOWR_DESKTOP='1' on that fork's env).
    return process.env.FLOWR_DESKTOP === '1';
  }
  return !!(window as any).__FLOWR_DESKTOP__;
}

export function isWeb(): boolean {
  return !isDesktop();
}
