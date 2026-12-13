// ==========================================
// MÓDULO: HYMN_EDITOR (Editor Estruturado por Slides & Gráficos Litúrgicos)
// ==========================================
(function() {
    if (typeof window === 'undefined') return;

    var editorState = {
        folderId: -1,
        songId: -1,
        rawMode: false,
        activeSlideIdx: 0,
        slides: []
    };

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

    function syncRawTextareaFromSlides() {
        var ta = document.getElementById('content');
        if (!ta) return;
        if (typeof reconstruirContentDeSlides === 'function') {
            ta.value = reconstruirContentDeSlides(editorState.slides);
        }
    }

    function getLineCount(rawText) {
        var lines = String(rawText || '').split(/\r?\n/).filter(function(l) { return l.trim().length > 0; });
        return Math.max(1, lines.length);
    }

    function getRoleBadgeClass(role) {
        if (role === 'rich') return 'badge-info';
        if (role === 'chorus') return 'badge-warning text-dark';
        if (role === 'final') return 'badge-danger';
        if (role === 'instrumental') return 'badge-info';
        return 'badge-secondary';
    }

    function getRoleLabel(role) {
        if (role === 'rich') return 'CIA Animado';
        if (role === 'chorus') return 'CORO';
        if (role === 'final') return 'FINAL';
        if (role === 'instrumental') return 'INSTRUMENTOS';
        return 'Estrofe';
    }

    function renderSlideCards() {
        var container = document.getElementById('slideEditorList');
        if (!container) return;
        container.innerHTML = '';

        if (editorState.slides.length === 0) {
            container.innerHTML = '<div class="text-muted text-center p-3 small">Nenhum slide neste louvor. Clique em "+ Adicionar Slide" abaixo.</div>';
            return;
        }

        editorState.slides.forEach(function(slide, sIdx) {
            var lineCount = getLineCount(slide.rawText);
            var card = document.createElement('div');
            card.className = 'card bg-dark border-secondary mb-2 hymn-slide-card';
            if (sIdx === editorState.activeSlideIdx) {
                card.style.borderColor = '#dfbd68';
            }

            // Cabeçalho do Slide
            var hdr = document.createElement('div');
            hdr.className = 'card-header py-1 px-2 d-flex align-items-center justify-content-between';
            hdr.style.background = '#1e2430';

            var left = document.createElement('div');
            left.className = 'd-flex align-items-center';
            left.style.gap = '6px';

            var numBadge = document.createElement('span');
            numBadge.className = 'badge badge-primary';
            numBadge.textContent = 'Slide ' + (sIdx + 1);

            var roleBadge = document.createElement('span');
            roleBadge.className = 'badge ' + getRoleBadgeClass(slide.role);
            roleBadge.textContent = getRoleLabel(slide.role);

            var roleSelect = document.createElement('select');
            roleSelect.className = 'form-control form-control-sm bg-secondary text-light border-0 py-0';
            roleSelect.style.height = '24px';
            roleSelect.style.fontSize = '0.78rem';
            [
                ['verse', 'Estrofe'],
                ['chorus', 'CORO'],
                ['final', 'FINAL'],
                ['instrumental', 'Instrumentos'],
                ['rich', 'CIA Animado']
            ].forEach(function(optPair) {
                var opt = document.createElement('option');
                opt.value = optPair[0];
                opt.textContent = optPair[1];
                if (slide.role === optPair[0]) opt.selected = true;
                roleSelect.appendChild(opt);
            });
            if (slide.role === 'rich') {
                roleSelect.disabled = true;
                roleSelect.title = 'Slide gráfico animado de PPTX (estrutura preservada)';
            }
            roleSelect.addEventListener('change', function() {
                slide.role = roleSelect.value;
                slide.label = (slide.role === 'verse') ? '' : getRoleLabel(slide.role);
                roleBadge.className = 'badge ' + getRoleBadgeClass(slide.role);
                roleBadge.textContent = getRoleLabel(slide.role);
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            });

            left.appendChild(numBadge);
            left.appendChild(roleBadge);
            left.appendChild(roleSelect);

            var right = document.createElement('div');
            right.className = 'btn-group btn-group-sm';

            function makeActBtn(iconHtml, title, fn, cls) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'btn btn-sm ' + (cls || 'btn-outline-secondary');
                b.innerHTML = iconHtml;
                b.title = title;
                b.addEventListener('click', fn);
                return b;
            }

            right.appendChild(makeActBtn('<i class="fas fa-arrow-up"></i>', 'Mover slide para cima', function() {
                if (sIdx > 0) {
                    var tmp = editorState.slides[sIdx - 1];
                    editorState.slides[sIdx - 1] = editorState.slides[sIdx];
                    editorState.slides[sIdx] = tmp;
                    editorState.activeSlideIdx = sIdx - 1;
                    renderSlideCards();
                    syncRawTextareaFromSlides();
                    if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
                }
            }));
            right.appendChild(makeActBtn('<i class="fas fa-arrow-down"></i>', 'Mover slide para baixo', function() {
                if (sIdx < editorState.slides.length - 1) {
                    var tmp = editorState.slides[sIdx + 1];
                    editorState.slides[sIdx + 1] = editorState.slides[sIdx];
                    editorState.slides[sIdx] = tmp;
                    editorState.activeSlideIdx = sIdx + 1;
                    renderSlideCards();
                    syncRawTextareaFromSlides();
                    if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
                }
            }));
            right.appendChild(makeActBtn('<i class="fas fa-copy"></i>', 'Duplicar slide', function() {
                var copy = cloneSlides([slide])[0];
                copy.id = 0;
                editorState.slides.splice(sIdx + 1, 0, copy);
                editorState.activeSlideIdx = sIdx + 1;
                renderSlideCards();
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            }));
            right.appendChild(makeActBtn('<i class="fas fa-trash-alt"></i>', 'Remover slide', function() {
                if (editorState.slides.length <= 1) {
                    alert('O louvor precisa ter pelo menos 1 slide.');
                    return;
                }
                editorState.slides.splice(sIdx, 1);
                if (editorState.activeSlideIdx >= editorState.slides.length) {
                    editorState.activeSlideIdx = editorState.slides.length - 1;
                }
                renderSlideCards();
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            }, 'btn-outline-danger'));

            hdr.appendChild(left);
            hdr.appendChild(right);
            card.appendChild(hdr);

            // Corpo do Slide
            var body = document.createElement('div');
            body.className = 'card-body p-2';

            var ta = document.createElement('textarea');
            ta.className = 'form-control form-control-sm bg-dark text-light border-secondary mb-2';
            ta.setAttribute('data-slide-idx', String(sIdx));
            ta.rows = Math.min(8, Math.max(3, lineCount + 1));
            ta.style.fontFamily = 'inherit';
            ta.style.fontSize = '0.9rem';
            ta.value = slide.rawText;
            ta.placeholder = 'Linhas deste slide...';
            ta.addEventListener('focus', function() {
                editorState.activeSlideIdx = sIdx;
            });
            ta.addEventListener('input', function() {
                slide.rawText = ta.value;
                var cnt = getLineCount(ta.value);
                if (fromIn && toIn) {
                    fromIn.max = cnt;
                    toIn.max = cnt;
                    if (parseInt(toIn.value, 10) > cnt) toIn.value = cnt;
                    if (parseInt(fromIn.value, 10) > cnt) fromIn.value = cnt;
                }
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            });
            body.appendChild(ta);

            // Gráficos de Chave / Repetição / Vozes aplicados ao slide
            var annsWrap = document.createElement('div');
            annsWrap.className = 'd-flex flex-wrap align-items-center mb-2';
            annsWrap.style.gap = '6px';

            var anns = Array.isArray(slide.annotations) ? slide.annotations : [];
            if (anns.length === 0) {
                var emptySpan = document.createElement('small');
                emptySpan.className = 'text-muted';
                emptySpan.textContent = 'Sem gráfico de repetição neste slide.';
                annsWrap.appendChild(emptySpan);
            } else {
                anns.forEach(function(ann, aIdx) {
                    var chip = document.createElement('span');
                    chip.className = 'badge badge-info d-inline-flex align-items-center px-2 py-1';
                    chip.style.gap = '6px';
                    var lStart = (parseInt(ann.lineStart, 10) || 0) + 1;
                    var lEnd = (parseInt(ann.lineEnd, 10) || 0) + 1;
                    chip.innerHTML = '<span><strong>} ' + escHtml(ann.label || ann.kind || 'BIS') + '</strong> (L' + lStart + (lEnd > lStart ? '–' + lEnd : '') + ')</span>';
                    var delChip = document.createElement('button');
                    delChip.type = 'button';
                    delChip.className = 'btn btn-link btn-sm text-dark p-0 ml-1 font-weight-bold';
                    delChip.style.lineHeight = '1';
                    delChip.innerHTML = '&times;';
                    delChip.title = 'Remover gráfico';
                    delChip.addEventListener('click', function() {
                        slide.annotations.splice(aIdx, 1);
                        renderSlideCards();
                        syncRawTextareaFromSlides();
                        if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
                    });
                    chip.appendChild(delChip);
                    annsWrap.appendChild(chip);
                });
            }
            body.appendChild(annsWrap);

            // Barra rápida para adicionar gráfico neste slide
            var addBar = document.createElement('div');
            addBar.className = 'd-flex flex-wrap align-items-center pt-1 border-top border-secondary';
            addBar.style.gap = '5px';

            var kindSel = document.createElement('select');
            kindSel.className = 'form-control form-control-sm bg-secondary text-light border-0';
            kindSel.style.width = 'auto';
            kindSel.style.height = '26px';
            kindSel.style.fontSize = '0.78rem';
            [
                ['bis', '} BIS'],
                ['2x', '} 2X'],
                ['3x', '} 3X'],
                ['4x', '} 4X'],
                ['5x', '} 5X'],
                ['6x', '} 6X'],
                ['h', '} [H] Homens'],
                ['m', '} [M] Mulheres']
            ].forEach(function(kPair) {
                var o = document.createElement('option');
                o.value = kPair[0];
                o.textContent = kPair[1];
                kindSel.appendChild(o);
            });

            var lblFrom = document.createElement('small');
            lblFrom.className = 'text-muted';
            lblFrom.textContent = 'Linhas:';

            var fromIn = document.createElement('input');
            fromIn.type = 'number';
            fromIn.min = 1;
            fromIn.max = lineCount;
            fromIn.value = 1;
            fromIn.className = 'form-control form-control-sm bg-dark text-light border-secondary text-center';
            fromIn.style.width = '50px';
            fromIn.style.height = '26px';

            var lblTo = document.createElement('small');
            lblTo.className = 'text-muted';
            lblTo.textContent = 'até';

            var toIn = document.createElement('input');
            toIn.type = 'number';
            toIn.min = 1;
            toIn.max = lineCount;
            toIn.value = lineCount;
            toIn.className = 'form-control form-control-sm bg-dark text-light border-secondary text-center';
            toIn.style.width = '50px';
            toIn.style.height = '26px';

            var btnAddAnn = document.createElement('button');
            btnAddAnn.type = 'button';
            btnAddAnn.className = 'btn btn-sm btn-outline-warning';
            btnAddAnn.innerHTML = '<i class="fas fa-plus"></i> Gráfico';
            btnAddAnn.addEventListener('click', function() {
                var curCnt = getLineCount(slide.rawText);
                var sL = Math.max(1, Math.min(curCnt, parseInt(fromIn.value, 10) || 1)) - 1;
                var eL = Math.max(sL, Math.min(curCnt - 1, (parseInt(toIn.value, 10) || curCnt) - 1));
                var k = kindSel.value;
                var lbl = k === 'h' ? '[H]' : (k === 'm' ? '[M]' : k.toUpperCase());
                if (!Array.isArray(slide.annotations)) slide.annotations = [];
                slide.annotations.push({
                    kind: k,
                    label: lbl,
                    lineStart: sL,
                    lineEnd: eL,
                    small: (eL - sL + 1) <= 2
                });
                renderSlideCards();
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            });

            var btnHighlight = document.createElement('button');
            btnHighlight.type = 'button';
            btnHighlight.className = 'btn btn-sm btn-outline-secondary ml-auto';
            btnHighlight.title = 'Formatar texto selecionado do slide em amarelo';
            btnHighlight.innerHTML = '<i><font color="yellow">A</font></i> Destacar';
            btnHighlight.addEventListener('click', function() {
                var st = ta.selectionStart;
                var en = ta.selectionEnd;
                if (st === en) {
                    alert('Selecione as palavras que deseja destacar em amarelo dentro deste slide.');
                    return;
                }
                var val = ta.value;
                ta.value = val.slice(0, st) + '<font color="yellow">' + val.slice(st, en) + '</font>' + val.slice(en);
                slide.rawText = ta.value;
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            });

            addBar.appendChild(kindSel);
            addBar.appendChild(lblFrom);
            addBar.appendChild(fromIn);
            addBar.appendChild(lblTo);
            addBar.appendChild(toIn);
            addBar.appendChild(btnAddAnn);
            addBar.appendChild(btnHighlight);
            if (slide.role === 'rich') {
                addBar.style.display = 'none';
                var richHint = document.createElement('div');
                richHint.className = 'small text-info mt-1';
                richHint.innerHTML = '<i class="fas fa-film"></i> Slide gráfico animado preservado — alterações no texto acima atualizam apenas a fila/OBS.';
                body.appendChild(richHint);
            }
            body.appendChild(addBar);

            card.appendChild(body);
            container.appendChild(card);
        });
    }

    function carregarLouvorNoEditor(folderId, songId, songObj) {
        editorState.folderId = folderId;
        editorState.songId = songId;
        editorState.activeSlideIdx = 0;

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

        syncRawTextareaFromSlides();
        var btnToggleRaw = document.getElementById('btnToggleRawEditor');
        var rawGroup = document.getElementById('rawContentGroup');
        var slidesGroup = document.getElementById('slideEditorWrapper');
        var hasRichSlide = editorState.slides.some(function(s) { return s && s.role === 'rich'; });
        if (hasRichSlide) {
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
        }
        renderSlideCards();
    }

    function obterSlidesEditadosDoEditor() {
        var titleEl = document.getElementById('title');
        var rawTa = document.getElementById('content');
        var title = titleEl ? titleEl.value.trim() : '';

        var finalSlides;
        if (editorState.rawMode && rawTa && typeof converterContentParaSlides === 'function') {
            finalSlides = converterContentParaSlides(rawTa.value);
        } else {
            finalSlides = editorState.slides.map(function(s, idx) {
                var cleanRaw = String(s.rawText || '').trim();
                var slideItem = {
                    slideIndex: idx,
                    role: s.role || 'verse',
                    label: (s.role === 'verse') ? '' : getRoleLabel(s.role),
                    rawText: cleanRaw,
                    annotations: Array.isArray(s.annotations) ? s.annotations : [],
                    renderedHtml: ''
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

    window.carregarLouvorNoEditor = carregarLouvorNoEditor;
    window.obterSlidesEditadosDoEditor = obterSlidesEditadosDoEditor;
    window.isHymnEditorRawMode = function() { return !!editorState.rawMode; };
    window.inserirTagNoSlideAtivoDoEditor = function(tagInicio, tagFim) {
        if (editorState.rawMode || !Array.isArray(editorState.slides) || editorState.slides.length === 0) return false;
        var idx = Math.max(0, Math.min(editorState.slides.length - 1, editorState.activeSlideIdx || 0));
        var ta = document.querySelector('#slideEditorList textarea[data-slide-idx="' + idx + '"]');
        var slide = editorState.slides[idx];
        if (!ta || !slide) return false;
        var st = ta.selectionStart || 0;
        var en = ta.selectionEnd || 0;
        var val = ta.value || '';
        var selected = val.substring(st, en);
        var replacement = tagInicio + selected + tagFim;
        ta.value = val.substring(0, st) + replacement + val.substring(en);
        slide.rawText = ta.value;
        ta.focus();
        ta.setSelectionRange(st + tagInicio.length, en + tagInicio.length);
        syncRawTextareaFromSlides();
        if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
        return true;
    };

    document.addEventListener('DOMContentLoaded', function() {
        var btnAdd = document.getElementById('btnAddSlideCard');
        if (btnAdd) {
            btnAdd.addEventListener('click', function() {
                editorState.slides.push({
                    id: 0,
                    slideIndex: editorState.slides.length,
                    role: 'verse',
                    label: '',
                    rawText: '',
                    renderedHtml: '',
                    annotations: []
                });
                editorState.activeSlideIdx = editorState.slides.length - 1;
                renderSlideCards();
                syncRawTextareaFromSlides();
                if (typeof marcarAlteracoesPendentes === 'function') marcarAlteracoesPendentes(true);
            });
        }

        var btnToggleRaw = document.getElementById('btnToggleRawEditor');
        var rawGroup = document.getElementById('rawContentGroup');
        var slidesGroup = document.getElementById('slideEditorWrapper');
        if (btnToggleRaw && rawGroup && slidesGroup) {
            btnToggleRaw.addEventListener('click', function() {
                if (!editorState.rawMode) {
                    syncRawTextareaFromSlides();
                    editorState.rawMode = true;
                    slidesGroup.style.display = 'none';
                    rawGroup.style.display = 'block';
                    btnToggleRaw.innerHTML = '<i class="fas fa-th-list"></i> Modo Slides';
                } else {
                    var rawTa = document.getElementById('content');
                    if (rawTa && typeof converterContentParaSlides === 'function') {
                        editorState.slides = cloneSlides(converterContentParaSlides(rawTa.value));
                    }
                    editorState.rawMode = false;
                    rawGroup.style.display = 'none';
                    slidesGroup.style.display = 'block';
                    btnToggleRaw.innerHTML = '<i class="fas fa-code"></i> Modo Texto';
                    renderSlideCards();
                }
            });
        }
    });
})();
