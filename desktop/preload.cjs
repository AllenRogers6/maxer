const { contextBridge, ipcRenderer } = require('electron');

const countKeys = ['pausedCount', 'uncertainCount', 'preparedCount', 'submittedCount'];

contextBridge.exposeInMainWorld('maxerDesktop', {
  updateQueueStatus(status) {
    if (!status || typeof status !== 'object') return;
    if (countKeys.some((key) => !Number.isInteger(status[key]) || status[key] < 0 || status[key] > 10000)) return;
    ipcRenderer.send('maxer:queue-status', {
      pausedCount: status.pausedCount,
      uncertainCount: status.uncertainCount,
      preparedCount: status.preparedCount,
      submittedCount: status.submittedCount
    });
  },
  openNeedsYou() {
    ipcRenderer.send('maxer:open-needs-you');
  },
  configureDatabaseEncryption(enabled) {
    if (typeof enabled !== 'boolean') return Promise.reject(new Error('A boolean encryption setting is required.'));
    return ipcRenderer.invoke('maxer:configure-database-encryption', enabled);
  }
});
