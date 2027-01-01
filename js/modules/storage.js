// ==========================================
// MÓDULO: STORAGE (Armazenamento, IndexedDB e File System Access API)
// ==========================================

var alteracoesPendentes = false; // Flag de alterações não salvas

// Normaliza qualquer estrutura de arquivo de louvores importado (JSON) para a matriz oficial de pastas e canções
function normalizarEstruturaLouvores(parsed) {
    if (!parsed) return null;

    function normalizarListaCancoes(arr) {
        if (!Array.isArray(arr)) return [];
        return arr.map(function(s, sIdx) {
            if (typeof s === 'string') {
                return { title: "Louvor " + (sIdx + 1), content: s };
            }
            var t = (s && (s.title !== undefined ? s.title : (s.nome !== undefined ? s.nome : s.titulo)));
            var c = (s && (s.content !== undefined ? s.content : (s.letra !== undefined ? s.letra : s.texto)));
            var resSong = {
                title: (t !== undefined && t !== null && String(t).trim().length > 0) ? String(t).trim() : ("Louvor " + (sIdx + 1)),
                content: (c !== undefined && c !== null) ? String(c) : ""
            };
            if (s && s.id !== undefined) resSong.id = s.id;
            if (s && s.collectionId !== undefined) resSong.collectionId = s.collectionId;
            if (s && s.uid !== undefined) resSong.uid = s.uid;
            if (s && s.number !== undefined) resSong.number = s.number;
            if (s && s.slideCount !== undefined) resSong.slideCount = s.slideCount;
            if (s && s.isCustomEdited !== undefined) resSong.isCustomEdited = !!s.isCustomEdited;
            if (s && s.source !== undefined) resSong.source = s.source;
            if (s && Array.isArray(s.slides)) {
                resSong.slides = s.slides;
                if (!resSong.content) resSong.content = reconstruirContentDeSlides(s.slides);
            }
            return resSong;
        });
    }

    function normalizarPasta(item, idx) {
        var nome = (item && (item.name || item.title || item.nome || item.categoria))
            ? String(item.name || item.title || item.nome || item.categoria).trim()
            : ("Pasta " + (idx + 1));
        var rawSongs = (item && (item.songs || item.louvores || item.canticos || item.hinos)) || [];
        return {
            id: item && item.id !== undefined ? item.id : undefined,
            slug: item && item.slug ? item.slug : undefined,
            edition: item && item.edition ? item.edition : undefined,
            isPrimary: !!(item && item.isPrimary),
            name: nome,
            type: (item && item.type) || "s",
            lang: (item && item.lang) || "pt",
            songs: normalizarListaCancoes(rawSongs),
            media: (item && Array.isArray(item.media)) ? item.media : [],
            warnings: (item && Array.isArray(item.warnings)) ? item.warnings : []
        };
    }

    // Caso 1: Array
    if (Array.isArray(parsed)) {
        if (parsed.length === 0) return [];
        var primeiro = parsed[0];
        if (!primeiro || typeof primeiro !== 'object') return null;

        // Subcaso 1A: Array de pastas / categorias
        var temEstruturaPasta = primeiro.songs !== undefined || primeiro.louvores !== undefined ||
                                primeiro.canticos !== undefined || primeiro.hinos !== undefined ||
                                (primeiro.name !== undefined && !primeiro.content && !primeiro.letra);

        if (temEstruturaPasta) {
            return parsed.map(function(item, idx) {
                return normalizarPasta(item, idx);
            });
        }

        // Subcaso 1B: Array direto de canções / louvores soltos
        var temEstruturaCancao = primeiro.title !== undefined || primeiro.content !== undefined ||
                                 primeiro.nome !== undefined || primeiro.letra !== undefined ||
                                 primeiro.texto !== undefined;

        if (temEstruturaCancao) {
            return [{
                name: "Louvores Importados",
                type: "s",
                lang: "pt",
                songs: normalizarListaCancoes(parsed),
                media: [],
                warnings: []
            }];
        }
        return null;
    }

    // Caso 2: Objeto contendo array em propriedade conhecida
    if (typeof parsed === 'object') {
        var chavesArray = ['data', 'dados', 'categories', 'pastas', 'acervo', 'coletanea', 'folders'];
        for (var i = 0; i < chavesArray.length; i++) {
            var k = chavesArray[i];
            if (Array.isArray(parsed[k])) {
                return normalizarEstruturaLouvores(parsed[k]);
            }
        }

        // Caso 3: Objeto com lista de songs ou louvores: { name?: "...", songs: [...] }
        var rawLista = parsed.songs || parsed.louvores || parsed.canticos || parsed.hinos;
        if (Array.isArray(rawLista)) {
            return [normalizarPasta(parsed, 0)];
        }

        // Caso 4: Um único objeto de louvor: { title: "...", content: "..." }
        if (parsed.title !== undefined || parsed.content !== undefined || parsed.letra !== undefined) {
            return [{
                name: "Louvores Importados",
                type: "s",
                lang: "pt",
                songs: normalizarListaCancoes([parsed]),
                media: [],
                warnings: []
            }];
        }
    }

    return null;
}

// ==========================================
// ESTRUTURA DE SLIDES E GRÁFICOS LITÚRGICOS (BIS, CORO, FINAL, 2X..6X, VOZES)
// ==========================================
function escaparHtmlBasico(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sanitizarLinhaInline(line) {
    // Permite apenas tags litúrgicas seguras já usadas pelo projetor (<font ...>, <i>, <b>, <u>, <span>)
    var s = String(line || '').trim();
    if (!s) return '';
    if (/<(font|i|b|u|span)\b/i.test(s)) {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
            var tmp = document.createElement('div');
            tmp.innerHTML = s;
            var sanitizeNode = function(node) {
                if (node.nodeType === 3) return escaparHtmlBasico(node.nodeValue);
                if (node.nodeType !== 1) return '';
                var tag = node.tagName.toLowerCase();
                var inner = '';
                for (var ci = 0; ci < node.childNodes.length; ci++) {
                    inner += sanitizeNode(node.childNodes[ci]);
                }
                if (tag === 'i' || tag === 'b' || tag === 'u' || tag === 'strong' || tag === 'em') {
                    return '<' + tag + '>' + inner + '</' + tag + '>';
                }
                if (tag === 'font') {
                    var clr = node.getAttribute('color');
                    var safeClr = (clr && /^[#a-zA-Z0-9(),.\s]+$/.test(clr)) ? (' color="' + clr.replace(/"/g, '') + '"') : '';
                    return '<font' + safeClr + '>' + inner + '</font>';
                }
                if (tag === 'span') {
                    var st = node.getAttribute('style');
                    var safeSt = (st && /^color\s*:\s*[#a-zA-Z0-9(),.\s]+;?$/i.test(st.trim())) ? (' style="' + st.trim().replace(/"/g, '') + '"') : '';
                    return '<span' + safeSt + '>' + inner + '</span>';
                }
                return inner;
            };
            var out = '';
            for (var i = 0; i < tmp.childNodes.length; i++) {
                out += sanitizeNode(tmp.childNodes[i]);
            }
            return out;
        }
        return s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=/gi, ' data-x=');
    }
    return escaparHtmlBasico(s);
}

function construirHtmlSlideEstruturado(slide) {
    if (!slide) return '<div class="verse-container"><div class="verse-text"></div></div>';
    if (String(slide.role || '').toLowerCase() === 'rich' && slide.renderedHtml) {
        return String(slide.renderedHtml);
    }
    var raw = String(slide.rawText || '');
    var role = String(slide.role || 'verse').toLowerCase();
    var anns = Array.isArray(slide.annotations) ? slide.annotations.slice() : [];

    var linesRaw = raw.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });
    var linesHtml = linesRaw.map(sanitizarLinhaInline);

    // Destaca automaticamente primeira linha CORO / FINAL / INSTRUMENTOS quando presente ou injeta etiqueta do papel
    var firstUp = linesRaw.length > 0 ? linesRaw[0].toUpperCase() : '';
    var hasRoleHeader = (firstUp.indexOf('CORO') === 0 || firstUp.indexOf('REFRÃO') === 0 || firstUp.indexOf('FINAL') === 0 || firstUp.indexOf('INSTRUMENTO') === 0);

    if (linesHtml.length > 0 && hasRoleHeader && !/<font|<span/i.test(linesHtml[0])) {
        linesHtml[0] = '<font color="yellow"><i>' + linesHtml[0] + '</i></font>';
    }

    var bodyHtml = '';
    if (linesHtml.length === 0) {
        bodyHtml = '';
    } else if (anns.length === 0) {
        bodyHtml = linesHtml.join('<br>');
    } else {
        anns.sort(function(a, b) {
            return (parseInt(a.lineStart, 10) || 0) - (parseInt(b.lineStart, 10) || 0);
        });
        var n = linesHtml.length;
        var outParts = [];
        var idx = 0;
        for (var i = 0; i < anns.length; i++) {
            var ann = anns[i];
            var start = Math.max(idx, Math.min(n - 1, parseInt(ann.lineStart, 10) || 0));
            var end = Math.max(start, Math.min(n - 1, (ann.lineEnd !== undefined ? parseInt(ann.lineEnd, 10) : (n - 1))));
            if (start > idx) {
                var before = linesHtml.slice(idx, start).join('<br>');
                if (before.trim()) outParts.push('<div class="lyric-plain-block">' + before + '</div>');
            }
            var kind = String(ann.kind || ann.type || 'bis').toLowerCase();
            var label = String(ann.label || kind.toUpperCase());
            var smallSuffix = ann.small ? '-small' : '';
            var inner = linesHtml.slice(start, end + 1).join('<br>');
            var safeLbl = label.replace(/"/g, '&quot;');

            if (kind === 'h' || kind === 'm' || kind === 'custom') {
                outParts.push('<blockquote class="chave-custom chave-voice-' + kind + '" data-rep="' + safeLbl + '">' + inner + '</blockquote>');
            } else if (kind === 'bis-no-final') {
                outParts.push('<blockquote class="chave-bis-no-final" data-rep="BIS NO FINAL">' + inner + '</blockquote>');
            } else if (kind === 'bis') {
                outParts.push('<blockquote class="chave-bis' + smallSuffix + '" data-rep="BIS">' + inner + '</blockquote>');
            } else if (/^[2-6]x$/.test(kind)) {
                outParts.push('<blockquote class="chaves-' + kind + smallSuffix + '" data-rep="' + kind.toUpperCase() + '">' + inner + '</blockquote>');
            } else {
                outParts.push('<blockquote class="chave-custom" data-rep="' + safeLbl + '">' + inner + '</blockquote>');
            }
            idx = end + 1;
        }
        if (idx < n) {
            var tail = linesHtml.slice(idx).join('<br>');
            if (tail.trim()) outParts.push('<div class="lyric-plain-block">' + tail + '</div>');
        }
        bodyHtml = outParts.join('');
    }

    // Se usuário marcou papel 'chorus' ou 'final' sem escrever "CORO"/"FINAL:" no texto, exibe badge automático no topo
    if (!hasRoleHeader && (role === 'chorus' || role === 'final' || role === 'instrumental')) {
        var autoTag = role === 'chorus' ? 'CORO' : (role === 'final' ? 'FINAL:' : 'INSTRUMENTOS');
        bodyHtml = '<font color="yellow"><i>' + autoTag + '</i></font><br>' + bodyHtml;
    }

    return '<div class="verse-container"><div class="verse-text">' + bodyHtml + '</div></div>';
}

function converterContentParaSlides(contentStr) {
    var raw = String(contentStr || '').trim();
    if (!raw) return [];
    var blocks = raw.split(/\r?\n\r?\n+/).map(function(b) { return b.trim(); }).filter(function(b) { return b.length > 0; });
    return blocks.map(function(b, sIdx) {
        var anns = [];
        var bqRe = /<blockquote\s+class="([^"]+)"[^>]*>([\s\S]*?)<\/blockquote>/gi;
        var plainNoTags = b.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
        var linesPlain = plainNoTags.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });

        var curLine = 0;
        var lastPos = 0;
        var m;
        while ((m = bqRe.exec(b)) !== null) {
            var pref = b.slice(lastPos, m.index).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
            curLine += pref.split(/\r?\n/).filter(function(x) { return x.trim().length > 0; }).length;
            var clsStr = m[1].toLowerCase();
            var inner = m[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
            var cnt = Math.max(1, inner.split(/\r?\n/).filter(function(x) { return x.trim().length > 0; }).length);

            var kind = 'bis';
            var lbl = 'BIS';
            var isSmall = clsStr.indexOf('small') !== -1;
            var repM = clsStr.match(/([2-6])x/);
            if (repM) { kind = repM[1] + 'x'; lbl = repM[1] + 'X'; }
            else if (clsStr.indexOf('bis-no-final') !== -1) { kind = 'bis-no-final'; lbl = 'BIS NO FINAL'; isSmall = false; }
            else if (clsStr.indexOf('voice-h') !== -1) { kind = 'h'; lbl = '[H]'; }
            else if (clsStr.indexOf('voice-m') !== -1) { kind = 'm'; lbl = '[M]'; }
            else if (clsStr.indexOf('chave-custom') !== -1) {
                var repAttr = m[0].match(/data-rep="([^"]+)"/i);
                kind = 'custom';
                lbl = repAttr ? repAttr[1] : 'BIS';
            }
            anns.push({ kind: kind, label: lbl, lineStart: curLine, lineEnd: curLine + cnt - 1, small: isSmall });
            curLine += cnt;
            lastPos = bqRe.lastIndex;
        }

        // Preserva tags inline (<font>, <i>, <b>) linha a linha ao converter do modo texto para slides estruturados
        var bClean = b.replace(/<\/?blockquote[^>]*>/gi, '');
        var linesRich = bClean.split(/<br\s*\/?>|\r?\n/i).map(function(l) { return l.trim(); }).filter(function(l) {
            return l.replace(/<[^>]+>/g, '').trim().length > 0;
        });

        var firstUp = linesPlain.length > 0 ? linesPlain[0].toUpperCase() : '';
        var role = 'verse';
        var label = '';
        if (firstUp.indexOf('CORO') === 0 || firstUp.indexOf('REFRÃO') === 0) { role = 'chorus'; label = 'CORO'; }
        else if (firstUp.indexOf('FINAL') === 0) { role = 'final'; label = 'FINAL'; }
        else if (firstUp.indexOf('INSTRUMENTO') === 0) { role = 'instrumental'; label = 'INSTRUMENTOS'; }

        var slideObj = {
            slideIndex: sIdx,
            role: role,
            label: label,
            rawText: (linesRich.length > 0 ? linesRich : linesPlain).join('\n'),
            renderedHtml: '',
            annotations: anns
        };
        slideObj.renderedHtml = anns.length > 0
            ? construirHtmlSlideEstruturado(slideObj)
            : ('<div class="verse-container"><div class="verse-text">' + (linesRich.length > 0 ? linesRich.join('<br>') : b.replace(/\r?\n/g, '<br>')) + '</div></div>');
        return slideObj;
    });
}

function reconstruirContentDeSlides(slides) {
    if (!Array.isArray(slides) || slides.length === 0) return '';
    return slides.map(function(s) {
        if (!s) return '';
        var r = String(s.rawText || '').trim();
        var anns = Array.isArray(s.annotations) ? s.annotations : [];
        if (anns.length > 0 && s.renderedHtml) {
            var clean = String(s.renderedHtml)
                .replace(/^<div class="verse-container"><div class="verse-text">/i, '')
                .replace(/<\/div><\/div>$/i, '')
                .replace(/<div class="lyric-plain-block">/gi, '')
                .replace(/<\/div>/gi, '\n')
                .replace(/<br\s*\/?>/gi, '\n')
                .trim();
            return clean || r;
        }
        if (s.role === 'chorus' && !/^CORO\b/i.test(r)) return '<font color="yellow"><i>CORO</i></font>\n' + r;
        if (s.role === 'final' && !/^FINAL\b/i.test(r)) return '<font color="yellow"><i>FINAL:</i></font>\n' + r;
        return r;
    }).filter(function(x) { return x.length > 0; }).join('\n\n');
}

// ==========================================
// BANCO RELACIONAL INDEXEDDB + SQLITE (/api/db/*)
// ==========================================
const HymnDB = {
    db: null,
    useSqlBackend: false,
    _initPromise: null,
    init: function() {
        if (HymnDB.db) return Promise.resolve(HymnDB.db);
        if (HymnDB._initPromise) return HymnDB._initPromise;
        HymnDB._initPromise = new Promise(function(resolve) {
            if (typeof window === 'undefined' || !window.indexedDB) return resolve(null);
            try {
                var req = indexedDB.open("ProjecaoICM_HymnDB", 1);
                req.onupgradeneeded = function(e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains("collections")) {
                        db.createObjectStore("collections", { keyPath: "id" });
                    }
                    if (!db.objectStoreNames.contains("hymns")) {
                        var hStore = db.createObjectStore("hymns", { keyPath: "id" });
                        hStore.createIndex("collectionId", "collectionId", { unique: false });
                        hStore.createIndex("uid", "uid", { unique: false });
                    }
                    if (!db.objectStoreNames.contains("slides")) {
                        var sStore = db.createObjectStore("slides", { keyPath: "hymnId" });
                        sStore.createIndex("hymnId", "hymnId", { unique: true });
                    }
                    if (!db.objectStoreNames.contains("meta")) {
                        db.createObjectStore("meta", { keyPath: "key" });
                    }
                };
                req.onsuccess = function(e) {
                    HymnDB.db = e.target.result;
                    resolve(HymnDB.db);
                };
                req.onerror = function() {
                    console.warn("Erro ao abrir IndexedDB ProjecaoICM_HymnDB:", req.error);
                    resolve(null);
                };
            } catch (err) {
                console.warn("Exceção ao inicializar HymnDB:", err);
                resolve(null);
            }
        });
        return HymnDB._initPromise;
    },
    isHttpMode: function() {
        return typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
    },
    cacheCatalog: async function(collections) {
        var db = await HymnDB.init();
        if (!db || !Array.isArray(collections)) return;
        return new Promise(function(resolve) {
            try {
                var tx = db.transaction(["collections", "hymns"], "readwrite");
                var cStore = tx.objectStore("collections");
                var hStore = tx.objectStore("hymns");
                cStore.clear();
                hStore.clear();
                collections.forEach(function(col) {
                    var cCopy = {
                        id: col.id, slug: col.slug, name: col.name, edition: col.edition,
                        isPrimary: !!col.isPrimary, sortOrder: col.sortOrder || 0,
                        media: col.media || [], warnings: col.warnings || []
                    };
                    cStore.put(cCopy);
                    (col.songs || []).forEach(function(s) {
                        hStore.put({
                            id: s.id, collectionId: col.id, uid: s.uid, number: s.number || '',
                            title: s.title, slideCount: s.slideCount || 0,
                            hasChorus: !!s.hasChorus, hasFinal: !!s.hasFinal, hasRepeats: !!s.hasRepeats,
                            isCustomEdited: !!s.isCustomEdited, source: s.source || 'system'
                        });
                    });
                });
                tx.oncomplete = function() { resolve(true); };
                tx.onerror = function() { resolve(false); };
            } catch (e) {
                console.warn("Falha ao atualizar cache de catálogo no HymnDB:", e);
                resolve(false);
            }
        });
    },
    getSlidesFromIdb: async function(hymnId) {
        var db = await HymnDB.init();
        if (!db || !hymnId) return null;
        return new Promise(function(resolve) {
            try {
                var tx = db.transaction("slides", "readonly");
                var req = tx.objectStore("slides").get(hymnId);
                req.onsuccess = function() { resolve(req.result ? req.result.slides : null); };
                req.onerror = function() { resolve(null); };
            } catch (e) { resolve(null); }
        });
    },
    saveSlidesToIdb: async function(hymnId, slides) {
        var db = await HymnDB.init();
        if (!db || !hymnId) return;
        try {
            var tx = db.transaction("slides", "readwrite");
            tx.objectStore("slides").put({ hymnId: hymnId, slides: slides || [], updatedAt: Date.now() });
        } catch (e) {}
    },
    loadCatalog: async function() {
        if (HymnDB.isHttpMode()) {
            try {
                var resp = await fetch('/api/db/catalog', { cache: 'no-store' });
                if (resp.ok) {
                    var data = await resp.json();
                    if (data && data.ok && Array.isArray(data.collections)) {
                        HymnDB.useSqlBackend = true;
                        setTimeout(function() { HymnDB.cacheCatalog(data.collections); }, 2500);
                        return data.collections.map(function(col) {
                            return {
                                id: col.id, slug: col.slug, name: col.name, edition: col.edition,
                                isPrimary: !!col.isPrimary, sortOrder: col.sortOrder || 0, type: "s", lang: "pt",
                                songs: (col.songs || []).map(function(s) {
                                    return Object.assign({}, s, { slides: Array.isArray(s.slides) ? s.slides : null });
                                }),
                                media: Array.isArray(col.media) ? col.media : [],
                                warnings: Array.isArray(col.warnings) ? col.warnings : []
                            };
                        });
                    }
                }
            } catch (err) {
                console.warn("Falha ao consultar /api/db/catalog, tentando cache local IndexedDB:", err);
            }
        }
        // Fallback offline via IndexedDB HymnDB
        var db = await HymnDB.init();
        if (!db) return null;
        return new Promise(function(resolve) {
            try {
                var tx = db.transaction(["collections", "hymns"], "readonly");
                var colsReq = tx.objectStore("collections").getAll();
                var hymnsReq = tx.objectStore("hymns").getAll();
                tx.oncomplete = function() {
                    var cols = (colsReq.result || []).sort(function(a, b) {
                        if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
                        return (a.sortOrder || 0) - (b.sortOrder || 0);
                    });
                    if (cols.length === 0) return resolve(null);
                    var byCol = {};
                    cols.forEach(function(c) {
                        c.type = "s";
                        c.songs = [];
                        byCol[c.id] = c;
                    });
                    (hymnsReq.result || []).forEach(function(h) {
                        if (byCol[h.collectionId]) byCol[h.collectionId].songs.push(h);
                    });
                    resolve(cols);
                };
                tx.onerror = function() { resolve(null); };
            } catch (e) { resolve(null); }
        });
    },
    ensureSongLoaded: async function(songObj) {
        if (!songObj) return null;
        if (Array.isArray(songObj.slides) && songObj.slides.length > 0) return songObj;
        if (songObj.id) {
            if (HymnDB.isHttpMode()) {
                try {
                    var r = await fetch('/api/db/hymn?id=' + encodeURIComponent(songObj.id), { cache: 'no-store' });
                    if (r.ok) {
                        var d = await r.json();
                        if (d && d.ok && d.hymn && Array.isArray(d.hymn.slides)) {
                            songObj.slides = d.hymn.slides;
                            songObj.slideCount = songObj.slides.length;
                            HymnDB.saveSlidesToIdb(songObj.id, songObj.slides);
                            return songObj;
                        }
                    }
                } catch (e) {
                    console.warn("Erro ao carregar slides de /api/db/hymn:", e);
                }
            }
            var cached = await HymnDB.getSlidesFromIdb(songObj.id);
            if (Array.isArray(cached) && cached.length > 0) {
                songObj.slides = cached;
                return songObj;
            }
        }
        if (songObj.content) {
            songObj.slides = converterContentParaSlides(songObj.content);
        } else {
            songObj.slides = [];
        }
        return songObj;
    },
    saveHymn: async function(collectionObj, songPayload) {
        var payload = Object.assign({}, songPayload, {
            collectionId: (collectionObj && collectionObj.id) ? collectionObj.id : (songPayload.collectionId || 0)
        });
        if (HymnDB.useSqlBackend || HymnDB.isHttpMode()) {
            var resp = await fetch('/api/db/hymn', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            var res = null;
            try { res = await resp.json(); } catch (eJson) {}
            if (!resp.ok || !res || !res.ok || !res.hymn) {
                throw new Error((res && res.error) ? res.error : ('Erro HTTP ' + resp.status + ' ao salvar louvor no banco SQLite.'));
            }
            HymnDB.useSqlBackend = true;
            await HymnDB.saveSlidesToIdb(res.hymn.id, res.hymn.slides || []);
            var db = await HymnDB.init();
            if (db) {
                await new Promise(function(resolve) {
                    try {
                        var tx = db.transaction("hymns", "readwrite");
                        tx.objectStore("hymns").put({
                            id: res.hymn.id, collectionId: res.hymn.collectionId, uid: res.hymn.uid,
                            number: res.hymn.number || '', title: res.hymn.title,
                            slideCount: (res.hymn.slides || []).length,
                            hasChorus: !!res.hymn.hasChorus, hasFinal: !!res.hymn.hasFinal,
                            hasRepeats: !!res.hymn.hasRepeats, isCustomEdited: true, source: res.hymn.source || 'user'
                        });
                        tx.oncomplete = function() { resolve(true); };
                        tx.onerror = function() { resolve(false); };
                    } catch (e) { resolve(false); }
                });
            }
            return res.hymn;
        }
        return payload;
    },
    deleteHymn: async function(hymnOrId) {
        var hymnId = (hymnOrId && typeof hymnOrId === 'object') ? (parseInt(hymnOrId.id, 10) || 0) : (parseInt(hymnOrId, 10) || 0);
        var uid = (hymnOrId && typeof hymnOrId === 'object' && hymnOrId.uid) ? String(hymnOrId.uid) : '';
        if (!hymnId && !uid) return false;

        if (HymnDB.useSqlBackend || HymnDB.isHttpMode()) {
            var resp = await fetch('/api/db/hymn/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: hymnId, uid: uid })
            });
            var res = null;
            try { res = await resp.json(); } catch (eJson) {}
            if (!resp.ok || !res || !res.ok) {
                throw new Error((res && res.error) ? res.error : ('Erro HTTP ' + resp.status + ' ao excluir louvor.'));
            }
        }
        var db = await HymnDB.init();
        if (db && hymnId > 0) {
            await new Promise(function(resolve) {
                try {
                    var tx = db.transaction(["hymns", "slides"], "readwrite");
                    tx.objectStore("hymns").delete(hymnId);
                    tx.objectStore("slides").delete(hymnId);
                    tx.oncomplete = function() { resolve(true); };
                    tx.onerror = function() { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }
        return true;
    },
    deleteCollection: async function(collectionId) {
        var cid = parseInt(collectionId, 10) || 0;
        if (cid <= 0) return false;

        if (HymnDB.useSqlBackend || HymnDB.isHttpMode()) {
            var resp = await fetch('/api/db/collection/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: cid })
            });
            var res = null;
            try { res = await resp.json(); } catch (eJson) {}
            if (!resp.ok || !res || !res.ok) {
                throw new Error((res && res.error) ? res.error : ('Erro HTTP ' + resp.status + ' ao excluir pasta.'));
            }
        }
        var db = await HymnDB.init();
        if (db) {
            await new Promise(function(resolve) {
                try {
                    var tx = db.transaction(["collections", "hymns", "slides"], "readwrite");
                    var cStore = tx.objectStore("collections");
                    var hStore = tx.objectStore("hymns");
                    var sStore = tx.objectStore("slides");
                    cStore.delete(cid);
                    try {
                        var idx = hStore.index("collectionId");
                        var reqKeys = idx.getAllKeys(cid);
                        reqKeys.onsuccess = function() {
                            (reqKeys.result || []).forEach(function(hid) {
                                hStore.delete(hid);
                                sStore.delete(hid);
                            });
                        };
                    } catch (eIdx) {}
                    tx.oncomplete = function() { resolve(true); };
                    tx.onerror = function() { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }
        return true;
    },
    renameCollection: async function(collectionId, name) {
        var cid = parseInt(collectionId, 10) || 0;
        var cleanName = String(name || '').trim();
        if (cid <= 0 || !cleanName) return false;

        if (HymnDB.useSqlBackend || HymnDB.isHttpMode()) {
            var resp = await fetch('/api/db/collection/rename', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: cid, name: cleanName })
            });
            var res = null;
            try { res = await resp.json(); } catch (eJson) {}
            if (!resp.ok || !res || !res.ok) {
                throw new Error((res && res.error) ? res.error : ('Erro HTTP ' + resp.status + ' ao renomear pasta.'));
            }
        }
        var db = await HymnDB.init();
        if (db) {
            await new Promise(function(resolve) {
                try {
                    var tx = db.transaction("collections", "readwrite");
                    var cStore = tx.objectStore("collections");
                    var req = cStore.get(cid);
                    req.onsuccess = function() {
                        if (req.result) {
                            req.result.name = cleanName;
                            cStore.put(req.result);
                        }
                    };
                    tx.oncomplete = function() { resolve(true); };
                    tx.onerror = function() { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }
        return true;
    },
    clearSlidesCache: async function() {
        var db = await HymnDB.init();
        if (!db) return;
        try {
            var tx = db.transaction(["slides", "meta"], "readwrite");
            tx.objectStore("slides").clear();
            tx.objectStore("meta").delete("warm_cache_v2027");
            tx.objectStore("meta").delete("warm_cache_v3_2027");
        } catch (e) {}
    },
    warmCacheInBackground: async function() {
        // Desativado no boot para evitar download de ~20MB (/api/db/dump) e congelamento do Chrome em máquinas lentas.
        // Cada hino é cacheado sob demanda via ensureSongLoaded() ao ser aberto ou projetado.
        return;
    }
};

// Banco de dados local IndexedDB para arquivos pesados e handles
const MediaDB = {
    db: null,
    init: function() {
        return new Promise(function(resolve) {
            if (!window.indexedDB) return resolve(null);
            try {
                var req = indexedDB.open("ProjecaoICM_DB", 1);
                req.onupgradeneeded = function(e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains("media")) {
                        db.createObjectStore("media", { keyPath: "id" });
                    }
                };
                req.onsuccess = function(e) {
                    MediaDB.db = e.target.result;
                    try {
                        // Remove chave legada de acervo JSON antigo para liberar memória/disco no IndexedDB
                        var txClean = MediaDB.db.transaction("media", "readwrite");
                        txClean.objectStore("media").delete("app_custom_data_json");
                    } catch (errClean) {}
                    resolve(MediaDB.db);
                };
                req.onerror = function() {
                    console.warn("Erro ao abrir IndexedDB ProjecaoICM_DB:", req.error);
                    resolve(null);
                };
            } catch(e) {
                console.warn("Exceção ao inicializar IndexedDB:", e);
                resolve(null);
            }
        });
    },
    save: function(id, data) {
        return new Promise(function(resolve) {
            if (!MediaDB.db) return resolve(false);
            try {
                var tx = MediaDB.db.transaction("media", "readwrite");
                var store = tx.objectStore("media");
                store.put({ id: id, data: data, updatedAt: Date.now() });
                tx.oncomplete = function() { resolve(true); };
                tx.onerror = function() {
                    console.warn("Falha ao gravar no IndexedDB para id:", id, tx.error);
                    resolve(false);
                };
            } catch(e) {
                console.warn("Exceção ao salvar no IndexedDB:", id, e);
                resolve(false);
            }
        });
    },
    get: function(id) {
        return new Promise(function(resolve) {
            if (!MediaDB.db) return resolve(null);
            try {
                var tx = MediaDB.db.transaction("media", "readonly");
                var store = tx.objectStore("media");
                var req = store.get(id);
                req.onsuccess = function() { resolve(req.result ? req.result.data : null); };
                req.onerror = function() {
                    console.warn("Erro ao ler IndexedDB para id:", id, req.error);
                    resolve(null);
                };
            } catch(e) {
                console.warn("Exceção ao ler do IndexedDB:", id, e);
                resolve(null);
            }
        });
    },
    remove: function(id) {
        return new Promise(function(resolve) {
            if (!MediaDB.db) return resolve(false);
            try {
                var tx = MediaDB.db.transaction("media", "readwrite");
                var store = tx.objectStore("media");
                store.delete(id);
                tx.oncomplete = function() { resolve(true); };
                tx.onerror = function() {
                    console.warn("Erro ao remover do IndexedDB id:", id, tx.error);
                    resolve(false);
                };
            } catch(e) {
                console.warn("Exceção ao remover do IndexedDB:", id, e);
                resolve(false);
            }
        });
    },
    delete: function(id) {
        return this.remove(id);
    }
};

// Sanitiza a estrutura de dados antes de persistir no JSON ou localStorage
// Impede o armazenamento de URLs temporárias blob: ou strings gigantescas base64
function sanitizarDadosParaJson(dadosArray) {
    if (!Array.isArray(dadosArray)) return dadosArray;
    return dadosArray.map(function(pasta) {
        var clone = Object.assign({}, pasta);
        if (pasta.songs) clone.songs = pasta.songs;
        if (pasta.warnings) clone.warnings = pasta.warnings;
        if (pasta.media && Array.isArray(pasta.media)) {
            clone.media = pasta.media.map(function(m) {
                var mediaClean = Object.assign({}, m);
                if (mediaClean.src && (mediaClean.src.startsWith('blob:') || mediaClean.src.startsWith('data:'))) {
                    mediaClean.src = "";
                }
                if (mediaClean.image && (mediaClean.image.startsWith('blob:') || mediaClean.image.startsWith('data:'))) {
                    mediaClean.image = "";
                }
                delete mediaClean.file;
                delete mediaClean.fileHandle;
                return mediaClean;
            });
        }
        return clone;
    });
}

// Atualiza o indicador visual do banco relacional SQLite
function atualizarIndicadorVinculo() {
    var statusBadge = $('#fileHandleStatus');
    var statusIcon = $('#fileHandleIcon');
    var statusText = $('#fileHandleText');

    if (typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend) {
        if (statusBadge.length) {
            statusBadge.removeClass('badge-secondary').addClass('badge-success');
            statusBadge.attr('title', 'Banco relacional SQLite (data/coletanea.db) ativo no servidor');
        }
        if (statusIcon.length) {
            statusIcon.removeClass('fa-unlink text-muted').addClass('fa-database text-white');
        }
        if (statusText.length) {
            statusText.text('Banco SQLite');
        }
        return;
    }

    if (statusBadge.length) {
        statusBadge.removeClass('badge-success').addClass('badge-secondary');
        statusBadge.attr('title', 'Banco local IndexedDB ativo (abra pelo Executável para usar SQLite)');
    }
    if (statusIcon.length) {
        statusIcon.removeClass('fa-link fa-database text-white').addClass('fa-unlink text-muted');
    }
    if (statusText.length) {
        statusText.text('Banco Offline');
    }
}

// Atualiza o pequeno ícone informativo de alterações salvas/pendentes
function marcarAlteracoesPendentes(pendente, salvoEmDisco) {
    alteracoesPendentes = !!pendente;
    var badge = $('#statusSalvar');
    var icon = $('#statusSalvarIcon');
    var text = $('#statusSalvarText');
    var badgeEd = $('#statusSalvarEditor');

    if (badgeEd.length) {
        if (alteracoesPendentes) {
            badgeEd.removeClass('badge-success text-white').addClass('badge-warning text-dark');
            badgeEd.html('<i class="fas fa-exclamation-triangle mr-1"></i> Alterações não salvas');
        } else {
            badgeEd.removeClass('badge-warning text-dark').addClass('badge-success text-white');
            badgeEd.html('<i class="fas fa-check-circle mr-1"></i> Todas as alterações salvas');
        }
    }

    if (!badge.length) return;

    if (alteracoesPendentes) {
        badge.removeClass('badge-success badge-secondary').addClass('badge-warning');
        icon.removeClass('fa-check-circle fa-database').addClass('fa-exclamation-circle text-dark');
        text.text('Não salvo');
        badge.attr('title', 'Existem alterações pendentes no editor.');
    } else if (salvoEmDisco) {
        badge.removeClass('badge-warning badge-secondary').addClass('badge-success');
        icon.removeClass('fa-exclamation-circle fa-database').addClass('fa-check-circle text-white');
        text.text('Salvo no banco');
        badge.attr('title', 'Alterações gravadas diretamente no banco SQLite.');
    } else {
        badge.removeClass('badge-warning badge-success').addClass('badge-secondary');
        icon.removeClass('fa-exclamation-circle fa-check-circle text-white').addClass('fa-database text-muted');
        text.text('Cache local');
        badge.attr('title', 'Salvo no cache IndexedDB do navegador.');
    }
}

// Sincroniza o catálogo do acervo no cache local IndexedDB (HymnDB)
async function salvarAcervoCompleto(dadosParaSalvar) {
    if (!dadosParaSalvar) return false;
    var sanitizados = sanitizarDadosParaJson(dadosParaSalvar);

    try {
        if (typeof HymnDB !== 'undefined') await HymnDB.cacheCatalog(sanitizados);
    } catch(e) {
        console.warn("Falha ao salvar no HymnDB IndexedDB:", e);
    }

    var gravadoDisco = !!(typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend);
    marcarAlteracoesPendentes(false, gravadoDisco);
    return gravadoDisco;
}

async function salvarAssetsPastaNoBanco(collectionObj) {
    if (!collectionObj || !collectionObj.id || typeof HymnDB === 'undefined' || !HymnDB.useSqlBackend) {
        return false;
    }
    try {
        var r = await fetch('/api/db/assets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                collectionId: collectionObj.id,
                media: sanitizarDadosParaJson([collectionObj])[0].media || [],
                warnings: collectionObj.warnings || []
            })
        });
        return r.ok;
    } catch (e) {
        console.warn('Falha ao salvar assets da coleção no SQLite:', e);
        return false;
    }
}
if (typeof window !== 'undefined') window.salvarAssetsPastaNoBanco = salvarAssetsPastaNoBanco;

if (typeof window !== 'undefined') {
    window.normalizarEstruturaLouvores = normalizarEstruturaLouvores;
    window.salvarAcervoCompleto = salvarAcervoCompleto;
    window.HymnDB = HymnDB;
    window.construirHtmlSlideEstruturado = construirHtmlSlideEstruturado;
    window.converterContentParaSlides = converterContentParaSlides;
    window.reconstruirContentDeSlides = reconstruirContentDeSlides;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports.normalizarEstruturaLouvores = normalizarEstruturaLouvores;
    module.exports.sanitizarDadosParaJson = sanitizarDadosParaJson;
    module.exports.MediaDB = MediaDB;
    module.exports.HymnDB = HymnDB;
    module.exports.construirHtmlSlideEstruturado = construirHtmlSlideEstruturado;
    module.exports.converterContentParaSlides = converterContentParaSlides;
    module.exports.reconstruirContentDeSlides = reconstruirContentDeSlides;
}
