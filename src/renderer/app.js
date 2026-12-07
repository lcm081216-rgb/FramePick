const api = window.framePick;

const state = {
  settings: null,
  versions: null,
  folder: '',
  videos: [],
  currentVideo: null,
  currentIndex: -1,
  thumbnails: new Map(),
  metadataGeneration: 0,
  loadGeneration: 0,
  timelineDragging: false,
  captureInFlight: false,
  estimatedFps: 30,
  lastFrameTelemetry: null,
  searchTerm: '',
  dragDepth: 0,
  prefixSaveTimer: null,
  scrubSeekTimer: null,
  scrubTargetTime: 0,
  lastScrubSeekAt: 0,
  pendingTimelinePlaybackTime: null
};

const elements = {};

function byId(id) {
  return document.getElementById(id);
}

function cacheElements() {
  [
    'windowMinimize', 'windowMaximize', 'windowClose',
    'openFolderButton', 'exportFolderButton', 'revealExportButton', 'settingsButton',
    'exportPathText', 'refreshFolderButton', 'libraryAddButton', 'folderCard',
    'folderName', 'folderPath', 'folderOpenButton', 'searchInput', 'videoCountText',
    'sortButton', 'playlist', 'playlistEmpty', 'subfolderIndicator',
    'stageIndex', 'stageTitle', 'stageMoreButton', 'playerShell', 'playerEmpty',
    'mainVideo', 'videoLoading', 'videoError', 'centerPlayButton', 'overlayTimecode',
    'dragOverlay', 'timeline', 'previousVideoButton', 'rewindButton', 'frameBackButton',
    'playPauseButton', 'frameForwardButton', 'forwardButton', 'nextVideoButton',
    'currentTimeText', 'durationText', 'muteButton', 'volumeSlider', 'speedSelect',
    'fullscreenButton', 'emptyOpenFolderButton', 'emptyOpenFileButton',
    'captureReady', 'frameTimeText', 'frameResolution', 'frameNumber', 'captureButton',
    'formatControl', 'formatHint', 'qualityControl', 'qualitySlider', 'qualityValue',
    'filenamePrefix', 'prefixSuffix', 'timecodeToggle', 'recentList', 'recentEmpty',
    'openRecentFolderButton', 'statusProjectText', 'toastRegion', 'moreMenu',
    'moreRevealVideo', 'moreRescan', 'settingsDialog', 'recursiveToggle',
    'clipboardToggle', 'versionText'
  ].forEach((id) => {
    elements[id] = byId(id);
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function icon(name) {
  return `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '大小未知';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const scaled = value / (1024 ** unitIndex);
  const digits = unitIndex === 0 || scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${scaled.toFixed(digits)} ${units[unitIndex]}`;
}

function formatDuration(seconds, milliseconds = false) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const millisecondsPart = Math.floor((safe - Math.floor(safe)) * 1000);

  if (milliseconds) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(millisecondsPart).padStart(3, '0')}`;
  }
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`;
}

function formatDurationReadout(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const millisecondsPart = Math.floor((safe - Math.floor(safe)) * 1000);
  const prefix = hours > 0 ? `${String(hours).padStart(2, '0')}:` : '';
  return `${prefix}${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(millisecondsPart).padStart(3, '0')}`;
}

function extensionLabel(extension) {
  return String(extension || '').replace('.', '').toUpperCase() || 'VIDEO';
}

function plainError(error) {
  const message = error?.message || String(error || '未知错误');
  return message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '');
}

function showToast(title, detail = '', type = 'info', duration = 3200) {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const toastIcon = type === 'success' ? 'check' : type === 'error' ? 'info' : 'camera';
  toast.innerHTML = `
    <span class="toast-icon">${icon(toastIcon)}</span>
    <span class="toast-copy">
      <strong>${escapeHtml(title)}</strong>
      ${detail ? `<small>${escapeHtml(detail)}</small>` : ''}
    </span>
  `;
  elements.toastRegion.appendChild(toast);
  while (elements.toastRegion.children.length > 4) {
    elements.toastRegion.firstElementChild.remove();
  }
  window.setTimeout(() => {
    toast.classList.add('leaving');
    window.setTimeout(() => toast.remove(), 170);
  }, duration);
}

function setButtonDisabled(disabled) {
  [
    elements.rewindButton,
    elements.frameBackButton,
    elements.playPauseButton,
    elements.frameForwardButton,
    elements.forwardButton,
    elements.timeline,
    elements.muteButton,
    elements.volumeSlider,
    elements.speedSelect
  ].forEach((control) => {
    control.disabled = disabled;
  });

  elements.captureButton.disabled = disabled;
  elements.previousVideoButton.disabled = disabled || state.currentIndex <= 0;
  elements.nextVideoButton.disabled = disabled || state.currentIndex < 0 || state.currentIndex >= state.videos.length - 1;
}

function updateNavigationButtons() {
  elements.previousVideoButton.disabled = !state.currentVideo || state.currentIndex <= 0;
  elements.nextVideoButton.disabled = !state.currentVideo || state.currentIndex < 0 || state.currentIndex >= state.videos.length - 1;
}

function setSettingsToUi() {
  if (!state.settings) return;

  elements.qualitySlider.value = String(state.settings.jpegQuality);
  elements.qualityValue.textContent = `${state.settings.jpegQuality}%`;
  elements.filenamePrefix.value = state.settings.filenamePrefix || '';
  elements.timecodeToggle.checked = Boolean(state.settings.includeTimecode);
  elements.recursiveToggle.checked = Boolean(state.settings.recursive);
  elements.clipboardToggle.checked = Boolean(state.settings.copyToClipboard);
  elements.subfolderIndicator.classList.toggle('visible', Boolean(state.settings.recursive));
  selectFormat(state.settings.imageFormat, false);

  elements.exportPathText.textContent = state.settings.exportFolder || '选择一个导出文件夹';
  elements.exportPathText.title = state.settings.exportFolder || '';
  elements.versionText.textContent = `帧取 FramePick ${state.versions?.app || ''} · Electron ${state.versions?.electron || ''}`;
}

function selectFormat(format, persist = true) {
  const normalized = format === 'jpg' ? 'jpg' : 'png';
  for (const button of elements.formatControl.querySelectorAll('.segment')) {
    button.classList.toggle('active', button.dataset.format === normalized);
  }
  elements.qualityControl.classList.toggle('enabled', normalized === 'jpg');
  elements.formatHint.textContent = normalized === 'jpg' ? '体积更小' : '无损画质';

  if (state.settings) {
    state.settings.imageFormat = normalized;
  }
  if (persist) {
    updateSettings({ imageFormat: normalized });
  }
}

async function updateSettings(patch) {
  try {
    state.settings = await api.updateSettings(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'recursive')) {
      elements.subfolderIndicator.classList.toggle('visible', Boolean(state.settings.recursive));
    }
  } catch (error) {
    showToast('设置保存失败', plainError(error), 'error');
  }
}

function filteredVideos() {
  if (!state.searchTerm) return state.videos;
  const term = state.searchTerm.toLocaleLowerCase('zh-CN');
  return state.videos.filter((video) => video.name.toLocaleLowerCase('zh-CN').includes(term));
}

function updateLibrarySummary() {
  const visibleCount = filteredVideos().length;
  if (state.searchTerm) {
    elements.videoCountText.textContent = `${visibleCount} / ${state.videos.length} 个视频`;
  } else {
    elements.videoCountText.textContent = `${state.videos.length} 个视频`;
  }
  elements.playlistEmpty.classList.toggle('hidden', state.videos.length > 0);
}

function renderPlaylist() {
  const videos = filteredVideos();
  updateLibrarySummary();

  if (!videos.length) {
    elements.playlist.innerHTML = '';
    elements.playlistEmpty.classList.toggle('hidden', state.videos.length > 0);
    if (state.videos.length > 0 && state.searchTerm) {
      elements.playlistEmpty.querySelector('strong').textContent = '没有匹配的视频';
      elements.playlistEmpty.querySelector(':scope > span:last-child').textContent = '换个关键词试试，或清空搜索条件。';
    } else {
      elements.playlistEmpty.querySelector('strong').textContent = '视频库还是空的';
      elements.playlistEmpty.querySelector(':scope > span:last-child').textContent = '导入文件夹后，视频会按名称排列在这里。';
    }
    return;
  }

  elements.playlist.innerHTML = videos.map((video) => {
    const active = state.currentVideo?.id === video.id;
    const thumb = state.thumbnails.get(video.id);
    const duration = Number.isFinite(video.duration) && video.duration > 0
      ? formatDuration(video.duration)
      : '--:--';
    const meta = [
      extensionLabel(video.extension),
      formatBytes(video.size)
    ].filter(Boolean).join(' · ');

    return `
      <button
        class="playlist-item${active ? ' active' : ''}${active && !elements.mainVideo.paused ? ' playing' : ''}"
        data-video-id="${escapeHtml(video.id)}"
        title="${escapeHtml(video.name)}"
      >
        <span class="playlist-number">${String(videos.indexOf(video) + 1).padStart(2, '0')}</span>
        <span class="playlist-thumb">
          ${thumb ? `<img src="${thumb}" alt="" />` : icon('file-video')}
          <span class="playlist-duration">${duration}</span>
        </span>
        <span class="playlist-copy">
          <span class="playlist-name">${escapeHtml(video.name)}</span>
          <span class="playlist-meta">${escapeHtml(meta)}</span>
        </span>
        <span class="playlist-playing"><span></span><span></span><span></span></span>
      </button>
    `;
  }).join('');

  const selected = elements.playlist.querySelector('.playlist-item.active');
  if (selected) {
    window.requestAnimationFrame(() => selected.scrollIntoView({ block: 'nearest' }));
  }
}

function updatePlaylistItem(video) {
  const item = elements.playlist.querySelector(`[data-video-id="${video.id}"]`);
  if (!item) return;

  const durationElement = item.querySelector('.playlist-duration');
  if (durationElement) {
    durationElement.textContent = Number.isFinite(video.duration) && video.duration > 0
      ? formatDuration(video.duration)
      : '--:--';
  }

  const thumbnail = state.thumbnails.get(video.id);
  if (thumbnail) {
    const thumbElement = item.querySelector('.playlist-thumb');
    const durationText = durationElement?.textContent || '--:--';
    thumbElement.innerHTML = `
      <img src="${thumbnail}" alt="" />
      <span class="playlist-duration">${durationText}</span>
    `;
  }
}

function updateFolderUi() {
  if (!state.folder) {
    elements.folderName.textContent = '尚未导入文件夹';
    elements.folderPath.textContent = '选择一个包含视频的文件夹';
    elements.statusProjectText.textContent = '等待导入视频';
    return;
  }

  const parts = state.folder.split(/[\\/]/).filter(Boolean);
  elements.folderName.textContent = parts.at(-1) || state.folder;
  elements.folderPath.textContent = state.folder;
  elements.folderPath.title = state.folder;
  elements.statusProjectText.textContent = `${parts.at(-1) || state.folder} · ${state.videos.length} 个视频`;
}

function clearCurrentVideoUi() {
  state.currentVideo = null;
  state.currentIndex = -1;
  elements.mainVideo.removeAttribute('src');
  elements.mainVideo.load();
  elements.playerShell.classList.remove('has-video', 'has-error', 'is-loading', 'is-playing');
  elements.stageIndex.textContent = 'NO VIDEO';
  elements.stageTitle.textContent = '选择一个视频开始截帧';
  elements.frameTimeText.textContent = '00:00:00.000';
  elements.frameResolution.textContent = '— × —';
  elements.frameNumber.textContent = 'FRAME —';
  elements.currentTimeText.textContent = '00:00.000';
  elements.durationText.textContent = '00:00.000';
  elements.overlayTimecode.textContent = '00:00:00.000';
  elements.timeline.value = '0';
  elements.timeline.style.setProperty('--timeline-progress', '0%');
  elements.captureReady.classList.remove('ready');
  elements.captureReady.lastChild.textContent = '未就绪';
  setButtonDisabled(true);
}

function setLibrary(payload, options = {}) {
  const previousPath = options.preserveCurrent ? state.currentVideo?.path : null;
  state.folder = payload.folder || '';
  state.videos = Array.isArray(payload.videos) ? payload.videos : [];
  state.thumbnails = new Map();
  state.searchTerm = elements.searchInput.value.trim();
  state.metadataGeneration += 1;
  updateFolderUi();
  renderPlaylist();
  updateNavigationButtons();

  if (!state.videos.length) {
    clearCurrentVideoUi();
    if (options.notifyEmpty) {
      showToast('文件夹里没有找到视频', '支持 MP4、MOV、WebM、MKV 等常见视频格式。', 'error');
    }
    return;
  }

  let nextIndex = 0;
  if (previousPath) {
    const matchIndex = state.videos.findIndex((video) => video.path === previousPath);
    if (matchIndex >= 0) nextIndex = matchIndex;
  }
  selectVideo(nextIndex, { autoplay: false });
  startMetadataQueue(state.metadataGeneration);
}

async function chooseVideoFolder() {
  try {
    const payload = await api.chooseVideoFolder();
    if (!payload) return;
    setLibrary(payload, { notifyEmpty: true });
    if (payload.videos.length) {
      showToast(
        payload.videos.length === 1 ? '已导入 1 个视频' : `已导入 ${payload.videos.length} 个视频`,
        payload.folder,
        'success'
      );
    }
  } catch (error) {
    showToast('导入文件夹失败', plainError(error), 'error');
  }
}

async function chooseVideoFile() {
  try {
    const payload = await api.chooseVideoFile();
    if (!payload) return;
    setLibrary(payload);
    showToast('视频已打开', payload.videos[0]?.name || '', 'success');
  } catch (error) {
    showToast('打开视频失败', plainError(error), 'error');
  }
}

async function rescanLibrary(options = {}) {
  if (!state.folder) {
    if (!options.quiet) await chooseVideoFolder();
    return;
  }
  try {
    const payload = await api.rescanFolder();
    setLibrary(payload, { preserveCurrent: true });
    if (!options.quiet) {
      showToast('视频库已刷新', `共 ${payload.videos.length} 个视频`, 'success');
    }
  } catch (error) {
    if (!options.quiet) {
      showToast('刷新失败', plainError(error), 'error');
    }
  }
}

async function restoreLastLibrary() {
  if (!state.settings?.inputFolder || !state.folder) return;
  try {
    const payload = await api.rescanFolder();
    setLibrary(payload, { preserveCurrent: true });
  } catch {
    // A removable drive or renamed folder should not block app startup.
  }
}

async function importDroppedPath(droppedPath) {
  try {
    const payload = await api.importDroppedPath(droppedPath);
    setLibrary(payload, { notifyEmpty: true });
    if (payload.videos.length) {
      showToast('导入完成', `${payload.videos.length} 个视频已加入视频库`, 'success');
    }
  } catch (error) {
    showToast('无法导入拖入的项目', plainError(error), 'error');
  }
}

async function sampleThumbnail(videoItem, generation) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    let timer = null;

    const finish = (result = null) => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    timer = window.setTimeout(() => finish(null), 9000);
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;

    video.addEventListener('loadedmetadata', () => {
      if (generation !== state.metadataGeneration) {
        finish(null);
        return;
      }
      videoItem.duration = Number.isFinite(video.duration) ? video.duration : 0;
      videoItem.width = video.videoWidth || 0;
      videoItem.height = video.videoHeight || 0;
      updatePlaylistItem(videoItem);

      const target = Math.min(Math.max(video.duration * 0.12, 0.15), 3);
      if (Number.isFinite(target) && target > 0) {
        try {
          video.currentTime = target;
        } catch {
          finish({ duration: videoItem.duration });
        }
      }
    }, { once: true });

    video.addEventListener('loadeddata', () => {
      if (video.currentTime < 0.05) {
        video.currentTime = Math.min(0.1, Math.max(video.duration * 0.05, 0));
      }
    }, { once: true });

    video.addEventListener('seeked', () => {
      if (generation !== state.metadataGeneration || !video.videoWidth || !video.videoHeight) {
        finish({ duration: videoItem.duration });
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 96;
        const context = canvas.getContext('2d');
        const sourceRatio = video.videoWidth / video.videoHeight;
        const targetRatio = canvas.width / canvas.height;
        let sx = 0;
        let sy = 0;
        let sw = video.videoWidth;
        let sh = video.videoHeight;

        if (sourceRatio > targetRatio) {
          sw = video.videoHeight * targetRatio;
          sx = (video.videoWidth - sw) / 2;
        } else {
          sh = video.videoWidth / targetRatio;
          sy = (video.videoHeight - sh) / 2;
        }

        context.fillStyle = '#080a0c';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const thumbnail = canvas.toDataURL('image/jpeg', 0.72);
        state.thumbnails.set(videoItem.id, thumbnail);
        updatePlaylistItem(videoItem);
        finish({ duration: videoItem.duration, thumbnail });
      } catch {
        finish({ duration: videoItem.duration });
      }
    }, { once: true });

    video.addEventListener('error', () => finish(null), { once: true });
    video.src = videoItem.url;
  });
}

async function startMetadataQueue(generation) {
  const jobs = state.videos.filter((video) => !video.duration && !video.metadataFailed);
  let cursor = 0;

  async function worker() {
    while (cursor < jobs.length && generation === state.metadataGeneration) {
      const index = cursor;
      cursor += 1;
      const videoItem = jobs[index];
      const result = await sampleThumbnail(videoItem, generation);
      if (!result) {
        videoItem.metadataFailed = true;
      }
    }
  }

  await Promise.all([worker(), worker()]);
}

function resetFrameTelemetry() {
  state.lastFrameTelemetry = null;
  state.estimatedFps = 30;
}

function videoFrameCallback(_now, metadata) {
  if (!state.currentVideo || elements.mainVideo.paused) return;

  if (state.lastFrameTelemetry) {
    const frameDelta = metadata.presentedFrames - state.lastFrameTelemetry.presentedFrames;
    const mediaDelta = metadata.mediaTime - state.lastFrameTelemetry.mediaTime;
    if (frameDelta > 0 && mediaDelta > 0.08) {
      const measured = frameDelta / mediaDelta;
      if (measured > 5 && measured < 240) {
        state.estimatedFps = state.estimatedFps * 0.65 + measured * 0.35;
      }
    }
  }
  state.lastFrameTelemetry = {
    presentedFrames: metadata.presentedFrames,
    mediaTime: metadata.mediaTime
  };
  updateTimeUi(metadata.mediaTime);
  elements.mainVideo.requestVideoFrameCallback(videoFrameCallback);
}

function selectVideo(index, options = {}) {
  if (!Number.isInteger(index) || index < 0 || index >= state.videos.length) return;
  const videoItem = state.videos[index];
  if (!videoItem) return;

  state.loadGeneration += 1;
  window.clearTimeout(state.scrubSeekTimer);
  state.timelineDragging = false;
  state.pendingTimelinePlaybackTime = null;
  const generation = state.loadGeneration;
  elements.mainVideo.pause();
  state.currentVideo = videoItem;
  state.currentIndex = index;
  resetFrameTelemetry();

  elements.stageIndex.textContent = `${String(index + 1).padStart(2, '0')} / ${String(state.videos.length).padStart(2, '0')}`;
  elements.stageTitle.textContent = videoItem.name;
  elements.stageTitle.title = videoItem.path;
  elements.playerShell.classList.remove('has-video', 'has-error', 'is-playing');
  elements.playerShell.classList.add('is-loading');
  elements.mainVideo.pause();
  elements.mainVideo.src = videoItem.url;
  elements.mainVideo.load();
  elements.captureReady.classList.remove('ready');
  elements.captureReady.lastChild.textContent = '读取中';
  setButtonDisabled(true);
  renderPlaylist();
  updateNavigationButtons();
  closeMoreMenu();

  if (options.autoplay) {
    elements.mainVideo.addEventListener('canplay', () => {
      if (generation === state.loadGeneration) togglePlayback();
    }, { once: true });
  }
}

function showVideoLoadError() {
  elements.playerShell.classList.remove('is-loading');
  elements.playerShell.classList.add('has-error');
  elements.captureReady.classList.remove('ready');
  elements.captureReady.lastChild.textContent = '不可预览';
  setButtonDisabled(true);
}

function updateTimeUi(time) {
  const current = Math.max(0, Number(time) || 0);
  const duration = Number.isFinite(elements.mainVideo.duration) ? elements.mainVideo.duration : 0;
  const frameRate = state.estimatedFps || 30;
  const frameNumber = Math.floor(current * frameRate) + 1;

  elements.currentTimeText.textContent = formatDurationReadout(current);
  elements.frameTimeText.textContent = formatDuration(current, true);
  elements.overlayTimecode.textContent = formatDuration(current, true);
  elements.frameNumber.textContent = `FRAME ${String(Math.max(0, frameNumber)).padStart(6, '0')}`;

  if (!state.timelineDragging && duration > 0) {
    const progress = Math.min(100, Math.max(0, (current / duration) * 100));
    elements.timeline.value = String(progress);
    elements.timeline.style.setProperty('--timeline-progress', `${progress}%`);
  }
}

function updateVideoMetadata() {
  const video = elements.mainVideo;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  elements.durationText.textContent = formatDurationReadout(duration);
  elements.frameResolution.textContent = `${video.videoWidth || 0} × ${video.videoHeight || 0}`;
  updateTimeUi(video.currentTime || 0);

  if ('requestVideoFrameCallback' in video) {
    video.requestVideoFrameCallback(videoFrameCallback);
  }
}

function markVideoReady() {
  if (!state.currentVideo || elements.mainVideo.readyState < 2) return;
  elements.playerShell.classList.add('has-video');
  elements.playerShell.classList.remove('is-loading', 'has-error');
  elements.captureReady.classList.add('ready');
  elements.captureReady.lastChild.textContent = '就绪';
  setButtonDisabled(false);
  updateNavigationButtons();
  updateTimeUi(elements.mainVideo.currentTime || 0);
}

async function togglePlayback() {
  const video = elements.mainVideo;
  if (!state.currentVideo || video.readyState < 1) return;

  if (video.paused) {
    try {
      const resumeTime = state.pendingTimelinePlaybackTime;
      if (Number.isFinite(resumeTime)) {
        if (video.ended || Math.abs(video.currentTime - resumeTime) > 0.12) {
          video.currentTime = resumeTime;
        }
        state.pendingTimelinePlaybackTime = null;
      }
      await video.play();
    } catch (error) {
      showToast('无法开始播放', plainError(error), 'error');
    }
  } else {
    video.pause();
  }
}

function seekBy(seconds) {
  const video = elements.mainVideo;
  if (!state.currentVideo || !Number.isFinite(video.duration)) return;
  state.pendingTimelinePlaybackTime = null;
  const nextTime = Math.min(video.duration, Math.max(0, video.currentTime + seconds));
  video.currentTime = nextTime;
  updateTimeUi(nextTime);
}

function timelineValueToTime(value) {
  const duration = elements.mainVideo.duration;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const progress = Math.min(100, Math.max(0, Number(value) || 0));
  return (progress / 100) * duration;
}

function previewTimelineSeek(value) {
  const targetTime = timelineValueToTime(value);
  if (targetTime === null) return;

  state.timelineDragging = true;
  state.scrubTargetTime = targetTime;
  elements.timeline.style.setProperty('--timeline-progress', `${Number(value)}%`);
  updateTimeUi(targetTime);

  const applyPreview = () => {
    if (!state.timelineDragging) return;
    elements.mainVideo.currentTime = state.scrubTargetTime;
    state.lastScrubSeekAt = performance.now();
  };

  window.clearTimeout(state.scrubSeekTimer);
  const elapsed = performance.now() - state.lastScrubSeekAt;
  if (elapsed >= 70) {
    applyPreview();
  } else {
    state.scrubSeekTimer = window.setTimeout(applyPreview, 70 - elapsed);
  }
}

function commitTimelineSeek(value = elements.timeline.value) {
  window.clearTimeout(state.scrubSeekTimer);
  const targetTime = timelineValueToTime(value);
  if (targetTime === null) {
    state.timelineDragging = false;
    return;
  }

  state.scrubTargetTime = targetTime;
  state.pendingTimelinePlaybackTime = targetTime;
  elements.mainVideo.currentTime = targetTime;
  state.timelineDragging = false;
  state.lastScrubSeekAt = performance.now();
  updateTimeUi(targetTime);
}

function stepFrame(direction) {
  const frameStep = 1 / (state.estimatedFps || 30);
  elements.mainVideo.pause();
  seekBy(frameStep * direction);
}

function switchVideo(direction) {
  if (!state.videos.length) return;
  const target = state.currentIndex + direction;
  if (target < 0) {
    showToast('已经是第一个视频', '按 N 或右下角按钮继续向后浏览。');
    return;
  }
  if (target >= state.videos.length) {
    showToast('已经是最后一个视频', '可重新导入文件夹或选择其他视频。');
    return;
  }
  const wasPlaying = !elements.mainVideo.paused;
  selectVideo(target, { autoplay: wasPlaying });
}

function updatePlaybackUi() {
  const video = elements.mainVideo;
  const playing = !video.paused && !video.ended;
  elements.playerShell.classList.toggle('is-playing', playing);
  elements.playPauseButton.title = playing ? '暂停 (Space)' : '播放 (Space)';
  elements.playPauseButton.setAttribute('aria-label', playing ? '暂停' : '播放');
  const active = elements.playlist.querySelector('.playlist-item.active');
  if (active) {
    active.classList.toggle('playing', playing);
  }
}

function dataUrlToBlob(dataUrl) {
  const [header, payload] = dataUrl.split(',');
  const mime = header.match(/data:([^;]+);base64/)?.[1] || 'image/png';
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

function canvasToDataUrl(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('无法生成截图数据'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error('无法读取截图数据'));
      reader.readAsDataURL(blob);
    }, mime, quality);
  });
}

function waitForSeekToFinish(video) {
  if (!video.seeking) return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(resolve, 2500);
    video.addEventListener('seeked', () => {
      window.clearTimeout(timeout);
      resolve();
    }, { once: true });
  });
}

async function captureCurrentFrame() {
  if (state.captureInFlight) return;
  const video = elements.mainVideo;
  if (!state.currentVideo || !video.videoWidth || !video.videoHeight) {
    showToast('当前没有可截取的画面', '先选择一个能正常预览的视频。', 'error');
    return;
  }
  if (video.readyState < 2) {
    showToast('画面还在准备中', '视频首帧加载完成后再截取。', 'error');
    return;
  }

  state.captureInFlight = true;
  const previousPaused = video.paused;
  video.pause();
  elements.captureButton.classList.add('is-saving');
  const originalButtonLabel = elements.captureButton.querySelector('strong').textContent;
  elements.captureButton.querySelector('strong').textContent = '正在保存...';

  try {
    await waitForSeekToFinish(video);
    const width = video.videoWidth;
    const height = video.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.drawImage(video, 0, 0, width, height);

    const format = state.settings.imageFormat === 'jpg' ? 'jpeg' : 'png';
    const quality = Math.min(1, Math.max(0.5, state.settings.jpegQuality / 100));
    const dataUrl = await canvasToDataUrl(
      canvas,
      `image/${format}`,
      format === 'jpeg' ? quality : undefined
    );

    const capture = await api.saveCapture({
      dataUrl,
      videoName: state.currentVideo.name,
      currentTime: video.currentTime,
      width,
      height
    });

    state.settings.recentCaptures = [
      capture,
      ...(state.settings.recentCaptures || []).filter((item) => item.path !== capture.path)
    ].slice(0, 8);
    renderRecentCaptures();
    elements.playerShell.classList.remove('capture-flash');
    void elements.playerShell.offsetWidth;
    elements.playerShell.classList.add('capture-flash');
    window.setTimeout(() => elements.playerShell.classList.remove('capture-flash'), 420);
    showToast('静帧已导出', capture.name, 'success', 3500);
  } catch (error) {
    showToast('截图导出失败', plainError(error), 'error', 4400);
  } finally {
    state.captureInFlight = false;
    elements.captureButton.classList.remove('is-saving');
    elements.captureButton.querySelector('strong').textContent = originalButtonLabel;
    updatePlaybackUi();
    if (!previousPaused) {
      // Capturing a still intentionally leaves playback paused for precise review.
    }
  }
}

function renderRecentCaptures() {
  const captures = Array.isArray(state.settings?.recentCaptures)
    ? state.settings.recentCaptures.slice(0, 8)
    : [];

  elements.recentEmpty.classList.toggle('hidden', captures.length > 0);
  elements.recentList.innerHTML = captures.map((capture) => {
    const date = new Date(capture.exportedAt || Date.now());
    const timeLabel = Number.isNaN(date.getTime())
      ? ''
      : new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(date);
    const dimensions = capture.width && capture.height ? `${capture.width}×${capture.height}` : '';

    return `
      <button class="recent-item" data-path="${escapeHtml(capture.path)}" title="${escapeHtml(capture.path)}">
        <span class="recent-thumb">${icon('image')}</span>
        <span class="recent-copy">
          <span class="recent-name">${escapeHtml(capture.name || capture.path.split(/[\\/]/).pop())}</span>
          <span class="recent-meta">${escapeHtml([timeLabel, dimensions].filter(Boolean).join(' · '))}</span>
        </span>
        <span class="recent-open">${icon('open')}</span>
      </button>
    `;
  }).join('');
}

async function chooseExportFolder() {
  try {
    const selected = await api.chooseExportFolder();
    if (!selected) return;
    state.settings.exportFolder = selected;
    elements.exportPathText.textContent = selected;
    elements.exportPathText.title = selected;
    showToast('导出位置已更新', selected, 'success');
  } catch (error) {
    showToast('无法设置导出文件夹', plainError(error), 'error');
  }
}

async function openExportFolder() {
  if (!state.settings?.exportFolder) return;
  try {
    await api.openPath(state.settings.exportFolder);
  } catch (error) {
    showToast('导出文件夹尚不存在', '截取第一张照片时会自动创建该文件夹。', 'error');
  }
}

function toggleMute() {
  elements.mainVideo.muted = !elements.mainVideo.muted;
  elements.muteButton.classList.toggle('is-muted', elements.mainVideo.muted);
}

function toggleStageFullscreen() {
  const entering = !document.body.classList.contains('stage-fullscreen');
  document.body.classList.toggle('stage-fullscreen', entering);
  api.window.toggleFullscreen();
}

function openMoreMenu() {
  const rect = elements.stageMoreButton.getBoundingClientRect();
  elements.moreMenu.style.top = `${rect.bottom + 5}px`;
  elements.moreMenu.style.left = `${Math.max(10, rect.right - 176)}px`;
  elements.moreMenu.classList.add('open');
  elements.moreRevealVideo.disabled = !state.currentVideo;
}

function closeMoreMenu() {
  elements.moreMenu.classList.remove('open');
}

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function handleGlobalKeydown(event) {
  const modifier = event.ctrlKey || event.metaKey;
  const key = event.key;
  const lower = key.toLowerCase();

  if (modifier && lower === 'o') {
    event.preventDefault();
    chooseVideoFolder();
    return;
  }
  if (modifier && lower === 'e') {
    event.preventDefault();
    chooseExportFolder();
    return;
  }
  if (modifier && lower === 'k') {
    event.preventDefault();
    elements.searchInput.focus();
    elements.searchInput.select();
    return;
  }
  if (event.key === 'Escape') {
    closeMoreMenu();
    if (document.body.classList.contains('stage-fullscreen')) {
      toggleStageFullscreen();
    } else if (document.activeElement === elements.searchInput) {
      elements.searchInput.blur();
    }
    return;
  }
  if (isTypingTarget(event.target) || modifier || event.altKey) return;

  if (key === ' ') {
    event.preventDefault();
    togglePlayback();
  } else if (key === 'ArrowLeft') {
    event.preventDefault();
    if (event.shiftKey) stepFrame(-1);
    else seekBy(-1);
  } else if (key === 'ArrowRight') {
    event.preventDefault();
    if (event.shiftKey) stepFrame(1);
    else seekBy(1);
  } else if (key === 'ArrowUp') {
    event.preventDefault();
    switchVideo(-1);
  } else if (key === 'ArrowDown') {
    event.preventDefault();
    switchVideo(1);
  } else if (lower === 'c') {
    event.preventDefault();
    captureCurrentFrame();
  } else if (lower === 'n') {
    event.preventDefault();
    switchVideo(1);
  } else if (lower === 'p') {
    event.preventDefault();
    switchVideo(-1);
  } else if (lower === 'f') {
    event.preventDefault();
    toggleStageFullscreen();
  }
}

function bindEvents() {
  elements.windowMinimize.addEventListener('click', () => api.window.minimize());
  elements.windowMaximize.addEventListener('click', () => api.window.toggleMaximize());
  elements.windowClose.addEventListener('click', () => api.window.close());

  elements.openFolderButton.addEventListener('click', chooseVideoFolder);
  elements.libraryAddButton.addEventListener('click', chooseVideoFolder);
  elements.folderOpenButton.addEventListener('click', chooseVideoFolder);
  elements.folderCard.addEventListener('click', (event) => {
    if (!event.target.closest('button')) chooseVideoFolder();
  });
  elements.emptyOpenFolderButton.addEventListener('click', chooseVideoFolder);
  elements.emptyOpenFileButton.addEventListener('click', chooseVideoFile);
  elements.refreshFolderButton.addEventListener('click', () => rescanLibrary());
  elements.exportFolderButton.addEventListener('click', chooseExportFolder);
  elements.revealExportButton.addEventListener('click', openExportFolder);
  elements.openRecentFolderButton.addEventListener('click', openExportFolder);
  elements.settingsButton.addEventListener('click', () => elements.settingsDialog.showModal());

  elements.searchInput.addEventListener('input', () => {
    state.searchTerm = elements.searchInput.value.trim();
    renderPlaylist();
  });
  elements.searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      elements.searchInput.value = '';
      state.searchTerm = '';
      renderPlaylist();
      elements.searchInput.blur();
    }
  });

  elements.playlist.addEventListener('click', (event) => {
    const item = event.target.closest('.playlist-item');
    if (!item) return;
    const index = state.videos.findIndex((video) => video.id === item.dataset.videoId);
    if (index >= 0 && index !== state.currentIndex) {
      selectVideo(index);
    }
  });

  elements.playPauseButton.addEventListener('click', togglePlayback);
  elements.centerPlayButton.addEventListener('click', togglePlayback);
  elements.rewindButton.addEventListener('click', () => seekBy(-1));
  elements.forwardButton.addEventListener('click', () => seekBy(1));
  elements.frameBackButton.addEventListener('click', () => stepFrame(-1));
  elements.frameForwardButton.addEventListener('click', () => stepFrame(1));
  elements.previousVideoButton.addEventListener('click', () => switchVideo(-1));
  elements.nextVideoButton.addEventListener('click', () => switchVideo(1));
  elements.captureButton.addEventListener('click', captureCurrentFrame);
  elements.fullscreenButton.addEventListener('click', toggleStageFullscreen);
  elements.muteButton.addEventListener('click', toggleMute);

  elements.timeline.addEventListener('input', () => previewTimelineSeek(elements.timeline.value));
  elements.timeline.addEventListener('change', () => commitTimelineSeek());
  elements.timeline.addEventListener('pointerdown', () => {
    state.timelineDragging = true;
  });
  elements.timeline.addEventListener('pointerup', () => {
    if (state.timelineDragging) commitTimelineSeek();
  });
  elements.timeline.addEventListener('pointercancel', () => commitTimelineSeek());
  elements.timeline.addEventListener('blur', () => {
    if (state.timelineDragging) commitTimelineSeek();
  });

  elements.volumeSlider.addEventListener('input', () => {
    elements.mainVideo.volume = Number(elements.volumeSlider.value);
    if (elements.mainVideo.volume > 0 && elements.mainVideo.muted) {
      elements.mainVideo.muted = false;
      elements.muteButton.classList.remove('is-muted');
    }
  });
  elements.speedSelect.addEventListener('change', () => {
    elements.mainVideo.playbackRate = Number(elements.speedSelect.value);
  });

  elements.formatControl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-format]');
    if (!button) return;
    selectFormat(button.dataset.format);
  });
  elements.qualitySlider.addEventListener('input', () => {
    const value = Number(elements.qualitySlider.value);
    elements.qualityValue.textContent = `${value}%`;
    state.settings.jpegQuality = value;
  });
  elements.qualitySlider.addEventListener('change', () => {
    updateSettings({ jpegQuality: Number(elements.qualitySlider.value) });
  });
  elements.filenamePrefix.addEventListener('input', () => {
    const value = elements.filenamePrefix.value.trim();
    elements.prefixSuffix.textContent = value ? '_' : '';
    window.clearTimeout(state.prefixSaveTimer);
    state.prefixSaveTimer = window.setTimeout(() => {
      updateSettings({ filenamePrefix: elements.filenamePrefix.value.trim() });
    }, 260);
  });
  elements.timecodeToggle.addEventListener('change', () => {
    state.settings.includeTimecode = elements.timecodeToggle.checked;
    updateSettings({ includeTimecode: elements.timecodeToggle.checked });
  });
  elements.recursiveToggle.addEventListener('change', async () => {
    await updateSettings({ recursive: elements.recursiveToggle.checked });
    if (state.folder) rescanLibrary({ quiet: true });
  });
  elements.clipboardToggle.addEventListener('change', () => {
    updateSettings({ copyToClipboard: elements.clipboardToggle.checked });
  });

  elements.recentList.addEventListener('click', async (event) => {
    const item = event.target.closest('.recent-item');
    if (!item) return;
    try {
      await api.revealPath(item.dataset.path);
    } catch (error) {
      showToast('文件已被移动或删除', plainError(error), 'error');
    }
  });

  elements.stageMoreButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (elements.moreMenu.classList.contains('open')) closeMoreMenu();
    else openMoreMenu();
  });
  elements.moreRevealVideo.addEventListener('click', async () => {
    closeMoreMenu();
    if (!state.currentVideo) return;
    try {
      await api.revealPath(state.currentVideo.path);
    } catch (error) {
      showToast('无法定位视频', plainError(error), 'error');
    }
  });
  elements.moreRescan.addEventListener('click', () => {
    closeMoreMenu();
    rescanLibrary();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#moreMenu') && !event.target.closest('#stageMoreButton')) {
      closeMoreMenu();
    }
  });

  const video = elements.mainVideo;
  video.addEventListener('loadedmetadata', updateVideoMetadata);
  video.addEventListener('loadeddata', () => {
    elements.playerShell.classList.remove('is-loading');
    markVideoReady();
  });
  video.addEventListener('canplay', markVideoReady);
  video.addEventListener('timeupdate', () => {
    if (!state.timelineDragging) updateTimeUi(video.currentTime);
  });
  video.addEventListener('durationchange', () => {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    elements.durationText.textContent = formatDurationReadout(duration);
  });
  video.addEventListener('play', updatePlaybackUi);
  video.addEventListener('pause', updatePlaybackUi);
  video.addEventListener('ended', updatePlaybackUi);
  video.addEventListener('error', showVideoLoadError);
  video.addEventListener('seeking', () => {
    elements.captureReady.classList.remove('ready');
    elements.captureReady.lastChild.textContent = '定位中';
  });
  video.addEventListener('seeked', () => {
    if (state.currentVideo) {
      elements.captureReady.classList.add('ready');
      elements.captureReady.lastChild.textContent = '就绪';
    }
  });

  api.onWindowState((windowState) => {
    document.body.classList.toggle('window-maximized', Boolean(windowState.maximized));
    if (!windowState.fullscreen && document.body.classList.contains('stage-fullscreen')) {
      document.body.classList.remove('stage-fullscreen');
    }
  });

  api.onMenuAction((action) => {
    if (action === 'open-folder') chooseVideoFolder();
    if (action === 'export-folder') chooseExportFolder();
    if (action.startsWith('open-path:')) {
      importDroppedPath(action.slice('open-path:'.length));
    }
  });

  document.addEventListener('keydown', handleGlobalKeydown);

  window.addEventListener('dragenter', (event) => {
    event.preventDefault();
    state.dragDepth += 1;
    if (event.dataTransfer?.types?.includes('Files')) {
      document.body.classList.add('dragging-file');
    }
  });
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (event) => {
    event.preventDefault();
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) {
      document.body.classList.remove('dragging-file');
    }
  });
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    state.dragDepth = 0;
    document.body.classList.remove('dragging-file');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const droppedPath = api.getPathForFile(file);
      if (droppedPath) importDroppedPath(droppedPath);
    } catch (error) {
      showToast('无法读取拖入的文件', plainError(error), 'error');
    }
  });
}

async function init() {
  cacheElements();
  bindEvents();

  try {
    const initialState = await api.getState();
    state.settings = initialState.settings;
    state.versions = initialState.versions;
    state.launchPath = initialState.launchPath || '';
    state.folder = initialState.settings.inputFolder || '';
    setSettingsToUi();
    renderRecentCaptures();
    updateFolderUi();
    setButtonDisabled(true);
    await restoreLastLibrary();
    if (state.launchPath) {
      await importDroppedPath(state.launchPath);
    }
  } catch (error) {
    showToast('应用初始化失败', plainError(error), 'error', 5000);
  }
}

init();
