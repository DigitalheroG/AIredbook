/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface UpdaterEvent {
  type: 'checking' | 'available' | 'not-available' | 'progress' | 'downloaded' | 'error';
  version?: string;
  message?: string;
  percent?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
}

interface ElectronAPI {
  getAppVersion: () => Promise<{ version: string; isPackaged: boolean }>;
  checkForUpdates: () => Promise<{
    ok: boolean;
    message?: string;
    currentVersion?: string;
    latestVersion?: string;
    hasUpdate?: boolean;
  }>;
  installUpdateNow: () => Promise<{ ok: boolean; message?: string }>;
  onUpdaterEvent: (cb: (e: UpdaterEvent) => void) => () => void;
}

interface Window {
  electronAPI?: ElectronAPI;
}
