const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('framePick', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  chooseVideoFolder: () => ipcRenderer.invoke('dialog:choose-video-folder'),
  chooseVideoFile: () => ipcRenderer.invoke('dialog:choose-video-file'),
  chooseExportFolder: () => ipcRenderer.invoke('dialog:choose-export-folder'),
  rescanFolder: () => ipcRenderer.invoke('library:rescan'),
  importDroppedPath: (droppedPath) => ipcRenderer.invoke('library:import-dropped-path', droppedPath),
  saveCapture: (payload) => ipcRenderer.invoke('capture:save', payload),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  revealPath: (targetPath) => ipcRenderer.invoke('shell:reveal-path', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('shell:open-path', targetPath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    toggleFullscreen: () => ipcRenderer.send('window:toggle-fullscreen')
  },
  onWindowState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('window:state', handler);
    return () => ipcRenderer.removeListener('window:state', handler);
  },
  onMenuAction: (callback) => {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('app:menu-action', handler);
    return () => ipcRenderer.removeListener('app:menu-action', handler);
  }
});
