// ==========================================
// PROJEÇÃO ICM HTML5 - CORE PRINCIPAL
// Orquestrador de Ciclo de Vida, Edição de Louvores e Configurações
// ==========================================

var pastaAtiva = 0;
var louvorAtivo = 0;
var dados = [];
var avisos = [];
var imagens = [];
var configuracoes = {};
var ref_selected = "0_0";
var isFirefox = typeof InstallTrigger !== 'undefined';

// ==========================================
// FORMATAÇÃO DE URL DE MÍDIA E CONFIGURAÇÕES
// ==========================================
function formatMediaUrl(file) {
    if (!file) return "";
    if (file.startsWith("data:") || file.startsWith("blob:") || file.startsWith("http://") || file.startsWith("https://") || file.startsWith("/")) {
        return file;
    }
    if (file.startsWith("imagens/")) {
        var relName = file.substring("imagens/".length);
        try { relName = decodeURIComponent(relName); } catch (e) {}
        return "imagens/" + encodeURIComponent(relName);
    }
    return "imagens/" + encodeURIComponent(file);
}
window.formatMediaUrl = formatMediaUrl;

function setTelaPadraoHtml(tipo) {
    if (tipo === 1) {
        telaPadrao = ">\n<h1>MARANATA</h1>\n<h3>O Senhor Jesus vem!</h3>\n</section>\n";
    } else {
        telaPadrao = ">\n</section>\n";
    }
}
window.setTelaPadraoHtml = setTelaPadraoHtml;

function defaultConfigurations() {
    var stored = null;
    try {
        stored = localStorage.getItem("settings") || localStorage.getItem("configuracoes");
    } catch(e){}

    var BUILTIN_IMAGES = [
        { file: "fundo.jpg", name: "Padrão Azul", media_type: "image" },
        { file: "campo-uva.jpg", name: "Campo de Uva", media_type: "image" },
        { file: "madeira_bg.jpg", name: "Bíblia Madeira", media_type: "image" },
        { file: "bem vindo.jpg", name: "Bem Vindo", media_type: "image" },
        { file: "final.jpg", name: "Final", media_type: "image" },
        { file: "promoção de classes.jpg", name: "Promoção de Classes", media_type: "image" },
        { file: "ceia 1.jpeg", name: "Ceia 1", media_type: "image" },
        { file: "ceia 2.jpeg", name: "Ceia 2", media_type: "image" }
    ];

    if (!stored) {
        configuracoes = {
            images: BUILTIN_IMAGES.map(function(im) { return Object.assign({}, im); }),
            themes: [
                { id: 1, name: "Padrão", file: "icm" }
            ],
            active_theme: 1,
            backgrounds: [
                { id: 1, type: 1, color: "#000000", image_file: "fundo.jpg", media_type: "image" },
                { id: 4, type: 1, color: "#000000", image_file: "fundo.jpg", media_type: "image" },
                { id: 5, type: 1, color: "#000000", image_file: "final.jpg", media_type: "image" },
                { id: 2, type: 1, color: "#000000", image_file: "fundo.jpg", media_type: "image" },
                { id: 3, type: 1, color: "#000000", image_file: "madeira_bg.jpg", media_type: "image" }
            ],
            fontSize: 2,
            telaPadraoTexto: 1
        };
        try {
            localStorage.setItem('settings', JSON.stringify(configuracoes));
            localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
        } catch(e){}
    } else {
        try {
            configuracoes = JSON.parse(stored);
        } catch(e) {
            configuracoes = {};
        }
    }

    if (!configuracoes.themes || !Array.isArray(configuracoes.themes) || configuracoes.themes.length === 0) {
        configuracoes.themes = [
            { id: 1, name: "Padrão", file: "icm" }
        ];
    } else {
        configuracoes.themes = configuracoes.themes.filter(function(t) {
            return t && (t.isCustom || (String(t.id) !== '2' && t.file !== 'ceia'));
        });
        if (configuracoes.themes.length === 0) {
            configuracoes.themes = [{ id: 1, name: "Padrão", file: "icm" }];
        } else if (!configuracoes.themes[0].isCustom && String(configuracoes.themes[0].id) === '1') {
            configuracoes.themes[0].name = "Padrão";
            configuracoes.themes[0].file = "icm";
        }
    }
    if (!configuracoes.images || !Array.isArray(configuracoes.images) || configuracoes.images.length === 0) {
        configuracoes.images = BUILTIN_IMAGES.map(function(im) { return Object.assign({}, im); });
    } else {
        var existingFiles = new Set(configuracoes.images.map(function(im) { return String((im && im.file) || '').toLowerCase(); }));
        BUILTIN_IMAGES.forEach(function(bi) {
            if (!existingFiles.has(bi.file.toLowerCase())) {
                configuracoes.images.push(Object.assign({}, bi));
            }
        });
    }
    configuracoes.backgrounds = garantirBackgroundsCompletos(configuracoes.backgrounds);
    if (configuracoes.fontSize === undefined) configuracoes.fontSize = 2;
    if (configuracoes.telaPadraoTexto === undefined || configuracoes.telaPadraoTexto === 2) {
        configuracoes.telaPadraoTexto = 1;
    }
    if (configuracoes.active_theme === undefined || String(configuracoes.active_theme) === '2') {
        configuracoes.active_theme = 1;
    }

    // Popula select de temas (Temas Padrão + Temas Salvos pelo usuário)
    popularSelectTemas();

    // Fonte
    $('#fontSizeRange').val(configuracoes.fontSize);
    $('#currentFontSize').text(configuracoes.fontSize);
    atualizaFontSizeText();
    changeFontSize();

    // Renderiza o visual dos 5 fundos (1: Inicial, 4: Entre Louvores, 5: Final, 2: Louvor, 3: Bíblia)
    configuracoes.backgrounds.forEach(function (bg) {
        atualizarVisualFundoConfig(bg);
    });

    // Tela Padrão
    if (configuracoes.telaPadraoTexto === 1) {
        $("#activeTextStandartScr").prop('checked', true);
        setTelaPadraoHtml(1);
    } else {
        $("#activeTextStandartScr").prop('checked', false);
        setTelaPadraoHtml(0);
    }

    if (typeof generateLiveList === 'function') generateLiveList();
}
window.defaultConfigurations = defaultConfigurations;

function salvarConfiguracoesPersistentes() {
    try {
        localStorage.setItem('settings', JSON.stringify(configuracoes));
        localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
    } catch (e) {
        console.warn("Aviso ao salvar configurações no localStorage:", e);
    }
    try {
        if (typeof MediaDB !== 'undefined' && MediaDB && typeof MediaDB.save === 'function') {
            var customList = (configuracoes.themes || []).filter(function(t) { return t && t.isCustom; });
            MediaDB.init().then(function() {
                MediaDB.save('app_custom_themes', customList);
            });
        }
    } catch (e) {}
}

function defaultBgFileForId(id) {
    var numId = parseInt(id, 10);
    if (numId === 3) return 'madeira_bg.jpg';
    if (numId === 5) return 'final.jpg';
    return 'fundo.jpg';
}

function garantirBackgroundsCompletos(bgs) {
    var list = Array.isArray(bgs) ? bgs.map(function(b) {
        var bid = parseInt(b && b.id, 10);
        return {
            id: isNaN(bid) ? 1 : bid,
            type: parseInt(b && b.type, 10) === 2 ? 2 : 1,
            color: (b && b.color) || '#000000',
            image_file: (b && b.image_file) || defaultBgFileForId(bid),
            media_type: (b && b.media_type) || 'image'
        };
    }) : [];
    var findById = function(id) {
        for (var i = 0; i < list.length; i++) {
            if (Number(list[i].id) === id) return list[i];
        }
        return null;
    };
    if (!findById(1)) list.push({ id: 1, type: 1, color: '#000000', image_file: 'fundo.jpg', media_type: 'image' });
    if (!findById(2)) list.push({ id: 2, type: 1, color: '#000000', image_file: 'fundo.jpg', media_type: 'image' });
    if (!findById(3)) list.push({ id: 3, type: 1, color: '#000000', image_file: 'madeira_bg.jpg', media_type: 'image' });
    var bg1 = findById(1);
    if (!findById(4)) list.push(Object.assign({}, bg1, { id: 4 }));
    if (!findById(5)) list.push({ id: 5, type: 1, color: '#000000', image_file: 'final.jpg', media_type: 'image' });
    return list;
}

function clonarBackgrounds(bgs) {
    return garantirBackgroundsCompletos(bgs);
}

function obterTemaPorId(themeId) {
    var list = configuracoes.themes || [];
    for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(themeId)) return list[i];
    }
    return null;
}

function atualizarInfoTemaSelecionado() {
    var theme = obterTemaPorId(configuracoes.active_theme);
    var isCustom = !!(theme && theme.isCustom);
    $('#btnDeleteCustomTheme').toggle(isCustom);
    $('#btnUpdateCustomTheme').toggle(isCustom);

    var infoEl = $('#themeSummaryInfo');
    if (!infoEl.length) return;
    if (isCustom && Array.isArray(theme.backgrounds)) {
        var labels = { 1: 'Inicial', 4: 'Entre Louvores', 5: 'Final', 2: 'Louvor', 3: 'Bíblia' };
        var parts = theme.backgrounds.map(function(b) {
            var nm = labels[b.id] || ('Fundo ' + b.id);
            return nm + ': ' + (parseInt(b.type, 10) === 2 ? ('Cor ' + (b.color || '#000000')) : 'Imagem/Vídeo');
        });
        infoEl.text('Tema personalizado • ' + parts.join(' | '));
    } else if (theme) {
        infoEl.text('Tema padrão do sistema (' + theme.name + '). Você pode personalizar as cores/imagens na aba Fundo e salvar como novo tema.');
    } else {
        infoEl.text('');
    }
}

function popularSelectTemas() {
    var selectTheme = $("#selectTheme");
    if (!selectTheme.length) return;
    selectTheme.empty();
    var allThemes = configuracoes.themes || [];
    var builtins = allThemes.filter(function(t) { return t && !t.isCustom; });
    var customs = allThemes.filter(function(t) { return t && t.isCustom; });

    if (customs.length > 0) {
        var grpDef = $('<optgroup label="Temas Padrão"></optgroup>');
        builtins.forEach(function(theme) { grpDef.append(new Option(theme.name, theme.id)); });
        selectTheme.append(grpDef);

        var grpUsr = $('<optgroup label="Meus Temas Salvos"></optgroup>');
        customs.forEach(function(theme) { grpUsr.append(new Option('★ ' + theme.name, theme.id)); });
        selectTheme.append(grpUsr);
    } else {
        builtins.forEach(function(theme) { selectTheme.append(new Option(theme.name, theme.id)); });
    }

    if (obterTemaPorId(configuracoes.active_theme)) {
        selectTheme.val(String(configuracoes.active_theme));
    } else if (allThemes.length > 0) {
        configuracoes.active_theme = allThemes[0].id;
        selectTheme.val(String(configuracoes.active_theme));
    }
    atualizarInfoTemaSelecionado();
}
window.popularSelectTemas = popularSelectTemas;

function getBackground(id) {
    var oldbg = { id: id, type: 1, color: "#000000", image_file: defaultBgFileForId(id), media_type: "image" };
    if (!configuracoes.backgrounds) configuracoes.backgrounds = [];
    configuracoes.backgrounds.forEach(function (bg) { 
        if (bg.id == id) { 
            oldbg = bg;
        } 
    });
    return oldbg;
}
window.getBackground = getBackground;

function setBackground(id, tipo, cor, arquivo, media_type) {
    var achou = false;
    if (!configuracoes.backgrounds) configuracoes.backgrounds = [];
    configuracoes.backgrounds.forEach(function (bg) { 
        if (bg.id == id) { 
            bg.type = tipo;
            bg.color = cor || bg.color || "#000000";
            bg.image_file = arquivo || bg.image_file || defaultBgFileForId(id);
            bg.media_type = media_type || (typeof isVideoFile === 'function' && isVideoFile(bg.image_file) ? "video" : "image");
            achou = true;
        } 
    });
    if (!achou) {
        configuracoes.backgrounds.push({
            id: id,
            type: tipo,
            color: cor || "#000000",
            image_file: arquivo || defaultBgFileForId(id),
            media_type: media_type || "image"
        });
    }
    try {
        localStorage.setItem('settings', JSON.stringify(configuracoes));
        localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
    } catch(err){}
}
window.setBackground = setBackground;

function atualizarVisualFundoConfig(bg) {
    if (!bg || !bg.id) return;
    var id = bg.id;
    var imgEl = $("#image_" + id);
    var colorEl = $("#color_" + id);

    if (bg.type == 1) { // Imagem / Vídeo
        imgEl.show();
        colorEl.hide();
        $('input[name="imgColor_' + id + '"][value="1"]').prop('checked', true).closest('label').addClass('active').siblings().removeClass('active');
    } else { // Cor
        imgEl.hide();
        colorEl.show();
        $('input[name="imgColor_' + id + '"][value="2"]').prop('checked', true).closest('label').addClass('active').siblings().removeClass('active');
    }

    var formatted = formatMediaUrl(bg.image_file);
    var isVid = (bg.media_type === "video" || (typeof isVideoFile === 'function' && isVideoFile(bg.image_file)));
    if (isVid) {
        imgEl.html('<video src="' + formatted + '" muted autoplay loop style="width:100%; height:100%; object-fit:cover;"></video>');
        imgEl.css("background", "none");
    } else {
        imgEl.html('');
        imgEl.css({
            "background-image": "url('" + formatted + "')",
            "background-size": "cover",
            "background-position": "center"
        });
    }
    colorEl.val(bg.color || "#000000");
}
window.atualizarVisualFundoConfig = atualizarVisualFundoConfig;

function reloadListOfImages() {
    $('#images').html("");
    if (!configuracoes.images) configuracoes.images = [];

    configuracoes.images.forEach(function (imagem, index) {
        var isVid = (imagem.media_type === "video" || (typeof isVideoFile === 'function' && isVideoFile(imagem.file)));
        var itemHtml = '';
        var bgUrl = formatMediaUrl(imagem.file);

        if (isVid) {
            itemHtml = '<div class="bg-item" data-index="' + index + '" data-media-type="video" style="position:relative; width:150px; height:85px; display:inline-block; margin:6px; cursor:pointer; border:2px solid #555; border-radius:4px; overflow:hidden;">' +
                       '<video src="' + bgUrl + '" muted style="width:100%; height:100%; object-fit:cover;"></video>' +
                       '<span class="badge badge-info" style="position:absolute; bottom:4px; left:4px; font-size:0.7rem;"><i class="fas fa-video"></i> Vídeo</span>' +
                       (index >= 8 ? '<button type="button" class="btn btn-sm btn-danger bg-del-btn" data-index="' + index + '" style="position:absolute; top:2px; right:2px; padding:0 4px; line-height:1;" title="Excluir"><i class="fas fa-times"></i></button>' : '') +
                       '</div>';
        } else {
            itemHtml = '<div class="bg-item" style="position:relative; width:150px; height:85px; display:inline-block; margin:6px; cursor:pointer; border:2px solid #555; border-radius:4px; overflow:hidden; background-image:url(\'' + bgUrl + '\'); background-size:cover; background-position:center;" data-index="' + index + '" data-media-type="image">' +
                       '<span class="badge badge-dark" style="position:absolute; bottom:4px; left:4px; font-size:0.7rem;"><i class="fas fa-image"></i> ' + $('<div>').text(imagem.name || 'Foto').html() + '</span>' +
                       (index >= 8 ? '<button type="button" class="btn btn-sm btn-danger bg-del-btn" data-index="' + index + '" style="position:absolute; top:2px; right:2px; padding:0 4px; line-height:1;" title="Excluir"><i class="fas fa-times"></i></button>' : '') +
                       '</div>';
        }
        $('#images').append(itemHtml);
    });

    $('#images div.bg-item').off('click').on('click', function(e) {
        if ($(e.target).closest('.bg-del-btn').length > 0) return;
        var idx = parseInt($(this).attr("data-index"));
        var imgItem = configuracoes.images[idx];
        if (!imgItem) return;

        var image_file = imgItem.file;
        var media_type = imgItem.media_type || (typeof isVideoFile === 'function' && isVideoFile(image_file) ? "video" : "image");
        var id = parseInt($('#images').attr("data-type")) || 1;
        var oldbg = getBackground(id);

        setBackground(id, 1, oldbg.color || "#000000", image_file, media_type);
        atualizarVisualFundoConfig(getBackground(id));

        $('#selectImageModal').modal('hide');
        generateLiveList();
        updateViewSlides(projecaoAtiva);
    });

    $('.bg-del-btn').off('click').on('click', function(e) {
        e.stopPropagation();
        var idx = parseInt($(this).attr('data-index'));
        if (confirm("Deseja remover este fundo da lista?")) {
            configuracoes.images.splice(idx, 1);
            try {
                localStorage.setItem('settings', JSON.stringify(configuracoes));
                localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
            } catch(err){}
            reloadListOfImages();
        }
    });
}
window.reloadListOfImages = reloadListOfImages;

function changeTheme() {
    var theme = obterTemaPorId(configuracoes.active_theme);
    if (!theme) return;
    var cssFile = theme.baseFile || theme.file || 'icm';
    broadcastCommand('CHANGE_THEME', cssFile);

    if (theme.isCustom && Array.isArray(theme.backgrounds) && theme.backgrounds.length > 0) {
        configuracoes.backgrounds = clonarBackgrounds(theme.backgrounds);
        configuracoes.backgrounds.forEach(function(bg) {
            atualizarVisualFundoConfig(bg);
        });
        if (theme.fontSize !== undefined && !isNaN(parseFloat(theme.fontSize))) {
            configuracoes.fontSize = parseFloat(theme.fontSize);
            $('#fontSizeRange').val(configuracoes.fontSize);
            $('#currentFontSize').text(configuracoes.fontSize);
            if (typeof atualizaFontSizeText === 'function') atualizaFontSizeText();
            changeFontSize();
        }
        if (theme.telaPadraoTexto !== undefined) {
            configuracoes.telaPadraoTexto = theme.telaPadraoTexto ? 1 : 0;
            $("#activeTextStandartScr").prop('checked', configuracoes.telaPadraoTexto === 1);
            setTelaPadraoHtml(configuracoes.telaPadraoTexto);
        }
    }

    if (typeof generateLiveList === 'function') generateLiveList();
    if (typeof updateViewSlides === 'function') updateViewSlides(typeof projecaoAtiva === 'number' ? projecaoAtiva : 0);
}

function changeFontSize() {
    broadcastCommand('CHANGE_FONT_SIZE', configuracoes.fontSize || 2);
}

function atualizaFontSizeText() {
    var fs = configuracoes.fontSize || 2;
    var label = fs.toString();
    if (fs == 1) label += " - Menor";
    else if (fs == 2) label += " - Normal";
    else if (fs == 2.2) label += " - Grande";
    else if (fs == 4) label += " - Extra Grande";
    $('#currentFontSize').text(label);
}

// 16:9 Background Crop Controls
var currentCropImage = null;
var currentCropFileName = "";

function abrirModalEnquadramento16_9(is16_9, w, h, ratio) {
    if (!is16_9) {
        $('#cropWarningAlert').removeClass('alert-success').addClass('alert-warning');
        $('#cropWarningText').html('<strong>Atenção:</strong> A imagem possui resolução ' + w + 'x' + h + ' (proporção ' + ratio.toFixed(2) + ':1), que <strong>não é 16:9</strong>. Ajuste o recorte, zoom e posição abaixo para evitar distorções no telão.');
    } else {
        $('#cropWarningAlert').removeClass('alert-warning').addClass('alert-success');
        $('#cropWarningText').html('<strong>Ótimo:</strong> A imagem já possui proporção 16:9 perfeita (' + w + 'x' + h + '). Se desejar, faça ajustes de zoom ou posição abaixo.');
    }

    $('#cropZoom').val(100);
    $('#cropZoomVal').text('100');
    $('#cropPanX').val(0);
    $('#cropPanXVal').text('0');
    $('#cropPanY').val(0);
    $('#cropPanYVal').text('0');

    $('#cropAdjustModal').modal('show');
    setTimeout(desenharPreviewEnquadramento, 200);
}

function desenharPreviewEnquadramento() {
    if (!currentCropImage) return;
    var canvas = document.getElementById('cropPreviewCanvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var zoom = parseFloat($('#cropZoom').val()) / 100;
    var panXPercent = parseFloat($('#cropPanX').val()) / 100;
    var panYPercent = parseFloat($('#cropPanY').val()) / 100;

    var scaleCover = Math.max(canvas.width / currentCropImage.width, canvas.height / currentCropImage.height) * zoom;
    var drawW = currentCropImage.width * scaleCover;
    var drawH = currentCropImage.height * scaleCover;

    var centerX = (canvas.width - drawW) / 2;
    var centerY = (canvas.height - drawH) / 2;

    var maxPanX = Math.max(0, (drawW - canvas.width) / 2);
    var maxPanY = Math.max(0, (drawH - canvas.height) / 2);

    var posX = centerX + (panXPercent * maxPanX);
    var posY = centerY + (panYPercent * maxPanY);

    ctx.drawImage(currentCropImage, posX, posY, drawW, drawH);
}

// ==========================================
// 1. CARREGAMENTO E INICIALIZAÇÃO DE DADOS
// ==========================================
async function carregaLouvores() {
    try {
        defaultConfigurations();
    } catch(e) {
        console.error("Erro ao inicializar configurações padrão:", e);
    }

    // 1. Restaura handles e temas personalizados salvos no IndexedDB
    try {
        await MediaDB.init();
        var savedCustomThemes = await MediaDB.get("app_custom_themes");
        if (Array.isArray(savedCustomThemes) && savedCustomThemes.length > 0 && Array.isArray(configuracoes.themes)) {
            var existingIds = new Set(configuracoes.themes.map(function(t) { return String(t.id); }));
            var mergedAny = false;
            savedCustomThemes.forEach(function(ct) {
                if (ct && ct.id && !existingIds.has(String(ct.id))) {
                    configuracoes.themes.push(ct);
                    mergedAny = true;
                }
            });
            if (mergedAny) popularSelectTemas();
        }
        if (!dirHandleSoftware) {
            var savedDir = await MediaDB.get("app_dir_handle_root");
            if (savedDir) dirHandleSoftware = savedDir;
        }
        if (!dirHandleVideos) {
            var savedVidDir = await MediaDB.get("app_dir_handle_videos");
            if (savedVidDir) dirHandleVideos = savedVidDir;
        }
        if (!dirHandleImagens) {
            var savedImgDir = await MediaDB.get("app_dir_handle_imagens");
            if (savedImgDir) dirHandleImagens = savedImgDir;
        }
        atualizarIndicadorPastasAuto();
        await restaurarCachePastasAutomaticas();
        await escanearPastasAutomaticas();
    } catch (e) {
        console.warn("Falha ao recuperar handles do IndexedDB:", e);
    }

    // 2. Banco Relacional SQLite (data/coletanea.db via /api/db/catalog) ou cache IndexedDB HymnDB
    if (typeof HymnDB !== 'undefined') {
        try {
            var dbCols = await HymnDB.loadCatalog();
            if (dbCols && Array.isArray(dbCols) && dbCols.length > 0) {
                dados = dbCols;
                if (localStorage.getItem("warnings") !== null && localStorage.getItem("warnings") !== "") {
                    try { avisos = JSON.parse(localStorage.getItem("warnings")); } catch(e){ avisos = []; }
                }
                if (localStorage.getItem("images") !== null && localStorage.getItem("images") !== "") {
                    try { imagens = JSON.parse(localStorage.getItem("images")); } catch(e){ imagens = []; }
                }
                atualizaListasFromJSON(dados);
                atualizarIndicadorVinculo();
                marcarAlteracoesPendentes(false, !!HymnDB.useSqlBackend);
                setTimeout(function() { HymnDB.warmCacheInBackground(); }, 1500);
                return;
            }
        } catch (e) {
            console.warn("Falha ao inicializar banco relacional HymnDB:", e);
        }
    }
}

function popularSelectPastasPptx() {
    var sel = $('#pptxTargetCollection');
    if (!sel.length) return;
    sel.empty();
    (dados || []).forEach(function(col, idx) {
        if (!col) return;
        var val = col.id ? String(col.id) : ('idx:' + idx);
        var label = col.name + (col.isPrimary ? ' ★ Principal' : '');
        sel.append('<option value="' + val + '">' + $('<div>').text(label).html() + '</option>');
    });
}

async function executarImportacaoPptxNoServidor(opts) {
    var file = opts && opts.file;
    if (!file) throw new Error('Selecione um arquivo .pptx primeiro.');
    if (!/\.pptx$/i.test(file.name)) throw new Error('Por favor, selecione um arquivo válido com extensão .pptx.');

    var startSlide = Math.max(1, parseInt(opts.startSlide, 10) || (opts.mode === 'add_hymn' ? 1 : 2));
    var params = new URLSearchParams({
        mode: String(opts.mode || 'update_primary'),
        fileName: String(file.name || 'louvor.pptx'),
        collectionId: String(parseInt(opts.collectionId, 10) || 0),
        customTitle: String(opts.customTitle || ''),
        edition: String(opts.edition || '2027'),
        preserveCustom: (opts.preserveCustom !== false) ? 'true' : 'false',
        startSlide: String(startSlide),
        keepAnimations: opts.keepAnimations ? 'true' : 'false'
    });

    var res = await fetch('/api/db/import-pptx?' + params.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file
    });
    var json = await res.json();
    if (!res.ok || !json.ok) {
        throw new Error((json && json.error) || ('Erro HTTP ' + res.status));
    }
    // Recarrega catálogo SQLite e limpa cache de slides antigos em IndexedDB
    if (typeof HymnDB !== 'undefined') {
        await HymnDB.clearSlidesCache();
        var updatedCols = await HymnDB.loadCatalog();
        if (updatedCols && updatedCols.length > 0) {
            dados = updatedCols;
            atualizaListasFromJSON(dados);
            popularSelectPastasPptx();
            setTimeout(function() { HymnDB.warmCacheInBackground(); }, 600);
        }
    }
    return json;
}

function hideLoading() {
    var loadingEl = document.getElementById("loading");
    if (loadingEl) {
        loadingEl.style.setProperty("display", "none", "important");
        loadingEl.classList.add("d-none");
    }
}

function showLoading() {
    var loadingEl = document.getElementById("loading");
    if (loadingEl) {
        loadingEl.classList.remove("d-none");
        loadingEl.style.setProperty("display", "flex", "important");
    }
}

function atualizaListasFromJSON(dadosLouvores) {
    if (!Array.isArray(dadosLouvores)) dadosLouvores = [];

    renderizarArvoreNativa(dadosLouvores, avisos, imagens);

    if (!dadosLouvores[pastaAtiva] || !dadosLouvores[pastaAtiva].songs || !dadosLouvores[pastaAtiva].songs[louvorAtivo]) {
        pastaAtiva = (dadosLouvores.length > 0) ? 0 : -1;
        louvorAtivo = (pastaAtiva >= 0 && dadosLouvores[0] && dadosLouvores[0].songs && dadosLouvores[0].songs.length > 0) ? 0 : -1;
        ref_selected = (pastaAtiva >= 0 && louvorAtivo >= 0) ? (pastaAtiva + "_" + louvorAtivo) : "";
    }

    var activeSong = (pastaAtiva >= 0 && louvorAtivo >= 0 && dadosLouvores[pastaAtiva] && dadosLouvores[pastaAtiva].songs) ? dadosLouvores[pastaAtiva].songs[louvorAtivo] : null;
    if (activeSong) {
        if (typeof HymnDB !== 'undefined' && !Array.isArray(activeSong.slides) && !activeSong.content) {
            HymnDB.ensureSongLoaded(activeSong).then(function() {
                if (typeof window.carregarLouvorNoEditor === 'function') {
                    window.carregarLouvorNoEditor(pastaAtiva, louvorAtivo, activeSong);
                }
            });
        } else if (typeof window.carregarLouvorNoEditor === 'function') {
            window.carregarLouvorNoEditor(pastaAtiva, louvorAtivo, activeSong);
        } else {
            $('#title').val(activeSong.title || '');
            $('#content').val(activeSong.content || '');
        }
    } else {
        if (typeof window.carregarLouvorNoEditor === 'function') {
            window.carregarLouvorNoEditor(-1, -1, null);
        } else {
            $('#title').val('');
            $('#content').val('');
        }
    }

    if (typeof window.hidratarMidiasDoMediaDB === 'function') {
        window.hidratarMidiasDoMediaDB();
    }

    popularSelectPastasPptx();
    generateLiveList();
    hideLoading();
}

if (typeof window !== 'undefined') {
    window.executarImportacaoPptxNoServidor = executarImportacaoPptxNoServidor;
    window.popularSelectPastasPptx = popularSelectPastasPptx;
}

// ==========================================
// 2. EDITOR DE LOUVORES E FORMATAÇÃO LITÚRGICA
// ==========================================
$(document).ready(function() {
    // Salvar edições do louvor ativo (persiste atomicamente no SQLite + IndexedDB)
    $("#save, #salvar").off('click').on('click', async function(e) {
        if (e && e.preventDefault) e.preventDefault();

        if (typeof pastaAtiva === 'undefined' || pastaAtiva < 0 || typeof louvorAtivo === 'undefined' || louvorAtivo < 0) {
            alert("Nenhum louvor selecionado para salvar. Por favor, clique em um louvor na lista antes de salvar.");
            return;
        }
        if (!dados[pastaAtiva] || !dados[pastaAtiva].songs || !dados[pastaAtiva].songs[louvorAtivo]) {
            alert("O louvor selecionado não foi encontrado.");
            return;
        }

        var editResult = (typeof window.obterSlidesEditadosDoEditor === 'function')
            ? window.obterSlidesEditadosDoEditor()
            : { title: $('#title').val().trim(), slides: null, content: $('#content').val() };

        if (!editResult.title) {
            alert("O título do louvor não pode ficar em branco.");
            return;
        }

        var songRef = dados[pastaAtiva].songs[louvorAtivo];
        songRef.title = editResult.title;
        songRef.content = editResult.content;
        if (Array.isArray(editResult.slides)) {
            songRef.slides = editResult.slides;
            songRef.slideCount = editResult.slides.length;
        }
        songRef.isCustomEdited = true;
        ref_selected = pastaAtiva + "_" + louvorAtivo;

        var gravado = false;
        if (typeof HymnDB !== 'undefined' && (HymnDB.useSqlBackend || HymnDB.isHttpMode())) {
            try {
                var savedHymn = await HymnDB.saveHymn(dados[pastaAtiva], songRef);
                if (savedHymn && savedHymn.id) {
                    dados[pastaAtiva].songs[louvorAtivo] = Object.assign(songRef, savedHymn);
                    gravado = true;
                }
            } catch (errDb) {
                console.error("Erro ao salvar louvor no SQLite:", errDb);
                alert("Erro ao salvar louvor no banco SQLite: " + (errDb && errDb.message ? errDb.message : errDb));
                return;
            }
        }
        if (typeof salvarAcervoCompleto === 'function') {
            var savedCache = await salvarAcervoCompleto(dados);
            if (!gravado) gravado = savedCache;
        }
        marcarAlteracoesPendentes(false, gravado);
        renderizarArvoreNativa(dados, avisos, imagens);
        reloadProjectionList();

        var badgeEd = $('#statusSalvarEditor');
        if (badgeEd.length) {
            badgeEd.removeClass('badge-warning text-dark').addClass('badge-success text-white');
            if (gravado) {
                badgeEd.html('<i class="fas fa-check-circle mr-1"></i> Salvo no banco SQLite!');
            } else {
                badgeEd.html('<i class="fas fa-check-circle mr-1"></i> Salvo no cache local');
            }
        }
    });

    // Atalho de teclado Ctrl+S para salvar louvor
    $(document).keydown(function(e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
            if ($('#edit').hasClass('active') || $('#content:focus, #title:focus, #wysiwygCanvas:focus').length) {
                e.preventDefault();
                $("#save").click();
            }
        }
    });

    // Botão rápido + Novo Louvor direto na pasta ativa ou primeira pasta do usuário
    $(document).off('click', '#btnQuickNewHymn').on('click', '#btnQuickNewHymn', function() {
        var targetIdx = (typeof pastaAtiva === 'number' && pastaAtiva >= 0 && dados[pastaAtiva]) ? pastaAtiva : 0;
        var link = $('#listaDePastas a[data-id="' + targetIdx + '"]');
        if (link.length) {
            link.click();
        } else {
            $('#listaDePastas a').first().click();
        }
    });

    // Inserção rápida de tags de formatação litúrgica no WYSIWYG ou textarea
    function inserirTagNoEditor(tagInicio, tagFim) {
        if (typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode() &&
            typeof window.inserirTagNoSlideAtivoDoEditor === 'function') {
            if (window.inserirTagNoSlideAtivoDoEditor(tagInicio, tagFim)) return;
        }
        var textarea = document.getElementById('content');
        if (!textarea) return;
        var start = textarea.selectionStart;
        var end = textarea.selectionEnd;
        var text = textarea.value;
        var selected = text.substring(start, end);
        var replacement = tagInicio + selected + tagFim;
        textarea.value = text.substring(0, start) + replacement + text.substring(end);
        textarea.focus();
        textarea.setSelectionRange(start + tagInicio.length, end + tagInicio.length);
        marcarAlteracoesPendentes(true);
    }

    $('#btnCoro, #btnInserirCoro').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            if (window.wysiwygEditorActions.coro()) return;
        }
        inserirTagNoEditor('<font color="yellow"><i>CORO</i></font>\n', '');
    });
    $('#btnFinal, #btnInserirFinal').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            if (window.wysiwygEditorActions.final()) return;
        }
        inserirTagNoEditor('<font color="yellow"><i>FINAL:</i></font>\n', '');
    });
    $('#btnInstrumentos').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            if (window.wysiwygEditorActions.instrumentos()) return;
        }
        inserirTagNoEditor('<font color="yellow"><i>INSTRUMENTOS</i></font>\n', '');
    });
    $('#btnContracanto').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            if (window.wysiwygEditorActions.contracanto()) return;
        }
        inserirTagNoEditor('<i><font color="#00ff00">', '</font></i>');
    });
    $('#rplYI').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            if (window.wysiwygEditorActions.amarelo()) return;
        }
        inserirTagNoEditor('<font color="yellow"><i>', '</i></font>');
    });
    $('#btnClearFormatting').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions) window.wysiwygEditorActions.limpar();
    });
    $('#rplBis, #btnInserirBis').off('click').on('click', function(e) {
        e.preventDefault();
        inserirTagNoEditor('<blockquote class="chave-bis">', '</blockquote>');
    });
    $('#rplBis-small, #btnInserirBisFinal').off('click').on('click', function(e) {
        e.preventDefault();
        inserirTagNoEditor('<blockquote class="chave-bis-no-final">', '</blockquote>');
    });
    $('#btnRemoveBrace').off('click').on('click', function(e) {
        e.preventDefault();
        if (window.wysiwygEditorActions) window.wysiwygEditorActions.removerChave();
    });
    $('.rplanyx').off('click').on('click', function(e) {
        e.preventDefault();
        var times = $(this).attr("data-times");
        var customLabel = $(this).attr("data-label");
        if (times === 'custom') {
            var lbl = prompt('Digite o rótulo da chave (ex: TODOS, VARÕES, SERVAS, 7X):', 'TODOS');
            if (!lbl || !lbl.trim()) return;
            if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
                window.wysiwygEditorActions.aplicarChave('custom', lbl.trim().toUpperCase());
                return;
            }
            inserirTagNoEditor('<blockquote class="chave-custom" data-rep="' + lbl.trim().toUpperCase() + '">', '</blockquote>');
            return;
        }
        if (window.wysiwygEditorActions && typeof window.isHymnEditorRawMode === 'function' && !window.isHymnEditorRawMode()) {
            window.wysiwygEditorActions.aplicarChave(times, customLabel || times.replace('-small', '').toUpperCase());
            return;
        }
        inserirTagNoEditor('<blockquote class="chave-' + times + '">', '</blockquote>');
    });

    $('#title, #content').on('input', function() {
        marcarAlteracoesPendentes(true);
    });

    // ==========================================
    // 3. EDITOR DE AVISOS
    // ==========================================
    var normAvisoFn = function(h) {
        if (typeof normalizarTextoAviso === 'function') return normalizarTextoAviso(h);
        if (typeof window !== 'undefined' && typeof window.normalizarTextoAviso === 'function') return window.normalizarTextoAviso(h);
        return (h || '').replace(/<br\s*\/?>/gi, '\n');
    };

    var convAvisoHtmlFn = function(t) {
        if (typeof converterTextoParaHtmlAviso === 'function') return converterTextoParaHtmlAviso(t);
        if (typeof window !== 'undefined' && typeof window.converterTextoParaHtmlAviso === 'function') return window.converterTextoParaHtmlAviso(t);
        return (t || '').replace(/\n/g, '<br>');
    };

    // Limpeza inteligente de placeholder no editor de avisos
    $('#newWarningModal .warning-body').on('focus', function() {
        if ($(this).text().trim() === 'Digite o conteúdo do aviso aqui...') {
            $(this).text('');
        }
    }).on('blur', function() {
        if (!$(this).text().trim()) {
            $(this).text('Digite o conteúdo do aviso aqui...');
        }
    });

    $('#newWarning, #btnCreateWarn').click(function() {
        $('#warningModalTitle').html('<i class="fas fa-exclamation-triangle mr-1"></i> Novo Aviso');
        $('#editingWarningIndex').val('-1');
        $('#editingWarningFolderId').val('-1');
        $('#warningName').val('');
        $('#selectWarningFolder').val('-1');
        $('#newWarningModal .warning-title').text('Aviso');
        $('#newWarningModal .warning-body').text('Digite o conteúdo do aviso aqui...');
        $('#newWarningModal').modal('show');
    });

    $('#btnEditWarning').click(function() {
        const selecionado = document.querySelector('#songList .selected');
        if (!selecionado || selecionado.dataset.tipo !== 'warning') {
            alert("Selecione um aviso na lista para editar.");
            return;
        }

        var itemId = parseInt(selecionado.dataset.id);
        var detailsEl = selecionado.closest('details');
        var folderId = parseInt(selecionado.dataset.folderId !== undefined ? selecionado.dataset.folderId : (detailsEl ? detailsEl.dataset.folderId : -1));

        var aviso = (folderId >= 0 && dados[folderId] && dados[folderId].warnings) ? dados[folderId].warnings[itemId] : avisos[itemId];
        if (!aviso) return;

        $('#warningModalTitle').html('<i class="fas fa-edit mr-1"></i> Editar Aviso');
        $('#editingWarningIndex').val(itemId);
        $('#editingWarningFolderId').val(folderId);
        $('#warningName').val(aviso.name || '');
        $('#selectWarningFolder').val(folderId);

        var title = (aviso.warning && aviso.warning.content) ? aviso.warning.content.title : (aviso.title || 'Aviso');
        var body = (aviso.warning && aviso.warning.content) ? aviso.warning.content.body : (aviso.body || '');

        $('#newWarningModal .warning-title').text(title);
        $('#newWarningModal .warning-body').html(convAvisoHtmlFn(body));
        $('#newWarningModal').modal('show');
    });

    $('#confirmCreateWarning').click(function() {
        var name = $('#warningName').val().trim();
        var title = $('#newWarningModal .warning-title').text().trim();
        var rawBody = $('#newWarningModal .warning-body').html();
        var body = normAvisoFn(rawBody);
        var targetFolderId = parseInt($('#selectWarningFolder').val());
        var editIndex = parseInt($('#editingWarningIndex').val());
        var editFolderId = parseInt($('#editingWarningFolderId').val());

        if (body === 'Digite o conteúdo do aviso aqui...') {
            body = '';
        }

        if (!name) {
            name = title || "Aviso";
        }

        var avisoObj = {
            name: name,
            title: title,
            body: body,
            warning: {
                content: {
                    title: title,
                    body: body
                }
            }
        };

        if (editIndex >= 0) {
            // Edição existente
            if (editFolderId >= 0 && dados[editFolderId] && dados[editFolderId].warnings) {
                dados[editFolderId].warnings[editIndex] = avisoObj;
            } else {
                avisos[editIndex] = avisoObj;
            }
        } else {
            // Novo aviso
            if (targetFolderId >= 0 && dados[targetFolderId]) {
                if (!dados[targetFolderId].warnings) dados[targetFolderId].warnings = [];
                dados[targetFolderId].warnings.push(avisoObj);
            } else {
                avisos.push(avisoObj);
            }
        }

        try { localStorage.setItem('warnings', JSON.stringify(avisos)); } catch(e){}
        if (targetFolderId >= 0 && dados[targetFolderId] && typeof window.salvarAssetsPastaNoBanco === 'function') {
            window.salvarAssetsPastaNoBanco(dados[targetFolderId]);
        } else if (typeof salvarAcervoCompleto === 'function') {
            salvarAcervoCompleto(dados);
        }
        marcarAlteracoesPendentes(false, !!(typeof HymnDB !== 'undefined' && HymnDB.useSqlBackend));
        renderizarArvoreNativa(dados, avisos, imagens);
        $('#newWarningModal').modal('hide');
    });

    // ==========================================
    // 4. CONFIGURAÇÕES & ATALHOS DE TECLADO
    // ==========================================
    $("#btnAbrirConf").click(function(){ 
        popularSelectPastasPptx();
        $('#pptxImportStatus').hide();
        $('#confModal').modal('toggle');
    });

    function mostrarStatusPptx(tipo, texto) {
        var el = $('#pptxImportStatus');
        el.removeClass('alert-success alert-danger alert-info').addClass('alert-' + tipo).text(texto).show();
    }

    $('#pptxSingleImportType').off('change').on('change', function() {
        var isComp = ($(this).val() === 'add_compilation');
        $('#pptxSingleTitleGroup').toggle(!isComp);
        var startIn = $('#pptxSingleStartSlide');
        if (isComp && (parseInt(startIn.val(), 10) || 1) === 1) {
            startIn.val('2');
        } else if (!isComp && (parseInt(startIn.val(), 10) || 1) === 2) {
            startIn.val('1');
        }
    });

    $('#btnCheckGithubUpdate').off('click').on('click', async function() {
        var $st = $('#githubUpdateStatus');
        $st.removeClass('text-danger text-success text-warning text-info').addClass('text-warning').text('Verificando atualizações no GitHub...').show();
        try {
            var res = await fetch('/api/update/check', { cache: 'no-store' });
            var data = await res.json();
            if (!res.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
            if (data.updateAvailable) {
                var sha = (data.remoteSha || '').slice(0, 7);
                $st.removeClass('text-warning').addClass('text-success').text('Atualização disponível (' + sha + '): ' + (data.message || ''));
            } else {
                $st.removeClass('text-warning').addClass('text-info').text('Sistema já está na versão mais recente do repositório.');
            }
        } catch (err) {
            $st.removeClass('text-warning').addClass('text-danger').text('Erro: ' + (err.message || err));
        }
    });

    $('#btnApplyGithubUpdate').off('click').on('click', async function() {
        var opts = {
            updateAppFiles: $('#updChkApp').is(':checked'),
            updateColetanea: $('#updChkColetanea').is(':checked'),
            updateCiasAnimada: $('#updChkCiasAnim').is(':checked'),
            updateCiasSemAnimacao: $('#updChkCiasSem').is(':checked'),
            updateUserDb: $('#updChkUser').is(':checked'),
            removeDeletedOfficial: $('#localDbRemoveDeleted').is(':checked')
        };
        if (!opts.updateAppFiles && !opts.updateColetanea && !opts.updateCiasAnimada && !opts.updateCiasSemAnimacao && !opts.updateUserDb) {
            $('#githubUpdateStatus').removeClass('text-success text-warning').addClass('text-danger').text('Selecione ao menos um item ou banco de louvores.').show();
            return;
        }
        var $st = $('#githubUpdateStatus');
        $st.removeClass('text-danger text-success').addClass('text-warning').text('Aplicando atualização incremental selecionada...').show();
        try {
            var res = await fetch('/api/update/apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(opts)
            });
            var data = await res.json();
            if (!res.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
            var ms = data.mergeSummary || {};
            var dbInfo = (ms.added || ms.updated || ms.removed || ms.preserved)
                ? (' | DB: +' + (ms.added || 0) + ' ~' + (ms.updated || 0) + ' -' + (ms.removed || 0) + ' (preservados: ' + (ms.preserved || 0) + ')')
                : '';
            $st.removeClass('text-warning').addClass('text-success').text('Concluído (' + (data.updatedFiles || 0) + ' arquivo(s)' + dbInfo + ').');
            if (typeof HymnDB !== 'undefined' && (opts.updateColetanea || opts.updateCiasAnimada || opts.updateCiasSemAnimacao || opts.updateUserDb)) {
                await HymnDB.clearSlidesCache();
                var freshCols = await HymnDB.loadCatalog();
                if (freshCols && freshCols.length > 0) {
                    dados = freshCols;
                    atualizaListasFromJSON(dados);
                }
            }
        } catch (err) {
            $st.removeClass('text-warning').addClass('text-danger').text('Erro ao atualizar: ' + (err.message || err));
        }
    });

    $('#btnRunLocalDbMerge').off('click').on('click', async function() {
        var inp = document.getElementById('localDbMergeFile');
        var file = inp && inp.files && inp.files[0];
        var $st = $('#localDbMergeStatus');
        if (!file) {
            $st.removeClass('text-success text-warning').addClass('text-danger').text('Selecione um arquivo .db para mesclar incrementalmente.').show();
            return;
        }
        var params = new URLSearchParams({
            target: $('#localDbMergeTarget').val() || 'auto',
            fileName: file.name || 'update.db',
            removeDeleted: $('#localDbRemoveDeleted').is(':checked') ? 'true' : 'false'
        });
        $st.removeClass('text-danger text-success').addClass('text-warning').text('Mesclando ' + file.name + ' incrementalmente...').show();
        try {
            var res = await fetch('/api/db/merge-local?' + params.toString(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: file
            });
            var data = await res.json();
            if (!res.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
            $st.removeClass('text-warning').addClass('text-success').text(
                'Mesclado em ' + data.targetFile + ': +' + (data.added || 0) + ' adicionados, ~' + (data.updated || 0) + ' atualizados, -' + (data.removed || 0) + ' removidos, ' + (data.preserved || 0) + ' preservados (' + (data.unchanged || 0) + ' sem alteração).'
            );
            if (typeof HymnDB !== 'undefined') {
                await HymnDB.clearSlidesCache();
                var freshCols = await HymnDB.loadCatalog();
                if (freshCols && freshCols.length > 0) {
                    dados = freshCols;
                    atualizaListasFromJSON(dados);
                }
            }
        } catch (err) {
            $st.removeClass('text-warning').addClass('text-danger').text('Falha no merge: ' + (err.message || err));
        }
    });

    $('#btnRunPptxUpdate').off('click').on('click', async function() {
        var input = document.getElementById('pptxUpdateFile');
        var file = input && input.files && input.files[0];
        if (!file) {
            mostrarStatusPptx('danger', 'Selecione o arquivo .pptx da Coletânea Principal.');
            return;
        }
        var startSlide = Math.max(1, parseInt($('#pptxUpdateStartSlide').val(), 10) || 2);
        var keepAnimations = $('#pptxUpdateKeepAnimations').is(':checked');
        var btn = $(this).prop('disabled', true);
        mostrarStatusPptx('info', 'Lendo e processando slides do PPTX (a partir do slide ' + startSlide + (keepAnimations ? ', com animações' : '') + ')... Aguarde.');
        try {
            var res = await executarImportacaoPptxNoServidor({
                mode: 'update_primary',
                file: file,
                edition: ($('#pptxEditionLabel').val() || '2027').trim(),
                preserveCustom: $('#pptxPreserveCustom').is(':checked'),
                startSlide: startSlide,
                keepAnimations: keepAnimations
            });
            mostrarStatusPptx('success', 'Coletânea Principal atualizada! Novos: ' + (res.importedCount || 0) + ', Atualizados: ' + (res.updatedCount || 0) + ', Editados preservados: ' + (res.skippedCustom || 0) + '.');
            input.value = '';
        } catch (err) {
            console.error('Erro ao atualizar coletânea via PPTX:', err);
            mostrarStatusPptx('danger', 'Falha na atualização PPTX: ' + (err.message || err));
        } finally {
            btn.prop('disabled', false);
        }
    });

    $('#btnRunPptxSingle').off('click').on('click', async function() {
        var input = document.getElementById('pptxSingleFile');
        var file = input && input.files && input.files[0];
        if (!file) {
            mostrarStatusPptx('danger', 'Selecione um arquivo .pptx para importar.');
            return;
        }
        var importType = $('#pptxSingleImportType').val() || 'add_hymn';
        var startSlide = Math.max(1, parseInt($('#pptxSingleStartSlide').val(), 10) || (importType === 'add_compilation' ? 2 : 1));
        var keepAnimations = $('#pptxSingleKeepAnimations').is(':checked');
        var selCol = $('#pptxTargetCollection').val() || '';
        var colId = selCol.startsWith('idx:') ? 0 : (parseInt(selCol, 10) || 0);
        var btn = $(this).prop('disabled', true);
        mostrarStatusPptx('info', 'Importando slides do PPTX (início no slide ' + startSlide + (keepAnimations ? ', mantendo animações e imagens' : '') + ')... Aguarde.');
        try {
            var res = await executarImportacaoPptxNoServidor({
                mode: importType,
                file: file,
                collectionId: colId,
                customTitle: ($('#pptxSingleTitle').val() || '').trim(),
                startSlide: startSlide,
                keepAnimations: keepAnimations
            });
            if (importType === 'add_compilation') {
                mostrarStatusPptx('success', 'Compilação importada com sucesso! ' + (res.importedCount || 0) + ' louvor(es) adicionados à pasta selecionada.');
            } else {
                mostrarStatusPptx('success', 'Louvor "' + (res.hymn ? res.hymn.title : file.name) + '" importado para o banco com ' + (res.hymn && res.hymn.slides ? res.hymn.slides.length : 1) + ' slide(s)!');
            }
            input.value = '';
            $('#pptxSingleTitle').val('');
        } catch (err) {
            console.error('Erro ao importar PPTX:', err);
            mostrarStatusPptx('danger', 'Falha na importação PPTX: ' + (err.message || err));
        } finally {
            btn.prop('disabled', false);
        }
    });

    window.atualizarBadgeSistemaInfo = function(info) {
        if (!info || !info.commit) return;
        var shortCommit = String(info.commit).trim();
        var fullCommit = String(info.commitFull || shortCommit).trim();
        var branch = String(info.branch || 'main').trim();
        var runtimeLabel = info.runtime === 'desktop-csharp'
            ? 'Desktop Windows (C#)'
            : (info.runtime === 'node' ? 'Servidor Node.js' : 'Arquivo Local');

        var badge = $('#navCommitBadge');
        if (badge.length) {
            badge.text(shortCommit)
                .attr('title', 'Versão ' + (info.version || '3.0') + ' • Commit: ' + fullCommit + ' (' + branch + ') • ' + runtimeLabel)
                .show();
        }
        if (info.runtime === 'desktop-csharp') {
            $('#desktopScreenPinCard').show();
            carregarTelasFixasDesktop();
        }

        var aboutCommitEl = $('#aboutCommitHash');
        if (aboutCommitEl.length) {
            if (/^[0-9a-f]{7,40}$/i.test(fullCommit)) {
                aboutCommitEl.html('<a href="https://github.com/chacalbl4ck/projectionICMv2/commit/' + fullCommit + '" target="_blank" rel="noopener noreferrer" class="text-warning font-weight-bold">' + shortCommit + '</a> <span class="text-muted">(' + fullCommit.slice(0, 12) + '…)</span>');
            } else {
                aboutCommitEl.text(shortCommit);
            }
            $('#aboutGitBranch').text(branch);
            $('#aboutRuntimeEnv').text(runtimeLabel);
        }
    };

    function renderizarOpcoesTelasDesktop(data) {
        var sel = $('#selectFixedTelaoScreen');
        if (!sel.length || !data || !data.ok) return;
        var screens = Array.isArray(data.screens) ? data.screens : [];
        var saved = parseInt(data.telaoScreenNumber, 10) || 0;
        var maxOpts = Math.max(4, screens.length, saved);
        sel.empty();
        sel.append(new Option('Automático (Livre)', '0'));
        for (var n = 1; n <= maxOpts; n++) {
            var info = screens[n - 1];
            var label = info
                ? ('Tela ' + n + (info.primary ? ' Principal' : '') + ' (' + info.width + 'x' + info.height + ')')
                : ('Tela ' + n + ' (Desconectada)');
            sel.append(new Option(label, String(n)));
        }
        sel.val(String(saved));
        var status = $('#fixedTelaoScreenStatus');
        if (status.length) {
            if (saved <= 0) {
                status.text(screens.length + ' monitor(es) detectado(s)').removeClass('text-warning text-success').addClass('text-muted');
            } else if (screens.length >= saved) {
                status.text('Ativo na Tela ' + saved).removeClass('text-warning text-muted').addClass('text-success');
            } else {
                status.text('Aguardando Tela ' + saved + ' conectar...').removeClass('text-success text-muted').addClass('text-warning');
            }
        }
    }

    function carregarTelasFixasDesktop() {
        if (!window.location || window.location.protocol.indexOf('http') !== 0) return;
        fetch('/api/screens', { cache: 'no-store' })
            .then(function(r) { return r.json(); })
            .then(renderizarOpcoesTelasDesktop)
            .catch(function() {});
    }

    $('#telap-tab').on('shown.bs.tab', function() {
        if (window.APP_SYSTEM_INFO && window.APP_SYSTEM_INFO.runtime === 'desktop-csharp') {
            $('#desktopScreenPinCard').show();
            carregarTelasFixasDesktop();
        }
    });

    $('#btnApplyFixedTelaoScreen').off('click').on('click', function() {
        var val = parseInt($('#selectFixedTelaoScreen').val(), 10) || 0;
        if (window.AppLogger) window.AppLogger.info('SCREEN', 'Monitor fixo do Telão alterado via Configurações', 'tela=' + val);
        fetch('/api/screens', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telaoScreenNumber: val })
        })
        .then(function(r) { return r.json(); })
        .then(renderizarOpcoesTelasDesktop)
        .catch(function() {});
    });

    function carregarInfoSistemaSeNecessario(forcar) {
        if (window.APP_SYSTEM_INFO && !forcar) {
            window.atualizarBadgeSistemaInfo(window.APP_SYSTEM_INFO);
            return;
        }
        if (window.location && window.location.protocol && window.location.protocol.indexOf('http') === 0) {
            fetch('/api/info', { cache: 'no-store' })
                .then(function(r) { return r.json(); })
                .then(function(d) {
                    if (d && d.ok) {
                        window.APP_SYSTEM_INFO = d;
                        window.atualizarBadgeSistemaInfo(d);
                    }
                })
                .catch(function() {});
        }
    }
    carregarInfoSistemaSeNecessario(false);

    $("#btnAbout").click(function(){
        var title = '<i class="fas fa-info-circle mr-1"></i> Sobre o Projeção ICM';
        $('#modalNotImplemented .modal-content').addClass('text-light bg-dark');
        $('#modalNotImplemented .modal-header .close').addClass('text-light');
        $('#modalNotImplemented > .modal-dialog > .modal-content > .modal-header > h5').html(title);
        var sysInfo = window.APP_SYSTEM_INFO || {};
        var isHttp = window.location && window.location.protocol && window.location.protocol.indexOf('http') === 0;
        var initialCommit = sysInfo.commit || (isHttp ? 'Carregando...' : 'local (arquivo)');
        var initialBranch = sysInfo.branch || '-';
        var initialEnv = sysInfo.runtime === 'desktop-csharp'
            ? 'Desktop Windows (C#)'
            : (sysInfo.runtime === 'node' ? 'Servidor Node.js' : (isHttp ? 'Servidor Local' : 'Navegador Local (file://)'));
        var bodyHtml = `
          <div class="p-1">
            <h5 class="text-warning mb-2"><i class="fas fa-desktop mr-1"></i> Projeção ICM HTML5 <span class="badge badge-warning text-dark ml-1">v3.0</span></h5>
            <p class="mb-3 text-light">Sistema avançado de projeção e transmissão de louvores, textos bíblicos e avisos para cultos.</p>

            <div class="card bg-secondary text-light p-2 px-3 mb-3 border-0 small">
              <p class="mb-1 font-weight-bold text-info"><i class="fas fa-microchip mr-1"></i> Informações do Sistema</p>
              <div class="d-flex justify-content-between flex-wrap" style="gap: 6px;">
                <span><strong>Versão:</strong> v${sysInfo.version || '3.0'}</span>
                <span><strong>Commit:</strong> <code id="aboutCommitHash" class="text-warning">${initialCommit}</code></span>
                <span><strong>Branch:</strong> <span id="aboutGitBranch">${initialBranch}</span></span>
                <span><strong>Ambiente:</strong> <span id="aboutRuntimeEnv">${initialEnv}</span></span>
              </div>
            </div>

            <div class="alert alert-warning text-dark p-2 mb-3 small border-0" role="alert">
              <p class="mb-1 font-weight-bold"><i class="fas fa-exclamation-triangle mr-1"></i> Aviso Importante:</p>
              <p class="mb-0">Este software <strong>não é um software oficial nem é endossado pela Igreja Cristã Maranata (ICM)</strong>. Trata-se de um projeto independente, feito por membros para os membros.</p>
            </div>
            
            <div class="card bg-secondary text-light p-3 mb-3 border-0">
              <p class="mb-1 font-weight-bold"><i class="fas fa-code-branch mr-1 text-info"></i> Manutenção e Desenvolvimento (v3.0):</p>
              <p class="mb-2 text-warning small font-weight-bold"><i class="fas fa-map-marker-alt mr-1"></i> ICM - Leopoldina / MG</p>
              
              <div class="border-top border-dark pt-2 mb-2">
                <p class="mb-1 font-weight-bold"><i class="fas fa-user-circle mr-1 text-info"></i> Caio Monteiro</p>
                <div class="pl-3 small">
                  <p class="mb-1"><i class="fas fa-envelope-square text-warning fa-fw"></i> <a href="mailto:caiormleo@outlook.com.br" class="text-info font-weight-bold">caiormleo@outlook.com.br</a></p>
                  <p class="mb-0"><i class="fab fa-github-square text-warning fa-fw"></i> <a href="https://github.com/chacalbl4ck" target="_blank" rel="noopener noreferrer" class="text-info font-weight-bold">chacalbl4ck</a></p>
                </div>
              </div>

              <div class="border-top border-dark pt-2">
                <p class="mb-1 font-weight-bold"><i class="fas fa-user-circle mr-1 text-info"></i> André Castilho</p>
                <div class="pl-3 small">
                  <p class="mb-0"><i class="fas fa-envelope-square text-warning fa-fw"></i> <a href="mailto:atendimento@amcast.com.br" class="text-info font-weight-bold">atendimento@amcast.com.br</a></p>
                </div>
              </div>
            </div>

            <div class="border-top border-secondary pt-2 text-muted small">
              <p class="mb-1"><strong>Desenvolvido originalmente por:</strong> Ítalo Carvalho Zaina</p>
              <p class="mb-0"><strong>Revisores originais:</strong> Ítalo, Sinvaldo, Geff</p>
            </div>
          </div>
        `;
        $('#modalNotImplemented > .modal-dialog > .modal-content > .modal-body').html(bodyHtml);
        $('#modalNotImplemented').modal('show');
        carregarInfoSistemaSeNecessario(!window.APP_SYSTEM_INFO);
    });

    // ==========================================
    // SELEÇÃO E CONFIGURAÇÃO DE FUNDOS (TELA PADRÃO, LOUVORES, BÍBLIA)
    // ==========================================
    $('.image-select').off('click').on('click', function() {
        var rawId = $(this).attr('id');
        var valor_id = parseInt(rawId.replace('image_', ''));
        if (isNaN(valor_id)) valor_id = 1;
        $("div#images").attr("data-type", valor_id);
        reloadListOfImages();
        $('#selectImageModal').modal('show');
    });

    $('input[type=radio][name^="imgColor_"]').change(function() {
        var id = parseInt($(this).attr('name').replace('imgColor_', ''), 10);
        var tipo = parseInt($(this).val(), 10); // 1 = Imagem, 2 = Cor
        var old = getBackground(id);
        setBackground(id, tipo, old.color, old.image_file, old.media_type);
        atualizarVisualFundoConfig(getBackground(id));
        generateLiveList();
        updateViewSlides(projecaoAtiva);
    });

    $('input[id^="color_"]').on('input change', function() {
        var id = parseInt($(this).attr('id').replace('color_', ''), 10);
        var old = getBackground(id);
        var cor = $(this).val();
        setBackground(id, 2, cor, old.image_file, old.media_type);
        generateLiveList();
        updateViewSlides(projecaoAtiva);
    });

    $("#selectTheme").change(function() {
        var selectedTheme = $(this).val(); 
        configuracoes.active_theme = selectedTheme;
        changeTheme();
        atualizarInfoTemaSelecionado();
        salvarConfiguracoesPersistentes();
    });

    function mostrarStatusTemaCustom(tipo, msg) {
        var box = $('#customThemeStatus');
        if (!box.length) return;
        box.removeClass('text-success text-danger text-warning').addClass('text-' + tipo).text(msg).show();
        setTimeout(function() { box.fadeOut(300); }, 3500);
    }

    $('#btnQuickSaveThemeFromBg').off('click').on('click', function() {
        $('#tema-tab').tab('show');
        setTimeout(function() { $('#customThemeName').focus(); }, 180);
    });

    $('#btnSaveCustomTheme').off('click').on('click', function() {
        var nome = ($('#customThemeName').val() || '').trim();
        if (!nome) {
            alert('Digite um nome para identificar o seu tema personalizado.');
            $('#customThemeName').focus();
            return;
        }
        var curTheme = obterTemaPorId(configuracoes.active_theme);
        var baseCss = (curTheme && (curTheme.baseFile || curTheme.file)) ? (curTheme.baseFile || curTheme.file) : 'icm';
        var newId = 'custom_' + Date.now();
        var novoTema = {
            id: newId,
            name: nome,
            file: baseCss,
            baseFile: baseCss,
            isCustom: true,
            backgrounds: clonarBackgrounds(configuracoes.backgrounds),
            fontSize: parseFloat(configuracoes.fontSize) || 2,
            telaPadraoTexto: configuracoes.telaPadraoTexto ? 1 : 0,
            updatedAt: Date.now()
        };
        if (!Array.isArray(configuracoes.themes)) configuracoes.themes = [];
        configuracoes.themes.push(novoTema);
        configuracoes.active_theme = newId;
        popularSelectTemas();
        salvarConfiguracoesPersistentes();
        $('#customThemeName').val('');
        mostrarStatusTemaCustom('success', 'Tema "' + nome + '" salvo com imagens, cores e fonte atuais!');
    });

    $('#btnUpdateCustomTheme').off('click').on('click', function() {
        var curTheme = obterTemaPorId(configuracoes.active_theme);
        if (!curTheme || !curTheme.isCustom) return;
        var nomeNovo = ($('#customThemeName').val() || '').trim();
        if (nomeNovo) curTheme.name = nomeNovo;
        curTheme.backgrounds = clonarBackgrounds(configuracoes.backgrounds);
        curTheme.fontSize = parseFloat(configuracoes.fontSize) || 2;
        curTheme.telaPadraoTexto = configuracoes.telaPadraoTexto ? 1 : 0;
        curTheme.updatedAt = Date.now();
        popularSelectTemas();
        salvarConfiguracoesPersistentes();
        $('#customThemeName').val('');
        mostrarStatusTemaCustom('success', 'Tema "' + curTheme.name + '" atualizado com sucesso!');
    });

    $('#btnDeleteCustomTheme').off('click').on('click', function() {
        var curTheme = obterTemaPorId(configuracoes.active_theme);
        if (!curTheme || !curTheme.isCustom) return;
        if (!confirm('Deseja excluir o tema personalizado "' + curTheme.name + '"?')) return;
        configuracoes.themes = (configuracoes.themes || []).filter(function(t) {
            return String(t.id) !== String(curTheme.id);
        });
        configuracoes.active_theme = (configuracoes.themes[0] && configuracoes.themes[0].id) ? configuracoes.themes[0].id : 1;
        popularSelectTemas();
        changeTheme();
        salvarConfiguracoesPersistentes();
        mostrarStatusTemaCustom('warning', 'Tema personalizado excluído.');
    });

    $('#fontSizeRange').on('input change', function() {
        var size = parseFloat($(this).val()); 
        configuracoes.fontSize = size; 
        $('#currentFontSize').text(configuracoes.fontSize);
        atualizaFontSizeText();
        changeFontSize();
        salvarConfiguracoesPersistentes();
    });

    $("#activeTextStandartScr").change(function() {
        if ($(this).is(':checked')) {
            configuracoes.telaPadraoTexto = 1;
        } else {
            configuracoes.telaPadraoTexto = 0;
        }
        setTelaPadraoHtml(configuracoes.telaPadraoTexto);
        salvarConfiguracoesPersistentes();
        generateLiveList();
        updateViewSlides(projecaoAtiva);
    });

    // Botão Salvar do Modal de Configurações
    $('#confirmConf').off('click').on('click', function() {
        try {
            localStorage.setItem('settings', JSON.stringify(configuracoes));
            localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
        } catch(e){}
        $('#confModal').modal('hide');
        generateLiveList();
        updateViewSlides(projecaoAtiva);
    });

    // Upload de novo fundo personalizado com limites e recorte 16:9
    $('#addNewImage').off('click').on('click', function() {
        $('#imagesToAdd').click();
    });

    $('#imagesToAdd').off('change').on('change', function() {
        var file = this.files[0];
        if (!file) return;

        if (typeof isFormatoPermitido === 'function' && !isFormatoPermitido(file.name, file.type)) {
            alert("Formato de arquivo não suportado (" + file.name + "). Os formatos permitidos para fundos são: MP4, AVI, JPG, JPEG, PNG, GIF, WEBP.");
            $('#imagesToAdd').val('');
            return;
        }

        var isVid = (typeof isVideoFile === 'function') ? isVideoFile(file.name) : (file.type && file.type.startsWith("video/"));

        if (isVid) {
            if (file.size > 10 * 1024 * 1024) {
                alert("O vídeo selecionado possui " + (file.size / (1024 * 1024)).toFixed(1) + " MB. O limite máximo permitido para vídeos de fundo contínuo é de 10 MB.");
                $('#imagesToAdd').val('');
                return;
            }

            var tempVideo = document.createElement('video');
            tempVideo.preload = 'metadata';
            var videoBlobUrl = URL.createObjectURL(file);

            tempVideo.onloadedmetadata = function() {
                URL.revokeObjectURL(videoBlobUrl);
                if (tempVideo.duration > 30.5) {
                    alert("O vídeo possui " + Math.round(tempVideo.duration) + " segundos. O tempo máximo permitido para vídeos de fundo contínuo é de 30 segundos.");
                    $('#imagesToAdd').val('');
                    return;
                }

                var reader = new FileReader();
                reader.onload = async function(e) {
                    var dataUrl = e.target.result;
                    var vidId = "bg_vid_" + Date.now();
                    try { await MediaDB.save(vidId, dataUrl); } catch(err){}

                    if (!configuracoes.images) configuracoes.images = [];
                    configuracoes.images.push({
                        id: vidId,
                        file: dataUrl,
                        name: file.name.replace(/\.[^/.]+$/, ""),
                        media_type: "video"
                    });
                    try {
                        localStorage.setItem('settings', JSON.stringify(configuracoes));
                        localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
                    } catch(err){}
                    reloadListOfImages();
                    $('#imagesToAdd').val('');
                };
                reader.readAsDataURL(file);
            };
            tempVideo.onerror = function() {
                try { URL.revokeObjectURL(videoBlobUrl); } catch(e){}
                alert("Não foi possível carregar os metadados do vídeo. Certifique-se de que é um formato compatível (MP4/AVI).");
                $('#imagesToAdd').val('');
            };
            tempVideo.src = videoBlobUrl;

        } else {
            var reader = new FileReader();
            reader.onload = function(e) {
                var dataUrl = e.target.result;
                var img = new Image();
                img.onload = function() {
                    currentCropImage = img;
                    currentCropFileName = file.name.replace(/\.[^/.]+$/, "");

                    var ratio = img.width / img.height;
                    var is16_9 = Math.abs(ratio - (16 / 9)) < 0.05;

                    abrirModalEnquadramento16_9(is16_9, img.width, img.height, ratio);
                };
                img.onerror = function() {
                    alert("Erro ao decodificar a imagem. Tente outro arquivo.");
                    $('#imagesToAdd').val('');
                };
                img.src = dataUrl;
            };
            reader.readAsDataURL(file);
        }
    });

    $('#cropZoom').on('input change', function() {
        $('#cropZoomVal').text($(this).val());
        desenharPreviewEnquadramento();
    });
    $('#cropPanX').on('input change', function() {
        $('#cropPanXVal').text($(this).val());
        desenharPreviewEnquadramento();
    });
    $('#cropPanY').on('input change', function() {
        $('#cropPanYVal').text($(this).val());
        desenharPreviewEnquadramento();
    });
    $('#btnResetCrop').on('click', function() {
        $('#cropZoom').val(100);
        $('#cropZoomVal').text('100');
        $('#cropPanX').val(0);
        $('#cropPanXVal').text('0');
        $('#cropPanY').val(0);
        $('#cropPanYVal').text('0');
        desenharPreviewEnquadramento();
    });
    $('#btnConfirmCrop').on('click', async function() {
        if (!currentCropImage) return;

        var outCanvas = document.createElement('canvas');
        outCanvas.width = 1920;
        outCanvas.height = 1080;
        var ctx = outCanvas.getContext('2d');
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, 1920, 1080);

        var zoom = parseFloat($('#cropZoom').val()) / 100;
        var panXPercent = parseFloat($('#cropPanX').val()) / 100;
        var panYPercent = parseFloat($('#cropPanY').val()) / 100;

        var scaleCover = Math.max(1920 / currentCropImage.width, 1080 / currentCropImage.height) * zoom;
        var drawW = currentCropImage.width * scaleCover;
        var drawH = currentCropImage.height * scaleCover;

        var centerX = (1920 - drawW) / 2;
        var centerY = (1080 - drawH) / 2;

        var maxPanX = Math.max(0, (drawW - 1920) / 2);
        var maxPanY = Math.max(0, (drawH - 1080) / 2);

        var posX = centerX + (panXPercent * maxPanX);
        var posY = centerY + (panYPercent * maxPanY);

        ctx.drawImage(currentCropImage, posX, posY, drawW, drawH);

        var finalDataUrl = outCanvas.toDataURL('image/jpeg', 0.88);
        var bgId = "bg_img_" + Date.now();
        try { await MediaDB.save(bgId, finalDataUrl); } catch(e){}

        if (!configuracoes.images) configuracoes.images = [];
        configuracoes.images.push({
            id: bgId,
            file: finalDataUrl,
            name: currentCropFileName || "Fundo Personalizado",
            media_type: "image"
        });
        try {
            localStorage.setItem('settings', JSON.stringify(configuracoes));
            localStorage.setItem('configuracoes', JSON.stringify(configuracoes));
        } catch(err){}

        reloadListOfImages();
        $('#cropAdjustModal').modal('hide');
        $('#imagesToAdd').val('');
        ctx = null;
        outCanvas.width = 0;
        outCanvas.height = 0;
        if (currentCropImage) {
            try { currentCropImage.src = ''; } catch(e){}
            currentCropImage = null;
        }
    });

    // Libera decodificadores de vídeo e canvas ocultos ao fechar modais de fundo
    $('#selectImageModal').on('hidden.bs.modal', function() {
        $('#images video').each(function() {
            try { this.pause(); this.removeAttribute('src'); this.load(); } catch(e){}
        });
        $('#images').empty();
    });
    $('#cropAdjustModal').on('hidden.bs.modal', function() {
        var c = document.getElementById('cropPreviewCanvas');
        if (c) {
            var cctx = c.getContext('2d');
            if (cctx) cctx.clearRect(0, 0, c.width, c.height);
        }
        if (currentCropImage) {
            try { currentCropImage.src = ''; } catch(e){}
            currentCropImage = null;
        }
    });

    // Atalhos de navegação litúrgica (Setas direcionais). Blackout e Congelar permanecem exclusivamente via botões na interface para evitar conflitos ao digitar.
    $(document).keydown(function(e) {
        if ($('input:focus, textarea:focus, select:focus, [contenteditable="true"]:focus').length) return;

        if (e.which == 38 || e.which == 37) { // Seta para Cima ou Esquerda
            e.preventDefault();
            if (projecaoAtiva > 0) {
                projecaoAtiva--;
                mudaProjecaoAtiva();
            }
        } else if (e.which == 40 || e.which == 39) { // Seta para Baixo ou Direita
            e.preventDefault();
            var totalSlides = $('#livesongs tbody tr').length;
            if (projecaoAtiva < totalSlides - 1) {
                projecaoAtiva++;
                mudaProjecaoAtiva();
            }
        }
    });

    // Inicia o sistema, remove a tela de carregamento e abre o Telão automaticamente
    carregaLouvores().finally(function() {
        hideLoading();
        setTimeout(function() {
            if (typeof window.iniciarTelaoAutomatico === 'function') {
                window.iniciarTelaoAutomatico();
            }
        }, 150);
    });

    // Trava de segurança: garante a liberação da interface caso o carregamento demore
    setTimeout(function() {
        hideLoading();
    }, 600);

    // Monitoramento de pastas automáticas apenas quando conectadas e aba visível
    setInterval(function() {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (!dirHandleSoftware && !dirHandleVideos && !dirHandleImagens) return;
        escanearPastasAutomaticas();
    }, 15000);
    window.addEventListener('focus', function() {
        if (typeof window.solicitarScanPastasDebounce === 'function') {
            window.solicitarScanPastasDebounce();
        } else {
            escanearPastasAutomaticas();
        }
    });
});
