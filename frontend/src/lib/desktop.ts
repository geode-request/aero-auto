// When Aero runs inside the Windows app, the app tells the page where its built-in engine is
// and what its pairing token is (see desktop/preload.cjs). On the normal website this is undefined.
export interface DesktopInfo { runtimeUrl: string; runtimeToken: string; version: string; platform: string }

export const desktop: DesktopInfo | undefined = typeof window !== 'undefined'
  ? (window as unknown as { aeroDesktop?: DesktopInfo }).aeroDesktop
  : undefined;

/** Where the installers are published (latest GitHub release). */
export const DOWNLOADS = {
  windows: 'https://github.com/geode-request/aero-auto/releases/latest/download/Aero-Auto-Setup.exe',
  android: 'https://github.com/geode-request/aero-auto/releases/latest/download/Aero-Auto.apk',
  releases: 'https://github.com/geode-request/aero-auto/releases/latest',
};
