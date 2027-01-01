// ==========================================
// MÓDULO: HYMN_EDITOR (Editor WYSIWYG Unificado de Louvores)
// ==========================================
(function() {
    if (typeof window === 'undefined') return;

    var editorState = {
        folderId: -1,
        songId: -1,
        rawMode: false,
        hasRichSlide: false,
        activeSlideIdx: 0,
        slides: []
    };

    var savedSelectionRange = null;

    function cloneSlides(slides) {
        if (!Array.isArray(slides)) return [];
        return slides.map(function(s, idx) {
            return {
                id: s.id || 0,
                slideIndex: idx,
                role: s.role || 'verse',
                label: s.label || '',
                rawText: String(s.rawText || ''),
                renderedHtml: String(s.renderedHtml || ''),
                annotations: Array.isArray(s.annotations) ? s.annotations.map(function(a) {
                    return Object.assign({}, a);
                }) : []
            };
        });
    }

    function escHtml(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function getRoleLabel(role) {
        if (role === 'rich') return 'CIA Animado';
        if (role === 'chorus') return 'CORO';
        if (role === 'final') return 'FINAL';
        if (role === 'instrumental') return 'INSTRUMENTOS';
        return 'Estrofe';
    }

    function notifyDirty() {
        if (typeof marcarAlteracoesPendentes === 'function') {
            marcarAlteracoesPendentes(true);
        }
    }

    function getCanvasEl() {
        return document.getElementById('wysiwygCanvas');
    }

    // Converte HTML inline do banco (<font color="#00ff00">, <font color="yellow">, <i>, <b>) para HTML visual do WYSIWYG
    function inlineDbHtmlToWysiwyg(lineStr) {
        var s = String(lineStr || '').trim();
        if (!s) return '';
        if (!/</.test(s)) return escHtml(s);

        var tmp = document.createElement('div');
        tmp.innerHTML = s;

        function walk(node) {
            if (node.nodeType === 3) return escHtml(node.nodeValue);
            if (node.nodeType !== 1) return '';
            var tag = node.tagName.toLowerCase();
            var inner = '';
            for (var i = 0; i < node.childNodes.length; i++) {
                inner += walk(node.childNodes[i]);
            }
            if (tag === 'font') {
                var clr = (node.getAttribute('color') || '').trim().toLowerCase();
                if (clr === '#00ff00' || clr === '#34d399' || clr === 'green' || clr === 'lime') {
                    return '<span class="wysiwyg-contracanto">' + inner + '</span>';
                }
                if (clr === 'yellow' || clr === '#ffff00' || clr === '#ffff66' || clr === '#ffd700') {
                    return '<span class="wysiwyg-yellow">' + inner + '</span>';
                }
                return inner;
            }
            if (tag === 'span') {
                if (node.classList.contains('wysiwyg-contracanto')) {
                    return '<span class="wysiwyg-contracanto">' + inner + '</span>';
                }
                if (node.classList.contains('wysiwyg-yellow')) {
                    return '<span class="wysiwyg-yellow">' + inner + '</span>';
                }
                var st = (node.getAttribute('style') || '').toLowerCase();
                if (st.indexOf('00ff00') !== -1 || st.indexOf('34d399') !== -1) {
                    return '<span class="wysiwyg-contracanto">' + inner + '</span>';
                }
                if (st.indexOf('yellow') !== -1 || st.indexOf('ffd700') !== -1 || st.indexOf('ffff') !== -1) {
                    return '<span class="wysiwyg-yellow">' + inner + '</span>';
                }
                return inner;
            }
            if (tag === 'i' || tag === 'em') {
                if (/wysiwyg-(contracanto|yellow)/.test(inner)) return inner;
                return '<i>' + inner + '</i>';
            }
            if (tag === 'b' || tag === 'strong') return '<b>' + inner + '</b>';
            if (tag === 'u') return '<u>' + inner + '</u>';
            return inner;
        }

        var out = '';
        for (var j = 0; j < tmp.childNodes.length; j++) {
            out += walk(tmp.childNodes[j]);
        }
        return out;
    }

    // Converte HTML visual de um fragmento do WYSIWYG para HTML inline do banco
    function wysiwygFragmentToDbInline(containerNode) {
        function walk(node) {
            if (node.nodeType === 3) return escHtml(node.nodeValue);
            if (node.nodeType !== 1) return '';
            var tag = node.tagName.toLowerCase();
            if (tag === 'br') return '\n';
            var inner = '';
            for (var i = 0; i < node.childNodes.length; i++) {
                inner += walk(node.childNodes[i]);
            }
            if (tag === 'span') {
                if (node.classList.contains('wysiwyg-contracanto')) {
                    return inner ? ('<i><font color="#00ff00">' + inner + '</font></i>') : '';
                }
                if (node.classList.contains('wysiwyg-yellow')) {
                    return inner ? ('<font color="yellow"><i>' + inner + '</i></font>') : '';
                }
                return inner;
            }
            if (tag === 'i' || tag === 'em') {
                if (/<font\b/i.test(inner)) return inner;
                return inner ? ('<i>' + inner + '</i>') : '';
            }
            if (tag === 'b' || tag === 'strong') return inner ? ('<b>' + inner + '</b>') : '';
            if (tag === 'u') return inner ? ('<u>' + inner + '</u>') : '';
            if (tag === 'font') {
                var clr = node.getAttribute('color');
                var safe = clr ? (' color="' + clr.replace(/"/g, '') + '"') : '';
                return '<font' + safe + '>' + inner + '</font>';
            }
            if (tag === 'div' || tag === 'p') {
                return inner + '\n';
            }
            return inner;
        }
        var out = '';
        for (var i = 0; i < containerNode.childNodes.length; i++) {
            out += walk(containerNode.childNodes[i]);
        }
        return out;
    }

    function slideObjToWysiwygBlock(slide, sIdx) {
        var block = document.createElement('div');
        block.className = 'wysiwyg-slide-block';
        block.setAttribute('data-slide-idx', String(sIdx));
        block.setAttribute('data-role', slide.role || 'verse');

        var raw = String(slide.rawText || '');
        var lines = raw.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });
        var anns = Array.isArray(slide.annotations) ? slide.annotations.slice().sort(function(a, b) {
            return (parseInt(a.lineStart, 10) || 0) - (parseInt(b.lineStart, 10) || 0);
        }) : [];

        if (lines.length === 0) {
            block.innerHTML = '<br>';
            return block;
        }

        if (anns.length === 0) {
            block.innerHTML = lines.map(inlineDbHtmlToWysiwyg).join('<br>');
            return block;
        }

        var parts = [];
        var idx = 0;
        for (var i = 0; i < anns.length; i++) {
            var ann = anns[i];
            var start = Math.max(idx, Math.min(lines.length - 1, parseInt(ann.lineStart, 10) || 0));
            var end = Math.max(start, Math.min(lines.length - 1, ann.lineEnd !== undefined ? parseInt(ann.lineEnd, 10) : (lines.length - 1)));
            if (start > idx) {
                parts.push(lines.slice(idx, start).map(inlineDbHtmlToWysiwyg).join('<br>'));
            }
            var kind = String(ann.kind || ann.type || 'bis').toLowerCase();
            var label = String(ann.label || (kind === 'bis-no-final' ? 'BIS NO FINAL' : kind.toUpperCase()));
            var innerHtml = lines.slice(start, end + 1).map(inlineDbHtmlToWysiwyg).join('<br>');
            parts.push('<blockquote class="wysiwyg-brace" data-kind="' + escHtml(kind) + '" data-rep="' + escHtml(label) + '">' + innerHtml + '</blockquote>');
            idx = end + 1;
        }
        if (idx < lines.length) {
            parts.push(lines.slice(idx).map(inlineDbHtmlToWysiwyg).join('<br>'));
        }

        // Junta partes com <br> apenas entre texto solto e bloco seguinte se necessário
        var htmlOut = '';
        for (var p = 0; p < parts.length; p++) {
            if (!parts[p]) continue;
            if (p > 0 && !parts[p - 1].endsWith('</blockquote>') && !parts[p].startsWith('<blockquote')) {
                htmlOut += '<br>';
            }
            htmlOut += parts[p];
        }
        block.innerHTML = htmlOut || '<br>';
        return block;
    }

    function extrairSlidesDoWysiwyg() {
        var canvas = getCanvasEl();
        if (!canvas) return cloneSlides(editorState.slides);

        var blocks = canvas.querySelectorAll('.wysiwyg-slide-block');
        if (!blocks || blocks.length === 0) {
            // Caso o usuário tenha apagado todos os wrappers e digitado direto no canvas
            var fallbackLines = wysiwygFragmentToDbInline(canvas).split(/\r?\n/).map(function(x) { return x.trim(); }).filter(Boolean);
            if (fallbackLines.length === 0) return [];
            var fbSlide = {
                slideIndex: 0,
                role: 'verse',
                label: '',
                rawText: fallbackLines.join('\n'),
                annotations: [],
                renderedHtml: ''
            };
            if (typeof construirHtmlSlideEstruturado === 'function') {
                fbSlide.renderedHtml = construirHtmlSlideEstruturado(fbSlide);
            }
            return [fbSlide];
        }

        var result = [];
        blocks.forEach(function(block) {
            var allLines = [];
            var anns = [];

            function pushInlineLinesFromString(str) {
                var split = String(str || '').split('\n');
                for (var k = 0; k < split.length; k++) {
                    var ln = split[k].trim();
                    if (ln.replace(/<[^>]+>/g, '').trim().length > 0) {
                        allLines.push(ln);
                    }
                }
            }

            // Percorre filhos diretos do slide block preservando ordem entre texto normal e <blockquote class="wysiwyg-brace">
            var bufNodes = document.createElement('div');
            for (var ci = 0; ci < block.childNodes.length; ci++) {
                var child = block.childNodes[ci];
                if (child.nodeType === 1 && child.tagName === 'BLOCKQUOTE') {
                    if (bufNodes.childNodes.length > 0) {
                        pushInlineLinesFromString(wysiwygFragmentToDbInline(bufNodes));
                        bufNodes.innerHTML = '';
                    }
                    var startIdx = allLines.length;
                    var innerStr = wysiwygFragmentToDbInline(child);
                    pushInlineLinesFromString(innerStr);
                    var endIdx = allLines.length - 1;
                    if (endIdx >= startIdx) {
                        var kind = (child.getAttribute('data-kind') || 'bis').toLowerCase();
                        var rep = child.getAttribute('data-rep') || kind.toUpperCase();
                        var lineCnt = endIdx - startIdx + 1;
                        anns.push({
                            kind: kind,
                            label: rep,
                            lineStart: startIdx,
                            lineEnd: endIdx,
                            small: (kind !== 'bis-no-final' && kind !== 'h' && kind !== 'm' && kind !== 'custom') ? (lineCnt <= 2) : false
                        });
                    }
                } else {
                    bufNodes.appendChild(child.cloneNode(true));
                }
            }
            if (bufNodes.childNodes.length > 0) {
                pushInlineLinesFromString(wysiwygFragmentToDbInline(bufNodes));
            }

            if (allLines.length === 0) return;

            var firstPlain = allLines[0].replace(/<[^>]+>/g, '').trim().toUpperCase();
            var role = block.getAttribute('data-role') || 'verse';
            if (firstPlain.indexOf('CORO') === 0 || firstPlain.indexOf('REFRÃO') === 0) role = 'chorus';
            else if (firstPlain.indexOf('FINAL') === 0) role = 'final';
            else if (firstPlain.indexOf('INSTRUMENTO') === 0) role = 'instrumental';
            else if (role !== 'verse' && allLines.every(function(l) {
                var u = l.replace(/<[^>]+>/g, '').trim().toUpperCase();
                return u.indexOf('CORO') !== 0 && u.indexOf('FINAL') !== 0 && u.indexOf('INSTRUMENTO') !== 0;
            })) {
                // Mantém papel somente se marcado explicitamente ou cabeçalho presente
            }

            var slideItem = {
                slideIndex: result.length,
                role: role,
                label: (role === 'verse') ? '' : getRoleLabel(role),
                rawText: allLines.join('\n'),
                annotations: anns,
                renderedHtml: ''
            };
            if (typeof construirHtmlSlideEstruturado === 'function') {
                slideItem.renderedHtml = construirHtmlSlideEstruturado(slideItem);
            }
            result.push(slideItem);
        });

        return result;
    }

    function syncRawTextareaFromWysiwyg() {
        var ta = document.getElementById('content');
        if (!ta) return;
        if (editorState.hasRichSlide) {
            if (typeof reconstruirContentDeSlides === 'function') {
                ta.value = reconstruirContentDeSlides(editorState.slides);
            }
            return;
        }
        var slides = extrairSlidesDoWysiwyg();
        editorState.slides = slides;
        if (typeof reconstruirContentDeSlides === 'function') {
            ta.value = reconstruirContentDeSlides(slides);
        }
        atualizarContadorSlidesWysiwyg(slides.length);
    }

    function atualizarContadorSlidesWysiwyg(qtd) {
        var badge = document.getElementById('wysiwygSlideCountBadge');
        if (badge) {
            badge.textContent = qtd + (qtd === 1 ? ' slide' : ' slides');
        }
    }

    function renderRichSlidesReadonly(container) {
        container.innerHTML = '';
        var notice = document.createElement('div');
        notice.className = 'alert alert-info py-2 px-3 small mb-2';
        notice.innerHTML = '<i class="fas fa-film mr-1"></i> <strong>Louvor Gráfico Animado (CIA):</strong> As animações e imagens do slide são preservadas no telão. Edite o texto abaixo se desejar atualizar o título ou a legenda para o OBS.';
        container.appendChild(notice);

        editorState.slides.forEach(function(slide, sIdx) {
            if (slide.role === 'rich') {
                // Preserva o slide gráfico animado mantendo texto editável para fila/OBS
            }
            var card = document.createElement('div');
            card.className = 'card bg-dark border-secondary mb-2';
            var hdr = document.createElement('div');
            hdr.className = 'card-header py-1 px-2 d-flex justify-content-between align-items-center';
            hdr.style.background = '#1e2430';
            hdr.innerHTML = '<span class="badge badge-info">Slide ' + (sIdx + 1) + ' • CIA Animado</span>';
            var body = document.createElement('div');
            body.className = 'card-body p-2';
            var ta = document.createElement('textarea');
            ta.className = 'form-control form-control-sm bg-dark text-light border-secondary';
            ta.setAttribute('data-slide-idx', String(sIdx));
            ta.rows = 3;
            ta.value = slide.rawText || '';
            ta.addEventListener('input', function() {
                slide.rawText = ta.value;
                notifyDirty();
            });
            body.appendChild(ta);
            card.appendChild(hdr);
            card.appendChild(body);
            container.appendChild(card);
        });
        atualizarContadorSlidesWysiwyg(editorState.slides.length);
    }

    function renderWysiwygEditor() {
        var container = document.getElementById('slideEditorList');
        if (!container) return;

        if (editorState.hasRichSlide) {
            renderRichSlidesReadonly(container);
            return;
        }

        container.innerHTML = '';
        var canvas = document.createElement('div');
        canvas.id = 'wysiwygCanvas';
        canvas.className = 'wysiwyg-canvas';
        canvas.contentEditable = 'true';
        canvas.spellcheck = true;
        canvas.setAttribute('data-placeholder', 'Digite a letra do louvor aqui... Use Enter para nova linha e clique em "Quebrar Slide" (ou Enter 2x) para separar os slides.');

        var slidesToRender = (editorState.slides && editorState.slides.length > 0)
            ? editorState.slides
            : [{ slideIndex: 0, role: 'verse', label: '', rawText: '', renderedHtml: '', annotations: [] }];

        slidesToRender.forEach(function(slide, sIdx) {
            canvas.appendChild(slideObjToWysiwygBlock(slide, sIdx));
        });

        bindCanvasEvents(canvas);
        container.appendChild(canvas);
        atualizarContadorSlidesWysiwyg(slidesToRender.length);
    }

    function saveSelection() {
        var canvas = getCanvasEl();
        if (!canvas || !window.getSelection) return;
        var sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            var r = sel.getRangeAt(0);
            if (canvas.contains(r.commonAncestorContainer)) {
                savedSelectionRange = r.cloneRange();
            }
        }
    }

    function restoreSelection() {
        var canvas = getCanvasEl();
        if (!canvas || !window.getSelection) return null;
        canvas.focus();
        var sel = window.getSelection();
        if (savedSelectionRange && canvas.contains(savedSelectionRange.commonAncestorContainer)) {
            sel.removeAllRanges();
            sel.addRange(savedSelectionRange);
            return sel.getRangeAt(0);
        }
        if (sel.rangeCount > 0 && canvas.contains(sel.getRangeAt(0).commonAncestorContainer)) {
            return sel.getRangeAt(0);
        }
        var firstBlock = canvas.querySelector('.wysiwyg-slide-block');
        if (firstBlock) {
            var r = document.createRange();
            r.selectNodeContents(firstBlock);
            r.collapse(false);
            sel.removeAllRanges();
            sel.addRange(r);
            return r;
        }
        return null;
    }

    function getActiveSlideBlock(range) {
        var canvas = getCanvasEl();
        if (!canvas) return null;
        var node = range ? range.startContainer : null;
        while (node && node !== canvas) {
            if (node.nodeType === 1 && node.classList && node.classList.contains('wysiwyg-slide-block')) {
                return node;
            }
            node = node.parentNode;
        }
        return canvas.querySelector('.wysiwyg-slide-block');
    }

    function reindexSlideBlocks() {
        var canvas = getCanvasEl();
        if (!canvas) return;
        var blocks = canvas.querySelectorAll('.wysiwyg-slide-block');
        blocks.forEach(function(b, idx) {
            b.setAttribute('data-slide-idx', String(idx));
        });
        atualizarContadorSlidesWysiwyg(blocks.length);
    }

    function ensureAtLeastOneBlock() {
        var canvas = getCanvasEl();
        if (!canvas) return;
        var blocks = canvas.querySelectorAll('.wysiwyg-slide-block');
        if (blocks.length === 0) {
            var b = document.createElement('div');
            b.className = 'wysiwyg-slide-block';
            b.setAttribute('data-slide-idx', '0');
            b.setAttribute('data-role', 'verse');
            b.innerHTML = '<br>';
            canvas.innerHTML = '';
            canvas.appendChild(b);
        }
    }

    function splitBlockAtCursor(range) {
        var canvas = getCanvasEl();
        if (!canvas || !range) return;
        var block = getActiveSlideBlock(range);
        if (!block) return;

        var afterRange = document.createRange();
        afterRange.setStart(range.endContainer, range.endOffset);
        afterRange.setEndAfter(block.lastChild || block);
        if (afterRange.endContainer === block.parentNode) {
            afterRange.setEnd(block, block.childNodes.length);
        }
        var extracted = afterRange.extractContents();

        // Limpa <br> sobrando no final do bloco anterior e no início do novo bloco
        while (block.lastChild && block.lastChild.nodeType === 1 && block.lastChild.tagName === 'BR') {
            var prev = block.lastChild.previousSibling;
            if (!prev || (prev.nodeType === 1 && prev.tagName === 'BR')) {
                block.removeChild(block.lastChild);
            } else {
                break;
            }
        }
        if (!block.textContent.trim() && !block.querySelector('br')) {
            block.innerHTML = '<br>';
        }

        var newBlock = document.createElement('div');
        newBlock.className = 'wysiwyg-slide-block';
        newBlock.setAttribute('data-role', 'verse');
        newBlock.appendChild(extracted);

        while (newBlock.firstChild && newBlock.firstChild.nodeType === 1 && newBlock.firstChild.tagName === 'BR') {
            newBlock.removeChild(newBlock.firstChild);
        }
        if (!newBlock.textContent.trim() && !newBlock.querySelector('br')) {
            newBlock.innerHTML = '<br>';
        }

        block.parentNode.insertBefore(newBlock, block.nextSibling);
        reindexSlideBlocks();

        var sel = window.getSelection();
        var nr = document.createRange();
        nr.setStart(newBlock, 0);
        nr.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nr);
        savedSelectionRange = nr.cloneRange();
        syncRawTextareaFromWysiwyg();
        notifyDirty();
    }

    function insertBrAtCursor(range) {
        var br = document.createElement('br');
        range.deleteContents();
        range.insertNode(br);
        var nextRange = document.createRange();
        nextRange.setStartAfter(br);
        nextRange.collapse(true);

        // Garante que o navegador exiba a nova linha quando o <br> está no final do bloco
        var block = getActiveSlideBlock(nextRange);
        if (block && !br.nextSibling) {
            var spacer = document.createTextNode('');
            block.appendChild(spacer);
        }

        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(nextRange);
        savedSelectionRange = nextRange.cloneRange();
    }

    function isCursorAfterEmptyLine(range) {
        var block = getActiveSlideBlock(range);
        if (!block) return false;
        var beforeRange = document.createRange();
        beforeRange.setStart(block, 0);
        beforeRange.setEnd(range.startContainer, range.startOffset);
        var frag = beforeRange.cloneContents();
        var txt = wysiwygFragmentToDbInline(frag).replace(/<[^>]+>/g, '');
        return /\n\s*$/.test(txt);
    }

    function bindCanvasEvents(canvas) {
        canvas.addEventListener('mouseup', saveSelection);
        canvas.addEventListener('keyup', saveSelection);
        canvas.addEventListener('focus', saveSelection);

        canvas.addEventListener('input', function() {
            ensureAtLeastOneBlock();
            reindexSlideBlocks();
            saveSelection();
            syncRawTextareaFromWysiwyg();
            notifyDirty();
        });

        canvas.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                var sel = window.getSelection();
                if (!sel || sel.rangeCount === 0) return;
                var r = sel.getRangeAt(0);
                if (e.ctrlKey || e.shiftKey || isCursorAfterEmptyLine(r)) {
                    splitBlockAtCursor(r);
                } else {
                    insertBrAtCursor(r);
                    syncRawTextareaFromWysiwyg();
                    notifyDirty();
                }
                return;
            }
            if (e.key === 'Backspace') {
                var selB = window.getSelection();
                if (selB && selB.rangeCount > 0 && selB.getRangeAt(0).collapsed) {
                    var rB = selB.getRangeAt(0);
                    var blk = getActiveSlideBlock(rB);
                    if (blk && blk.previousElementSibling && blk.previousElementSibling.classList.contains('wysiwyg-slide-block')) {
                        var testR = document.createRange();
                        testR.setStart(blk, 0);
                        testR.setEnd(rB.startContainer, rB.startOffset);
                        if (testR.toString().length === 0 && !testR.cloneContents().querySelector('br')) {
                            e.preventDefault();
                            var prevBlk = blk.previousElementSibling;
                            while (prevBlk.lastChild && prevBlk.lastChild.nodeType === 1 && prevBlk.lastChild.tagName === 'BR' && (!prevBlk.textContent.trim())) {
                                prevBlk.removeChild(prevBlk.lastChild);
                            }
                            var caretAnchor = document.createTextNode('');
                            if (prevBlk.childNodes.length > 0) {
                                prevBlk.appendChild(document.createElement('br'));
                            }
                            prevBlk.appendChild(caretAnchor);
                            while (blk.firstChild) {
                                prevBlk.appendChild(blk.firstChild);
                            }
                            blk.remove();
                            reindexSlideBlocks();
                            var nr = document.createRange();
                            nr.setStart(caretAnchor, 0);
                            nr.collapse(true);
                            selB.removeAllRanges();
                            selB.addRange(nr);
                            savedSelectionRange = nr.cloneRange();
                            syncRawTextareaFromWysiwyg();
                            notifyDirty();
                        }
                    }
                }
            }
        });

        canvas.addEventListener('paste', function(e) {
            e.preventDefault();
            var text = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
            if (!text) return;
            var sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return;
            var range = sel.getRangeAt(0);
            range.deleteContents();

            var stanzas = text.replace(/\r\n/g, '\n').split(/\n\s*\n+/).map(function(s) { return s.trim(); }).filter(Boolean);
            if (stanzas.length === 0) return;

            var blk = getActiveSlideBlock(range);
            if (!blk) return;

            // Insere primeira estrofe no bloco atual
            var lines0 = stanzas[0].split('\n').map(function(l) { return l.trim(); }).filter(Boolean);
            var frag0 = document.createDocumentFragment();
            lines0.forEach(function(ln, idx) {
                if (idx > 0) frag0.appendChild(document.createElement('br'));
                frag0.appendChild(document.createTextNode(ln));
            });
            range.insertNode(frag0);
            range.collapse(false);

            // Estrofes adicionais criam novos blocos de slide em sequência
            var refNode = blk;
            for (var s = 1; s < stanzas.length; s++) {
                var nb = document.createElement('div');
                nb.className = 'wysiwyg-slide-block';
                nb.setAttribute('data-role', 'verse');
                var lns = stanzas[s].split('\n').map(function(l) { return l.trim(); }).filter(Boolean);
                nb.innerHTML = lns.map(escHtml).join('<br>') || '<br>';
                refNode.parentNode.insertBefore(nb, refNode.nextSibling);
                refNode = nb;
            }
            if (blk.firstChild && blk.firstChild.nodeType === 1 && blk.firstChild.tagName === 'BR' && blk.textContent.trim()) {
                blk.removeChild(blk.firstChild);
            }
            reindexSlideBlocks();
            syncRawTextareaFromWysiwyg();
            notifyDirty();
        });
    }

    function unwrapElementKeepChildren(el) {
        if (!el || !el.parentNode) return;
        var parent = el.parentNode;
        while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
        }
        parent.removeChild(el);
    }

    function findAncestor(node, className, tagName) {
        var canvas = getCanvasEl();
        while (node && node !== canvas) {
            if (node.nodeType === 1) {
                if (className && node.classList && node.classList.contains(className)) return node;
                if (tagName && node.tagName && node.tagName.toLowerCase() === tagName) return node;
            }
            node = node.parentNode;
        }
        return null;
    }

    // Garante que <blockquote class="wysiwyg-brace"> nunca fique aninhado dentro de spans/tags inline ou outro blockquote
    function normalizeSlideBlockStructure(blk) {
        if (!blk) return;

        // Remove spans ou chaves vazias sem perder <br>
        blk.querySelectorAll('.wysiwyg-contracanto, .wysiwyg-yellow, blockquote.wysiwyg-brace').forEach(function(el) {
            if (!el.textContent && !el.querySelector('br')) {
                if (el.parentNode) el.parentNode.removeChild(el);
            }
        });

        // Move qualquer blockquote.wysiwyg-brace aninhado para filho direto do slide block,
        // preservando formatação inline (ex: contracanto/amarelo) ao redor dos filhos internos
        var allBraces = Array.prototype.slice.call(blk.querySelectorAll('blockquote.wysiwyg-brace'));
        allBraces.forEach(function(bq) {
            if (!bq.parentNode) return;
            while (bq.parentNode && bq.parentNode !== blk) {
                var parent = bq.parentNode;
                if (parent.tagName && parent.tagName.toLowerCase() === 'blockquote') {
                    unwrapElementKeepChildren(bq);
                    break;
                }
                var grand = parent.parentNode;
                if (!grand) break;

                // Se o pai é elemento inline/estilizado (span, i, b, u, font), replica o estilo dentro do blockquote
                var pTag = parent.tagName ? parent.tagName.toLowerCase() : '';
                if (pTag === 'span' || pTag === 'i' || pTag === 'em' || pTag === 'b' || pTag === 'strong' || pTag === 'u' || pTag === 'font') {
                    var innerWrap = parent.cloneNode(false);
                    while (bq.firstChild) {
                        innerWrap.appendChild(bq.firstChild);
                    }
                    bq.appendChild(innerWrap);
                }

                // Separa nós anteriores, o próprio bq, e nós posteriores do pai
                var afterClone = parent.cloneNode(false);
                while (bq.nextSibling) {
                    afterClone.appendChild(bq.nextSibling);
                }
                grand.insertBefore(bq, parent.nextSibling);
                if (afterClone.childNodes.length > 0 && (afterClone.textContent || afterClone.querySelector('br'))) {
                    grand.insertBefore(afterClone, bq.nextSibling);
                }
                if (!parent.textContent && !parent.querySelector('br')) {
                    grand.removeChild(parent);
                }
            }
        });
    }

    // Aplica/Alterna estilo inline (Contracanto verde ou Destaque Amarelo) no WYSIWYG
    function aplicarEstiloInlineWysiwyg(clsName, placeholderText) {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var range = restoreSelection();
        if (!range) return false;
        var blk = getActiveSlideBlock(range);

        var existing = findAncestor(range.commonAncestorContainer, clsName);
        if (existing) {
            unwrapElementKeepChildren(existing);
            normalizeSlideBlockStructure(blk);
            syncRawTextareaFromWysiwyg();
            notifyDirty();
            return true;
        }

        var span = document.createElement('span');
        span.className = clsName;
        if (!range.collapsed) {
            try {
                var frag = range.extractContents();
                // Remove spans conflitantes internos
                frag.querySelectorAll('.wysiwyg-contracanto, .wysiwyg-yellow').forEach(unwrapElementKeepChildren);
                span.appendChild(frag);
                range.insertNode(span);
                normalizeSlideBlockStructure(blk);
                var nr = document.createRange();
                nr.selectNodeContents(span);
                var sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(nr);
                savedSelectionRange = nr.cloneRange();
            } catch (e) {}
        } else {
            // Sem seleção: insere marcador selecionado para digitação imediata
            span.textContent = placeholderText || 'texto';
            range.insertNode(span);
            normalizeSlideBlockStructure(blk);
            var nr2 = document.createRange();
            nr2.selectNodeContents(span);
            var sel2 = window.getSelection();
            sel2.removeAllRanges();
            sel2.addRange(nr2);
            savedSelectionRange = nr2.cloneRange();
        }
        syncRawTextareaFromWysiwyg();
        notifyDirty();
        return true;
    }

    function limparFormatacaoSelecaoWysiwyg() {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var range = restoreSelection();
        if (!range) return false;

        var anc = findAncestor(range.commonAncestorContainer, 'wysiwyg-contracanto') || findAncestor(range.commonAncestorContainer, 'wysiwyg-yellow');
        if (anc) {
            unwrapElementKeepChildren(anc);
        } else if (!range.collapsed) {
            var frag = range.extractContents();
            frag.querySelectorAll('.wysiwyg-contracanto, .wysiwyg-yellow, i, b, u, font').forEach(unwrapElementKeepChildren);
            range.insertNode(frag);
        }
        syncRawTextareaFromWysiwyg();
        notifyDirty();
        return true;
    }

    function inserirSecaoWysiwyg(role, labelText) {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var range = restoreSelection();
        if (!range) return false;
        var blk = getActiveSlideBlock(range);
        if (!blk) return false;

        blk.setAttribute('data-role', role);
        var span = document.createElement('span');
        span.className = 'wysiwyg-yellow';
        span.textContent = labelText;

        var firstText = blk.textContent.trim().toUpperCase();
        var cleanPrefix = labelText.replace(':', '').toUpperCase();
        if (firstText.indexOf(cleanPrefix) === 0) {
            syncRawTextareaFromWysiwyg();
            notifyDirty();
            return true;
        }

        if (blk.firstChild && blk.firstChild.nodeType === 1 && blk.firstChild.tagName === 'BR' && !blk.textContent.trim()) {
            blk.innerHTML = '';
            blk.appendChild(span);
            blk.appendChild(document.createElement('br'));
        } else {
            blk.insertBefore(document.createElement('br'), blk.firstChild);
            blk.insertBefore(span, blk.firstChild);
        }

        var nr = document.createRange();
        nr.selectNodeContents(blk);
        nr.collapse(false);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(nr);
        savedSelectionRange = nr.cloneRange();
        syncRawTextareaFromWysiwyg();
        notifyDirty();
        return true;
    }

    // Aplica ou atualiza chave de repetição / vozes (BIS, 2X..6X, BIS NO FINAL, [H], [M], custom)
    function aplicarChaveWysiwyg(kind, label) {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var range = restoreSelection();
        if (!range) return false;
        var blk = getActiveSlideBlock(range);
        if (!blk) return false;

        var cleanKind = String(kind || 'bis').toLowerCase().replace('-small', '');
        var cleanRep = String(label || (cleanKind === 'bis-no-final' ? 'BIS NO FINAL' : (cleanKind === 'h' ? '[H]' : (cleanKind === 'm' ? '[M]' : cleanKind.toUpperCase()))));

        // 1. Se o cursor está dentro de uma chave existente (ou a seleção cobre exatamente ela), atualiza o multiplicador/rótulo dela
        var existingBrace = findAncestor(range.commonAncestorContainer, 'wysiwyg-brace', 'blockquote');
        if (existingBrace && (range.collapsed || range.toString().trim() === existingBrace.textContent.trim())) {
            existingBrace.setAttribute('data-kind', cleanKind);
            existingBrace.setAttribute('data-rep', cleanRep);
            normalizeSlideBlockStructure(blk);
            syncRawTextareaFromWysiwyg();
            notifyDirty();
            return true;
        }

        // 2. Se há seleção não vazia, envolve as linhas selecionadas com <blockquote class="wysiwyg-brace">
        var bq = document.createElement('blockquote');
        bq.className = 'wysiwyg-brace';
        bq.setAttribute('data-kind', cleanKind);
        bq.setAttribute('data-rep', cleanRep);

        if (!range.collapsed) {
            var frag = range.extractContents();
            frag.querySelectorAll('blockquote.wysiwyg-brace').forEach(unwrapElementKeepChildren);
            // Evita aninhar se selecionou trecho parcial dentro de outro blockquote
            var parentBq = findAncestor(range.startContainer, 'wysiwyg-brace', 'blockquote');
            if (parentBq) unwrapElementKeepChildren(parentBq);
            bq.appendChild(frag);
            range.insertNode(bq);
        } else {
            // 3. Sem seleção: aplica ao bloco todo do slide atual (desembrulhando chaves antigas se houver)
            blk.querySelectorAll('blockquote.wysiwyg-brace').forEach(unwrapElementKeepChildren);
            while (blk.firstChild) {
                bq.appendChild(blk.firstChild);
            }
            blk.appendChild(bq);
        }

        normalizeSlideBlockStructure(blk);

        var nr = document.createRange();
        nr.selectNodeContents(bq);
        nr.collapse(false);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(nr);
        savedSelectionRange = nr.cloneRange();
        syncRawTextareaFromWysiwyg();
        notifyDirty();
        return true;
    }

    function removerChaveWysiwyg() {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var range = restoreSelection();
        if (!range) return false;
        var existingBrace = findAncestor(range.commonAncestorContainer, 'wysiwyg-brace', 'blockquote');
        if (existingBrace) {
            unwrapElementKeepChildren(existingBrace);
            syncRawTextareaFromWysiwyg();
            notifyDirty();
            return true;
        }
        var blk = getActiveSlideBlock(range);
        if (blk) {
            var bqs = blk.querySelectorAll('blockquote.wysiwyg-brace');
            if (bqs.length > 0) {
                bqs.forEach(unwrapElementKeepChildren);
                syncRawTextareaFromWysiwyg();
                notifyDirty();
                return true;
            }
        }
        return false;
    }

    function carregarLouvorNoEditor(folderId, songId, songObj) {
        editorState.folderId = folderId;
        editorState.songId = songId;
        editorState.activeSlideIdx = 0;
        savedSelectionRange = null;

        var titleEl = document.getElementById('title');
        if (titleEl) titleEl.value = songObj ? (songObj.title || '') : '';

        if (songObj && Array.isArray(songObj.slides) && songObj.slides.length > 0) {
            editorState.slides = cloneSlides(songObj.slides);
        } else if (songObj && songObj.content && typeof converterContentParaSlides === 'function') {
            editorState.slides = cloneSlides(converterContentParaSlides(songObj.content));
        } else {
            editorState.slides = [{
                id: 0, slideIndex: 0, role: 'verse', label: '',
                rawText: (songObj && songObj.content) ? songObj.content : '',
                renderedHtml: '', annotations: []
            }];
        }

        editorState.hasRichSlide = editorState.slides.some(function(s) { return s && s.role === 'rich'; });

        var ta = document.getElementById('content');
        if (ta && typeof reconstruirContentDeSlides === 'function') {
            ta.value = reconstruirContentDeSlides(editorState.slides);
        }

        var btnToggleRaw = document.getElementById('btnToggleRawEditor');
        var rawGroup = document.getElementById('rawContentGroup');
        var slidesGroup = document.getElementById('slideEditorWrapper');
        if (editorState.hasRichSlide) {
            editorState.rawMode = false;
            if (rawGroup) rawGroup.style.display = 'none';
            if (slidesGroup) slidesGroup.style.display = 'block';
            if (btnToggleRaw) {
                btnToggleRaw.disabled = true;
                btnToggleRaw.title = 'Modo Texto indisponível para louvores gráficos animados de CIA';
                btnToggleRaw.innerHTML = '<i class="fas fa-code"></i> Modo Texto';
            }
        } else if (btnToggleRaw) {
            btnToggleRaw.disabled = false;
            btnToggleRaw.title = '';
            if (editorState.rawMode) {
                if (slidesGroup) slidesGroup.style.display = 'none';
                if (rawGroup) rawGroup.style.display = 'block';
            }
        }

        renderWysiwygEditor();
    }

    function obterSlidesEditadosDoEditor() {
        var titleEl = document.getElementById('title');
        var rawTa = document.getElementById('content');
        var title = titleEl ? titleEl.value.trim() : '';

        var finalSlides;
        if (editorState.hasRichSlide) {
            finalSlides = editorState.slides.map(function(s, idx) {
                var slideItem = {
                    slideIndex: idx,
                    role: s.role || 'verse',
                    label: s.label || getRoleLabel(s.role),
                    rawText: String(s.rawText || '').trim(),
                    annotations: Array.isArray(s.annotations) ? s.annotations : [],
                    renderedHtml: (s.role === 'rich' && s.renderedHtml) ? String(s.renderedHtml) : ''
                };
                if (slideItem.role === 'rich' && s.renderedHtml) {
                    slideItem.renderedHtml = String(s.renderedHtml);
                } else if (typeof construirHtmlSlideEstruturado === 'function') {
                    slideItem.renderedHtml = construirHtmlSlideEstruturado(slideItem);
                }
                return slideItem;
            }).filter(function(s) {
                return s.rawText.length > 0 || (s.role === 'rich' && s.renderedHtml);
            });
        } else if (editorState.rawMode && rawTa && typeof converterContentParaSlides === 'function') {
            finalSlides = converterContentParaSlides(rawTa.value);
        } else {
            finalSlides = extrairSlidesDoWysiwyg();
        }

        var contentText = (typeof reconstruirContentDeSlides === 'function')
            ? reconstruirContentDeSlides(finalSlides)
            : (rawTa ? rawTa.value : '');

        return {
            title: title,
            slides: finalSlides,
            content: contentText
        };
    }

    // Mapeia chamadas de inserção da barra superior para ações visuais WYSIWYG (suporta todas as chaves e contracanto)
    function inserirTagNoSlideAtivoDoEditor(tagInicio, tagFim) {
        if (editorState.rawMode || editorState.hasRichSlide) return false;
        var ti = String(tagInicio || '');
        if (/CORO/i.test(ti)) return inserirSecaoWysiwyg('chorus', 'CORO');
        if (/FINAL/i.test(ti)) return inserirSecaoWysiwyg('final', 'FINAL:');
        if (/INSTRUMENTO/i.test(ti)) return inserirSecaoWysiwyg('instrumental', 'INSTRUMENTOS');
        if (/00ff00/i.test(ti)) return aplicarEstiloInlineWysiwyg('wysiwyg-contracanto', 'Contracanto');
        if (/yellow/i.test(ti)) return aplicarEstiloInlineWysiwyg('wysiwyg-yellow', 'Destaque');

        var bqM = ti.match(/class="([^"]*chave[^"]*)"/i);
        if (bqM) {
            var cls = bqM[1].toLowerCase();
            if (cls.indexOf('bis-no-final') !== -1) return aplicarChaveWysiwyg('bis-no-final', 'BIS NO FINAL');
            if (cls.indexOf('voice-h') !== -1) return aplicarChaveWysiwyg('h', '[H]');
            if (cls.indexOf('voice-m') !== -1) return aplicarChaveWysiwyg('m', '[M]');
            var repM = cls.match(/([2-6])x/);
            if (repM) return aplicarChaveWysiwyg(repM[1] + 'x', repM[1] + 'X');
            return aplicarChaveWysiwyg('bis', 'BIS');
        }
        return false;
    }

    window.carregarLouvorNoEditor = carregarLouvorNoEditor;
    window.obterSlidesEditadosDoEditor = obterSlidesEditadosDoEditor;
    window.isHymnEditorRawMode = function() { return !!editorState.rawMode; };
    window.inserirTagNoSlideAtivoDoEditor = inserirTagNoSlideAtivoDoEditor;
    window.wysiwygEditorActions = {
        aplicarChave: aplicarChaveWysiwyg,
        removerChave: removerChaveWysiwyg,
        contracanto: function() { return aplicarEstiloInlineWysiwyg('wysiwyg-contracanto', 'Contracanto'); },
        amarelo: function() { return aplicarEstiloInlineWysiwyg('wysiwyg-yellow', 'Destaque'); },
        coro: function() { return inserirSecaoWysiwyg('chorus', 'CORO'); },
        final: function() { return inserirSecaoWysiwyg('final', 'FINAL:'); },
        instrumentos: function() { return inserirSecaoWysiwyg('instrumental', 'INSTRUMENTOS'); },
        limpar: limparFormatacaoSelecaoWysiwyg,
        quebrarSlide: function() {
            if (editorState.rawMode || editorState.hasRichSlide) return;
            var r = restoreSelection();
            if (r) splitBlockAtCursor(r);
        }
    };

    document.addEventListener('DOMContentLoaded', function() {
        var btnAdd = document.getElementById('btnAddSlideCard');
        if (btnAdd) {
            btnAdd.addEventListener('click', function() {
                if (editorState.rawMode || editorState.hasRichSlide) return;
                var canvas = getCanvasEl();
                if (!canvas) return;
                var r = restoreSelection();
                if (r && canvas.contains(r.commonAncestorContainer)) {
                    splitBlockAtCursor(r);
                } else {
                    var nb = document.createElement('div');
                    nb.className = 'wysiwyg-slide-block';
                    nb.setAttribute('data-role', 'verse');
                    nb.innerHTML = '<br>';
                    canvas.appendChild(nb);
                    reindexSlideBlocks();
                    syncRawTextareaFromWysiwyg();
                    notifyDirty();
                }
            });
        }

        var btnToggleRaw = document.getElementById('btnToggleRawEditor');
        var rawGroup = document.getElementById('rawContentGroup');
        var slidesGroup = document.getElementById('slideEditorWrapper');
        if (btnToggleRaw && rawGroup && slidesGroup) {
            btnToggleRaw.addEventListener('click', function() {
                if (!editorState.rawMode) {
                    syncRawTextareaFromWysiwyg();
                    editorState.rawMode = true;
                    slidesGroup.style.display = 'none';
                    rawGroup.style.display = 'block';
                    btnToggleRaw.innerHTML = '<i class="fas fa-magic"></i> Editor Visual';
                } else {
                    var rawTa = document.getElementById('content');
                    if (rawTa && typeof converterContentParaSlides === 'function') {
                        editorState.slides = cloneSlides(converterContentParaSlides(rawTa.value));
                    }
                    editorState.rawMode = false;
                    rawGroup.style.display = 'none';
                    slidesGroup.style.display = 'block';
                    btnToggleRaw.innerHTML = '<i class="fas fa-code"></i> Modo Texto';
                    renderWysiwygEditor();
                }
            });
        }
    });
})();
