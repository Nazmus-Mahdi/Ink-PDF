// Bridge between the renderer and the main process. Only these calls are exposed.
import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  initial: () => ipcRenderer.invoke('app:initial'),
  openDialog: () => ipcRenderer.invoke('file:open-dialog') as Promise<string | null>,
  readFile: (p: string) => ipcRenderer.invoke('file:read', p),
  openInNewWindow: (p: string) => ipcRenderer.invoke('file:open-in-new-window', p),
  save: (p: string, bytes: Uint8Array) => ipcRenderer.invoke('file:save', p, bytes),
  saveAsDialog: (suggested: string, title?: string) => ipcRenderer.invoke('file:save-as-dialog', suggested, title) as Promise<string | null>,
  write: (p: string, bytes: Uint8Array) => ipcRenderer.invoke('file:write', p, bytes),
  pickImage: () => ipcRenderer.invoke('file:pick-image'),
  recent: () => ipcRenderer.invoke('recent:list'),
  removeRecent: (p: string) => ipcRenderer.invoke('recent:remove', p),
  setDirty: (d: boolean) => ipcRenderer.send('win:set-dirty', d),
  setTitle: (t: string) => ipcRenderer.send('win:set-title', t),
  toggleFullScreen: (): Promise<boolean> => ipcRenderer.invoke('win:toggle-fullscreen'),
  clipboardImage: (): Promise<{ bytes: Uint8Array; type: string } | null> => ipcRenderer.invoke('clipboard:image'),
  clipboardHasImage: (): Promise<boolean> => ipcRenderer.invoke('clipboard:has-image'),
  clearClipboard: (): Promise<void> => ipcRenderer.invoke('clipboard:clear'),
  closeNow: () => ipcRenderer.send('win:close-now'),
  /** Opens a new window; with a spec, the window starts a new document. */
  newWindow: (newDoc?: unknown) => ipcRenderer.send('win:new', newDoc),
  setTheme: (t: string) => ipcRenderer.invoke('theme:set', t),
  showInFolder: (p: string) => ipcRenderer.invoke('shell:show-in-folder', p),
  /** Asks where to save, then writes the text there (the notes export). */
  exportText: (suggested: string, text: string): Promise<{ ok: boolean; path?: string; error?: string }> => ipcRenderer.invoke('file:export-text', suggested, text),
  openBackups: () => ipcRenderer.invoke('shell:open-backups'),
  print: (bytes: Uint8Array, title: string) => ipcRenderer.invoke('print:pdf', bytes, title),
  printJob: () => ipcRenderer.invoke('print:job'),
  printReady: (err?: string) => ipcRenderer.send('print:ready', err),
  pathForFile: (f: File) => webUtils.getPathForFile(f),
  on: (channel: 'app:open-file' | 'app:save-and-close' | 'app:theme', fn: (...args: any[]) => void) => {
    const h = (_e: unknown, ...args: any[]) => fn(...args);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
};

contextBridge.exposeInMainWorld('ink', api);

export type InkApi = typeof api;
