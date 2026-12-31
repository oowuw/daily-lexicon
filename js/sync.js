/**
 * 本地持久化防丢检测 + 方案 A 零服务器个人云同步模块
 * 支持：
 *  1. 浏览器持久存储权限申请 (navigator.storage.persist)
 *  2. GitHub 私有 Gist 一键上传与智能合并拉取（Token 仅保存在用户本机浏览器）
 *  3. WebDAV 同步（兼容国内坚果云等 WebDAV 服务）
 */

const SYNC_CFG_KEY = 'daily_lexicon_sync_cfg_v1';
const SYNC_FILENAME = 'daily-lexicon-sync.json';

const DEFAULT_SYNC_CFG = {
  provider: 'gist', // 'gist' | 'webdav'
  autoSyncOnCheckin: false,
  lastSyncAt: 0,
  // GitHub Gist 配置（Token 仅存本机）
  gistToken: '',
  gistId: '',
  // WebDAV 配置
  webdavUrl: '',
  webdavUser: '',
  webdavPass: '',
};

export function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (!raw) return { ...DEFAULT_SYNC_CFG };
    return { ...DEFAULT_SYNC_CFG, ...JSON.parse(raw) };
  } catch (_) {
    return { ...DEFAULT_SYNC_CFG };
  }
}

export function saveSyncConfig(cfg) {
  try {
    localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
  } catch (_) {}
}

export async function getStorageHealth() {
  const result = { persisted: false, supported: Boolean(navigator.storage?.persist), usageKB: 0, quotaMB: 0 };
  try {
    if (navigator.storage?.persisted) {
      result.persisted = await navigator.storage.persisted();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      result.usageKB = Math.round((est.usage || 0) / 1024);
      result.quotaMB = Math.round((est.quota || 0) / (1024 * 1024));
    }
  } catch (_) {}
  return result;
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch (_) {}
  return false;
}

/** 构造精简可同步载荷（剥离过大的冗余快照或仅保留必要精简快照，控制体积在几十 KB 内） */
function buildSyncPayload(state) {
  const compactProgress = {};
  for (const [k, rec] of Object.entries(state.progress || {})) {
    if (!rec) continue;
    const snap = rec.snapshot
      ? {
          w: rec.snapshot.w,
          uk: rec.snapshot.uk || '',
          us: rec.snapshot.us || '',
          tr: (rec.snapshot.tr || []).slice(0, 2),
          ex: (rec.snapshot.ex || []).slice(0, 1),
        }
      : undefined;
    compactProgress[k] = {
      stage: rec.stage || 0,
      status: rec.status || 'new',
      nextReview: rec.nextReview || '',
      reps: rec.reps || 0,
      lapses: rec.lapses || 0,
      starred: Boolean(rec.starred),
      bookId: rec.bookId || '',
      updatedAt: rec.updatedAt || 0,
      ...(snap ? { snapshot: snap } : {}),
    };
  }
  return {
    app: 'DailyLexicon',
    schemaVersion: 2,
    syncedAt: Date.now(),
    state: {
      activeBookId: state.activeBookId,
      dailyGoal: state.dailyGoal,
      dailyReviewLimit: state.dailyReviewLimit,
      reviewStyle: state.reviewStyle,
      orderMode: state.orderMode,
      accent: state.accent,
      rate: state.rate,
      fontScale: state.fontScale,
      profile: state.profile,
      progress: compactProgress,
      notes: state.notes || {},
      checkins: state.checkins || {},
    },
  };
}

export async function pushToCloud(state, cfg) {
  if (!navigator.onLine) throw new Error('当前处于离线状态，联网后可一键同步');
  const payload = buildSyncPayload(state);
  const content = JSON.stringify(payload, null, 2);

  if (cfg.provider === 'gist') {
    const token = String(cfg.gistToken || '').trim();
    if (!token) throw new Error('请先填写 GitHub Personal Access Token（需勾选 gist 权限）');
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    const gistId = String(cfg.gistId || '').trim();
    const url = gistId ? `https://api.github.com/gists/${encodeURIComponent(gistId)}` : 'https://api.github.com/gists';
    const method = gistId ? 'PATCH' : 'POST';
    const body = {
      description: 'Daily Lexicon 每日英语词笺 · 私有学习进度同步',
      public: false,
      files: { [SYNC_FILENAME]: { content } },
    };

    const resp = await fetch(url, { method, headers, body: JSON.stringify(body) });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`GitHub Gist 上传失败 (${resp.status})：${txt.slice(0, 120) || '请检查 Token 或 Gist ID'}`);
    }
    const data = await resp.json();
    const updatedCfg = { ...cfg, gistId: data.id || gistId, lastSyncAt: Date.now() };
    saveSyncConfig(updatedCfg);
    return { cfg: updatedCfg, gistUrl: data.html_url || '' };
  }

  // WebDAV 上传
  const baseUrl = String(cfg.webdavUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('请先填写 WebDAV 同步目录地址');
  const targetUrl = baseUrl.endsWith('.json') ? baseUrl : `${baseUrl}/${SYNC_FILENAME}`;
  const auth = btoa(`${cfg.webdavUser || ''}:${cfg.webdavPass || ''}`);
  try {
    const resp = await fetch(targetUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json;charset=utf-8',
      },
      body: content,
    });
    if (!resp.ok) throw new Error(`WebDAV 上传失败 (HTTP ${resp.status})`);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('WebDAV 连接被浏览器跨域 (CORS) 拦截。建议在纯网页端使用 GitHub 私有 Gist 同步（天然支持跨域），或点击下方导出 JSON。');
    }
    throw err;
  }
  const updatedCfg = { ...cfg, lastSyncAt: Date.now() };
  saveSyncConfig(updatedCfg);
  return { cfg: updatedCfg };
}

export async function pullFromCloud(cfg) {
  if (!navigator.onLine) throw new Error('当前处于离线状态，联网后可从云端拉取');

  if (cfg.provider === 'gist') {
    const token = String(cfg.gistToken || '').trim();
    const gistId = String(cfg.gistId || '').trim();
    if (!token || !gistId) throw new Error('拉取需要填写 GitHub Token 与 Gist ID');
    const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) throw new Error(`拉取 Gist 失败 (HTTP ${resp.status})`);
    const data = await resp.json();
    const fileObj = data.files?.[SYNC_FILENAME] || Object.values(data.files || {})[0];
    if (!fileObj?.content) throw new Error('Gist 中未找到同步数据文件');
    const parsed = JSON.parse(fileObj.content);
    const updatedCfg = { ...cfg, lastSyncAt: Date.now() };
    saveSyncConfig(updatedCfg);
    return { remoteState: parsed.state || parsed, syncedAt: parsed.syncedAt || Date.now(), cfg: updatedCfg };
  }

  // WebDAV 拉取
  const baseUrl = String(cfg.webdavUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('请先填写 WebDAV 地址');
  const targetUrl = baseUrl.endsWith('.json') ? baseUrl : `${baseUrl}/${SYNC_FILENAME}`;
  const auth = btoa(`${cfg.webdavUser || ''}:${cfg.webdavPass || ''}`);
  try {
    const resp = await fetch(targetUrl, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (!resp.ok) throw new Error(`WebDAV 拉取失败 (HTTP ${resp.status})`);
    const parsed = await resp.json();
    const updatedCfg = { ...cfg, lastSyncAt: Date.now() };
    saveSyncConfig(updatedCfg);
    return { remoteState: parsed.state || parsed, syncedAt: parsed.syncedAt || Date.now(), cfg: updatedCfg };
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('WebDAV 连接被浏览器跨域 (CORS) 拦截，建议使用 GitHub 私有 Gist 同步。');
    }
    throw err;
  }
}
