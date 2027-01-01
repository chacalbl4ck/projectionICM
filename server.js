// =====================================================================
// Servidor Local + Ponte Wi-Fi em Tempo Real (Zero Dependências Externas)
// =====================================================================
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SYSTEM_VERSION = '3.0';
const GITHUB_OWNER = 'chacalbl4ck';
const GITHUB_REPO = 'projectionICMv2';
const GITHUB_BRANCH = 'main';

let cachedServerBuildInfo = null;
function resolveGitBuildInfo(rootDir) {
    if (cachedServerBuildInfo) return cachedServerBuildInfo;
    let commit = '';
    let commitFull = '';
    let branch = 'main';
    let source = 'local';

    try {
        const gitDir = path.join(rootDir, '.git');
        const headPath = path.join(gitDir, 'HEAD');
        if (fs.existsSync(headPath)) {
            const headRaw = fs.readFileSync(headPath, 'utf8').trim();
            if (headRaw.startsWith('ref:')) {
                const refNorm = headRaw.slice(4).trim();
                if (refNorm.startsWith('refs/heads/')) branch = refNorm.slice('refs/heads/'.length);
                const refFile = path.join(gitDir, refNorm);
                if (fs.existsSync(refFile)) {
                    commitFull = fs.readFileSync(refFile, 'utf8').trim();
                } else {
                    const packed = path.join(gitDir, 'packed-refs');
                    if (fs.existsSync(packed)) {
                        for (const line of fs.readFileSync(packed, 'utf8').split(/\r?\n/)) {
                            if (!line || line.startsWith('#') || line.startsWith('^')) continue;
                            const parts = line.trim().split(/\s+/);
                            if (parts.length >= 2 && parts[1] === refNorm) {
                                commitFull = parts[0];
                                break;
                            }
                        }
                    }
                }
            } else if (/^[0-9a-f]{7,64}$/i.test(headRaw)) {
                commitFull = headRaw;
                branch = 'detached';
            }
            if (commitFull) {
                commitFull = commitFull.toLowerCase();
                commit = commitFull.slice(0, 7);
                source = 'git';
            }
        }
    } catch (e) {}

    if (!commit) {
        try {
            const biPath = path.join(rootDir, 'build_info.json');
            if (fs.existsSync(biPath)) {
                const parsed = JSON.parse(fs.readFileSync(biPath, 'utf8'));
                if (parsed && parsed.commit) {
                    commit = String(parsed.commit);
                    commitFull = String(parsed.commitFull || parsed.commit);
                    branch = String(parsed.branch || branch);
                    source = 'build_info.json';
                }
            }
        } catch (e) {}
    }

    cachedServerBuildInfo = {
        version: SYSTEM_VERSION,
        commit: commit || 'local',
        commitFull: commitFull || '',
        branch,
        source
    };
    return cachedServerBuildInfo;
}

// Token fino do GitHub armazenado criptografado (AES-256-CBC) — nunca em texto plano no código
const EMBEDDED_TOKEN_KEY_B64 = 'koWk4lwjWvDWOWPIMjFOQkqunPUoL6dW33jX855osQA=';
const EMBEDDED_TOKEN_IV_B64 = 'uI8x2JtIh9sUYWDpsxJDwQ==';
const EMBEDDED_TOKEN_CIPHER_B64 = 'eX8zEOjP8rM1gaMKmgjhvc4k8OYPvMxNPeHTKk+GGWpvGIeNNWiB0xtR27LgBXPisKcO9S0pxqSw8lPVSzTyYXn6ashgAmz+F9gJQiKE9Iq/s+yUhiGT67cY3JFNiJL6';

function decryptEmbeddedToken() {
    const key = Buffer.from(EMBEDDED_TOKEN_KEY_B64, 'base64');
    const iv = Buffer.from(EMBEDDED_TOKEN_IV_B64, 'base64');
    const cipherBuf = Buffer.from(EMBEDDED_TOKEN_CIPHER_B64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let plain = decipher.update(cipherBuf, undefined, 'utf8');
    plain += decipher.final('utf8');
    return plain.trim();
}

function classifyDatabaseKey(relPath) {
    const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (clean === 'data/coletanea.db') return 'coletanea';
    if (clean === 'data/cias.db' || /^data\/cias_part\d+\.db$/.test(clean)) return 'cias_animada';
    if (clean === 'data/cias_sem_animacao.db') return 'cias_sem_animacao';
    if (/^data\/user_\d+\.db$/.test(clean)) return 'user';
    return null;
}

function isPreservedUpdatePath(relPath) {
    const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.includes('..')) return true;
    const lower = clean.toLowerCase();
    if (lower === 'data/data.json') return true;
    if (lower === 'data/cias.db' || /^data\/cias_part\d+\.db$/.test(lower) || lower === 'data/cias_sem_animacao.db' || /^data\/user_\d+\.db$/.test(lower)) return true;
    if (lower === 'projecao_icm_log.txt') return true;
    if (lower === '.update_version.json') return true;
    if (lower === 'server_settings.json') return true;
    if (lower === 'updater_config.json') return true;
    if (lower === '.active_port' || lower === '.bundle_version') return true;
    if (lower.startsWith('.git/') || lower === '.git') return true;
    return false;
}

function shouldProcessUpdateEntryNode(relPath, opts) {
    if (!opts) return !isPreservedUpdatePath(relPath);
    const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.includes('..')) return false;
    const lower = clean.toLowerCase();
    if (lower === 'data/data.json' || lower === 'projecao_icm_log.txt' || lower === '.update_version.json' ||
        lower === 'server_settings.json' || lower === 'updater_config.json' || lower === '.active_port' ||
        lower === '.bundle_version' || lower.startsWith('.git/') || lower === '.git') return false;
    const dbKey = classifyDatabaseKey(lower);
    if (dbKey) {
        if (dbKey === 'coletanea') return !!opts.updateColetanea;
        if (dbKey === 'cias_animada') return !!opts.updateCiasAnimada;
        if (dbKey === 'cias_sem_animacao') return !!opts.updateCiasSemAnimacao;
        if (dbKey === 'user') return !!opts.updateUserDb;
        return false;
    }
    if (lower.endsWith('.db') || lower.endsWith('.db-wal') || lower.endsWith('.db-shm')) return false;
    return opts.updateAppFiles !== false;
}

function createSystemLogger(rootDir) {
    const logPath = path.join(path.resolve(rootDir || __dirname), 'projecao_icm_log.txt');
    const RETENTION_MS = 10 * 24 * 60 * 60 * 1000;

    function buildHeader(now) {
        return [
            '# ===== PROJECAO ICM v' + SYSTEM_VERSION + ' - LOG DO SISTEMA =====',
            '# LOG_CREATED_AT=' + now.toISOString(),
            '# RECYCLE_DAYS=10',
            ''
        ].join('\n');
    }

    function recycleIfExpired() {
        try {
            const now = new Date();
            if (!fs.existsSync(logPath)) {
                fs.writeFileSync(logPath, buildHeader(now), 'utf8');
                return false;
            }
            const stats = fs.statSync(logPath);
            let createdAtMs = stats.birthtimeMs || stats.mtimeMs || Date.now();
            try {
                const fd = fs.openSync(logPath, 'r');
                const buf = Buffer.alloc(256);
                const bytes = fs.readSync(fd, buf, 0, 256, 0);
                fs.closeSync(fd);
                const head = buf.slice(0, bytes).toString('utf8');
                const m = head.match(/LOG_CREATED_AT=([^\r\n]+)/);
                if (m) {
                    const parsed = Date.parse(m[1].trim());
                    if (!isNaN(parsed)) createdAtMs = parsed;
                }
            } catch (e) {}

            if ((Date.now() - createdAtMs) >= RETENTION_MS) {
                fs.writeFileSync(logPath, buildHeader(now) + '[' + now.toISOString() + '] [INFO] [LOGGER] Log reciclado automaticamente apos 10 dias.\n', 'utf8');
                return true;
            }
            return false;
        } catch (e) {
            return false;
        }
    }

    function write(level, category, message, details) {
        try {
            recycleIfExpired();
            const ts = new Date().toISOString();
            const lvl = String(level || 'INFO').toUpperCase();
            const cat = String(category || 'SYSTEM').toUpperCase();
            const msg = String(message || '').replace(/\r?\n/g, ' ').trim();
            const det = details ? (' | ' + String(details).replace(/\r?\n/g, ' ').trim()) : '';
            fs.appendFileSync(logPath, '[' + ts + '] [' + lvl + '] [' + cat + '] ' + msg + det + '\n', 'utf8');
        } catch (e) {}
    }

    return {
        logPath,
        recycleIfExpired,
        write,
        info: (cat, msg, det) => write('INFO', cat, msg, det),
        warn: (cat, msg, det) => write('WARN', cat, msg, det),
        error: (cat, msg, det) => write('ERROR', cat, msg, det)
    };
}

function getSettingsFilePath(rootDir) {
    return path.join(path.resolve(rootDir || __dirname), 'server_settings.json');
}

function loadServerSettings(rootDir) {
    const defaults = { port: 3000, pinEnabled: true };
    try {
        const p = getSettingsFilePath(rootDir);
        if (!fs.existsSync(p)) return defaults;
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        const port = parseInt(parsed.port, 10);
        return {
            port: (!isNaN(port) && port >= 1024 && port <= 65535) ? port : 3000,
            pinEnabled: (typeof parsed.pinEnabled === 'boolean') ? parsed.pinEnabled : true
        };
    } catch (e) {
        return defaults;
    }
}

function saveServerSettings(rootDir, settings) {
    try {
        const cur = loadServerSettings(rootDir);
        const port = (settings && typeof settings.port === 'number' && settings.port >= 1024 && settings.port <= 65535)
            ? Math.floor(settings.port)
            : cur.port;
        const pinEnabled = (settings && typeof settings.pinEnabled === 'boolean')
            ? settings.pinEnabled
            : cur.pinEnabled;
        const next = { port, pinEnabled, updatedAt: new Date().toISOString() };
        fs.writeFileSync(getSettingsFilePath(rootDir), JSON.stringify(next, null, 2), 'utf8');
        return next;
    } catch (e) {
        return null;
    }
}

function githubApiRequest(apiPath, token, acceptHeader) {
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'api.github.com',
            path: apiPath,
            method: 'GET',
            headers: {
                'User-Agent': 'ProjecaoICM-Updater/' + SYSTEM_VERSION,
                'Authorization': 'Bearer ' + token,
                'Accept': acceptHeader || 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28'
            }
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const buf = Buffer.concat(chunks);
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ statusCode: res.statusCode, body: buf });
                } else {
                    reject(new Error('GitHub HTTP ' + res.statusCode + ': ' + buf.toString('utf8').slice(0, 200)));
                }
            });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => req.destroy(new Error('Timeout na comunicação com o GitHub.')));
        req.end();
    });
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
    '.otf': 'font/otf',
    '.mp4': 'video/mp4',
    '.avi': 'video/x-msvideo'
};

function obterIpsLocais() {
    const nets = os.networkInterfaces();
    const list = [];
    Object.keys(nets).forEach((name) => {
        const ifaces = nets[name] || [];
        ifaces.forEach((iface) => {
            if (iface.family === 'IPv4' && !iface.internal) {
                const addr = iface.address;
                // Ignora IPs link-local APIPA (169.254.x.x) se houver LAN válida
                list.push({ name, address: addr, isApipa: addr.startsWith('169.254.') });
            }
        });
    });
    const validos = list.filter((i) => !i.isApipa);
    const selecionados = validos.length > 0 ? validos : list;
    return selecionados.map((i) => i.address);
}

function isLoopbackAddress(addr) {
    if (!addr) return false;
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function sendJson(res, statusCode, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    res.end(body);
}

function readRawBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const limit = maxBytes || 65536;
        let received = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            received += chunk.length;
            if (received > limit) {
                reject(new Error('PayloadTooLarge'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function readJsonBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const limit = maxBytes || 65536;
        let received = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            received += chunk.length;
            if (received > limit) {
                reject(new Error('PayloadTooLarge'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                const raw = Buffer.concat(chunks).toString('utf8');
                resolve(raw ? JSON.parse(raw) : {});
            } catch (err) {
                reject(new Error('InvalidJSON'));
            }
        });
        req.on('error', reject);
    });
}

function createAppServer(options) {
    const opts = options || {};
    const rootDir = path.resolve(opts.rootDir || __dirname);
    const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
    const sysLogger = opts.logger || createSystemLogger(rootDir);
    const persistedSettings = loadServerSettings(rootDir);

    let pinEnabled = (typeof opts.pinEnabled === 'boolean') ? opts.pinEnabled : persistedSettings.pinEnabled;
    let configuredPort = parseInt(opts.port || persistedSettings.port || 3000, 10) || 3000;
    let accessPin = opts.pin ? String(opts.pin) : String(crypto.randomInt(1000, 10000));

    const hostClients = new Set();
    const remoteClients = new Set();

    let latestState = {
        activeSlide: 0,
        totalSlides: 0,
        isBlackout: false,
        isFrozen: false,
        telaoConnected: false,
        slides: [],
        queue: [],
        updatedAt: Date.now()
    };

    let latestLibrary = {
        songs: [],
        warnings: [],
        media: [],
        updatedAt: Date.now()
    };

    function enviarSse(res, eventName, dataObj) {
        try {
            res.write('event: ' + eventName + '\ndata: ' + JSON.stringify(dataObj) + '\n\n');
        } catch (e) {
            hostClients.delete(res);
            remoteClients.delete(res);
        }
    }

    function broadcastRemotes(eventName, dataObj) {
        remoteClients.forEach((clientRes) => enviarSse(clientRes, eventName, dataObj));
    }

    function broadcastHosts(eventName, dataObj) {
        hostClients.forEach((clientRes) => enviarSse(clientRes, eventName, dataObj));
    }

    function notificarStatusParaHost() {
        broadcastHosts('remotes', {
            count: remoteClients.size,
            pinEnabled,
            pin: accessPin
        });
    }

    function isRemoteAuthorized(req, parsedUrl) {
        if (!pinEnabled) return true;
        const headerPin = req.headers['x-remote-pin'];
        const queryPin = parsedUrl.searchParams.get('pin');
        const provided = String(headerPin || queryPin || '').trim();
        return provided.length > 0 && provided === accessPin;
    }

    function serveStaticFile(req, res, pathname) {
        let reqPath = decodeURIComponent(pathname || '/');
        if (reqPath === '/') reqPath = '/index.html';
        if (reqPath.toLowerCase() === '/favicon.ico') reqPath = '/imagens/ProjecaoICM.ico';

        const resolved = path.resolve(rootDir, '.' + reqPath);
        if (resolved !== rootDir && !resolved.startsWith(rootPrefix)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Acesso negado');
            return;
        }

        const rel = path.relative(rootDir, resolved);
        const baseName = path.basename(resolved).toLowerCase();
        // Protege scripts de servidor/lote, configurações sensíveis, logs, banco SQLite e arquivos ocultos (.git, etc.)
        if (rel.startsWith('..') || baseName.startsWith('.') || baseName === 'server.js' || baseName === 'iniciar_com_wifi.bat' || baseName === 'server_settings.json' || baseName === 'updater_config.json' || baseName === 'projecao_icm_log.txt' || baseName.endsWith('.db') || baseName.endsWith('.db-wal') || baseName.endsWith('.db-shm') || baseName.endsWith('.pptx')) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Acesso restrito');
            return;
        }

        fs.stat(resolved, (err, stats) => {
            if (err || !stats.isFile()) {
                if (sysLogger) sysLogger.warn('HTTP', 'Arquivo estático não encontrado (404)', reqPath);
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Arquivo não encontrado');
                return;
            }

            const ext = path.extname(resolved).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';
            const rangeHeader = req.headers.range;

            if (rangeHeader) {
                const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
                if (match) {
                    const start = match[1] ? parseInt(match[1], 10) : 0;
                    const end = match[2] ? Math.min(stats.size - 1, parseInt(match[2], 10)) : stats.size - 1;
                    if (start <= end && start < stats.size) {
                        res.writeHead(206, {
                            'Content-Range': 'bytes ' + start + '-' + end + '/' + stats.size,
                            'Accept-Ranges': 'bytes',
                            'Content-Length': (end - start) + 1,
                            'Content-Type': contentType
                        });
                        fs.createReadStream(resolved, { start, end }).pipe(res);
                        return;
                    }
                }
            }

            const cacheCtrl = (reqPath.startsWith('/fontes/') || reqPath.startsWith('/bible/'))
                ? 'public, max-age=86400'
                : (reqPath.startsWith('/imagens/') ? 'public, max-age=3600' : 'no-cache');

            res.writeHead(200, {
                'Content-Type': contentType,
                'Content-Length': stats.size,
                'Cache-Control': cacheCtrl,
                'Accept-Ranges': 'bytes'
            });
            fs.createReadStream(resolved).pipe(res);
        });
    }

    function runDbHelper(cmdName, payloadObj) {
        return new Promise((resolve, reject) => {
            const dbPath = path.join(rootDir, 'data', 'coletanea.db');
            const cliScript = path.join(rootDir, 'tools', 'db_cli.py');
            const inputStr = payloadObj ? JSON.stringify(payloadObj) : '';
            const bins = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
            let idx = 0;

            function tryNext(lastErr) {
                if (idx >= bins.length) {
                    return reject(lastErr || new Error('Python/SQLite helper indisponível em server.js'));
                }
                const bin = bins[idx++];
                const child = execFile(bin, [cliScript, cmdName, dbPath], {
                    encoding: 'utf8',
                    maxBuffer: 32 * 1024 * 1024
                }, (err, stdout) => {
                    if (err) {
                        if (err.code === 'ENOENT') return tryNext(err);
                        return reject(err);
                    }
                    try {
                        resolve(JSON.parse(stdout));
                    } catch (parseErr) {
                        reject(parseErr);
                    }
                });
                if (child.stdin) {
                    child.stdin.write(inputStr);
                    child.stdin.end();
                }
            }
            tryNext(null);
        });
    }

    const server = http.createServer(async (req, res) => {
        const parsedUrl = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
        const pathname = parsedUrl.pathname;
        const isLocalHost = isLoopbackAddress(req.socket && req.socket.remoteAddress);

        // API de Informações (apenas PC local recebe o PIN e IPs LAN completos)
        if (pathname === '/api/info' && req.method === 'GET') {
            if (!isLocalHost) {
                return sendJson(res, 403, { ok: false, error: 'Acesso permitido apenas no painel local.' });
            }
            const addrInfo = server.address();
            const port = addrInfo && addrInfo.port ? addrInfo.port : (opts.port || 3000);
            const buildInfo = resolveGitBuildInfo(rootDir);
            return sendJson(res, 200, {
                ok: true,
                version: buildInfo.version,
                commit: buildInfo.commit,
                commitFull: buildInfo.commitFull,
                branch: buildInfo.branch,
                buildSource: buildInfo.source,
                runtime: 'node',
                port,
                ips: obterIpsLocais(),
                pin: accessPin,
                pinEnabled,
                remotesCount: remoteClients.size,
                hostConnected: hostClients.size > 0
            });
        }

        // Configurar / Regenerar PIN pelo painel local (com persistência em server_settings.json)
        if (pathname === '/api/pin' && req.method === 'POST') {
            if (!isLocalHost) {
                return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode alterar o PIN.' });
            }
            try {
                const body = await readJsonBody(req, 4096);
                if (typeof body.pinEnabled === 'boolean') {
                    pinEnabled = body.pinEnabled;
                    saveServerSettings(rootDir, { port: configuredPort, pinEnabled });
                    if (sysLogger) sysLogger.info('AUTH', 'Estado do PIN Wi-Fi alterado', 'pinEnabled=' + pinEnabled);
                }
                if (body.regenerate) {
                    accessPin = String(crypto.randomInt(1000, 10000));
                } else if (typeof body.pin === 'string' && /^\d{4,6}$/.test(body.pin.trim())) {
                    accessPin = body.pin.trim();
                }
                notificarStatusParaHost();
                return sendJson(res, 200, { ok: true, pin: accessPin, pinEnabled });
            } catch (e) {
                return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
            }
        }

        // Consultar / Salvar configurações persistentes do servidor (porta e PIN)
        if (pathname === '/api/server-settings') {
            if (!isLocalHost) {
                return sendJson(res, 403, { ok: false, error: 'Acesso permitido apenas no computador local.' });
            }
            if (req.method === 'GET') {
                return sendJson(res, 200, { ok: true, settings: loadServerSettings(rootDir) });
            }
            if (req.method === 'POST') {
                try {
                    const body = await readJsonBody(req, 4096);
                    const nextPort = body.port !== undefined ? parseInt(body.port, 10) : configuredPort;
                    if (isNaN(nextPort) || nextPort < 1024 || nextPort > 65535) {
                        return sendJson(res, 400, { ok: false, error: 'Porta inválida (use entre 1024 e 65535).' });
                    }
                    const nextPinEnabled = (typeof body.pinEnabled === 'boolean') ? body.pinEnabled : pinEnabled;
                    pinEnabled = nextPinEnabled;
                    configuredPort = nextPort;
                    const saved = saveServerSettings(rootDir, { port: configuredPort, pinEnabled });
                    notificarStatusParaHost();
                    return sendJson(res, 200, { ok: true, settings: saved });
                } catch (e) {
                    return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
                }
            }
        }

        // Registra eventos e erros vindos do frontend no projecao_icm_log.txt (com reciclagem de 10 dias)
        if (pathname === '/api/log' && req.method === 'POST') {
            if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, error: 'Não autorizado.' });
            }
            try {
                const body = await readJsonBody(req, 32768);
                if (sysLogger) {
                    if (Array.isArray(body.entries)) {
                        for (const entry of body.entries) {
                            if (!entry) continue;
                            const lvl = entry.level || 'INFO';
                            const cat = entry.source ? ('CLIENT:' + entry.source) : (entry.category || 'CLIENT');
                            const msg = entry.message || '';
                            const det = entry.details || entry.url || '';
                            if (msg || det) sysLogger.write(lvl, cat, msg, det);
                        }
                    } else if (body.message || body.details) {
                        sysLogger.write(body.level || 'INFO', body.category || 'CLIENT', body.message || '', body.details || '');
                    }
                }
                return sendJson(res, 200, { ok: true });
            } catch (e) {
                return sendJson(res, 400, { ok: false, error: 'Log inválido.' });
            }
        }

        // Endpoints do Banco Relacional SQLite (data/coletanea.db)
        if (pathname === '/api/db/catalog' && req.method === 'GET') {
            if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, pinRequired: true });
            }
            try {
                return sendJson(res, 200, await runDbHelper('catalog'));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/dump' && req.method === 'GET') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Acesso local obrigatório.' });
            try {
                return sendJson(res, 200, await runDbHelper('dump'));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/asset' && req.method === 'GET') {
            const hash = String(parsedUrl.searchParams.get('hash') || '').trim();
            if (!/^[a-fA-F0-9]{16,64}$/.test(hash)) {
                res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Hash de mídia inválido');
                return;
            }
            try {
                const asset = await runDbHelper('asset', { hash });
                if (!asset || !asset.ok || !asset.data) {
                    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('Mídia não encontrada');
                    return;
                }
                const buf = Buffer.from(asset.data, 'base64');
                res.writeHead(200, {
                    'Content-Type': asset.mime || 'application/octet-stream',
                    'Cache-Control': 'public, max-age=604800',
                    'Content-Length': buf.length
                });
                res.end(buf);
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end(err.message);
            }
            return;
        }

        if (pathname === '/api/db/hymn' && req.method === 'GET') {
            if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, pinRequired: true });
            }
            try {
                const id = parseInt(parsedUrl.searchParams.get('id') || '0', 10) || 0;
                const uid = parsedUrl.searchParams.get('uid') || '';
                const result = await runDbHelper('get_hymn', { id, uid });
                return sendJson(res, result.ok ? 200 : 404, result);
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/hymn' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode alterar louvores.' });
            try {
                const body = await readJsonBody(req, 4 * 1024 * 1024);
                return sendJson(res, 200, await runDbHelper('save_hymn', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/hymn/delete' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode excluir louvores.' });
            try {
                const body = await readJsonBody(req, 4096);
                return sendJson(res, 200, await runDbHelper('delete_hymn', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/collection' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode criar coleções.' });
            try {
                const body = await readJsonBody(req, 65536);
                return sendJson(res, 200, await runDbHelper('create_collection', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/collection/delete' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode excluir pastas.' });
            try {
                const body = await readJsonBody(req, 4096);
                return sendJson(res, 200, await runDbHelper('delete_collection', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/collection/rename' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode renomear pastas.' });
            try {
                const body = await readJsonBody(req, 65536);
                return sendJson(res, 200, await runDbHelper('rename_collection', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/assets' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Acesso local obrigatório.' });
            try {
                const body = await readJsonBody(req, 8 * 1024 * 1024);
                return sendJson(res, 200, await runDbHelper('save_assets', body));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/import-pptx' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Apenas o operador local pode importar PPTX.' });
            const cType = String(req.headers['content-type'] || '').toLowerCase();
            let tmpPptxFile = null;
            try {
                let helperPayload;
                if (cType.includes('application/octet-stream')) {
                    const rawBuf = await readRawBody(req, 192 * 1024 * 1024);
                    tmpPptxFile = path.join(os.tmpdir(), 'icm_pptx_' + crypto.randomUUID() + '.pptx');
                    fs.writeFileSync(tmpPptxFile, rawBuf);
                    helperPayload = {
                        mode: parsedUrl.searchParams.get('mode') || 'update_primary',
                        collectionId: parseInt(parsedUrl.searchParams.get('collectionId') || '0', 10) || 0,
                        customTitle: parsedUrl.searchParams.get('customTitle') || '',
                        edition: parsedUrl.searchParams.get('edition') || '2027',
                        fileName: parsedUrl.searchParams.get('fileName') || 'louvor.pptx',
                        preserveCustom: parsedUrl.searchParams.get('preserveCustom') !== 'false',
                        startSlide: parseInt(parsedUrl.searchParams.get('startSlide') || '0', 10) || 0,
                        keepAnimations: parsedUrl.searchParams.get('keepAnimations') === 'true',
                        pptxTempPath: tmpPptxFile
                    };
                } else {
                    helperPayload = await readJsonBody(req, 192 * 1024 * 1024);
                }
                return sendJson(res, 200, await runDbHelper('import_pptx', helperPayload));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            } finally {
                if (tmpPptxFile) {
                    try { fs.unlinkSync(tmpPptxFile); } catch (e) {}
                }
            }
        }

        if (pathname === '/api/db/files' && req.method === 'GET') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Acesso local obrigatório.' });
            try {
                return sendJson(res, 200, await runDbHelper('list_dbs'));
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/db/merge-local' && req.method === 'POST') {
            if (!isLocalHost) return sendJson(res, 403, { ok: false, error: 'Acesso local obrigatório.' });
            let tmpIncFile = null;
            try {
                const rawBuf = await readRawBody(req, 192 * 1024 * 1024);
                tmpIncFile = path.join(os.tmpdir(), 'icm_inc_' + crypto.randomUUID() + '.db');
                fs.writeFileSync(tmpIncFile, rawBuf);
                const result = await runDbHelper('merge_db', {
                    incomingPath: tmpIncFile,
                    target: parsedUrl.searchParams.get('target') || 'auto',
                    fileName: parsedUrl.searchParams.get('fileName') || 'update.db',
                    removeDeleted: parsedUrl.searchParams.get('removeDeleted') !== 'false'
                });
                return sendJson(res, result && result.ok ? 200 : 500, result);
            } catch (err) {
                return sendJson(res, 500, { ok: false, error: err.message });
            } finally {
                if (tmpIncFile && fs.existsSync(tmpIncFile)) {
                    try { fs.unlinkSync(tmpIncFile); } catch (e) {}
                }
            }
        }

        // Verificação e aplicação de atualização pelo servidor via GitHub API (preserva edições e bancos não selecionados)
        if (pathname === '/api/update/check' && req.method === 'GET') {
            if (!isLocalHost) {
                return sendJson(res, 403, { ok: false, error: 'Apenas o servidor local pode checar atualizações.' });
            }
            try {
                const token = decryptEmbeddedToken();
                const commitResp = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/commits/' + GITHUB_BRANCH, token);
                const commit = JSON.parse(commitResp.body.toString('utf8'));
                const metaPath = path.join(rootDir, '.update_version.json');
                let localSha = '';
                try {
                    if (fs.existsSync(metaPath)) localSha = JSON.parse(fs.readFileSync(metaPath, 'utf8')).sha || '';
                } catch (e) {}
                let databases = [];
                try {
                    const dbl = await runDbHelper('list_dbs');
                    if (dbl && Array.isArray(dbl.files)) databases = dbl.files;
                } catch (e) {}
                return sendJson(res, 200, {
                    ok: true,
                    localSha,
                    remoteSha: commit.sha || '',
                    updateAvailable: !localSha || localSha !== commit.sha,
                    message: (commit.commit && commit.commit.message) || '',
                    date: (commit.commit && commit.commit.committer && commit.commit.committer.date) || '',
                    databases
                });
            } catch (err) {
                if (sysLogger) sysLogger.error('UPDATER', 'Erro ao verificar atualizações', err.message);
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        if (pathname === '/api/update/apply' && req.method === 'POST') {
            if (!isLocalHost) {
                return sendJson(res, 403, { ok: false, error: 'Apenas o servidor local pode aplicar atualizações.' });
            }
            let opts = { updateAppFiles: true, updateColetanea: true, updateCiasAnimada: false, updateCiasSemAnimacao: false, updateUserDb: false, removeDeletedOfficial: true };
            try {
                const body = await readJsonBody(req, 16384);
                if (body && typeof body === 'object') {
                    if (typeof body.updateAppFiles === 'boolean') opts.updateAppFiles = body.updateAppFiles;
                    if (typeof body.updateColetanea === 'boolean') opts.updateColetanea = body.updateColetanea;
                    if (typeof body.updateCiasAnimada === 'boolean') opts.updateCiasAnimada = body.updateCiasAnimada;
                    if (typeof body.updateCiasSemAnimacao === 'boolean') opts.updateCiasSemAnimacao = body.updateCiasSemAnimacao;
                    if (typeof body.updateUserDb === 'boolean') opts.updateUserDb = body.updateUserDb;
                    if (typeof body.removeDeletedOfficial === 'boolean') opts.removeDeletedOfficial = body.removeDeletedOfficial;
                }
            } catch (e) {}
            try {
                const token = decryptEmbeddedToken();
                const commitResp = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/commits/' + GITHUB_BRANCH, token);
                const commit = JSON.parse(commitResp.body.toString('utf8'));
                const remoteSha = commit.sha;
                const treeResp = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/trees/' + remoteSha + '?recursive=1', token);
                const tree = JSON.parse(treeResp.body.toString('utf8'));
                const blobs = (tree.tree || []).filter((item) => item.type === 'blob' && shouldProcessUpdateEntryNode(item.path, opts));
                let updatedCount = 0;
                const mergeSummary = { added: 0, updated: 0, removed: 0, preserved: 0, unchanged: 0 };
                for (let i = 0; i < blobs.length; i++) {
                    const entry = blobs[i];
                    const blobResp = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/blobs/' + entry.sha, token, 'application/vnd.github.raw');
                    const dest = path.resolve(rootDir, entry.path);
                    if (dest.startsWith(rootPrefix)) {
                        fs.mkdirSync(path.dirname(dest), { recursive: true });
                        const dbKey = classifyDatabaseKey(entry.path);
                        if (dbKey) {
                            const tmpInc = path.join(os.tmpdir(), 'icm_gh_' + crypto.randomUUID() + '.db');
                            fs.writeFileSync(tmpInc, blobResp.body);
                            try {
                                const mr = await runDbHelper('merge_db', {
                                    incomingPath: tmpInc,
                                    target: path.basename(dest),
                                    fileName: path.basename(dest),
                                    removeDeleted: opts.removeDeletedOfficial
                                });
                                if (mr && mr.ok) {
                                    mergeSummary.added += mr.added || 0;
                                    mergeSummary.updated += mr.updated || 0;
                                    mergeSummary.removed += mr.removed || 0;
                                    mergeSummary.preserved += mr.preserved || 0;
                                    mergeSummary.unchanged += mr.unchanged || 0;
                                }
                            } finally {
                                try { fs.unlinkSync(tmpInc); } catch (e) {}
                            }
                        } else {
                            fs.writeFileSync(dest, blobResp.body);
                        }
                        updatedCount++;
                    }
                }
                if (opts.updateAppFiles) {
                    fs.writeFileSync(path.join(rootDir, '.update_version.json'), JSON.stringify({ sha: remoteSha, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
                }
                if (sysLogger) sysLogger.info('UPDATER', 'Atualização aplicada via server.js', updatedCount + ' arquivos, sha=' + remoteSha.slice(0, 7));
                return sendJson(res, 200, { ok: true, updatedFiles: updatedCount, sha: remoteSha, mergeSummary });
            } catch (err) {
                if (sysLogger) sysLogger.error('UPDATER', 'Erro ao aplicar atualização', err.message);
                return sendJson(res, 500, { ok: false, error: err.message });
            }
        }

        // Verificação rápida de PIN para tela de login do celular
        if (pathname === '/api/remote-check' && req.method === 'GET') {
            if (!isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, pinRequired: true, error: 'PIN incorreto.' });
            }
            return sendJson(res, 200, {
                ok: true,
                pinEnabled,
                hostConnected: hostClients.size > 0,
                state: latestState
            });
        }

        // Stream SSE em tempo real (Host Painel <-> Remotes Celulares)
        if (pathname === '/api/events' && req.method === 'GET') {
            const role = parsedUrl.searchParams.get('role') || 'remote';
            if (role === 'host') {
                if (!isLocalHost) {
                    return sendJson(res, 403, { ok: false, error: 'Registro de host permitido apenas localmente.' });
                }
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream; charset=utf-8',
                    'Cache-Control': 'no-cache, no-transform',
                    'Connection': 'keep-alive'
                });
                hostClients.add(res);
                notificarStatusParaHost();
                const pingTimer = setInterval(() => {
                    try { res.write(': ping\n\n'); } catch (e) {
                        cleanupHost();
                    }
                }, 20000);
                let hostCleaned = false;
                const cleanupHost = () => {
                    if (hostCleaned) return;
                    hostCleaned = true;
                    clearInterval(pingTimer);
                    hostClients.delete(res);
                    broadcastRemotes('host_status', { hostConnected: hostClients.size > 0 });
                };
                req.on('close', cleanupHost);
                req.on('error', cleanupHost);
                res.on('close', cleanupHost);
                res.on('error', cleanupHost);
                broadcastRemotes('host_status', { hostConnected: true });
                return;
            }

            if (!isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, pinRequired: true, error: 'PIN inválido ou ausente.' });
            }

            res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                'Connection': 'keep-alive'
            });
            remoteClients.add(res);
            enviarSse(res, 'state', latestState);
            enviarSse(res, 'host_status', { hostConnected: hostClients.size > 0 });
            notificarStatusParaHost();

            const pingTimer = setInterval(() => {
                try { res.write(': ping\n\n'); } catch (e) {
                    cleanupRemote();
                }
            }, 20000);

            let remoteCleaned = false;
            const cleanupRemote = () => {
                if (remoteCleaned) return;
                remoteCleaned = true;
                clearInterval(pingTimer);
                remoteClients.delete(res);
                notificarStatusParaHost();
            };
            req.on('close', cleanupRemote);
            req.on('error', cleanupRemote);
            res.on('close', cleanupRemote);
            res.on('error', cleanupRemote);
            return;
        }

        // Recebe snapshot de estado do Painel (PC) e replica para celulares
        if (pathname === '/api/state') {
            if (req.method === 'POST') {
                if (!isLocalHost) {
                    return sendJson(res, 403, { ok: false, error: 'Apenas o painel local publica estado.' });
                }
                try {
                    const body = await readJsonBody(req, 512 * 1024);
                    latestState = Object.assign({}, latestState, body, { updatedAt: Date.now() });
                    broadcastRemotes('state', latestState);
                    return sendJson(res, 200, { ok: true, remotesCount: remoteClients.size });
                } catch (e) {
                    return sendJson(res, 400, { ok: false, error: 'Estado inválido.' });
                }
            }
            if (req.method === 'GET') {
                if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                    return sendJson(res, 401, { ok: false, pinRequired: true });
                }
                return sendJson(res, 200, { ok: true, hostConnected: hostClients.size > 0, state: latestState });
            }
        }

        // Catálogo enxuto pesquisável pelo celular (hinos, avisos, mídias)
        if (pathname === '/api/library') {
            if (req.method === 'POST') {
                if (!isLocalHost) {
                    return sendJson(res, 403, { ok: false, error: 'Apenas o painel local atualiza acervo.' });
                }
                try {
                    const body = await readJsonBody(req, 4 * 1024 * 1024);
                    latestLibrary = {
                        songs: Array.isArray(body.songs) ? body.songs : [],
                        warnings: Array.isArray(body.warnings) ? body.warnings : [],
                        media: Array.isArray(body.media) ? body.media : [],
                        updatedAt: Date.now()
                    };
                    broadcastRemotes('library_updated', { updatedAt: latestLibrary.updatedAt });
                    return sendJson(res, 200, { ok: true });
                } catch (e) {
                    return sendJson(res, 400, { ok: false, error: 'Acervo inválido.' });
                }
            }
            if (req.method === 'GET') {
                if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                    return sendJson(res, 401, { ok: false, pinRequired: true });
                }
                return sendJson(res, 200, { ok: true, library: latestLibrary });
            }
        }

        // Recebe comandos remotos do celular e repassa ao Painel (PC)
        if (pathname === '/api/command' && req.method === 'POST') {
            if (!isLocalHost && !isRemoteAuthorized(req, parsedUrl)) {
                return sendJson(res, 401, { ok: false, pinRequired: true, error: 'PIN inválido.' });
            }
            if (hostClients.size === 0) {
                return sendJson(res, 503, { ok: false, error: 'O painel principal (index.html) não está aberto no computador.' });
            }
            try {
                const body = await readJsonBody(req, 65536);
                if (!body || !body.type) {
                    return sendJson(res, 400, { ok: false, error: 'Comando inválido.' });
                }
                const cmdPacket = Object.assign({}, body, { receivedAt: Date.now() });
                broadcastHosts('command', cmdPacket);
                return sendJson(res, 200, { ok: true });
            } catch (e) {
                return sendJson(res, 400, { ok: false, error: 'JSON de comando inválido.' });
            }
        }

        if (req.method === 'GET' || req.method === 'HEAD') {
            return serveStaticFile(req, res, pathname);
        }

        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Method Not Allowed' }));
    });

    server.getRemotePin = () => ({ pin: accessPin, pinEnabled });
    return server;
}

function startCliServer(preferredPort) {
    const cliLogger = createSystemLogger(__dirname);
    cliLogger.recycleIfExpired();
    const savedSettings = loadServerSettings(__dirname);
    let port = parseInt(preferredPort || process.env.PORT || savedSettings.port || '3000', 10);
    const maxPort = port + 10;

    process.on('uncaughtException', (err) => {
        cliLogger.error('PROCESS', 'Exceção não tratada em server.js', err && (err.stack || err.message));
    });
    process.on('unhandledRejection', (reason) => {
        cliLogger.error('PROCESS', 'Promise rejeitada sem tratamento em server.js', String(reason));
    });

    function tentarEscutar(currentPort) {
        const srv = createAppServer({ port: currentPort, pinEnabled: savedSettings.pinEnabled, logger: cliLogger });
        srv.on('error', (err) => {
            if (err && err.code === 'EADDRINUSE' && currentPort < maxPort) {
                tentarEscutar(currentPort + 1);
            } else {
                cliLogger.error('SERVER', 'Erro ao iniciar servidor Wi-Fi', err && err.message);
                console.error('Erro ao iniciar servidor Wi-Fi:', err);
                process.exit(1);
            }
        });
        srv.listen(currentPort, '0.0.0.0', () => {
            cliLogger.info('SERVER', 'Servidor Node HTTP ativo', 'porta=' + currentPort + ', pinEnabled=' + savedSettings.pinEnabled);
            const ips = obterIpsLocais();
            const info = srv.getRemotePin();
            console.log('');
            console.log('==========================================================');
            console.log(' PROJECAO ICM v' + SYSTEM_VERSION + ' - SERVIDOR DE CONTROLE WI-FI ATIVO');
            console.log('==========================================================');
            console.log(' Painel no PC:       http://localhost:' + currentPort + '/index.html');
            if (ips.length > 0) {
                ips.forEach((ip) => {
                    console.log(' Celular (Wi-Fi):    http://' + ip + ':' + currentPort + '/controle.html' + (info.pinEnabled ? ('?pin=' + info.pin) : ''));
                });
            } else {
                console.log(' Celular (Wi-Fi):    http://<IP-DESTE-PC>:' + currentPort + '/controle.html');
            }
            console.log(' PIN de Acesso:      ' + (info.pinEnabled ? info.pin : 'Desativado'));
            console.log('==========================================================');
            console.log(' Mantenha esta janela aberta durante a transmissao.');
            console.log('');
        });
    }

    tentarEscutar(port);
}

if (require.main === module) {
    startCliServer();
}

module.exports = {
    SYSTEM_VERSION,
    createAppServer,
    createSystemLogger,
    decryptEmbeddedToken,
    isPreservedUpdatePath,
    loadServerSettings,
    saveServerSettings,
    obterIpsLocais,
    isLoopbackAddress
};
