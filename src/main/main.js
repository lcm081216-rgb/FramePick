const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  protocol,
  shell
} = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');

const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.m4v', '.mov', '.webm', '.ogv', '.ogg', '.mkv', '.avi',
  '.wmv', '.flv', '.ts', '.mts', '.m2ts', '.3gp', '.mpg', '.mpeg'
]);

const APP_NAME = '帧取 FramePick';
const SETTINGS_VERSION = 1;
const MEDIA_SCHEME = 'framefile';

function hasEnoughSpace(driveRoot) {
  try {
    if (!fs.existsSync(driveRoot)) return false;
    const stats = fs.statfsSync(driveRoot);
    return Number(stats.bavail) * Number(stats.bsize) > 512 * 1024 * 1024;
  } catch {
    return false;
  }
}

function chooseStorageRoot() {
  for (const driveRoot of ['E:\\', 'D:\\']) {
    if (hasEnoughSpace(driveRoot)) return path.join(driveRoot, 'FramePickData');
  }
  return path.join(app.getPath('appData'), 'FramePickData');
}

let storageRoot = chooseStorageRoot();
try {
  fs.mkdirSync(storageRoot, { recursive: true });
} catch {
  storageRoot = path.join(app.getPath('appData'), 'FramePickData');
  fs.mkdirSync(storageRoot, { recursive: true });
}
fs.mkdirSync(path.join(storageRoot, 'Profile'), { recursive: true });
fs.mkdirSync(path.join(storageRoot, 'Session'), { recursive: true });
app.setPath('userData', path.join(storageRoot, 'Profile'));
app.setPath('sessionData', path.join(storageRoot, 'Session'));

let mainWindow = null;
let settingsPath = '';
let settings = null;
let isQuitting = false;
let libraryFolder = '';
let lastScanToken = 0;
const mediaFiles = new Map();

function findLaunchPath() {
  const workingDirectory = path.resolve(process.cwd());
  for (const argument of process.argv.slice(1)) {
    if (!argument || argument.startsWith('--')) continue;
    if (argument === '.' || argument === '..') continue;
    const candidate = path.resolve(argument);
    if (candidate === workingDirectory && !path.extname(candidate)) continue;
    try {
      const stat = fs.statSync(candidate);
      if (stat.isDirectory() || (stat.isFile() && VIDEO_EXTENSIONS.has(path.extname(candidate).toLowerCase()))) {
        return candidate;
      }
    } catch {
      // Ignore command-line flags and stale shell arguments that are not paths.
    }
  }
  return '';
}

let launchPath = findLaunchPath();

protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

function defaultSettings() {
  return {
    version: SETTINGS_VERSION,
    inputFolder: '',
    exportFolder: path.join(storageRoot, 'Exports'),
    recursive: true,
    imageFormat: 'png',
    jpegQuality: 92,
    filenamePrefix: '',
    includeTimecode: true,
    copyToClipboard: false,
    recentCaptures: [],
    windowBounds: null
  };
}

async function loadSettings() {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  const fallback = defaultSettings();

  try {
    const raw = await fsp.readFile(settingsPath, 'utf8');
    const parsed = JSON.parse(raw);
    settings = { ...fallback, ...parsed };
  } catch {
    settings = fallback;
  }

  if (!settings.exportFolder) {
    settings.exportFolder = fallback.exportFolder;
  }

  libraryFolder = settings.inputFolder && fs.existsSync(settings.inputFolder)
    ? settings.inputFolder
    : '';

  try {
    await fsp.mkdir(settings.exportFolder, { recursive: true });
  } catch (error) {
    console.error('Unable to prepare export folder:', error);
  }
}

async function persistSettings() {
  if (!settingsPath || !settings) return;
  const directory = path.dirname(settingsPath);
  await fsp.mkdir(directory, { recursive: true });
  const temporaryPath = `${settingsPath}.tmp`;
  await fsp.writeFile(temporaryPath, JSON.stringify(settings, null, 2), 'utf8');
  await fsp.rename(temporaryPath, settingsPath);
}

function persistSettingsSync() {
  if (!settingsPath || !settings) return;
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  const temporaryPath = `${settingsPath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(temporaryPath, settingsPath);
}

function registerMediaProtocol() {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    try {
      const requestUrl = new URL(request.url);
      const mediaId = decodeURIComponent(requestUrl.pathname.replace(/^\/+/, ''));
      const filePath = mediaFiles.get(mediaId);

      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Media not found', { status: 404 });
      }

      const stat = await fsp.stat(filePath);
      const totalSize = stat.size;
      const extension = path.extname(filePath).toLowerCase();
      const contentTypes = {
        '.mp4': 'video/mp4',
        '.m4v': 'video/mp4',
        '.mov': 'video/quicktime',
        '.webm': 'video/webm',
        '.ogv': 'video/ogg',
        '.ogg': 'video/ogg',
        '.mkv': 'video/x-matroska',
        '.avi': 'video/x-msvideo',
        '.wmv': 'video/x-ms-wmv',
        '.flv': 'video/x-flv',
        '.ts': 'video/mp2t',
        '.mts': 'video/mp2t',
        '.m2ts': 'video/mp2t',
        '.3gp': 'video/3gpp',
        '.mpg': 'video/mpeg',
        '.mpeg': 'video/mpeg'
      };
      const headers = new Headers({
        'Content-Type': contentTypes[extension] || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      });
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

      const rangeHeader = request.headers.get('range');
      if (!rangeHeader) {
        headers.set('Content-Length', String(totalSize));
        if (request.method === 'HEAD') {
          return new Response(null, { status: 200, headers });
        }
        return new Response(Readable.toWeb(fs.createReadStream(filePath)), {
          status: 200,
          headers
        });
      }

      const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
      if (!rangeMatch) {
        headers.set('Content-Range', `bytes */${totalSize}`);
        return new Response(null, { status: 416, headers });
      }

      let start;
      let end;
      if (rangeMatch[1] === '') {
        const suffixLength = Number(rangeMatch[2]);
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
          headers.set('Content-Range', `bytes */${totalSize}`);
          return new Response(null, { status: 416, headers });
        }
        start = Math.max(0, totalSize - suffixLength);
        end = totalSize - 1;
      } else {
        start = Number(rangeMatch[1]);
        end = rangeMatch[2] === '' ? totalSize - 1 : Number(rangeMatch[2]);
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
        headers.set('Content-Range', `bytes */${totalSize}`);
        return new Response(null, { status: 416, headers });
      }

      end = Math.min(end, totalSize - 1);
      const chunkSize = end - start + 1;
      headers.set('Content-Length', String(chunkSize));
      headers.set('Content-Range', `bytes ${start}-${end}/${totalSize}`);

      if (request.method === 'HEAD') {
        return new Response(null, { status: 206, headers });
      }

      return new Response(Readable.toWeb(fs.createReadStream(filePath, { start, end })), {
        status: 206,
        headers
      });
    } catch (error) {
      console.error('Media protocol error:', error);
      return new Response('Unable to read media', { status: 500 });
    }
  });
}

function createMediaDescriptor(filePath, metadata = {}) {
  const mediaId = crypto
    .createHash('sha256')
    .update(path.resolve(filePath).toLowerCase())
    .digest('hex')
    .slice(0, 32);

  mediaFiles.set(mediaId, filePath);
  return {
    id: mediaId,
    name: path.basename(filePath),
    path: filePath,
    url: `${MEDIA_SCHEME}://local/${mediaId}`,
    extension: path.extname(filePath).toLowerCase(),
    size: metadata.size || 0,
    modifiedAt: metadata.modifiedAt || null
  };
}

function collator() {
  return new Intl.Collator('zh-CN', {
    numeric: true,
    sensitivity: 'base'
  });
}

async function scanDirectory(rootFolder, recursive) {
  const files = [];
  const stack = [rootFolder];
  const compare = collator();

  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (recursive) stack.push(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;

      try {
        const stat = await fsp.stat(fullPath);
        files.push({
          fullPath,
          size: stat.size,
          modifiedAt: stat.mtimeMs
        });
      } catch {
        // Skip files removed or locked while the folder is being scanned.
      }
    }
  }

  files.sort((a, b) => compare.compare(a.fullPath, b.fullPath));
  return files.map((file) => createMediaDescriptor(file.fullPath, file));
}

async function scanSingleFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(extension)) {
    throw new Error('所选文件不是支持的视频格式');
  }

  const stat = await fsp.stat(filePath);
  return createMediaDescriptor(filePath, {
    size: stat.size,
    modifiedAt: stat.mtimeMs
  });
}

function sanitizeFilenamePart(value, fallback = '') {
  const sanitized = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return sanitized || fallback;
}

function formatTimeForFilename(seconds) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const wholeSeconds = Math.floor(safeSeconds % 60);
  const milliseconds = Math.round((safeSeconds - Math.floor(safeSeconds)) * 1000);
  const paddedMilliseconds = String(Math.min(milliseconds, 999)).padStart(3, '0');
  const parts = [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(wholeSeconds).padStart(2, '0')
  ];
  return `${parts.join('-')}_${paddedMilliseconds}`;
}

async function getUniqueOutputPath(folder, basename, extension) {
  for (let index = 1; index <= 9999; index += 1) {
    const suffix = index === 1 ? '' : `-${index}`;
    const candidate = path.join(folder, `${basename}${suffix}${extension}`);
    try {
      await fsp.access(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error('目标文件夹中的同名截图过多');
}

async function saveCapture(payload) {
  if (!payload || typeof payload.dataUrl !== 'string') {
    throw new Error('截图数据无效');
  }

  const match = payload.dataUrl.match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (!match) {
    throw new Error('截图格式无效');
  }

  const format = match[1] === 'jpeg' ? 'jpg' : 'png';
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 250 * 1024 * 1024) {
    throw new Error('截图为空或文件过大');
  }

  const exportFolder = path.resolve(settings.exportFolder);
  await fsp.mkdir(exportFolder, { recursive: true });

  const videoName = path.parse(sanitizeFilenamePart(payload.videoName, 'video')).name;
  const customPrefix = sanitizeFilenamePart(settings.filenamePrefix);
  const basePrefix = customPrefix ? `${customPrefix}_${videoName}` : videoName;
  const timecode = settings.includeTimecode
    ? `_${formatTimeForFilename(payload.currentTime)}`
    : '';
  const basename = sanitizeFilenamePart(`${basePrefix}${timecode}`, 'frame');
  const outputPath = await getUniqueOutputPath(exportFolder, basename, `.${format}`);

  await fsp.writeFile(outputPath, buffer, { flag: 'wx' });

  if (settings.copyToClipboard) {
    const image = nativeImage.createFromBuffer(buffer);
    if (!image.isEmpty()) {
      require('electron').clipboard.writeImage(image);
    }
  }

  const capture = {
    path: outputPath,
    name: path.basename(outputPath),
    exportedAt: Date.now(),
    width: Number(payload.width) || 0,
    height: Number(payload.height) || 0
  };

  settings.recentCaptures = [
    capture,
    ...settings.recentCaptures.filter((item) => item.path !== outputPath)
  ].slice(0, 8);
  await persistSettings();

  return capture;
}

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('window:state', {
    maximized: mainWindow.isMaximized(),
    fullscreen: mainWindow.isFullScreen()
  });
}

function createWindow() {
  const savedBounds = settings.windowBounds || {};
  const bounds = {
    width: Math.max(1120, Number(savedBounds.width) || 1460),
    height: Math.max(720, Number(savedBounds.height) || 900)
  };

  if (Number.isFinite(savedBounds.x) && Number.isFinite(savedBounds.y)) {
    bounds.x = savedBounds.x;
    bounds.y = savedBounds.y;
  }

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 1120,
    minHeight: 720,
    frame: false,
    show: false,
    backgroundColor: '#0b0d10',
    title: APP_NAME,
    icon: path.join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    sendWindowState();
  });

  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);

  mainWindow.on('close', () => {
    try {
      if (!mainWindow.isMinimized() && !mainWindow.isMaximized() && !mainWindow.isFullScreen()) {
        settings.windowBounds = mainWindow.getBounds();
      }
      persistSettingsSync();
    } catch (error) {
      console.error('Unable to save window state:', error);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    const currentUrl = mainWindow.webContents.getURL();
    if (navigationUrl !== currentUrl) event.preventDefault();
  });

  if (process.argv.includes('--smoke-test')) {
    mainWindow.webContents.once('did-finish-load', async () => {
      await new Promise((resolve) => setTimeout(resolve, 3200));
      const timelineGeometry = await mainWindow.webContents.executeJavaScript(`
        (async () => {
          const button = document.querySelector('#captureButton');
          for (let attempt = 0; attempt < 40 && button?.disabled; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          const timeline = document.querySelector('#timeline');
          const media = document.querySelector('#mainVideo');
          if (!timeline || !media || button?.disabled) return null;
          const rect = timeline.getBoundingClientRect();
          return {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            duration: media.duration
          };
        })()
      `);

      let timelineResult = 'timeline-not-ready';
      if (timelineGeometry && timelineGeometry.duration > 0) {
        const y = timelineGeometry.top + timelineGeometry.height / 2;
        const startX = timelineGeometry.left + timelineGeometry.width * 0.22;
        const endX = timelineGeometry.left + timelineGeometry.width * 0.56;
        mainWindow.webContents.sendInputEvent({
          type: 'mouseDown',
          x: Math.round(startX),
          y: Math.round(y),
          button: 'left',
          clickCount: 1
        });
        mainWindow.webContents.sendInputEvent({
          type: 'mouseMove',
          x: Math.round(endX),
          y: Math.round(y),
          movementX: Math.round(endX - startX),
          movementY: 0
        });
        mainWindow.webContents.sendInputEvent({
          type: 'mouseUp',
          x: Math.round(endX),
          y: Math.round(y),
          button: 'left',
          clickCount: 1
        });
        await new Promise((resolve) => setTimeout(resolve, 900));
        timelineResult = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const media = document.querySelector('#mainVideo');
            const timeline = document.querySelector('#timeline');
            return JSON.stringify({
              height: document.querySelector('#timeline').getBoundingClientRect().height,
              value: Number(timeline.value),
              time: Number(media.currentTime.toFixed(3)),
              duration: Number(media.duration.toFixed(3))
            });
          })()
        `);
      }

      let playbackResult = 'playback-not-ready';
      if (timelineGeometry && timelineGeometry.duration > 0) {
        playbackResult = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            const media = document.querySelector('#mainVideo');
            const playButton = document.querySelector('#playPauseButton');
            const start = Number(media.currentTime.toFixed(3));
            playButton.click();
            await new Promise((resolve) => setTimeout(resolve, 650));
            const during = Number(media.currentTime.toFixed(3));
            playButton.click();
            await new Promise((resolve) => setTimeout(resolve, 120));
            return JSON.stringify({
              start,
              during,
              advanced: during > start + 0.1,
              restartedFromZero: during < 0.25 && start > 1
            });
          })()
        `);
      }

      const captureResult = await mainWindow.webContents.executeJavaScript(`
        (async () => {
          const button = document.querySelector('#captureButton');
          if (!button) return 'capture-button-missing';
          for (let attempt = 0; attempt < 40 && button.disabled; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          if (button.disabled) return 'capture-disabled';
          document.querySelector('[data-format="png"]').click();
          await new Promise((resolve) => setTimeout(resolve, 300));
          const timeline = document.querySelector('#timeline');
          timeline.value = '45';
          timeline.dispatchEvent(new Event('input', { bubbles: true }));
          timeline.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 900));
          const firstSeek = document.querySelector('#mainVideo').currentTime.toFixed(3);
          const firstDuration = document.querySelector('#mainVideo').duration.toFixed(3);
          button.click();
          await new Promise((resolve) => setTimeout(resolve, 1800));
          const pngMessage = [...document.querySelectorAll('.toast.success strong')].at(-1)?.textContent || 'png-no-toast';
          document.querySelector('[data-format="jpg"]').click();
          await new Promise((resolve) => setTimeout(resolve, 350));
          timeline.value = '67';
          timeline.dispatchEvent(new Event('input', { bubbles: true }));
          timeline.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 900));
          button.click();
          await new Promise((resolve) => setTimeout(resolve, 1800));
          const jpgMessage = [...document.querySelectorAll('.toast.success strong')].at(-1)?.textContent || 'jpg-no-toast';
          const media = document.querySelector('#mainVideo');
          const seekableBefore = media.seekable.length ? media.seekable.end(0).toFixed(3) : 'none';
          media.currentTime = 1.5;
          await new Promise((resolve) => setTimeout(resolve, 700));
          const directSeek = media.currentTime.toFixed(3);
          const nextButton = document.querySelector('#nextVideoButton');
          if (nextButton && !nextButton.disabled) {
            nextButton.click();
            await new Promise((resolve) => setTimeout(resolve, 900));
          }
          const activeTitle = document.querySelector('#stageTitle')?.textContent || 'no-active-video';
          return pngMessage + ' | ' + jpgMessage + ' | active: ' + activeTitle +
            ' | seek: ' + firstSeek + '/' + firstDuration +
            ' | seekable: ' + seekableBefore + ' | direct: ' + directSeek;
        })()
      `).catch((error) => `capture-test-error: ${error.message}`);
      console.log(`SMOKE_CAPTURE=${captureResult}`);
      const screenshotPath = path.join(app.getPath('userData'), 'smoke-ui.png');
      const image = await mainWindow.webContents.capturePage();
      await fsp.writeFile(screenshotPath, image.toPNG());
      await fsp.writeFile(
        path.join(storageRoot, 'smoke-result.txt'),
        `SMOKE_CAPTURE=${captureResult}\nSMOKE_TIMELINE=${timelineResult}\nSMOKE_PLAYBACK=${playbackResult}\nSMOKE_SCREENSHOT=${screenshotPath}\n`,
        'utf8'
      );
      console.log(`SMOKE_TIMELINE=${timelineResult}`);
      console.log(`SMOKE_PLAYBACK=${playbackResult}`);
      console.log(`SMOKE_SCREENSHOT=${screenshotPath}`);
      mainWindow.close();
    });
  }
}

function createApplicationMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        {
          label: '导入视频文件夹',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow?.webContents.send('app:menu-action', 'open-folder')
        },
        {
          label: '设置导出文件夹',
          accelerator: 'CmdOrCtrl+E',
          click: () => mainWindow?.webContents.send('app:menu-action', 'export-folder')
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新载入' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('app:get-state', async () => ({
  settings,
  launchPath,
  versions: {
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome
  }
}));

ipcMain.handle('dialog:choose-video-folder', async () => {
  const defaultPath = settings.inputFolder && fs.existsSync(settings.inputFolder)
    ? settings.inputFolder
    : app.getPath('videos');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择视频文件夹',
    defaultPath,
    properties: ['openDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return null;

  const folder = result.filePaths[0];
  lastScanToken += 1;
  const videos = await scanDirectory(folder, settings.recursive);
  libraryFolder = folder;
  settings.inputFolder = folder;
  await persistSettings();
  return { folder, videos, skippedScanToken: lastScanToken };
});

ipcMain.handle('dialog:choose-video-file', async () => {
  const defaultPath = settings.inputFolder && fs.existsSync(settings.inputFolder)
    ? settings.inputFolder
    : app.getPath('videos');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择视频',
    defaultPath,
    properties: ['openFile'],
    filters: [
      {
        name: '视频文件',
        extensions: [...VIDEO_EXTENSIONS].map((extension) => extension.slice(1))
      }
    ]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const filePath = result.filePaths[0];
  const video = await scanSingleFile(filePath);
  libraryFolder = path.dirname(filePath);
  settings.inputFolder = libraryFolder;
  await persistSettings();
  return { folder: libraryFolder, videos: [video] };
});

ipcMain.handle('library:rescan', async () => {
  if (!libraryFolder || !fs.existsSync(libraryFolder)) {
    throw new Error('上次使用的视频文件夹已不存在');
  }
  const videos = await scanDirectory(libraryFolder, settings.recursive);
  return { folder: libraryFolder, videos };
});

ipcMain.handle('library:import-dropped-path', async (_event, droppedPath) => {
  if (typeof droppedPath !== 'string' || !droppedPath) {
    throw new Error('无法读取拖入的项目');
  }
  const resolved = path.resolve(droppedPath);
  const stat = await fsp.stat(resolved);

  if (stat.isDirectory()) {
    const videos = await scanDirectory(resolved, settings.recursive);
    libraryFolder = resolved;
    settings.inputFolder = resolved;
    await persistSettings();
    return { folder: resolved, videos };
  }

  const video = await scanSingleFile(resolved);
  libraryFolder = path.dirname(resolved);
  settings.inputFolder = libraryFolder;
  await persistSettings();
  return { folder: libraryFolder, videos: [video] };
});

ipcMain.handle('dialog:choose-export-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择截图导出文件夹',
    defaultPath: fs.existsSync(settings.exportFolder)
      ? settings.exportFolder
      : app.getPath('pictures'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return null;
  settings.exportFolder = result.filePaths[0];
  await persistSettings();
  return settings.exportFolder;
});

ipcMain.handle('capture:save', async (_event, payload) => saveCapture(payload));

ipcMain.handle('settings:update', async (_event, patch) => {
  if (!patch || typeof patch !== 'object') return settings;
  const allowedKeys = [
    'recursive',
    'imageFormat',
    'jpegQuality',
    'filenamePrefix',
    'includeTimecode',
    'copyToClipboard'
  ];
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      settings[key] = patch[key];
    }
  }
  settings.jpegQuality = Math.min(100, Math.max(50, Number(settings.jpegQuality) || 92));
  settings.recursive = Boolean(settings.recursive);
  settings.includeTimecode = Boolean(settings.includeTimecode);
  settings.copyToClipboard = Boolean(settings.copyToClipboard);
  settings.imageFormat = settings.imageFormat === 'jpg' ? 'jpg' : 'png';
  await persistSettings();
  return settings;
});

ipcMain.handle('shell:reveal-path', async (_event, targetPath) => {
  if (typeof targetPath !== 'string' || !targetPath || !fs.existsSync(targetPath)) {
    throw new Error('路径不存在');
  }
  shell.showItemInFolder(targetPath);
  return true;
});

ipcMain.handle('shell:open-path', async (_event, targetPath) => {
  if (typeof targetPath !== 'string' || !targetPath || !fs.existsSync(targetPath)) {
    throw new Error('路径不存在');
  }
  const error = await shell.openPath(targetPath);
  if (error) throw new Error(error);
  return true;
});

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => {
  if (mainWindow) mainWindow.close();
});
ipcMain.on('window:toggle-fullscreen', () => {
  if (!mainWindow) return;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
});

app.setName(APP_NAME);
app.setAppUserModelId('com.framepick.desktop');

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    const newLaunchPath = commandLine
      .slice(1)
      .find((argument) => {
        if (!argument || argument.startsWith('--')) return false;
        try {
          return fs.statSync(argument).isDirectory() ||
            VIDEO_EXTENSIONS.has(path.extname(argument).toLowerCase());
        } catch {
          return false;
        }
      });
    if (newLaunchPath) {
      mainWindow.webContents.send('app:menu-action', `open-path:${newLaunchPath}`);
    }
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    await loadSettings();
    registerMediaProtocol();
    createApplicationMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('will-quit', () => {
  isQuitting = true;
  mediaFiles.clear();
});

process.on('uncaughtException', (error) => {
  console.error('Unhandled exception:', error);
  if (!isQuitting) {
    dialog.showErrorBox('帧取遇到错误', error?.message || String(error));
    app.quit();
  }
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);
});
