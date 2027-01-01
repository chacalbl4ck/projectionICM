// =====================================================================
// MÓDULO: LOGGER (Captura Global de Erros, Falhas e Eventos do Sistema)
// Envia logs do navegador (index, view, obs, controle) para /api/log
// =====================================================================
(function(global) {
    var pendingEntries = [];
    var flushTimer = null;
    var isFlushing = false;
    var lastDedupeKey = '';
    var lastDedupeAt = 0;
    var LOCAL_STORAGE_KEY = 'icm_system_logs_v1';
    var TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

    function detectPageSource() {
        try {
            var p = (global.location && global.location.pathname) ? global.location.pathname.toLowerCase() : '';
            if (p.indexOf('view.html') !== -1) return 'VIEW';
            if (p.indexOf('obs.html') !== -1) return 'OBS';
            if (p.indexOf('controle.html') !== -1) return 'CONTROLE';
            if (p.indexOf('index.html') !== -1 || p === '/' || p === '') return 'INDEX';
            return p.split('/').pop().toUpperCase() || 'WEB';
        } catch (e) {
            return 'WEB';
        }
    }

    var PAGE_SOURCE = detectPageSource();

    function isHttpMode() {
        try {
            return !!(global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:'));
        } catch (e) {
            return false;
        }
    }

    function getRemotePin() {
        try {
            if (global.location && global.location.search) {
                var qs = new URLSearchParams(global.location.search);
                var qPin = qs.get('pin');
                if (qPin) return qPin.trim();
            }
            if (global.sessionStorage) {
                return (global.sessionStorage.getItem('icm_wifi_pin') || '').trim();
            }
        } catch (e) {}
        return '';
    }

    function safeSerializeArg(arg) {
        if (arg === undefined) return '';
        if (arg === null) return 'null';
        if (typeof arg === 'string') return arg;
        if (arg instanceof Error) {
            return (arg.name ? (arg.name + ': ') : '') + (arg.message || '') + (arg.stack ? (' | ' + arg.stack) : '');
        }
        if (typeof arg === 'object') {
            try {
                return JSON.stringify(arg);
            } catch (e) {
                return String(arg);
            }
        }
        return String(arg);
    }

    function truncateStr(s, maxLen) {
        var str = String(s || '').replace(/[\r\n]+/g, ' | ').trim();
        if (str.length > maxLen) {
            return str.substring(0, maxLen) + '...';
        }
        return str;
    }

    function persistFallbackLocal(entries) {
        try {
            if (!global.localStorage) return;
            var now = Date.now();
            var raw = global.localStorage.getItem(LOCAL_STORAGE_KEY);
            var store = null;
            if (raw) {
                try { store = JSON.parse(raw); } catch (e) { store = null; }
            }
            if (!store || !store.cycleStart || (now - store.cycleStart) >= TEN_DAYS_MS || !Array.isArray(store.entries)) {
                store = { cycleStart: now, entries: [] };
            }
            for (var i = 0; i < entries.length; i++) {
                store.entries.push(entries[i]);
            }
            if (store.entries.length > 400) {
                store.entries = store.entries.slice(store.entries.length - 400);
            }
            global.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
        } catch (e) {}
    }

    function sendEntriesToServer(entries, useBeacon) {
        if (!entries || entries.length === 0 || !isHttpMode()) return Promise.resolve(false);

        var pin = getRemotePin();
        var url = '/api/log' + (pin ? ('?pin=' + encodeURIComponent(pin)) : '');
        var payload = JSON.stringify({ entries: entries });

        if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            try {
                var blob = new Blob([payload], { type: 'application/json' });
                if (navigator.sendBeacon(url, blob)) {
                    return Promise.resolve(true);
                }
            } catch (e) {}
        }

        if (typeof fetch !== 'function') return Promise.resolve(false);

        var headers = { 'Content-Type': 'application/json' };
        if (pin) headers['x-remote-pin'] = pin;

        return fetch(url, {
            method: 'POST',
            headers: headers,
            body: payload,
            keepalive: !!useBeacon
        }).then(function(res) {
            return !!(res && res.ok);
        }).catch(function() {
            return false;
        });
    }

    function flushLogs(immediate) {
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
        }
        if (pendingEntries.length === 0 || isFlushing) return;

        var batch = pendingEntries.splice(0, 50);
        if (!isHttpMode()) {
            persistFallbackLocal(batch);
            return;
        }

        isFlushing = true;
        sendEntriesToServer(batch, !!immediate).then(function(ok) {
            isFlushing = false;
            if (!ok) {
                persistFallbackLocal(batch);
            }
            if (pendingEntries.length > 0 && !flushTimer) {
                flushTimer = setTimeout(function() { flushLogs(false); }, 500);
            }
        });
    }

    function enqueueLog(level, source, message, details) {
        var lvl = String(level || 'INFO').toUpperCase();
        var src = String(source || PAGE_SOURCE).toUpperCase();
        var msg = truncateStr(message, 1000);
        var det = details ? truncateStr(safeSerializeArg(details), 2000) : '';
        if (!msg && !det) return;

        // Evita flood de erros idênticos em loop (janela de 2 segundos)
        var dedupeKey = lvl + '|' + src + '|' + msg;
        var now = Date.now();
        if (dedupeKey === lastDedupeKey && (now - lastDedupeAt) < 2000) {
            return;
        }
        lastDedupeKey = dedupeKey;
        lastDedupeAt = now;

        pendingEntries.push({
            ts: now,
            level: lvl,
            source: PAGE_SOURCE + (src !== PAGE_SOURCE ? (':' + src) : ''),
            message: msg,
            details: det
        });

        if (pendingEntries.length > 200) {
            pendingEntries = pendingEntries.slice(pendingEntries.length - 200);
        }

        if (lvl === 'ERROR' || lvl === 'FATAL') {
            flushLogs(false);
        } else if (!flushTimer) {
            flushTimer = setTimeout(function() { flushLogs(false); }, 600);
        }
    }

    var AppLogger = {
        info: function(source, message, details) {
            enqueueLog('INFO', source || PAGE_SOURCE, message, details);
        },
        warn: function(source, message, details) {
            enqueueLog('WARN', source || PAGE_SOURCE, message, details);
        },
        error: function(source, message, details) {
            enqueueLog('ERROR', source || PAGE_SOURCE, message, details);
        },
        fatal: function(source, message, details) {
            enqueueLog('FATAL', source || PAGE_SOURCE, message, details);
        },
        flush: function(immediate) {
            flushLogs(!!immediate);
        },
        getLocalLogs: function() {
            try {
                var raw = global.localStorage ? global.localStorage.getItem(LOCAL_STORAGE_KEY) : null;
                return raw ? JSON.parse(raw) : { cycleStart: Date.now(), entries: [] };
            } catch (e) {
                return { cycleStart: Date.now(), entries: [] };
            }
        }
    };

    global.AppLogger = AppLogger;

    // Intercepta console.error e console.warn preservando o console original
    if (typeof console !== 'undefined') {
        var origError = console.error;
        var origWarn = console.warn;

        if (typeof origError === 'function') {
            console.error = function() {
                try {
                    var parts = [];
                    for (var i = 0; i < arguments.length; i++) parts.push(safeSerializeArg(arguments[i]));
                    enqueueLog('ERROR', PAGE_SOURCE, parts.join(' | '));
                } catch (e) {}
                return origError.apply(console, arguments);
            };
        }

        if (typeof origWarn === 'function') {
            console.warn = function() {
                try {
                    var parts = [];
                    for (var i = 0; i < arguments.length; i++) parts.push(safeSerializeArg(arguments[i]));
                    enqueueLog('WARN', PAGE_SOURCE, parts.join(' | '));
                } catch (e) {}
                return origWarn.apply(console, arguments);
            };
        }
    }

    // Captura global de erros JS não tratados e falhas de carregamento de recursos (img, video, script, link)
    if (typeof global.addEventListener === 'function') {
        global.addEventListener('error', function(ev) {
            try {
                if (ev && ev.target && ev.target !== global && ev.target.tagName) {
                    var tag = String(ev.target.tagName).toUpperCase();
                    var srcUrl = ev.target.src || ev.target.href || '(sem src)';
                    if (tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SCRIPT' || tag === 'LINK') {
                        enqueueLog('ERROR', 'RESOURCE', 'Falha ao carregar recurso <' + tag + '>', srcUrl);
                    }
                    return;
                }
                var msg = (ev && ev.message) ? ev.message : 'Erro JS não tratado';
                var loc = (ev && ev.filename) ? (ev.filename + ':' + ev.lineno + ':' + ev.colno) : '';
                var stk = (ev && ev.error && ev.error.stack) ? ev.error.stack : '';
                enqueueLog('ERROR', 'UNCAUGHT', msg, [loc, stk].filter(Boolean).join(' | '));
            } catch (e) {}
        }, true);

        global.addEventListener('unhandledrejection', function(ev) {
            try {
                var reason = ev ? ev.reason : 'Promise rejeitada sem tratamento';
                enqueueLog('ERROR', 'PROMISE', 'Rejeição de Promise não tratada', safeSerializeArg(reason));
            } catch (e) {}
        });

        global.addEventListener('pagehide', function() {
            flushLogs(true);
        });
        global.addEventListener('beforeunload', function() {
            flushLogs(true);
        });
    }

    if (typeof document !== 'undefined' && PAGE_SOURCE !== 'WEB') {
        enqueueLog('INFO', 'LIFECYCLE', 'Página inicializada (' + PAGE_SOURCE + ')', isHttpMode() ? global.location.href : 'file://');
    }
})(typeof window !== 'undefined' ? window : globalThis);
