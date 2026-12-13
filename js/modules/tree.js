// ==========================================
// MÓDULO: TREE (Árvore de Arquivos, Busca Full-Text e Gerenciamento de Pastas)
// ==========================================

// Normaliza texto removendo acentos, pontuações e parênteses para busca fonética
function normalizarTextoBusca(texto) {
    if (!texto) return "";
    return texto.toString()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ç/g, "c")
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()\[\]"\'?¿!¡]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

var folderOpenState = {};
var lastSearchQuery = "";

function obterChavePasta(detailsEl) {
    if (!detailsEl || !detailsEl.dataset) return null;
    if (detailsEl.dataset.autoFolder) return 'auto-' + detailsEl.dataset.autoFolder;
    if (detailsEl.dataset.folderId !== undefined) return 'song-' + detailsEl.dataset.folderId;
    if (detailsEl.dataset.category) return 'cat-' + detailsEl.dataset.category;
    return null;
}

function capturarEstadoPastas() {
    var container = document.getElementById('songList');
    if (!container) return;
    container.querySelectorAll('details').forEach(function(det) {
        var chave = obterChavePasta(det);
        if (chave) {
            folderOpenState[chave] = !!det.open;
        }
    });
}

function aplicarRastreamentoToggle(detailsEl, chave) {
    if (!detailsEl || !chave) return;
    detailsEl.open = !!folderOpenState[chave];
    detailsEl.addEventListener('toggle', function() {
        folderOpenState[chave] = !!detailsEl.open;
    });
}

function criarNoPasta(titulo, itens, tipo, iconePasta, iconeItem, categoria) {
    const details = document.createElement('details');
    details.dataset.category = categoria;
    aplicarRastreamentoToggle(details, 'cat-' + categoria);

    const summary = document.createElement('summary');
    summary.innerHTML = `<i class="fas ${iconePasta}"></i> ${titulo}`;
    summary.dataset.tipo = "folder";
    summary.dataset.category = categoria;

    summary.addEventListener('click', (e) => {
        document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
        summary.classList.add('selected');
    });
    details.appendChild(summary);

    const ul = document.createElement('ul');
    ul.className = 'tree-list';

    itens.forEach((item, index) => {
        const li = document.createElement('li');
        var itemNome = item.name || item.title || "Sem título";
        li.innerHTML = `<i class="fas ${iconeItem}"></i> ${itemNome}`;
        li.dataset.tipo = tipo;
        li.dataset.id = index;

        li.addEventListener('dblclick', (e) => adicionarAProjecao(e, li, item, tipo, index));
        li.addEventListener('click', (e) => {
            document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
            li.classList.add('selected');
        });
        
        ul.appendChild(li);
    });

    details.appendChild(ul);
    return details;
}

function criarNoPastaComMidias(titulo, songs, media, warnings, folderId) {
    const details = document.createElement('details');
    details.dataset.folderId = folderId;
    aplicarRastreamentoToggle(details, 'song-' + folderId);

    const summary = document.createElement('summary');
    var pastaMeta = (typeof dados !== 'undefined' && dados[folderId]) ? dados[folderId] : null;
    var badgePrincipal = (pastaMeta && pastaMeta.isPrimary)
        ? ' <span class="badge badge-warning text-dark ml-1" style="font-size:0.65rem;">Principal</span>'
        : '';
    summary.innerHTML = `<i class="fas fa-folder"></i> ${titulo}${badgePrincipal}`;
    summary.dataset.tipo = "folder";
    summary.dataset.category = "song";
    summary.dataset.folderId = folderId;

    summary.addEventListener('click', (e) => {
        document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
        summary.classList.add('selected');
    });
    details.appendChild(summary);

    const ul = document.createElement('ul');
    ul.className = 'tree-list';

    // 1. Músicas da pasta
    if (songs && songs.length > 0) {
        songs.forEach((item, index) => {
            const li = document.createElement('li');
            li.innerHTML = `<i class="fas fa-file-alt"></i> ${item.title || "Sem título"}`;
            li.dataset.tipo = "song";
            li.dataset.id = index;
            if (ref_selected === `${folderId}_${index}`) {
                li.classList.add('selected');
            }
            li.addEventListener('dblclick', (e) => adicionarAProjecao(e, li, item, 'song', index));
            li.addEventListener('click', (e) => selecionarItemDaLista(e, li, item, 'song', index));
            ul.appendChild(li);
        });
    }

    // 2. Mídias (imagens / vídeos) colocadas nesta pasta
    if (media && media.length > 0) {
        media.forEach((item, index) => {
            const li = document.createElement('li');
            const isVid = (item.type === 'video' || isVideoFile(item.src || item.image || item.fileName));
            let iconHtml = isVid ? '<i class="fas fa-file-video text-info"></i>' : '<i class="fas fa-file-image text-warning"></i>';
            li.innerHTML = `${iconHtml} ${item.name || "Mídia"}`;
            li.dataset.tipo = "media";
            li.dataset.id = index;
            li.dataset.folderId = folderId;
            li.addEventListener('dblclick', (e) => adicionarAProjecao(e, li, item, 'media', index));
            li.addEventListener('click', (e) => {
                document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
                li.classList.add('selected');
            });
            ul.appendChild(li);
        });
    }

    // 3. Avisos colocados nesta pasta
    if (warnings && warnings.length > 0) {
        warnings.forEach((item, index) => {
            const li = document.createElement('li');
            li.innerHTML = `<i class="fas fa-exclamation-triangle text-warning"></i> ${item.name || "Aviso"}`;
            li.dataset.tipo = "warning";
            li.dataset.id = index;
            li.dataset.folderId = folderId;
            li.addEventListener('dblclick', (e) => adicionarAProjecao(e, li, item, 'warning', index));
            li.addEventListener('click', (e) => {
                document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
                li.classList.add('selected');
            });
            ul.appendChild(li);
        });
    }

    details.appendChild(ul);
    return details;
}

function renderizarArvoreNativa(dadosLouvores, listaAvisos, listaImagens) {
    const container = document.getElementById('songList');
    capturarEstadoPastas();
    container.innerHTML = ''; 

    // 1. Pasta Automática de Vídeos (monitora vídeos do computador)
    const detailsVideos = document.createElement('details');
    detailsVideos.id = 'pastaAutoVideos';
    detailsVideos.dataset.autoFolder = 'videos';
    detailsVideos.innerHTML = `
        <summary class="folder-auto-summary" data-tipo="folder" data-category="auto-videos">
            <i class="fas fa-folder text-info"></i>
            <i class="fas fa-video text-info mr-1"></i>
            <strong>Vídeos</strong>
            <span class="badge badge-info ml-1 badge-count-videos">${autoVideosFiles.length}</span>
            <button type="button" class="btn btn-sm btn-link text-info p-0 ml-auto btn-vincular-pasta-videos" title="Selecionar ou alterar pasta de vídeos" style="line-height:1;"><i class="fas fa-folder-open"></i></button>
        </summary>
        <ul class="tree-list" id="listaAutoVideos"></ul>
    `;
    aplicarRastreamentoToggle(detailsVideos, 'auto-videos');
    container.appendChild(detailsVideos);

    // 2. Pasta Automática de Imagens (monitora imagens do computador)
    const detailsImagens = document.createElement('details');
    detailsImagens.id = 'pastaAutoImagens';
    detailsImagens.dataset.autoFolder = 'imagens';
    detailsImagens.innerHTML = `
        <summary class="folder-auto-summary" data-tipo="folder" data-category="auto-imagens">
            <i class="fas fa-folder text-warning"></i>
            <i class="fas fa-images text-warning mr-1"></i>
            <strong>Imagens</strong>
            <span class="badge badge-warning ml-1 badge-count-imagens">${autoImagensFiles.length}</span>
            <button type="button" class="btn btn-sm btn-link text-warning p-0 ml-auto btn-vincular-pasta-imagens" title="Selecionar ou alterar pasta de imagens" style="line-height:1;"><i class="fas fa-folder-open"></i></button>
        </summary>
        <ul class="tree-list" id="listaAutoImagens"></ul>
    `;
    aplicarRastreamentoToggle(detailsImagens, 'auto-imagens');
    container.appendChild(detailsImagens);

    renderizarItensPastasAutomaticas();

    if (listaAvisos && listaAvisos.length > 0) {
        const noAvisos = criarNoPasta('Avisos (Geral)', listaAvisos, 'warning', 'fa-clipboard', 'fa-exclamation-triangle', 'warning');
        container.appendChild(noAvisos);
    }

    if (listaImagens && listaImagens.length > 0) {
        const noImagens = criarNoPasta('Mídias (Geral)', listaImagens, 'image', 'fa-film', 'fa-file-image', 'image');
        container.appendChild(noImagens);
    }

    $('#listaDePastas').html("");
    $('#selectMediaFolder').html('<option value="-1">📁 Mídias Gerais</option>');
    $('#selectWarningFolder').html('<option value="-1">📋 Pasta Geral de Avisos</option>');

    dadosLouvores.forEach((item, index) => {
        const noPasta = criarNoPastaComMidias(item.name, item.songs, item.media, item.warnings, index);
        container.appendChild(noPasta);
        var $dropLink = $('<a class="dropdown-item" href="#"></a>').attr('data-id', index).text(item.name || '');
        $('#listaDePastas').append($dropLink);
        var $optMed = $('<option></option>').attr('value', index).text('📁 ' + (item.name || ''));
        var $optWrn = $('<option></option>').attr('value', index).text('📁 ' + (item.name || ''));
        $('#selectMediaFolder').append($optMed);
        $('#selectWarningFolder').append($optWrn);
    });

    if (typeof window.filtrarArvoreSemReabrir === 'function' && lastSearchQuery !== '') {
        window.filtrarArvoreSemReabrir();
    }
    if (typeof window.notificarCatalogoRemoto === 'function') {
        window.notificarCatalogoRemoto();
    }

    $('#listaDePastas a').off('click').on('click', async function(e) {
        e.preventDefault();
        var pastaSelecionada = parseInt($(this).attr("data-id"));
        if (isNaN(pastaSelecionada) || !dados[pastaSelecionada]) return;

        var novoLouvor = {
            title: "Novo Louvor",
            content: "Digite a letra do louvor aqui...\n\nSegunda estrofe aqui...",
            slides: [
                { slideIndex: 0, role: 'verse', label: '', rawText: 'Digite a letra do louvor aqui...', renderedHtml: '', annotations: [] },
                { slideIndex: 1, role: 'verse', label: '', rawText: 'Segunda estrofe aqui...', renderedHtml: '', annotations: [] }
            ],
            collectionId: dados[pastaSelecionada].id || 0,
            source: 'user',
            isCustomEdited: true
        };

        var persistedToSql = false;
        if (typeof HymnDB !== 'undefined' && (HymnDB.useSqlBackend || HymnDB.isHttpMode()) && (dados[pastaSelecionada].id || 0) > 0) {
            try {
                var createdHymn = await HymnDB.saveHymn(dados[pastaSelecionada], novoLouvor);
                if (createdHymn && createdHymn.id) {
                    Object.assign(novoLouvor, createdHymn);
                    persistedToSql = true;
                }
            } catch (errNew) {
                console.error("Falha ao criar louvor no SQLite:", errNew);
                alert("Erro ao criar louvor no banco de dados: " + (errNew && errNew.message ? errNew.message : errNew));
                return;
            }
        }

        if (!dados[pastaSelecionada].songs) dados[pastaSelecionada].songs = [];
        dados[pastaSelecionada].songs.push(novoLouvor);
        var lastAdded = dados[pastaSelecionada].songs.length - 1;

        pastaAtiva = pastaSelecionada;
        louvorAtivo = lastAdded;
        ref_selected = `${pastaAtiva}_${louvorAtivo}`;

        folderOpenState['song-' + pastaSelecionada] = true;
        if (typeof salvarAcervoCompleto === 'function') await salvarAcervoCompleto(dados);
        marcarAlteracoesPendentes(!persistedToSql, persistedToSql);
        renderizarArvoreNativa(dados, avisos, imagens);

        var detailsEl = document.querySelector(`details[data-folder-id="${pastaSelecionada}"]`);
        if (detailsEl) {
            detailsEl.open = true;
            var novoLi = detailsEl.querySelector(`li[data-id="${lastAdded}"][data-tipo="song"]`);
            if (novoLi) {
                document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
                novoLi.classList.add('selected');
                novoLi.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        if (typeof window.carregarLouvorNoEditor === 'function') {
            window.carregarLouvorNoEditor(pastaSelecionada, lastAdded, novoLouvor);
        } else {
            $('#title').val(novoLouvor.title);
            $('#content').val(novoLouvor.content);
        }
        $('#guias a[href="#edit"]').tab('show');
        setTimeout(() => { $('#title').focus().select(); }, 150);
    });
}

function adicionarAProjecao(e, elementoLi, item, tipo, itemId) {
    if (e && e.stopPropagation) e.stopPropagation();
    var activeInfo = (typeof obterInfoSlideAtivo === 'function') ? obterInfoSlideAtivo(projecaoAtiva) : null;
    if (tipo === 'song') {
        const folderId = parseInt(elementoLi ? elementoLi.closest('details').dataset.folderId : pastaAtiva);
        var songRef = (dados[folderId] && dados[folderId].songs) ? dados[folderId].songs[itemId] : item;
        projecao.push({ id: itemId, folderId: folderId, type: "s" });
        if (songRef && !Array.isArray(songRef.slides) && !songRef.content && typeof HymnDB !== 'undefined') {
            HymnDB.ensureSongLoaded(songRef).then(function() {
                reloadProjectionList(activeInfo);
            });
            return;
        }
    } else if (tipo === 'image' || tipo === 'media' || tipo === 'auto-video' || tipo === 'auto-image') {
        let folderId = -1;
        if (elementoLi) {
            const detailsEl = elementoLi.closest('details');
            folderId = detailsEl && detailsEl.dataset.folderId !== undefined ? parseInt(detailsEl.dataset.folderId) : -1;
        } else if (item && item.folderId !== undefined) {
            folderId = parseInt(item.folderId);
        }
        var queueItem = {
            id: itemId,
            folderId: folderId,
            type: "i",
            mediaItem: item
        };
        projecao.push(queueItem);
        if (item) {
            (async function() {
                try {
                    var targetItem = item;
                    if (typeof window.precisaReconectarPastaParaMidia === 'function' && window.precisaReconectarPastaParaMidia(targetItem)) {
                        if (typeof window.reconectarPastasSalvas === 'function') {
                            await window.reconectarPastasSalvas();
                            if (typeof window.obterItemMidiaAtualizado === 'function') {
                                var refreshed = window.obterItemMidiaAtualizado(targetItem.id, targetItem.fileName, targetItem.type === 'video' || tipo === 'auto-video');
                                if (refreshed) {
                                    targetItem = refreshed;
                                    queueItem.mediaItem = refreshed;
                                }
                            }
                        }
                    }
                    var prevSrc = targetItem.src || "";
                    var u = await resolverUrlMidia(targetItem);
                    if (!u && (tipo === 'auto-video' || targetItem.type === 'video')) {
                        var isVidWarn = confirm('O vídeo "' + (targetItem.name || targetItem.fileName || 'selecionado') + '" não pôde ser acessado (a pasta local precisa ser reconectada ou o arquivo foi movido).\n\nDeseja selecionar a pasta onde os vídeos estão salvos agora?');
                        if (isVidWarn && typeof vincularPastaVideos === 'function') {
                            await vincularPastaVideos(true);
                            if (typeof window.obterItemMidiaAtualizado === 'function') {
                                var relook = window.obterItemMidiaAtualizado(targetItem.id, targetItem.fileName, true);
                                if (relook) {
                                    targetItem = relook;
                                    queueItem.mediaItem = relook;
                                    u = await resolverUrlMidia(targetItem);
                                }
                            }
                        }
                    }
                    if (u && u !== prevSrc) {
                        targetItem.src = u;
                        if (typeof generateLiveList === 'function') generateLiveList(activeInfo);
                        else if (typeof updateViewSlides === 'function') updateViewSlides();
                    }
                } catch (errVid) {
                    console.warn("Erro ao resolver mídia adicionada à projeção:", errVid);
                }
            })();
        }
    } else if (tipo === 'warning') {
        let folderId = -1;
        if (elementoLi) {
            const detailsEl = elementoLi.closest('details');
            folderId = detailsEl && detailsEl.dataset.folderId !== undefined ? parseInt(detailsEl.dataset.folderId) : -1;
        } else if (item && item.folderId !== undefined) {
            folderId = parseInt(item.folderId);
        }
        projecao.push({ 
            id: itemId, 
            folderId: folderId, 
            type: "w", 
            warningItem: item 
        });
    }
    reloadProjectionList(activeInfo);
}

function selecionarItemDaLista(e, elementoLi, item, tipo, itemId) {
    document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
    elementoLi.classList.add('selected');

    if (typeof window.definirItemAutoSelecionado === 'function') {
        window.definirItemAutoSelecionado(tipo, item);
    }

    if (tipo === 'song') {
        const folderId = elementoLi.closest('details').dataset.folderId;
        pastaAtiva = parseInt(folderId);
        louvorAtivo = parseInt(itemId);
        ref_selected = pastaAtiva + "_" + louvorAtivo;

        (async function() {
            if (typeof HymnDB !== 'undefined' && !Array.isArray(item.slides) && !item.content) {
                await HymnDB.ensureSongLoaded(item);
            }
            if (typeof window.carregarLouvorNoEditor === 'function') {
                window.carregarLouvorNoEditor(pastaAtiva, louvorAtivo, item);
            } else {
                document.getElementById('title').value = item.title || "";
                document.getElementById('content').value = item.content || (typeof reconstruirContentDeSlides === 'function' ? reconstruirContentDeSlides(item.slides) : "");
            }
            marcarAlteracoesPendentes(false, !!(typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend));
        })();
    }
}

function executarFiltroArvore(ajustarAberturaPastas) {
    var rawQuery = $('#treesearch').val() || "";
    var normQuery = normalizarTextoBusca(rawQuery);

    if (normQuery === "") {
        $("#songList details").show();
        $("#songList li").show();
        if (ajustarAberturaPastas) {
            $("#songList details").each(function() {
                this.open = false;
                var ch = obterChavePasta(this);
                if (ch) folderOpenState[ch] = false;
            });
        }
        lastSearchQuery = "";
        return;
    }

    var terms = normQuery.split(" ").filter(function(t) { return t.length > 0; });

    $("#songList details").each(function() {
        var detailsEl = $(this);
        var domDetails = this;
        var folderId = detailsEl.data('folderId') !== undefined ? detailsEl.data('folderId') : detailsEl.attr('data-folder-id');
        var hasVisibleItems = false;

        detailsEl.find('li').each(function() {
            var li = $(this);
            var tipo = li.data('tipo') || li.attr('data-tipo');
            if (!tipo) {
                li.hide();
                return;
            }
            var id = parseInt(li.data('id') !== undefined ? li.data('id') : li.attr('data-id'));
            var isMatch = false;

            if (tipo === 'song' && folderId !== undefined && dados[folderId] && dados[folderId].songs && dados[folderId].songs[id]) {
                var song = dados[folderId].songs[id];
                var normTitle = normalizarTextoBusca(song.title);
                isMatch = terms.every(function(t) { return normTitle.includes(t); });
            } else if (tipo === 'media' && folderId !== undefined && dados[folderId] && dados[folderId].media && dados[folderId].media[id]) {
                var media = dados[folderId].media[id];
                var normName = normalizarTextoBusca((media.name || "") + " " + (media.fileName || ""));
                isMatch = terms.every(function(t) { return normName.includes(t); });
            } else if (tipo === 'auto-video' && autoVideosFiles[id]) {
                var v = autoVideosFiles[id];
                var fullV = normalizarTextoBusca((v.name || "") + " " + (v.fileName || ""));
                isMatch = terms.every(function(t) { return fullV.includes(t); });
            } else if (tipo === 'auto-image' && autoImagensFiles[id]) {
                var im = autoImagensFiles[id];
                var fullIm = normalizarTextoBusca((im.name || "") + " " + (im.fileName || ""));
                isMatch = terms.every(function(t) { return fullIm.includes(t); });
            } else if (tipo === 'warning') {
                var aviso = (folderId !== undefined && dados[folderId] && dados[folderId].warnings && dados[folderId].warnings[id]) ? dados[folderId].warnings[id] : (avisos && avisos[id] ? avisos[id] : null);
                if (aviso) {
                    var wName = aviso.name || "";
                    var wTitle = (aviso.warning && aviso.warning.content) ? aviso.warning.content.title : (aviso.title || "");
                    var wBody = (aviso.warning && aviso.warning.content) ? aviso.warning.content.body : (aviso.body || "");
                    var fullWarn = normalizarTextoBusca((wName + " " + wTitle + " " + wBody).replace(/<[^>]*>/g, " "));
                    isMatch = terms.every(function(t) { return fullWarn.includes(t); });
                }
            } else if (tipo === 'image' && imagens && imagens[id]) {
                var imgItem = imagens[id];
                var normImg = normalizarTextoBusca((imgItem.name || "") + " " + (imgItem.fileName || ""));
                isMatch = terms.every(function(t) { return normImg.includes(t); });
            }

            if (isMatch) {
                li.show();
                hasVisibleItems = true;
            } else {
                li.hide();
            }
        });

        if (hasVisibleItems) {
            detailsEl.show();
            if (ajustarAberturaPastas) {
                domDetails.open = true;
                var chOpen = obterChavePasta(domDetails);
                if (chOpen) folderOpenState[chOpen] = true;
            }
        } else {
            detailsEl.hide();
            if (ajustarAberturaPastas) {
                domDetails.open = false;
                var chClose = obterChavePasta(domDetails);
                if (chClose) folderOpenState[chClose] = false;
            }
        }
    });
    lastSearchQuery = normQuery;
}

window.filtrarArvoreSemReabrir = function() {
    executarFiltroArvore(false);
};

// ==========================================
// BUSCA AVANÇADA FULL-TEXT (TÍTULO + LETRA/ESTROFES)
// ==========================================
$(document).ready(function() {
    $("#treesearch").off("input keyup").on("input", function() {
        var normQuery = normalizarTextoBusca($(this).val() || "");
        if (normQuery !== lastSearchQuery) {
            executarFiltroArvore(true);
        }
    });

    // Funções de Exclusão de Itens e Pastas
    $("#deleteFromTree").click(function(){
        const selecionado = document.querySelector('#songList .selected');
        if(!selecionado) return;

        const tipo = selecionado.dataset.tipo;

        if(tipo === "auto-video" || tipo === "auto-image"){
            alert("Este arquivo está em uma pasta monitorada no seu computador. Para excluí-lo, apague ou mova o arquivo diretamente na pasta correspondente no computador.");
            return;
        }

        var safeEsc = function(s) { return $('<div>').text(String(s || '')).html(); };
        if(tipo === "song"){
            $('#excluirModal').find('.modal-body p').html("Deseja realmente apagar a música <strong>"+safeEsc(selecionado.textContent)+"</strong> ?");
        } else if(tipo === "folder") {
            $('#excluirModal').find('.modal-body p').html("Deseja realmente apagar a pasta <strong>"+safeEsc(selecionado.textContent)+"</strong> e todo o seu conteúdo ?");
        } else {
            $('#excluirModal').find('.modal-body p').html("Deseja apagar <strong>"+safeEsc(selecionado.textContent)+"</strong> ?");
        } 
        $('#excluirModal').modal('toggle');
    });

    $("#confirmDeleteFromTree").off('click').on('click', async function(){
        const selecionado = document.querySelector('#songList .selected');
        if(!selecionado) {
            $('#excluirModal').modal('hide');
            return;
        }

        const tipo = selecionado.dataset.tipo;

        if(tipo === "auto-video" || tipo === "auto-image"){
            alert("Este arquivo está em uma pasta monitorada no seu computador. Para excluí-lo, apague ou mova o arquivo diretamente na pasta correspondente no computador.");
            return;
        }

        var btnConfirmDel = $(this);
        btnConfirmDel.prop('disabled', true);
        try {
            var assetFolderToSync = null;

            if (tipo === "folder") {
                const cat = selecionado.dataset.category;
                if (cat === "song") {
                    const folderId = parseInt(selecionado.dataset.folderId);
                    if (!isNaN(folderId) && dados[folderId]) {
                        var colDel = dados[folderId];
                        if (colDel.id && typeof HymnDB !== 'undefined' && typeof HymnDB.deleteCollection === 'function') {
                            try {
                                await HymnDB.deleteCollection(colDel.id);
                            } catch (errDelCol) {
                                alert("Erro ao excluir a pasta do banco de dados: " + (errDelCol && errDelCol.message ? errDelCol.message : errDelCol));
                                return;
                            }
                        }
                        if (typeof projecao !== 'undefined' && Array.isArray(projecao)) {
                            projecao = projecao.filter(function(q) {
                                return q.folderId !== folderId;
                            }).map(function(q) {
                                if (typeof q.folderId === 'number' && q.folderId > folderId) {
                                    q.folderId -= 1;
                                }
                                return q;
                            });
                        }
                        dados.splice(folderId, 1);
                        pastaAtiva = 0;
                        louvorAtivo = 0;
                    }
                } else if (cat === "warning") {
                    avisos = [];
                } else if (cat === "image") {
                    imagens = [];
                }
            } else {
                const itemId = parseInt(selecionado.dataset.id);
                if(tipo === "song"){
                    const detailsEl = selecionado.closest('details');
                    const folderId = detailsEl ? parseInt(detailsEl.dataset.folderId) : -1;
                    var songDel = (folderId >= 0 && dados[folderId] && dados[folderId].songs) ? dados[folderId].songs[itemId] : null;
                    if (!songDel) {
                        alert("Não foi possível localizar o louvor selecionado.");
                        return;
                    }
                    if ((songDel.id || songDel.uid) && typeof HymnDB !== 'undefined') {
                        try {
                            await HymnDB.deleteHymn({ id: songDel.id || 0, uid: songDel.uid || '' });
                        } catch (errDelH) {
                            alert("Erro ao excluir o louvor do banco de dados: " + (errDelH && errDelH.message ? errDelH.message : errDelH));
                            return;
                        }
                    }
                    if (typeof projecao !== 'undefined' && Array.isArray(projecao)) {
                        projecao = projecao.filter(function(q) {
                            return !(q.type === 's' && q.folderId === folderId && q.id === itemId);
                        }).map(function(q) {
                            if (q.type === 's' && q.folderId === folderId && q.id > itemId) {
                                q.id -= 1;
                            }
                            return q;
                        });
                    }
                    dados[folderId].songs.splice(itemId, 1);
                    if (pastaAtiva === folderId) {
                        if (louvorAtivo === itemId) {
                            louvorAtivo = (dados[folderId].songs.length > 0) ? Math.min(itemId, dados[folderId].songs.length - 1) : 0;
                        } else if (louvorAtivo > itemId) {
                            louvorAtivo -= 1;
                        }
                    }
                } else if(tipo === "media"){
                    const detailsEl = selecionado.closest('details');
                    const folderId = parseInt(selecionado.dataset.folderId !== undefined ? selecionado.dataset.folderId : (detailsEl ? detailsEl.dataset.folderId : -1));
                    if (folderId >= 0 && dados[folderId] && dados[folderId].media) {
                        dados[folderId].media.splice(itemId, 1);
                        assetFolderToSync = dados[folderId];
                    } else if (imagens && imagens[itemId]) {
                        imagens.splice(itemId, 1);
                    }
                } else if(tipo === "image"){
                    imagens.splice(itemId, 1);
                } else if(tipo === "warning"){
                    const folderId = (selecionado.dataset.folderId !== undefined) ? parseInt(selecionado.dataset.folderId) : (selecionado.closest('details') && selecionado.closest('details').dataset.folderId !== undefined ? parseInt(selecionado.closest('details').dataset.folderId) : -1);
                    if (folderId >= 0 && dados[folderId] && dados[folderId].warnings) {
                        dados[folderId].warnings.splice(itemId, 1);
                        assetFolderToSync = dados[folderId];
                    } else {
                        avisos.splice(itemId, 1);
                    }
                }
            }

            if (assetFolderToSync && assetFolderToSync.id && typeof window.salvarAssetsPastaNoBanco === 'function') {
                try { await window.salvarAssetsPastaNoBanco(assetFolderToSync); } catch (eAst) {}
            }

            if (dados.length > 0 && dados[pastaAtiva] && dados[pastaAtiva].songs && dados[pastaAtiva].songs[louvorAtivo]) {
                ref_selected = pastaAtiva + "_" + louvorAtivo;
            } else if (dados.length > 0 && dados[0].songs && dados[0].songs.length > 0) {
                pastaAtiva = 0;
                louvorAtivo = 0;
                ref_selected = "0_0";
            } else {
                pastaAtiva = (dados.length > 0) ? 0 : -1;
                louvorAtivo = -1;
                ref_selected = "";
            }

            try { localStorage.setItem('warnings', JSON.stringify(avisos)); } catch(e){}
            try {
                var imgSanit = (imagens || []).map(function(m) {
                    return { id: m.id, name: m.name, fileName: m.fileName, fileSize: m.fileSize, type: m.type, isLocalRef: !!m.isLocalRef, src: "", image: "" };
                });
                localStorage.setItem('images', JSON.stringify(imgSanit));
            } catch(e){}
            if (typeof salvarAcervoCompleto === 'function') await salvarAcervoCompleto(dados);
            atualizaListasFromJSON(dados);
            if (typeof popularSelectPastasPptx === 'function') popularSelectPastasPptx();
            if (typeof reloadProjectionList === 'function') reloadProjectionList();
            $('#excluirModal').modal('hide');
        } finally {
            btnConfirmDel.prop('disabled', false);
        }
    });

    $("#newFolder").off('click').on('click', function(){ 
        $('#folderName').val("");
        $('#makeFolderModal').modal('show');
        setTimeout(function() { $('#folderName').focus(); }, 250);
    });

    $('#folderName').off('keypress').on('keypress', function(e) {
        if (e.which === 13) {
            e.preventDefault();
            $('#confirmMakeFolder').click();
        }
    });

    $("#confirmMakeFolder").off('click').on('click', async function(){ 
        var name = ($('#folderName').val() || "").trim();
        if (!name) {
            alert("Por favor, digite um nome para a pasta.");
            $('#folderName').focus();
            return;
        }
        if (!Array.isArray(dados)) dados = [];
        var newFolderObj = { name: name, type: "s", songs: [], media: [], warnings: [] };
        if (typeof HymnDB !== 'undefined' && (HymnDB.useSqlBackend || HymnDB.isHttpMode())) {
            try {
                var crResp = await fetch('/api/db/collection', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: name, edition: 'user' })
                });
                if (crResp.ok) {
                    var crData = await crResp.json();
                    if (crData && crData.ok && crData.collection) {
                        newFolderObj = Object.assign(newFolderObj, crData.collection);
                        HymnDB.useSqlBackend = true;
                    } else {
                        alert("Não foi possível criar a pasta no banco de dados.");
                        return;
                    }
                } else {
                    alert("Erro HTTP " + crResp.status + " ao criar pasta no banco de dados.");
                    return;
                }
            } catch (e) {
                console.warn('Falha ao criar coleção no SQLite:', e);
                alert("Erro de comunicação ao criar pasta no banco de dados.");
                return;
            }
        }
        dados.push(newFolderObj);
        var newIdx = dados.length - 1;
        folderOpenState['song-' + newIdx] = true;

        if (typeof salvarAcervoCompleto === 'function') await salvarAcervoCompleto(dados);
        marcarAlteracoesPendentes(false, !!(typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend));
        renderizarArvoreNativa(dados, avisos, imagens);
        if (typeof popularSelectPastasPptx === 'function') popularSelectPastasPptx();

        var novaPastaEl = document.querySelector(`details[data-folder-id="${newIdx}"]`);
        if (novaPastaEl) {
            var sum = novaPastaEl.querySelector('summary');
            if (sum) {
                document.querySelectorAll('#songList .selected').forEach(el => el.classList.remove('selected'));
                sum.classList.add('selected');
                sum.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
        $('#folderName').val("");
        $('#makeFolderModal').modal('hide');
    });

    $("#btnRenameFolder").click(function(){ 
        const selecionado = document.querySelector('#songList .selected');
        if (!selecionado) {
            alert("Por favor, selecione uma pasta para renomear.");
            return;
        }

        let folderId = undefined;
        const tipo = selecionado.dataset.tipo;
        if (tipo === "folder") {
            if (selecionado.dataset.category !== "song" || selecionado.dataset.folderId === undefined) {
                alert("Apenas pastas personalizadas podem ser renomeadas.");
                return;
            }
            folderId = parseInt(selecionado.dataset.folderId);
        } else {
            const details = selecionado.closest('details');
            if (details && details.dataset.folderId !== undefined) {
                folderId = parseInt(details.dataset.folderId);
            }
        }

        if (folderId === undefined || isNaN(folderId) || !dados[folderId]) {
            alert("Por favor, selecione uma pasta personalizada para renomear.");
            return;
        }

        $('#renameFolderModal').data('folderId', folderId);
        $('#renameFolderInput').val(dados[folderId].name);
        $('#renameFolderModal').modal('show');
    });

    $("#confirmRenameFolder").off('click').on('click', async function(){ 
        const folderId = $('#renameFolderModal').data('folderId');
        const novoNome = $('#renameFolderInput').val().trim();

        if (!novoNome) {
            alert("O nome da pasta não pode ficar vazio.");
            return;
        }

        if (folderId !== undefined && dados[folderId]) {
            if (dados[folderId].id && typeof HymnDB !== 'undefined' && typeof HymnDB.renameCollection === 'function') {
                try {
                    await HymnDB.renameCollection(dados[folderId].id, novoNome);
                } catch (errRen) {
                    alert("Erro ao renomear a pasta no banco de dados: " + (errRen && errRen.message ? errRen.message : errRen));
                    return;
                }
            }
            dados[folderId].name = novoNome;
            if (typeof salvarAcervoCompleto === 'function') await salvarAcervoCompleto(dados);
            atualizaListasFromJSON(dados);
            if (typeof popularSelectPastasPptx === 'function') popularSelectPastasPptx();
            marcarAlteracoesPendentes(false, !!(typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend));
            $('#renameFolderModal').modal('hide');
        }
    });
});
