import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const USER_CONFIG_DIR = path.join(os.homedir(), '.benang-workspace');
const USER_CONFIG_PATH = path.join(USER_CONFIG_DIR, 'config.json');
const LEGACY_CONFIG_PATH = path.join(PROJECT_ROOT, 'workspace.config.json');
const DEFAULT_WORKSPACE_DIR = path.join(PROJECT_ROOT, 'workspace-data');
const META_FILENAME = '.benang-meta.json';
const PORT = Number(process.env.PORT || 4173);
const IGNORED_NAMES = new Set([
  '$RECYCLE.BIN',
  'System Volume Information',
  'node_modules',
  '__pycache__',
  'venv',
]);
const MAX_TREE_ENTRIES = 3000;
const MAX_TREE_DEPTH = 8;

const MIME_TYPES = {
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
};

function normalizeRelPath(p = '') {
  return p.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
}

function sanitizeUserDirInput(rawDir) {
  let cleaned = String(rawDir || '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) {
    throw new Error('Path folder tidak boleh kosong.');
  }
  if (cleaned === '~' || cleaned.startsWith('~/') || cleaned.startsWith('~\\')) {
    cleaned = path.join(os.homedir(), cleaned.slice(1));
  }
  return path.resolve(cleaned);
}

function getCliWorkspaceArg() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if ((arg === '--workspace' || arg === '--dir') && args[i + 1]) {
      return args[i + 1];
    }
    if (arg.startsWith('--workspace=')) return arg.slice('--workspace='.length);
    if (arg.startsWith('--dir=')) return arg.slice('--dir='.length);
  }
  return null;
}

function isPathInside(parentDir, targetDir) {
  const normParent = path.resolve(parentDir);
  const normTarget = path.resolve(targetDir);
  if (normTarget === normParent) return true;
  const prefix = normParent.endsWith(path.sep) ? normParent : normParent + path.sep;
  if (process.platform === 'win32') {
    return normTarget.toLowerCase().startsWith(prefix.toLowerCase());
  }
  return normTarget.startsWith(prefix);
}

async function readWorkspaceConfig() {
  for (const cfgPath of [USER_CONFIG_PATH, LEGACY_CONFIG_PATH]) {
    try {
      const raw = await fs.readFile(cfgPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const recentRoots = Array.isArray(parsed.recentRoots)
          ? parsed.recentRoots.filter((p) => typeof p === 'string' && p.trim()).map((p) => path.resolve(p))
          : [];
        return {
          rootDir: parsed.rootDir ? path.resolve(parsed.rootDir) : null,
          recentRoots,
        };
      }
    } catch {
      // Try next config location.
    }
  }
  return { rootDir: null, recentRoots: [] };
}

async function writeWorkspaceConfig(rootDir, recentRoots) {
  await fs.mkdir(USER_CONFIG_DIR, { recursive: true });
  const deduped = [rootDir, ...recentRoots.filter((p) => p !== rootDir)].slice(0, 8);
  await fs.writeFile(
    USER_CONFIG_PATH,
    JSON.stringify({ rootDir, recentRoots: deduped }, null, 2),
    'utf8'
  );
  return deduped;
}

async function getWorkspaceContext() {
  const cliDir = getCliWorkspaceArg();
  const envDir = process.env.BENANG_WORKSPACE_DIR;
  const config = await readWorkspaceConfig();
  const overrideDir = cliDir || envDir;
  const rootDir = overrideDir
    ? sanitizeUserDirInput(overrideDir)
    : config.rootDir || DEFAULT_WORKSPACE_DIR;

  return {
    rootDir,
    isExternal: !isPathInside(PROJECT_ROOT, rootDir),
    recentRoots: config.recentRoots,
  };
}

async function setRootDir(rawDir, { copyFromCurrent = false, previousRootDir } = {}) {
  const resolved = sanitizeUserDirInput(rawDir);

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      throw new Error('Path tersebut adalah file, bukan folder.');
    }
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      await fs.mkdir(resolved, { recursive: true });
    } else {
      throw err;
    }
  }

  if (copyFromCurrent && previousRootDir && resolved !== path.resolve(previousRootDir)) {
    if (isPathInside(previousRootDir, resolved)) {
      throw new Error('Tidak dapat menyalin isi workspace ke subfolder di dalamnya sendiri.');
    }
    const targetEntries = await fs.readdir(resolved);
    if (targetEntries.length === 0) {
      await fs.cp(previousRootDir, resolved, { recursive: true });
    }
  }

  const config = await readWorkspaceConfig();
  const recentRoots = await writeWorkspaceConfig(resolved, config.recentRoots);
  return {
    rootDir: resolved,
    isExternal: !isPathInside(PROJECT_ROOT, resolved),
    recentRoots,
  };
}

function resolveInsideRoot(rootDir, relPath = '') {
  const cleaned = normalizeRelPath(relPath);
  const target = path.resolve(rootDir, cleaned);
  if (!isPathInside(rootDir, target)) {
    throw new Error('Path berada di luar folder workspace.');
  }
  return target;
}

function pickFolderNative(initialDir) {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const script = [
        '$ProgressPreference = "SilentlyContinue"',
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '[System.Windows.Forms.Application]::EnableVisualStyles()',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$owner.StartPosition = "Manual"',
        '$owner.Location = New-Object System.Drawing.Point(-32000, -32000)',
        '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
        '$dialog.Description = "Pilih folder workspace Benang (bisa di luar folder proyek)"',
        '$dialog.RootFolder = [System.Environment+SpecialFolder]::MyComputer',
        '$dialog.ShowNewFolderButton = $true',
        'if ($env:BENANG_PICK_INITIAL_DIR -and (Test-Path -LiteralPath $env:BENANG_PICK_INITIAL_DIR)) { $dialog.SelectedPath = $env:BENANG_PICK_INITIAL_DIR }',
        'try {',
        '  if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {',
        '    Write-Output $dialog.SelectedPath',
        '  }',
        '} finally { $owner.Dispose(); $dialog.Dispose() }',
      ].join('; ');

      const encoded = Buffer.from(script, 'utf16le').toString('base64');

      execFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-EncodedCommand', encoded],
        {
          env: { ...process.env, BENANG_PICK_INITIAL_DIR: initialDir || '' },
          windowsHide: true,
        },
        (err, stdout) => {
          if (err) {
            reject(new Error('Gagal membuka dialog pemilih folder Windows.'));
            return;
          }
          const picked = stdout.replace(/^\uFEFF/, '').trim();
          resolve(picked ? { canceled: false, path: picked } : { canceled: true });
        }
      );
      return;
    }

    if (process.platform === 'darwin') {
      const script = 'POSIX path of (choose folder with prompt "Pilih folder workspace Benang")';
      execFile('osascript', ['-e', script], (err, stdout) => {
        if (err) {
          resolve({ canceled: true });
          return;
        }
        const picked = stdout.trim();
        resolve(picked ? { canceled: false, path: picked } : { canceled: true });
      });
      return;
    }

    execFile('zenity', ['--file-selection', '--directory', '--title=Pilih folder workspace Benang'], (err, stdout) => {
      if (err) {
        resolve({ canceled: true });
        return;
      }
      const picked = stdout.trim();
      resolve(picked ? { canceled: false, path: picked } : { canceled: true });
    });
  });
}

function emptyMeta() {
  return {
    positions: {},
    pinned: {},
    threads: [],
    priorities: {},
    parkingLot: [],
  };
}

async function seedDefaultWorkspaceIfNeeded(rootDir) {
  const exists = fsSync.existsSync(rootDir);
  if (!exists) {
    await fs.mkdir(rootDir, { recursive: true });
  }

  const entries = await fs.readdir(rootDir);
  if (entries.length > 0) return;

  const kalkulusDir = path.join(rootDir, 'Kalkulus 1');
  const fisikaDir = path.join(rootDir, 'Fisika Dasar');
  const algoDir = path.join(rootDir, 'Algoritma & Pemrograman');

  await fs.mkdir(kalkulusDir, { recursive: true });
  await fs.mkdir(fisikaDir, { recursive: true });
  await fs.mkdir(algoDir, { recursive: true });

  await fs.writeFile(
    path.join(kalkulusDir, '01-Limit-dan-Kontinuitas.md'),
    `# Limit dan Kontinuitas\n\nKonsep dasar sebelum masuk ke turunan.\n\n## Poin Penting\n- Limit kiri dan limit kanan harus sama\n- Syarat fungsi kontinu di titik $c$: $f(c)$ ada, limit ada, dan nilainya sama\n\n## Catatan Belajar\nPastikan paham cara menyederhanakan bentuk tak tentu $0/0$.\n`,
    'utf8'
  );

  await fs.writeFile(
    path.join(kalkulusDir, '02-Turunan-Dasar.md'),
    `# Turunan Dasar\n\nTurunan mengukur laju perubahan sesaat dari suatu fungsi.\n\n## Rumus Inti\n$$f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}$$\n\n## Koneksi ke Matkul Lain\nDigunakan langsung pada **Fisika Dasar (Kinematika)** untuk mencari kecepatan dari fungsi posisi.\n`,
    'utf8'
  );

  await fs.writeFile(
    path.join(fisikaDir, '01-Kinematika-Gerak.md'),
    `# Kinematika Gerak\n\nMempelajari posisi $x(t)$, kecepatan $v(t)$, dan percepatan $a(t)$.\n\n## Hubungan Kalkulus\n- $v(t) = \\frac{dx}{dt}$ (turunan pertama posisi)\n- $a(t) = \\frac{dv}{dt}$ (turunan kecepatan)\n`,
    'utf8'
  );

  await fs.writeFile(
    path.join(fisikaDir, '02-Hukum-Newton.md'),
    `# Hukum Newton\n\nMenghubungkan gaya ($F$), massa ($m$), dan percepatan ($a$).\n\n$$\\Sigma F = m \\cdot a$$\n`,
    'utf8'
  );

  await fs.writeFile(
    path.join(algoDir, '01-Kompleksitas-Waktu.md'),
    `# Kompleksitas Waktu (Big-O)\n\nMengukur pertumbuhan waktu eksekusi algoritma seiring ukuran input $n$.\n\n- $O(1)$: Konstan\n- $O(\\log n)$: Binary Search\n- $O(n)$: Linear Scan\n- $O(n^2)$: Nested Loop\n`,
    'utf8'
  );

  const initialMeta = {
    positions: {
      '': {
        'Kalkulus 1/01-Limit-dan-Kontinuitas.md': { x: 60, y: 80 },
        'Kalkulus 1/02-Turunan-Dasar.md': { x: 370, y: 80 },
        'Fisika Dasar/01-Kinematika-Gerak.md': { x: 680, y: 80 },
        'Fisika Dasar/02-Hukum-Newton.md': { x: 680, y: 290 },
        'Algoritma & Pemrograman/01-Kompleksitas-Waktu.md': { x: 60, y: 290 },
      },
      'Kalkulus 1': {
        'Kalkulus 1/01-Limit-dan-Kontinuitas.md': { x: 80, y: 120 },
        'Kalkulus 1/02-Turunan-Dasar.md': { x: 420, y: 120 },
        'Fisika Dasar/01-Kinematika-Gerak.md': { x: 760, y: 120 },
      },
      'Fisika Dasar': {
        'Fisika Dasar/01-Kinematika-Gerak.md': { x: 100, y: 120 },
        'Fisika Dasar/02-Hukum-Newton.md': { x: 440, y: 120 },
        'Kalkulus 1/02-Turunan-Dasar.md': { x: 100, y: 310 },
      },
    },
    pinned: {
      'Kalkulus 1': ['Fisika Dasar/01-Kinematika-Gerak.md'],
      'Fisika Dasar': ['Kalkulus 1/02-Turunan-Dasar.md'],
    },
    threads: [
      {
        id: 'seed-1',
        sourcePath: 'Kalkulus 1/01-Limit-dan-Kontinuitas.md',
        targetPath: 'Kalkulus 1/02-Turunan-Dasar.md',
        label: 'Prasyarat dasar',
        color: '#ef4444',
        note: 'Turunan didefinisikan menggunakan limit.',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'seed-2',
        sourcePath: 'Kalkulus 1/02-Turunan-Dasar.md',
        targetPath: 'Fisika Dasar/01-Kinematika-Gerak.md',
        label: 'Dipakai untuk v(t) & a(t)',
        color: '#3b82f6',
        note: 'Kecepatan adalah turunan pertama dari posisi.',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'seed-3',
        sourcePath: 'Fisika Dasar/01-Kinematika-Gerak.md',
        targetPath: 'Fisika Dasar/02-Hukum-Newton.md',
        label: 'Lanjutan materi',
        color: '#10b981',
        note: 'Percepatan dari kinematika dipakai dalam F = m·a.',
        createdAt: new Date().toISOString(),
      },
    ],
  };

  await fs.writeFile(path.join(rootDir, META_FILENAME), JSON.stringify(initialMeta, null, 2), 'utf8');
}

async function readMeta(rootDir) {
  const metaPath = path.join(rootDir, META_FILENAME);
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      positions: parsed.positions || {},
      pinned: parsed.pinned || {},
      threads: Array.isArray(parsed.threads) ? parsed.threads : [],
      priorities: parsed.priorities && typeof parsed.priorities === 'object' ? parsed.priorities : {},
      parkingLot: Array.isArray(parsed.parkingLot) ? parsed.parkingLot : [],
    };
  } catch {
    return emptyMeta();
  }
}

async function writeMeta(rootDir, meta) {
  const metaPath = path.join(rootDir, META_FILENAME);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
}

function detectFileKind(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (['.md', '.txt', '.json', '.csv'].includes(ext)) return 'note';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  return 'file';
}

async function buildTree(rootDir, currentRel = '', depth = 0, state = { count: 0 }) {
  if (depth > MAX_TREE_DEPTH || state.count >= MAX_TREE_ENTRIES) {
    return [];
  }

  const fullPath = resolveInsideRoot(rootDir, currentRel);
  let entries = [];
  try {
    entries = await fs.readdir(fullPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const visible = entries.filter(
    (entry) => !entry.name.startsWith('.') && !IGNORED_NAMES.has(entry.name)
  );

  const resolvedEntries = [];
  for (const entry of visible) {
    if (state.count >= MAX_TREE_ENTRIES) break;
    const rel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
    const entryFull = path.join(fullPath, entry.name);
    try {
      if (entry.isDirectory()) {
        state.count += 1;
        resolvedEntries.push({ entry, rel, stats: null, isDir: true });
      } else {
        const stats = await fs.stat(entryFull);
        state.count += 1;
        resolvedEntries.push({ entry, rel, stats, isDir: stats.isDirectory() });
      }
    } catch {
      // Skip unreadable or broken entries inside external folders.
    }
  }

  resolvedEntries.sort((a, b) => {
    if (a.isDir && !b.isDir) return -1;
    if (!a.isDir && b.isDir) return 1;
    return a.entry.name.localeCompare(b.entry.name, 'id');
  });

  const nodes = [];
  for (const item of resolvedEntries) {
    if (item.isDir) {
      nodes.push({
        type: 'folder',
        name: item.entry.name,
        path: item.rel,
        children: await buildTree(rootDir, item.rel, depth + 1, state),
      });
    } else {
      nodes.push({
        type: 'file',
        name: item.entry.name,
        path: item.rel,
        kind: detectFileKind(item.entry.name),
        ext: path.extname(item.entry.name).toLowerCase(),
        size: item.stats?.size ?? 0,
        updatedAt: item.stats ? item.stats.mtime.toISOString() : new Date(0).toISOString(),
      });
    }
  }
  return nodes;
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

const sseClients = new Set();
let activeWatcher = null;
let watchedRoot = null;
let watchDebounceTimer = null;

function shouldIgnoreWatchedFile(filename) {
  if (!filename) return false;
  const normalized = String(filename).replaceAll('\\', '/');
  const parts = normalized.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === META_FILENAME || part.startsWith('.') || IGNORED_NAMES.has(part)) {
      return true;
    }
  }
  return false;
}

function broadcastWorkspaceChange(reason = 'fs') {
  const payload = `event: workspace-changed\ndata: ${JSON.stringify({ reason })}\n\n`;
  for (const clientRes of sseClients) {
    try {
      clientRes.write(payload);
    } catch {
      sseClients.delete(clientRes);
    }
  }
}

function ensureWorkspaceWatcher(rootDir) {
  const resolved = path.resolve(rootDir);
  if (watchedRoot === resolved && activeWatcher) return;

  if (activeWatcher) {
    try {
      activeWatcher.close();
    } catch {
      // Ignore close error on stale watcher.
    }
    activeWatcher = null;
    watchedRoot = null;
  }

  try {
    const supportsRecursive = process.platform === 'win32' || process.platform === 'darwin';
    const watcher = fsSync.watch(
      resolved,
      { recursive: supportsRecursive },
      (_eventType, filename) => {
        if (shouldIgnoreWatchedFile(filename)) return;
        if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
        watchDebounceTimer = setTimeout(() => {
          broadcastWorkspaceChange('fs');
        }, 250);
      }
    );
    watcher.on('error', () => {
      try {
        watcher.close();
      } catch {
        // Ignore.
      }
      if (activeWatcher === watcher) {
        activeWatcher = null;
        watchedRoot = null;
      }
    });
    activeWatcher = watcher;
    watchedRoot = resolved;
  } catch {
    // Directory may not be watchable; fallback to focus refresh in client.
  }
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  try {
    let ctx = await getWorkspaceContext();
    let rootDir = ctx.rootDir;
    if (rootDir === DEFAULT_WORKSPACE_DIR) {
      await seedDefaultWorkspaceIfNeeded(rootDir);
    } else {
      await fs.mkdir(rootDir, { recursive: true });
    }

    if (req.method === 'GET' && pathname === '/api/workspace/events') {
      ensureWorkspaceWatcher(rootDir);
      req.socket?.setTimeout?.(0);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      sseClients.add(res);

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
          sseClients.delete(res);
        }
      }, 25000);

      req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/workspace') {
      ensureWorkspaceWatcher(rootDir);
      const [tree, meta] = await Promise.all([buildTree(rootDir), readMeta(rootDir)]);
      sendJson(res, 200, {
        rootDir,
        isExternal: ctx.isExternal,
        recentRoots: ctx.recentRoots,
        tree,
        meta,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/workspace/pick-folder') {
      const result = await pickFolderNative(rootDir);
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/workspace/root') {
      const body = await readJsonBody(req);
      if (!body.rootDir || typeof body.rootDir !== 'string') {
        sendJson(res, 400, { error: 'Path folder tidak valid.' });
        return;
      }
      ctx = await setRootDir(body.rootDir, {
        copyFromCurrent: Boolean(body.copyFromCurrent),
        previousRootDir: rootDir,
      });
      rootDir = ctx.rootDir;
      ensureWorkspaceWatcher(rootDir);
      broadcastWorkspaceChange('root');
      const [tree, meta] = await Promise.all([buildTree(rootDir), readMeta(rootDir)]);
      sendJson(res, 200, {
        rootDir,
        isExternal: ctx.isExternal,
        recentRoots: ctx.recentRoots,
        tree,
        meta,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/folders') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      if (!name || name.includes('/') || name.includes('\\')) {
        sendJson(res, 400, { error: 'Nama folder tidak valid.' });
        return;
      }
      const parentPath = normalizeRelPath(body.parentPath || '');
      const rel = parentPath ? `${parentPath}/${name}` : name;
      const full = resolveInsideRoot(rootDir, rel);
      await fs.mkdir(full, { recursive: true });
      sendJson(res, 201, { path: rel });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/notes') {
      const body = await readJsonBody(req);
      let rel = normalizeRelPath(body.path || '');
      if (!rel) {
        const folderPath = normalizeRelPath(body.folderPath || '');
        let filename = String(body.name || '').trim();
        if (!filename) {
          sendJson(res, 400, { error: 'Nama catatan wajib diisi.' });
          return;
        }
        if (!filename.includes('.')) filename += '.md';
        rel = folderPath ? `${folderPath}/${filename}` : filename;
      }
      const full = resolveInsideRoot(rootDir, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, String(body.content ?? ''), 'utf8');
      sendJson(res, 200, { path: rel });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/file') {
      const rel = normalizeRelPath(url.searchParams.get('path') || '');
      const full = resolveInsideRoot(rootDir, rel);
      const kind = detectFileKind(full);
      if (kind !== 'note') {
        sendJson(res, 200, { path: rel, kind, content: null });
        return;
      }
      const content = await fs.readFile(full, 'utf8');
      sendJson(res, 200, { path: rel, kind, content });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/raw') {
      const rel = normalizeRelPath(url.searchParams.get('path') || '');
      const full = resolveInsideRoot(rootDir, rel);
      const ext = path.extname(full).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const data = await fs.readFile(full);
      res.writeHead(200, {
        'Content-Type': mime,
        'Access-Control-Allow-Origin': '*',
      });
      res.end(data);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/item/rename') {
      const body = await readJsonBody(req);
      const oldPath = normalizeRelPath(body.oldPath || '');
      const newName = String(body.newName || '').trim();
      if (!oldPath) {
        sendJson(res, 400, { error: 'Path lama wajib diisi.' });
        return;
      }
      if (!newName || newName === '.' || newName === '..' || newName.includes('/') || newName.includes('\\')) {
        sendJson(res, 400, { error: 'Nama baru tidak valid.' });
        return;
      }

      const lastSlash = oldPath.lastIndexOf('/');
      const parent = lastSlash === -1 ? '' : oldPath.slice(0, lastSlash);
      const newPath = parent ? `${parent}/${newName}` : newName;
      if (newPath === oldPath) {
        sendJson(res, 200, { oldPath, newPath });
        return;
      }

      const oldFull = resolveInsideRoot(rootDir, oldPath);
      const newFull = resolveInsideRoot(rootDir, newPath);
      const isCaseOnlyRename = oldFull.toLowerCase() === newFull.toLowerCase();
      if (!isCaseOnlyRename && fsSync.existsSync(newFull)) {
        sendJson(res, 409, { error: 'Nama file atau folder sudah ada.' });
        return;
      }

      await fs.rename(oldFull, newFull);

      const meta = await readMeta(rootDir);
      const isPrefix = (target) => target === oldPath || target.startsWith(`${oldPath}/`);
      const remapPath = (target) =>
        isPrefix(target) ? `${newPath}${target.slice(oldPath.length)}` : target;

      meta.threads = meta.threads.map((t) => ({
        ...t,
        sourcePath: remapPath(t.sourcePath),
        targetPath: remapPath(t.targetPath),
      }));

      const nextPinned = {};
      for (const [board, list] of Object.entries(meta.pinned)) {
        nextPinned[remapPath(board)] = list.map(remapPath);
      }
      meta.pinned = nextPinned;

      const nextPositions = {};
      for (const [board, boardMap] of Object.entries(meta.positions)) {
        const remappedBoard = {};
        for (const [itemKey, pos] of Object.entries(boardMap || {})) {
          remappedBoard[remapPath(itemKey)] = pos;
        }
        nextPositions[remapPath(board)] = remappedBoard;
      }
      meta.positions = nextPositions;

      const nextPriorities = {};
      for (const [fileKey, level] of Object.entries(meta.priorities)) {
        nextPriorities[remapPath(fileKey)] = level;
      }
      meta.priorities = nextPriorities;

      meta.parkingLot = meta.parkingLot.map((item) =>
        item.filePath ? { ...item, filePath: remapPath(item.filePath) } : item
      );

      await writeMeta(rootDir, meta);
      sendJson(res, 200, { oldPath, newPath });
      return;
    }

    if (req.method === 'DELETE' && pathname === '/api/item') {
      const rel = normalizeRelPath(url.searchParams.get('path') || '');
      if (!rel) {
        sendJson(res, 400, { error: 'Path wajib diisi.' });
        return;
      }
      const full = resolveInsideRoot(rootDir, rel);
      await fs.rm(full, { recursive: true, force: true });

      const meta = await readMeta(rootDir);
      const isPrefix = (target) => target === rel || target.startsWith(`${rel}/`);
      meta.threads = meta.threads.filter((t) => !isPrefix(t.sourcePath) && !isPrefix(t.targetPath));
      for (const board of Object.keys(meta.pinned)) {
        if (isPrefix(board)) {
          delete meta.pinned[board];
        } else {
          meta.pinned[board] = meta.pinned[board].filter((p) => !isPrefix(p));
        }
      }
      for (const board of Object.keys(meta.positions)) {
        if (isPrefix(board)) {
          delete meta.positions[board];
        } else {
          for (const itemKey of Object.keys(meta.positions[board] || {})) {
            if (isPrefix(itemKey)) delete meta.positions[board][itemKey];
          }
        }
      }
      for (const fileKey of Object.keys(meta.priorities)) {
        if (isPrefix(fileKey)) delete meta.priorities[fileKey];
      }
      meta.parkingLot = meta.parkingLot.map((item) =>
        item.filePath && isPrefix(item.filePath) ? { ...item, filePath: undefined } : item
      );
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/meta/positions') {
      const body = await readJsonBody(req);
      const boardPath = normalizeRelPath(body.boardPath || '');
      const meta = await readMeta(rootDir);
      meta.positions[boardPath] = {
        ...(meta.positions[boardPath] || {}),
        ...(body.positions || {}),
      };
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/meta/pin') {
      const body = await readJsonBody(req);
      const boardPath = normalizeRelPath(body.boardPath || '');
      const itemPath = normalizeRelPath(body.itemPath || '');
      if (!itemPath) {
        sendJson(res, 400, { error: 'itemPath wajib diisi.' });
        return;
      }
      const meta = await readMeta(rootDir);
      const current = new Set(meta.pinned[boardPath] || []);
      if (body.pinned === false) {
        current.delete(itemPath);
      } else {
        current.add(itemPath);
      }
      meta.pinned[boardPath] = Array.from(current);
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { pinned: meta.pinned[boardPath] });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/threads') {
      const body = await readJsonBody(req);
      const sourcePath = normalizeRelPath(body.sourcePath || '');
      const targetPath = normalizeRelPath(body.targetPath || '');
      if (!sourcePath || !targetPath || sourcePath === targetPath) {
        sendJson(res, 400, { error: 'Sumber dan tujuan benang tidak valid.' });
        return;
      }
      const meta = await readMeta(rootDir);
      const thread = {
        id: crypto.randomUUID(),
        sourcePath,
        targetPath,
        label: String(body.label || 'Terhubung').trim(),
        color: String(body.color || '#3b82f6'),
        note: String(body.note || ''),
        createdAt: new Date().toISOString(),
      };
      meta.threads.push(thread);
      await writeMeta(rootDir, meta);
      sendJson(res, 201, { thread });
      return;
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/threads/')) {
      const id = decodeURIComponent(pathname.slice('/api/threads/'.length));
      const body = await readJsonBody(req);
      const meta = await readMeta(rootDir);
      const idx = meta.threads.findIndex((t) => t.id === id);
      if (idx === -1) {
        sendJson(res, 404, { error: 'Benang tidak ditemukan.' });
        return;
      }
      meta.threads[idx] = {
        ...meta.threads[idx],
        ...(body.label !== undefined ? { label: String(body.label) } : {}),
        ...(body.color !== undefined ? { color: String(body.color) } : {}),
        ...(body.note !== undefined ? { note: String(body.note) } : {}),
      };
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { thread: meta.threads[idx] });
      return;
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/threads/')) {
      const id = decodeURIComponent(pathname.slice('/api/threads/'.length));
      const meta = await readMeta(rootDir);
      meta.threads = meta.threads.filter((t) => t.id !== id);
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/meta/priority') {
      const body = await readJsonBody(req);
      const filePath = normalizeRelPath(body.filePath || '');
      if (!filePath) {
        sendJson(res, 400, { error: 'filePath wajib diisi.' });
        return;
      }
      const priority = body.priority;
      if (priority !== null && priority !== undefined && !['must', 'should', 'nice'].includes(priority)) {
        sendJson(res, 400, { error: 'Kategori prioritas tidak valid.' });
        return;
      }
      const meta = await readMeta(rootDir);
      if (!priority) {
        delete meta.priorities[filePath];
      } else {
        meta.priorities[filePath] = priority;
      }
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { priorities: meta.priorities });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/parking') {
      const body = await readJsonBody(req);
      const text = String(body.text || '').trim();
      if (!text) {
        sendJson(res, 400, { error: 'Catatan parkir wajib diisi.' });
        return;
      }
      const tag = ['konsep', 'penasaran', 'ide'].includes(body.tag) ? body.tag : 'penasaran';
      const filePath = body.filePath ? normalizeRelPath(String(body.filePath)) : undefined;
      const meta = await readMeta(rootDir);
      const item = {
        id: crypto.randomUUID(),
        text,
        tag,
        ...(filePath ? { filePath } : {}),
        done: false,
        createdAt: new Date().toISOString(),
      };
      meta.parkingLot.unshift(item);
      await writeMeta(rootDir, meta);
      sendJson(res, 201, { item });
      return;
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/parking/')) {
      const id = decodeURIComponent(pathname.slice('/api/parking/'.length));
      const body = await readJsonBody(req);
      const meta = await readMeta(rootDir);
      const idx = meta.parkingLot.findIndex((p) => p.id === id);
      if (idx === -1) {
        sendJson(res, 404, { error: 'Catatan parkir tidak ditemukan.' });
        return;
      }
      const current = meta.parkingLot[idx];
      meta.parkingLot[idx] = {
        ...current,
        ...(body.text !== undefined ? { text: String(body.text).trim() || current.text } : {}),
        ...(body.tag !== undefined && ['konsep', 'penasaran', 'ide'].includes(body.tag)
          ? { tag: body.tag }
          : {}),
        ...(body.done !== undefined ? { done: Boolean(body.done) } : {}),
      };
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { item: meta.parkingLot[idx] });
      return;
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/parking/')) {
      const id = decodeURIComponent(pathname.slice('/api/parking/'.length));
      const meta = await readMeta(rootDir);
      meta.parkingLot = meta.parkingLot.filter((p) => p.id !== id);
      await writeMeta(rootDir, meta);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: 'Endpoint tidak ditemukan.' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Benang Workspace local server running at http://127.0.0.1:${PORT}`);
});
