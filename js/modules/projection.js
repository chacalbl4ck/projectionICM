// ==========================================
// MÓDULO: PROJECTION (Projeção, Telão, Slides Reveal.js & BroadcastChannel)
// ==========================================

const projectionBroadcast = ('BroadcastChannel' in window) ? new BroadcastChannel('projecao_icm_channel') : null;

var isBlackout = false;
var isFrozen = false;
var telaoConnected = false;
var popupBloqueado = false;
var telaoAutoLaunchAttempted = false;
var windowView = null;
var windowObs = null;
var lastTelaoPong = 0;

if (projectionBroadcast) {
    try { projectionBroadcast.postMessage({ action: 'PING', timestamp: Date.now() }); } catch(e) {}
}

var projecao = [];
var projecaoAtiva = 0;
var viewSlides = "";
var telaPadrao = "";

// ==========================================
// FUNÇÕES UTILITÁRIAS PARA AVISOS (Issue #1)
// Normalização e conversão de quebras de linha e espaçamentos
// ==========================================
function normalizarTextoAviso(html) {
    if (!html) return '';
    var s = String(html).replace(/&nbsp;/gi, ' ');
    // Linha vazia gerada por ENTER no contenteditable do Chrome/Edge: <div><br></div> ou <p><br></p>
    s = s.replace(/<(div|p)[^>]*>\s*<br\s*\/?>\s*<\/\1>/gi, '\n');
    // Abertura de div ou p adiciona quebra de linha
    s = s.replace(/<(div|p)[^>]*>/gi, '\n');
    // Fechamento de div e p
    s = s.replace(/<\/(div|p)>/gi, '');
    // <br> restante vira \n
    s = s.replace(/<br\s*\/?>/gi, '\n');
    // Remove quaisquer outras tags HTML
    s = s.replace(/<[^>]+>/g, '');
    // Decodifica entidades comuns (&lt;, &gt;, &amp;, &quot;)
    s = s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    // Normaliza quebras de linha Windows/Mac para Unix
    s = s.replace(/\r\n|\r/g, '\n');
    // Remove quebras apenas no início e fim
    s = s.replace(/^\n+|\n+$/g, '');
    return s;
}

function converterTextoParaHtmlAviso(texto) {
    if (!texto) return '';
    var limpo = normalizarTextoAviso(texto);
    var escapado = limpo
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    return escapado.replace(/\n/g, '<br>');
}

// Envia comandos sincronizados em tempo real via BroadcastChannel, postMessage direto e localStorage
function broadcastCommand(action, payload) {
    if (projectionBroadcast) {
        try {
            projectionBroadcast.postMessage({ action: action, payload: payload, timestamp: Date.now() });
        } catch (e) {
            console.warn("Falha no BroadcastChannel:", e);
        }
    }

    var msgObj = {
        host: 'projection-html5',
        function: action,
        data: payload,
        timestamp: Date.now()
    };
    var serializedMsg = null;
    try { serializedMsg = JSON.stringify(msgObj); } catch(e) {}

    // 1. Miniatura embutida (#iframeProjection ou #viewIframe)
    var iframe = document.getElementById('iframeProjection') || document.getElementById('viewIframe');
    if (iframe && iframe.contentWindow) {
        try {
            iframe.contentWindow.postMessage(serializedMsg || msgObj, "*");
        } catch (e) {}
    }

    // 2. Janela externa do Telão (garante funcionamento mesmo em file:///)
    if (windowView && !windowView.closed) {
        try {
            windowView.postMessage(serializedMsg || msgObj, "*");
        } catch (e) {}
    }

    // 3. Janela externa da Saída OBS (garante sincronia em tempo real e file:///)
    if (windowObs && !windowObs.closed) {
        try {
            windowObs.postMessage(serializedMsg || msgObj, "*");
        } catch (e) {}
    }

    // 4. Snapshot leve para OBS / janelas da mesma origem via localStorage
    if (typeof localStorage !== 'undefined' && (action === 'RELOAD_SLIDES' || action === 'CHANGE_SLIDE' || action === 'BLACKOUT' || action === 'FREEZE' || action === 'COUNTDOWN_STATE')) {
        try {
            var countdownSnapshot = countdownState ? Object.assign({}, countdownState) : null;
            if (countdownSnapshot) {
                delete countdownSnapshot.bgImageSrc;
                delete countdownSnapshot.logoImageSrc;
            }
            localStorage.setItem('obs_live_sync', JSON.stringify({
                html: viewSlides,
                currentSlide: projecaoAtiva,
                isBlackout: isBlackout,
                isFrozen: isFrozen,
                countdown: countdownSnapshot,
                ts: Date.now()
            }));
        } catch (e) {
            console.warn("Falha ao salvar obs_live_sync no localStorage:", e);
        }
    }
}

async function enviarMidiaParaJanelaTelao(mid, fileName, forceBuffer) {
    var blob = null;
    if (typeof window.obterBlobAssincronoParaTelao === 'function') {
        blob = await window.obterBlobAssincronoParaTelao(mid, fileName);
    } else if (typeof window.obterBlobParaTelao === 'function') {
        blob = window.obterBlobParaTelao(mid, fileName);
    } else if (mid && rawBlobsCache[mid]) {
        blob = rawBlobsCache[mid];
    }

    if (!blob) return;

    // Canal 1: BroadcastChannel com Blob nativo
    if (projectionBroadcast) {
        try {
            projectionBroadcast.postMessage({
                action: 'RESPONSE_MEDIA_BLOB',
                payload: { mediaId: mid, fileName: fileName, blob: blob },
                timestamp: Date.now()
            });
        } catch (e) {}
    }

    // Canal 2: postMessage direto para Telão e Iframe (converte em ArrayBuffer se file:// ou forceBuffer para imunidade total a CORS/opaque origin)
    var usarBuffer = !!forceBuffer || (window.location && window.location.protocol === 'file:');
    var iframe = document.getElementById('iframeProjection') || document.getElementById('viewIframe');

    if (usarBuffer && blob.size <= 350 * 1024 * 1024) {
        try {
            var ab = await blob.arrayBuffer();
            var bufPayload = { mediaId: mid, fileName: fileName, arrayBuffer: ab, mimeType: blob.type || '' };
            if (windowView && !windowView.closed) {
                windowView.postMessage({ host: 'projection-html5', function: 'RESPONSE_MEDIA_BLOB', data: bufPayload }, "*");
            }
            if (iframe && iframe.contentWindow) {
                iframe.contentWindow.postMessage({ host: 'projection-html5', function: 'RESPONSE_MEDIA_BLOB', data: bufPayload }, "*");
            }
            return;
        } catch(errBuf) {
            console.warn("Falha ao enviar ArrayBuffer da mídia, usando fallback Blob:", errBuf);
        }
    }

    var blobPayload = { mediaId: mid, fileName: fileName, blob: blob };
    if (windowView && !windowView.closed) {
        try { windowView.postMessage({ host: 'projection-html5', function: 'RESPONSE_MEDIA_BLOB', data: blobPayload }, "*"); } catch(e){}
    }
    if (iframe && iframe.contentWindow) {
        try { iframe.contentWindow.postMessage({ host: 'projection-html5', function: 'RESPONSE_MEDIA_BLOB', data: blobPayload }, "*"); } catch(e){}
    }
}

// ==========================================
// CONTROLE DO ASPECT RATIO DA PRÉ-VISUALIZAÇÃO
// ==========================================
var currentPreviewAspect = 16 / 9;
var previewAspectFromTelao = false;

function obterTextoAspect(ratio) {
    if (Math.abs(ratio - (16 / 9)) < 0.05) return "16:9";
    if (Math.abs(ratio - (4 / 3)) < 0.05) return "4:3";
    if (Math.abs(ratio - (16 / 10)) < 0.05) return "16:10";
    if (Math.abs(ratio - (21 / 9)) < 0.05) return "21:9";
    return ratio.toFixed(2) + ":1";
}

function obterCssRatio(ratio) {
    if (Math.abs(ratio - (16 / 9)) < 0.05) return "16 / 9";
    if (Math.abs(ratio - (4 / 3)) < 0.05) return "4 / 3";
    if (Math.abs(ratio - (16 / 10)) < 0.05) return "16 / 10";
    if (Math.abs(ratio - (21 / 9)) < 0.05) return "21 / 9";
    return ratio.toString();
}

function ajustarAspectPreview(aspectRatio, isFromTelao) {
    var ratio = 16 / 9;
    if (typeof aspectRatio === 'string') {
        if (aspectRatio.indexOf(':') !== -1 || aspectRatio.indexOf('/') !== -1) {
            var parts = aspectRatio.split(/[:/]/);
            if (parts.length === 2 && parseFloat(parts[1]) > 0) {
                ratio = parseFloat(parts[0]) / parseFloat(parts[1]);
            }
        } else {
            var parsed = parseFloat(aspectRatio);
            if (!isNaN(parsed) && parsed > 0) ratio = parsed;
        }
    } else if (typeof aspectRatio === 'number' && !isNaN(aspectRatio) && aspectRatio > 0) {
        ratio = aspectRatio;
    }

    currentPreviewAspect = ratio;
    if (isFromTelao !== undefined) {
        previewAspectFromTelao = !!isFromTelao;
    }

    var wrapper = (typeof document !== 'undefined') ? document.getElementById('previewRatioWrapper') : null;
    var container = (typeof document !== 'undefined') ? document.getElementById('previewContainer') : null;
    var badge = (typeof document !== 'undefined') ? document.getElementById('previewAspectRatioBadge') : null;

    var text = obterTextoAspect(ratio);
    var cssRatio = obterCssRatio(ratio);

    if (badge) {
        badge.textContent = text;
        if (previewAspectFromTelao) {
            badge.className = 'badge badge-success';
            badge.title = 'Proporção sincronizada com o Telão: ' + text + ' (Clique para alternar manualmente)';
        } else {
            badge.className = 'badge badge-secondary';
            badge.title = 'Proporção da prévia: ' + text + ' (Clique para alternar: 16:9 / 4:3 / 16:10)';
        }
    }

    if (wrapper) {
        wrapper.style.aspectRatio = cssRatio;
        var maxHeightPx = (typeof window !== 'undefined' && window.innerHeight) ? (window.innerHeight * 0.38) : 300;
        var containerWidth = container ? container.clientWidth : (wrapper.parentElement ? wrapper.parentElement.clientWidth : 300);
        if (containerWidth > 0 && maxHeightPx > 0) {
            var expectedHeight = containerWidth / ratio;
            if (expectedHeight > maxHeightPx) {
                var maxWidth = maxHeightPx * ratio;
                wrapper.style.width = Math.floor(maxWidth) + 'px';
            } else {
                wrapper.style.width = '100%';
            }
        } else {
            wrapper.style.width = '100%';
        }
    }

    var iframe = (typeof document !== 'undefined') ? (document.getElementById('iframeProjection') || document.getElementById('viewIframe')) : null;
    if (iframe && iframe.contentWindow) {
        try {
            if (iframe.contentWindow.Reveal && typeof iframe.contentWindow.Reveal.layout === 'function') {
                iframe.contentWindow.Reveal.layout();
            }
        } catch(e) {}
    }

    return { ratio: ratio, text: text, cssRatio: cssRatio, isFromTelao: previewAspectFromTelao };
}

function alternarProximaProporcaoPreview() {
    previewAspectFromTelao = false;
    var proximo = 16 / 9;
    if (Math.abs(currentPreviewAspect - (16 / 9)) < 0.05) {
        proximo = 4 / 3;
    } else if (Math.abs(currentPreviewAspect - (4 / 3)) < 0.05) {
        proximo = 16 / 10;
    } else {
        proximo = 16 / 9;
    }
    var res = ajustarAspectPreview(proximo, false);
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('icm_preview_aspect_manual', obterTextoAspect(proximo));
        }
    } catch(e) {}
    return res;
}

function restaurarAspectPreviewPadrao() {
    var savedManual = null;
    try {
        if (typeof localStorage !== 'undefined') {
            savedManual = localStorage.getItem('icm_preview_aspect_manual');
        }
    } catch(e) {}
    if (savedManual) {
        return ajustarAspectPreview(savedManual, false);
    } else {
        return ajustarAspectPreview(16 / 9, false);
    }
}

function inicializarAspectPreview() {
    if (typeof document === 'undefined') return;
    var badge = document.getElementById('previewAspectRatioBadge');
    if (badge && typeof badge.addEventListener === 'function' && !badge._aspectBound) {
        badge._aspectBound = true;
        badge.addEventListener('click', function(e) {
            e.preventDefault();
            alternarProximaProporcaoPreview();
        });
    }
    restaurarAspectPreviewPadrao();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', function() {
            ajustarAspectPreview(currentPreviewAspect, previewAspectFromTelao);
        });
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', inicializarAspectPreview);
    } else {
        inicializarAspectPreview();
    }
}

function processarMensagemJanela(data) {
    if (!data) return;
    var action = data.action || data.function;
    var payload = data.payload || data.data || {};

    if (action === 'TELAO_READY' || action === 'TELAO_DIMENSIONS') {
        telaoConnected = true;
        lastTelaoPong = Date.now();
        atualizarStatusTelao(true);
        var aspect = (typeof data.aspectRatio === 'number') ? data.aspectRatio : ((payload && typeof payload.aspectRatio === 'number') ? payload.aspectRatio : null);
        if (aspect && aspect > 0) {
            ajustarAspectPreview(aspect, true);
        }
        if (action === 'TELAO_READY') {
            updateViewSlides(projecaoAtiva);
            if (typeof configuracoes !== 'undefined' && configuracoes) {
                if (typeof changeTheme === 'function') changeTheme();
                if (typeof changeFontSize === 'function') changeFontSize();
            }
            if (isBlackout) broadcastCommand('BLACKOUT', true);
            if (isFrozen) broadcastCommand('FREEZE', true);
            if (countdownState && countdownState.active) broadcastCommand('COUNTDOWN_STATE', countdownState);
        }
    } else if (action === 'OBS_READY' || action === 'REQUEST_SLIDES') {
        if (action === 'OBS_READY' && windowObs && !windowObs.closed) {
            try {
                windowObs.postMessage(JSON.stringify({
                    host: 'projection-html5',
                    function: 'RELOAD_SLIDES',
                    data: { html: viewSlides, currentSlide: projecaoAtiva },
                    timestamp: Date.now()
                }), "*");
                if (isBlackout) windowObs.postMessage(JSON.stringify({ host: 'projection-html5', function: 'BLACKOUT', data: true, timestamp: Date.now() }), "*");
                if (isFrozen) windowObs.postMessage(JSON.stringify({ host: 'projection-html5', function: 'FREEZE', data: true, timestamp: Date.now() }), "*");
                if (countdownState && countdownState.active) {
                    windowObs.postMessage(JSON.stringify({ host: 'projection-html5', function: 'COUNTDOWN_STATE', data: countdownState, timestamp: Date.now() }), "*");
                }
            } catch(e) {}
            if (projectionBroadcast) {
                try { projectionBroadcast.postMessage({ action: 'RELOAD_SLIDES', payload: { html: viewSlides, currentSlide: projecaoAtiva }, timestamp: Date.now() }); } catch(e) {}
                if (countdownState && countdownState.active) {
                    try { projectionBroadcast.postMessage({ action: 'COUNTDOWN_STATE', payload: countdownState, timestamp: Date.now() }); } catch(e) {}
                }
            }
        } else {
            updateViewSlides(projecaoAtiva);
            if (typeof configuracoes !== 'undefined' && configuracoes) {
                if (typeof changeTheme === 'function') changeTheme();
                if (typeof changeFontSize === 'function') changeFontSize();
            }
            if (isBlackout) broadcastCommand('BLACKOUT', true);
            if (isFrozen) broadcastCommand('FREEZE', true);
            if (countdownState && countdownState.active) broadcastCommand('COUNTDOWN_STATE', countdownState);
        }
    } else if (action === 'PONG') {
        telaoConnected = true;
        lastTelaoPong = Date.now();
        atualizarStatusTelao(true);
    } else if (action === 'TELAO_CLOSED') {
        telaoConnected = false;
        atualizarStatusTelao(false);
        restaurarAspectPreviewPadrao();
    } else if (action === 'REQUEST_MEDIA_BLOB') {
        var mid = data.mediaId || payload.mediaId || "";
        var fName = data.fileName || payload.fileName || "";
        var fBuf = !!(data.forceBuffer || payload.forceBuffer);
        if (mid || fName) {
            enviarMidiaParaJanelaTelao(mid, fName, fBuf);
        }
    } else if (action === 'VIDEO_SYNC') {
        lastTelaoVideoSyncAt = Date.now();
        // Garante sincronia do vídeo na pré-visualização embutida mesmo em file:///
        var iframeSync = document.getElementById('iframeProjection') || document.getElementById('viewIframe');
        if (iframeSync && iframeSync.contentWindow) {
            try {
                iframeSync.contentWindow.postMessage(JSON.stringify({
                    host: 'projection-html5',
                    function: 'VIDEO_SYNC',
                    data: payload,
                    timestamp: Date.now()
                }), "*");
            } catch(e) {}
        }
        atualizarControlesVideoPainel(payload);
    } else if (action === 'PREVIEW_VIDEO_STATE') {
        // Quando Telão está fechado, os controles do painel acompanham a pré-visualização
        if (!telaoConnected || (Date.now() - lastTelaoVideoSyncAt > 1200)) {
            atualizarControlesVideoPainel(payload);
        }
    }
}

// Resposta a requisições vindas do telão, OBS ou janelas secundárias via BroadcastChannel
if (projectionBroadcast) {
    projectionBroadcast.onmessage = function(event) {
        processarMensagemJanela(event.data);
    };
}

// Resposta complementar via postMessage direto (essencial no protocolo file://)
window.addEventListener('message', function(event) {
    try {
        var msg = (typeof event.data === 'string') ? JSON.parse(event.data) : event.data;
        if (msg && (msg.action || msg.function)) {
            processarMensagemJanela(msg);
        }
    } catch (e) {}
});

// Monitora conectividade com a janela do telão via heartbeat (BroadcastChannel + windowView direto)
setInterval(function() {
    if (projectionBroadcast) {
        try { projectionBroadcast.postMessage({ action: 'PING', timestamp: Date.now() }); } catch(e){}
    }
    if (windowView && !windowView.closed) {
        try {
            windowView.postMessage(JSON.stringify({ host: 'projection-html5', function: 'PING', data: Date.now() }), "*");
        } catch(e){}
    }
    if (Date.now() - lastTelaoPong > 3000) {
        if (windowView && windowView.closed && telaoConnected) {
            telaoConnected = false;
            atualizarStatusTelao(false);
        } else if (telaoConnected && (!windowView || windowView.closed)) {
            telaoConnected = false;
            atualizarStatusTelao(false);
        }
    }
}, 1000);

function atualizarStatusTelao(conectado) {
    telaoConnected = conectado;
    var badge = $('#telaoStatusBadge');
    var icon = $('#telaoStatusIcon');
    var text = $('#telaoStatusText');
    var btn = $('#btnLaunchView');

    if (conectado) {
        ocultarAvisoPopUpTelao();
        if (badge.length) {
            badge.removeClass('badge-secondary').addClass('badge-success');
            badge.attr('title', 'A janela do Telão está conectada e recebendo comandos em tempo real.');
        }
        if (icon.length) icon.removeClass('text-muted').addClass('text-success');
        if (text.length) text.text('Telão Conectado');
        if (btn.length) {
            btn.removeClass('btn-primary').addClass('btn-success');
            btn.html('<i class="fas fa-tv"></i> Telão Aberto');
        }
    } else {
        if (badge.length) {
            badge.removeClass('badge-success').addClass('badge-secondary');
            badge.attr('title', 'A janela do Telão está fechada ou desconectada. Clique em "Abrir Telão" para conectar.');
        }
        if (icon.length) icon.removeClass('text-success').addClass('text-muted');
        if (text.length) text.text('Telão Desconectado');
        if (btn.length) {
            btn.removeClass('btn-success').addClass('btn-primary');
            btn.html('<i class="fas fa-tv"></i> Abrir Telão');
        }
    }
    if (typeof window.notificarEstadoRemoto === 'function') window.notificarEstadoRemoto(false);
}
window.setTelaoStatus = atualizarStatusTelao;
window.atualizarStatusTelao = atualizarStatusTelao;

// Controle de Blackout Litúrgico
function toggleBlackout(forceState) {
    isBlackout = (typeof forceState === 'boolean') ? forceState : !isBlackout;
    broadcastCommand('BLACKOUT', isBlackout);

    var btn = $('#btnBlackout');
    var badge = $('#blackoutBadge');
    var alertBadge = $('#alertBlackoutActive');

    if (isBlackout) {
        btn.addClass('active btn-danger').removeClass('btn-outline-danger btn-secondary');
        if (badge.length) badge.removeClass('d-none');
        if (alertBadge.length) alertBadge.show();
    } else {
        btn.removeClass('active btn-danger').addClass('btn-outline-danger');
        if (badge.length) badge.addClass('d-none');
        if (alertBadge.length) alertBadge.hide();
    }
    if (typeof window.notificarEstadoRemoto === 'function') window.notificarEstadoRemoto(false);
}

// Controle de Freeze (Congelamento da última imagem no Telão + silêncio de vídeos)
function toggleFreeze(forceState) {
    isFrozen = (typeof forceState === 'boolean') ? forceState : !isFrozen;
    broadcastCommand('FREEZE', isFrozen);

    var btn = $('#btnFreeze');
    var badge = $('#freezeBadge');
    var alertBadge = $('#alertFreezeActive');

    if (isFrozen) {
        btn.addClass('active btn-info').removeClass('btn-outline-info btn-secondary');
        if (badge.length) badge.removeClass('d-none');
        if (alertBadge.length) alertBadge.show();
    } else {
        btn.removeClass('active btn-info').addClass('btn-outline-info');
        if (badge.length) badge.addClass('d-none');
        if (alertBadge.length) alertBadge.hide();
        mudaProjecaoAtiva();
    }
    if (typeof window.notificarEstadoRemoto === 'function') window.notificarEstadoRemoto(false);
}

// ==========================================================================
// CONTAGEM REGRESSIVA PRÉ-CULTO (PRE-SERVICE COUNTDOWN TIMER)
// ==========================================================================
var countdownState = {
    active: false,
    paused: false,
    targetEndTime: 0,
    remainingSec: 300,
    totalSec: 300,
    title: 'O CULTO INICIARÁ EM',
    subtitle: 'Igreja Cristã Maranata',
    finalMessage: 'O CULTO ESTÁ INICIANDO - Deus seja louvado!',
    theme: 'icm',
    autoDismissSec: 5,
    isComplete: false,
    startedAt: 0,
    bgImageMode: 'default',
    bgImageSrc: '',
    logoImageMode: 'default',
    logoImageSrc: ''
};

var countdownInterval = null;
var countdownAutoDismissTimeout = null;

function atualizarPreviewImagensCountdown() {
    var bgMode = countdownState.bgImageMode || 'default';
    var logoMode = countdownState.logoImageMode || 'default';

    var bgLabel = $('#cdBgImgStatus');
    var bgThumb = $('#cdBgImgPreview');
    if (bgLabel.length) {
        if (bgMode === 'none') bgLabel.text('Sem imagem de fundo');
        else if (bgMode === 'custom' && countdownState.bgImageSrc) bgLabel.text('Imagem personalizada');
        else bgLabel.text('Padrão (Madeira ICM)');
    }
    if (bgThumb.length) {
        if (bgMode === 'none') {
            bgThumb.hide().removeAttr('src');
        } else if (bgMode === 'custom' && countdownState.bgImageSrc) {
            bgThumb.attr('src', countdownState.bgImageSrc).show();
        } else {
            bgThumb.attr('src', 'imagens/madeira_bg.jpg').show();
        }
    }

    var logoLabel = $('#cdLogoImgStatus');
    var logoThumb = $('#cdLogoImgPreview');
    if (logoLabel.length) {
        if (logoMode === 'none') logoLabel.text('Sem logo exibida');
        else if (logoMode === 'custom' && countdownState.logoImageSrc) logoLabel.text('Logo personalizada');
        else logoLabel.text('Padrão (Brasão ICM)');
    }
    if (logoThumb.length) {
        if (logoMode === 'none') {
            logoThumb.hide().removeAttr('src');
        } else if (logoMode === 'custom' && countdownState.logoImageSrc) {
            logoThumb.attr('src', countdownState.logoImageSrc).show();
        } else {
            logoThumb.attr('src', 'imagens/fundo-comunicado.png').show();
        }
    }
}

async function salvarPreferenciasVisuaisCountdown() {
    var prefs = {
        bgImageMode: countdownState.bgImageMode || 'default',
        bgImageSrc: countdownState.bgImageSrc || '',
        logoImageMode: countdownState.logoImageMode || 'default',
        logoImageSrc: countdownState.logoImageSrc || ''
    };
    try {
        if (typeof MediaDB !== 'undefined' && MediaDB) {
            await MediaDB.init();
            await MediaDB.save('countdown_visual_prefs', prefs);
        }
    } catch (e) {
        console.warn("Falha ao salvar imagens da contagem no IndexedDB:", e);
    }
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('icm_countdown_visual_prefs', JSON.stringify(prefs));
        }
    } catch (e) {}
    atualizarPreviewImagensCountdown();
}

async function carregarPreferenciasVisuaisCountdown() {
    var prefs = null;
    try {
        if (typeof MediaDB !== 'undefined' && MediaDB) {
            await MediaDB.init();
            prefs = await MediaDB.get('countdown_visual_prefs');
        }
    } catch (e) {}
    if (!prefs) {
        try {
            if (typeof localStorage !== 'undefined') {
                var raw = localStorage.getItem('icm_countdown_visual_prefs');
                if (raw) prefs = JSON.parse(raw);
            }
        } catch (e) {}
    }
    if (prefs && typeof prefs === 'object') {
        if (prefs.bgImageMode) countdownState.bgImageMode = prefs.bgImageMode;
        if (typeof prefs.bgImageSrc === 'string') countdownState.bgImageSrc = prefs.bgImageSrc;
        if (prefs.logoImageMode) countdownState.logoImageMode = prefs.logoImageMode;
        if (typeof prefs.logoImageSrc === 'string') countdownState.logoImageSrc = prefs.logoImageSrc;
    }
    atualizarPreviewImagensCountdown();
}

function lerImagemCountdownComoDataUrl(file) {
    return new Promise(function(resolve, reject) {
        if (!file) return reject(new Error('Arquivo inválido'));
        var reader = new FileReader();
        reader.onload = function(ev) {
            resolve(ev.target && ev.target.result ? String(ev.target.result) : '');
        };
        reader.onerror = function() {
            reject(new Error('Falha ao ler arquivo de imagem'));
        };
        reader.readAsDataURL(file);
    });
}

function obterEstadoCountdown() {
    return Object.assign({}, countdownState);
}

function sincronizarCountdownTelao(forcar) {
    broadcastCommand('COUNTDOWN_STATE', countdownState);
    atualizarUiCountdown();
    if (typeof window.enviarEstadoRemoto === 'function') {
        window.enviarEstadoRemoto(!!forcar);
    }
}

function iniciarCountdown(duracaoSegundos, options) {
    if (countdownAutoDismissTimeout) {
        clearTimeout(countdownAutoDismissTimeout);
        countdownAutoDismissTimeout = null;
    }

    var dur = parseInt(duracaoSegundos, 10);
    if (isNaN(dur) || dur <= 0) {
        var min = parseInt($('#cdInputMinutos').val(), 10) || 0;
        var sec = parseInt($('#cdInputSegundos').val(), 10) || 0;
        dur = (min * 60) + sec;
    }
    if (dur <= 0) dur = 300; // Padrão 5 min

    countdownState.totalSec = dur;
    countdownState.remainingSec = dur;
    countdownState.active = true;
    countdownState.paused = false;
    countdownState.isComplete = false;
    countdownState.startedAt = Date.now();
    countdownState.targetEndTime = Date.now() + (dur * 1000);

    if (options && typeof options === 'object') {
        if (options.title !== undefined) countdownState.title = options.title;
        if (options.subtitle !== undefined) countdownState.subtitle = options.subtitle;
        if (options.finalMessage !== undefined) countdownState.finalMessage = options.finalMessage;
        if (options.theme !== undefined) countdownState.theme = options.theme;
        if (options.autoDismissSec !== undefined) countdownState.autoDismissSec = parseInt(options.autoDismissSec, 10) || 0;
    } else {
        var titleVal = $('#cdInputTitulo').val();
        var subtitleVal = $('#cdInputSubtitulo').val();
        var finalMsgVal = $('#cdInputFinalMsg').val();
        var themeVal = $('#cdSelectTheme').val();
        var dismissVal = $('#cdAutoDismissSec').val();

        if (titleVal) countdownState.title = titleVal;
        if (subtitleVal) countdownState.subtitle = subtitleVal;
        if (finalMsgVal) countdownState.finalMessage = finalMsgVal;
        if (themeVal) countdownState.theme = themeVal;
        if (dismissVal !== undefined && dismissVal !== null) {
            countdownState.autoDismissSec = parseInt(dismissVal, 10) || 0;
        }
    }

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(tickCountdown, 250);

    sincronizarCountdownTelao(true);
}

function pausarRetomarCountdown() {
    if (!countdownState.active) return;

    if (countdownState.paused) {
        // Retomar contagem
        countdownState.paused = false;
        countdownState.targetEndTime = Date.now() + (countdownState.remainingSec * 1000);
    } else {
        // Pausar contagem
        var remaining = Math.max(0, Math.ceil((countdownState.targetEndTime - Date.now()) / 1000));
        countdownState.remainingSec = remaining;
        countdownState.targetEndTime = 0;
        countdownState.paused = true;
    }

    sincronizarCountdownTelao(true);
}

function ajustarTempoCountdown(deltaSegundos) {
    if (!countdownState.active) return;
    var delta = parseInt(deltaSegundos, 10) || 0;
    if (delta === 0) return;

    if (countdownAutoDismissTimeout) {
        clearTimeout(countdownAutoDismissTimeout);
        countdownAutoDismissTimeout = null;
    }

    if (countdownState.paused) {
        countdownState.remainingSec = Math.max(0, countdownState.remainingSec + delta);
        countdownState.totalSec = Math.max(countdownState.totalSec, countdownState.remainingSec);
        if (countdownState.remainingSec > 0) countdownState.isComplete = false;
    } else {
        var now = Date.now();
        var currentRemaining = Math.max(0, Math.ceil((countdownState.targetEndTime - now) / 1000));
        var newRemaining = Math.max(0, currentRemaining + delta);
        countdownState.remainingSec = newRemaining;
        countdownState.totalSec = Math.max(countdownState.totalSec, newRemaining);
        countdownState.targetEndTime = now + (newRemaining * 1000);
        if (newRemaining > 0) countdownState.isComplete = false;
    }

    sincronizarCountdownTelao(true);
}

function pararCountdown() {
    if (countdownAutoDismissTimeout) {
        clearTimeout(countdownAutoDismissTimeout);
        countdownAutoDismissTimeout = null;
    }
    if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
    }

    countdownState.active = false;
    countdownState.paused = false;
    countdownState.isComplete = false;
    countdownState.targetEndTime = 0;

    sincronizarCountdownTelao(true);
}

function tickCountdown() {
    if (!countdownState.active) {
        if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
        atualizarUiCountdown();
        return;
    }

    if (!countdownState.paused) {
        var msRestantes = countdownState.targetEndTime - Date.now();
        var secRestantes = Math.max(0, Math.ceil(msRestantes / 1000));
        countdownState.remainingSec = secRestantes;

        if (secRestantes <= 0 && !countdownState.isComplete) {
            countdownState.isComplete = true;
            countdownState.remainingSec = 0;
            sincronizarCountdownTelao(true);

            if (countdownState.autoDismissSec > 0 && !countdownAutoDismissTimeout) {
                countdownAutoDismissTimeout = setTimeout(function() {
                    countdownAutoDismissTimeout = null;
                    if (countdownState.active && countdownState.isComplete) {
                        pararCountdown();
                    }
                }, countdownState.autoDismissSec * 1000);
            }
            return;
        }
    }

    atualizarUiCountdown();
}

function formatarTempoMmSs(totalSegundos) {
    var s = Math.max(0, totalSegundos);
    var m = Math.floor(s / 60);
    var seg = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (seg < 10 ? '0' : '') + seg;
}

function atualizarUiCountdown() {
    var btn = $('#btnCountdown');
    var badgeNav = $('#countdownNavBadge');
    var alertBadge = $('#alertCountdownActive');
    var alertTimer = $('#alertCountdownTimer');

    var modalDigits = $('#modalCountdownDigits');
    var modalStatus = $('#modalCountdownStatusBadge');
    var modalSubtext = $('#modalCountdownSubtext');
    var btnStart = $('#cdBtnStart');
    var btnPause = $('#cdBtnPause');
    var btnStop = $('#cdBtnStop');

    var timeStr = formatarTempoMmSs(countdownState.remainingSec);

    if (countdownState.active) {
        if (btn.addClass) btn.addClass('active btn-warning text-dark').removeClass('btn-outline-warning');
        if (badgeNav.text) badgeNav.text(timeStr);
        if (badgeNav.show) badgeNav.show();
        if (alertTimer.text) alertTimer.text(timeStr + (countdownState.paused ? ' (PAUSADO)' : ''));
        if (alertBadge.show) alertBadge.show();

        if (modalDigits.text) modalDigits.text(timeStr);
        if (modalStatus.text) {
            if (countdownState.isComplete) {
                modalStatus.removeClass('badge-secondary badge-success badge-warning').addClass('badge-danger').text('ZERADO / FINALIZANDO');
            } else if (countdownState.paused) {
                modalStatus.removeClass('badge-secondary badge-success badge-danger').addClass('badge-warning').text('PAUSADO');
            } else {
                modalStatus.removeClass('badge-secondary badge-warning badge-danger').addClass('badge-success').text('EM EXECUÇÃO');
            }
        }

        if (btnStart.hide) btnStart.hide();
        if (btnPause.show) btnPause.show().html(countdownState.paused ? '<i class="fas fa-play"></i> Retomar' : '<i class="fas fa-pause"></i> Pausar');
        if (btnStop.show) btnStop.show();
    } else {
        if (btn.removeClass) btn.removeClass('active btn-warning text-dark').addClass('btn-outline-warning');
        if (badgeNav.hide) badgeNav.hide();
        if (alertBadge.hide) alertBadge.hide();

        var inputMin = (typeof $('#cdInputMinutos').val === 'function' ? parseInt($('#cdInputMinutos').val(), 10) : 0) || 0;
        var inputSec = (typeof $('#cdInputSegundos').val === 'function' ? parseInt($('#cdInputSegundos').val(), 10) : 0) || 0;
        var previewTime = formatarTempoMmSs((inputMin * 60) + inputSec);
        if (modalDigits.text) modalDigits.text(previewTime);
        if (modalStatus.text) modalStatus.removeClass('badge-success badge-warning badge-danger').addClass('badge-secondary').text('PARADO');

        if (btnStart.show) btnStart.show();
        if (btnPause.hide) btnPause.hide();
        if (btnStop.hide) btnStop.hide();
    }

    if (modalSubtext.length && countdownState.title && modalSubtext.text) {
        modalSubtext.text(countdownState.title);
    }
}

// Exposição global para chamadas remotas e testes
window.iniciarCountdown = iniciarCountdown;
window.pausarRetomarCountdown = pausarRetomarCountdown;
window.ajustarTempoCountdown = ajustarTempoCountdown;
window.pararCountdown = pararCountdown;
window.obterEstadoCountdown = obterEstadoCountdown;
window.sincronizarCountdownTelao = sincronizarCountdownTelao;

function mostrarAvisoPopUpTelao() {
    var banner = $('#bannerTelaoAuto');
    if (banner.length) {
        banner.addClass('d-flex').css('display', 'flex');
    }
}

function ocultarAvisoPopUpTelao() {
    var banner = $('#bannerTelaoAuto');
    if (banner.length) {
        banner.removeClass('d-flex').css('display', 'none');
    }
}

// Inicializa a janela do telão
function startProjection(options) {
    var opts = options || {};
    var silentOnBlock = !!opts.silentOnBlock;
    if (typeof(windowView) == 'undefined' || windowView == null || windowView.closed) {
        try {
            windowView = window.open(
                "view.html", 
                "ProjectionTelao", 
                "directories=no,titlebar=no,toolbar=no,location=no,status=no,menubar=no,scrollbars=no,channelmode=yes,fullscreen=yes,resizable=yes"
            );
        } catch(e) {
            console.error("Erro ao invocar window.open:", e);
        }
        
        if (!windowView || windowView.closed || typeof windowView.closed == 'undefined') {
            popupBloqueado = true;
            console.warn("Pop-up do telão bloqueado pelo navegador.");
            mostrarAvisoPopUpTelao();
            if (!silentOnBlock) {
                alert("Atenção: O navegador bloqueou a abertura da janela do Telão.\n\nPor favor, clique no ícone de pop-up bloqueado na barra de endereços do navegador e escolha 'Sempre permitir pop-ups para esta página'. Depois clique novamente no botão 'Abrir Telão'.");
            }
            return false;
        } else {
            popupBloqueado = false;
            ocultarAvisoPopUpTelao();
            try { windowView.opener = window; } catch(e){}
            try { windowView.focus(); } catch(e){}
            atualizarStatusTelao(true);
            setTimeout(function() {
                updateViewSlides(projecaoAtiva);
            }, 500);
        }
        updateViewSlides(projecaoAtiva);
    } else {
        ocultarAvisoPopUpTelao();
        try { windowView.focus(); } catch(e){}
        if (!telaoConnected) updateViewSlides(projecaoAtiva);
    }
    return true;
}
window.startProjection = startProjection;

function iniciarTelaoAutomatico() {
    if (telaoAutoLaunchAttempted) return false;
    telaoAutoLaunchAttempted = true;
    if (telaoConnected || (windowView && !windowView.closed)) {
        ocultarAvisoPopUpTelao();
        updateViewSlides(projecaoAtiva);
        return true;
    }
    return startProjection({ silentOnBlock: true });
}
window.iniciarTelaoAutomatico = iniciarTelaoAutomatico;

function toggleFullScreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.log(`Erro ao ativar tela cheia: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
}

// Retorna atributo data-background correspondente ao tipo de slide (1: Tela Padrão, 2: Louvores, 3: Bíblia)
function getBackgroundForSection(id) {
    var resp = "";
    if (typeof configuracoes !== 'undefined' && configuracoes && configuracoes.backgrounds && Array.isArray(configuracoes.backgrounds)) {
        for (var i = 0; i < configuracoes.backgrounds.length; i++) {
            var bg = configuracoes.backgrounds[i];
            if (bg.id == id) {
                if (bg.type == 1) { // Imagem / Vídeo
                    var isVid = (bg.media_type === "video" || (typeof isVideoFile === 'function' && isVideoFile(bg.image_file)));
                    var formatted = (typeof formatMediaUrl === 'function') ? formatMediaUrl(bg.image_file) : (bg.image_file || "");
                    if (isVid) {
                        return ' data-background-video="' + formatted + '" data-background-video-loop data-background-video-muted';
                    } else if (formatted) {
                        return ' data-background="' + formatted + '" data-background-image="' + formatted + '"';
                    }
                } else if (bg.type == 2) { // Cor
                    return ' data-background="' + (bg.color || "#000000") + '"';
                }
            }
        }
    }
    
    // Fallbacks padrão caso ainda não inicializado
    if (id === 1) return ' data-background="imagens/fundo.jpg"';
    if (id === 2) return '';
    if (id === 3) return ' data-background="imagens/madeira_bg.jpg"';
    return resp;
}
window.getBackgroundForSection = getBackgroundForSection;

// Salva fundos personalizados e limites estritos para backgrounds
async function salvarFundosPersonalizados() {
    var fundos = configuracoes.fundosPersonalizados || [];
    
    async function processarArquivoFundo(inputEl) {
        if (!inputEl || !inputEl.files || !inputEl.files[0]) return null;
        var file = inputEl.files[0];

        if (!isFormatoPermitido(file.name, file.type)) {
            alert("Formato não suportado para o fundo (" + file.name + "). Os formatos permitidos são: MP4, AVI, JPG, JPEG, PNG, GIF, WEBP.");
            return null;
        }

        var isVid = isVideoFile(file.name) || (file.type && file.type.startsWith("video/"));

        // Limitações restritas apenas para fundos contínuos do Reveal.js (10 MB e 30s)
        if (isVid) {
            if (file.size > 10 * 1024 * 1024) {
                alert("O vídeo de fundo (" + file.name + ") excede o limite máximo permitido de 10 MB para planos de fundo contínuos.");
                return null;
            }
            try {
                var duracao = await new Promise((resolve) => {
                    var vTest = document.createElement('video');
                    var tUrl = URL.createObjectURL(file);
                    var cleanUp = function(dur) {
                        try { window.URL.revokeObjectURL(tUrl); } catch(e) {}
                        vTest.onloadedmetadata = null;
                        vTest.onerror = null;
                        vTest.removeAttribute('src');
                        try { vTest.load(); } catch(e) {}
                        resolve(dur);
                    };
                    vTest.preload = 'metadata';
                    vTest.onloadedmetadata = function() { cleanUp(vTest.duration); };
                    vTest.onerror = function() { cleanUp(0); };
                    vTest.src = tUrl;
                });
                if (duracao > 30) {
                    alert("O vídeo de fundo (" + file.name + ") possui " + Math.round(duracao) + "s, excedendo o limite de 30 segundos permitido para planos de fundo.");
                    return null;
                }
            } catch(e){}
        }

        var fid = "fundo_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
        if (typeof purgarCacheExcedenteSeNecessario === 'function') purgarCacheExcedenteSeNecessario();
        var typedBlob = garantirBlobComMimeType(file, file.name);
        rawBlobsCache[fid] = typedBlob;
        var blobUrl = URL.createObjectURL(typedBlob);
        mediaBlobUrls[fid] = blobUrl;
        if (typeof registrarUsoBlob === 'function') registrarUsoBlob(fid);

        try {
            await MediaDB.init();
            await MediaDB.save(fid, typedBlob);
        } catch(e){}

        var novoFundo = {
            id: fid,
            name: file.name.replace(/\.[^/.]+$/, ""),
            fileName: file.name,
            type: isVid ? "video" : "image",
            src: blobUrl
        };
        fundos.push(novoFundo);
        return novoFundo;
    }

    var f1 = await processarArquivoFundo(document.getElementById('inputFundoTelaPadrao'));
    var f2 = await processarArquivoFundo(document.getElementById('inputFundoLouvores'));
    var f3 = await processarArquivoFundo(document.getElementById('inputFundoBiblia'));

    configuracoes.telaPadraoTipo = $('#selectTipoTelaPadrao').val();
    if (f1) configuracoes.telaPadraoMidia = f1.src;
    else if (configuracoes.telaPadraoTipo === 'imagem' || configuracoes.telaPadraoTipo === 'video') {
        configuracoes.telaPadraoMidia = $('#selectMidiaTelaPadrao').val() || configuracoes.telaPadraoMidia;
    }

    configuracoes.louvoresTipo = $('#selectTipoLouvores').val();
    if (f2) configuracoes.louvoresMidia = f2.src;
    else if (configuracoes.louvoresTipo === 'imagem' || configuracoes.louvoresTipo === 'video') {
        configuracoes.louvoresMidia = $('#selectMidiaLouvores').val() || configuracoes.louvoresMidia;
    }

    configuracoes.bibliaTipo = $('#selectTipoBiblia').val();
    if (f3) configuracoes.bibliaMidia = f3.src;
    else if (configuracoes.bibliaTipo === 'imagem' || configuracoes.bibliaTipo === 'video') {
        configuracoes.bibliaMidia = $('#selectMidiaBiblia').val() || configuracoes.bibliaMidia;
    }

    configuracoes.fundosPersonalizados = fundos;
    try { localStorage.setItem('configuracoes', JSON.stringify(configuracoes)); } catch(e){}

    atualizarSelectsBackground();
    generateLiveList();
    $('#modalFundos').modal('hide');
}

function atualizarSelectsBackground() {
    var fundos = configuracoes.fundosPersonalizados || [];
    var optionsHtml = '<option value="">(Selecione uma mídia adicionada)</option>';
    fundos.forEach(function(f) {
        optionsHtml += '<option value="' + f.src + '">' + (f.type === 'video' ? '🎬 ' : '🖼️ ') + f.name + '</option>';
    });

    $('#selectMidiaTelaPadrao, #selectMidiaLouvores, #selectMidiaBiblia').html(optionsHtml);

    if (configuracoes.telaPadraoTipo) $('#selectTipoTelaPadrao').val(configuracoes.telaPadraoTipo);
    if (configuracoes.telaPadraoMidia) $('#selectMidiaTelaPadrao').val(configuracoes.telaPadraoMidia);
    if (configuracoes.louvoresTipo) $('#selectTipoLouvores').val(configuracoes.louvoresTipo);
    if (configuracoes.louvoresMidia) $('#selectMidiaLouvores').val(configuracoes.louvoresMidia);
    if (configuracoes.bibliaTipo) $('#selectTipoBiblia').val(configuracoes.bibliaTipo);
    if (configuracoes.bibliaMidia) $('#selectMidiaBiblia').val(configuracoes.bibliaMidia);

    toggleSelectMidia($('#selectTipoTelaPadrao'), '#divMidiaTelaPadrao');
    toggleSelectMidia($('#selectTipoLouvores'), '#divMidiaLouvores');
    toggleSelectMidia($('#selectTipoBiblia'), '#divMidiaBiblia');
}

function toggleSelectMidia(selectEl, divSelector) {
    var val = selectEl.val();
    if (val === 'imagem' || val === 'video') {
        $(divSelector).show();
    } else {
        $(divSelector).hide();
    }
}

var lastTelaoVideoSyncAt = 0;
var videoControlCmdSeq = 0;

function formatarTempoVideo(sec) {
    var total = Math.floor(Math.max(0, Number(sec) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var mm = (h > 0 && m < 10) ? ('0' + m) : (m < 10 ? '0' + m : '' + m);
    var ss = s < 10 ? '0' + s : '' + s;
    return h > 0 ? (h + ':' + mm + ':' + ss) : (mm + ':' + ss);
}

function definirEstadoBotaoPlayPause(btnEl, paused) {
    if (!btnEl) return;
    if (paused) {
        btnEl.classList.remove('btn-warning');
        btnEl.classList.add('btn-primary');
        btnEl.innerHTML = '<i class="fas fa-play"></i>';
        btnEl.title = 'Reproduzir';
    } else {
        btnEl.classList.remove('btn-primary');
        btnEl.classList.add('btn-warning');
        btnEl.innerHTML = '<i class="fas fa-pause"></i>';
        btnEl.title = 'Pausar';
    }
}

function atualizarControlesVideoPainel(state) {
    if (!state) return;
    var rows = document.querySelectorAll('#livesongs tr[data-video-row="true"]');
    if (!rows || rows.length === 0) return;

    var targetIdx = (typeof state.slideIndex === 'number') ? state.slideIndex : projecaoAtiva;
    rows.forEach(function(row) {
        var rIdx = parseInt(row.getAttribute('data-id'), 10);
        var rMid = row.getAttribute('data-media-id') || '';
        var isTarget = (rIdx === targetIdx) || (rIdx === projecaoAtiva && state.mediaId && state.mediaId === rMid);
        var btnToggle = row.querySelector('.btn-vid-toggle');

        if (!isTarget) {
            definirEstadoBotaoPlayPause(btnToggle, true);
            return;
        }

        definirEstadoBotaoPlayPause(btnToggle, !!state.paused);
        var slider = row.querySelector('.vid-progress-slider');
        var label = row.querySelector('.vid-time-label');
        var dur = (state.duration && isFinite(state.duration) && state.duration > 0)
            ? state.duration
            : (slider ? (parseFloat(slider.max) || 0) : 0);
        var cur = Math.max(0, Number(state.currentTime) || 0);

        if (slider && slider.dataset.dragging !== 'true') {
            if (dur > 0) slider.max = dur;
            slider.value = dur > 0 ? Math.min(dur, cur) : cur;
        }
        if (label && (!slider || slider.dataset.dragging !== 'true')) {
            label.textContent = formatarTempoVideo(cur) + ' / ' + formatarTempoVideo(dur);
        }
    });
    if (typeof window.notificarEstadoRemoto === 'function') window.notificarEstadoRemoto(true);
}

function enviarComandoControleVideo(slideId, command, value) {
    var mudouSlide = (projecaoAtiva !== slideId);
    var resolvedCmd = (mudouSlide && command === 'toggle') ? 'play' : command;
    if (mudouSlide) {
        projecaoAtiva = slideId;
        mudaProjecaoAtiva();
    }
    var rowEl = document.querySelector('#livesongs tr[data-id="' + slideId + '"]');
    var mediaId = rowEl ? (rowEl.getAttribute('data-media-id') || '') : '';
    var payload = {
        cmdId: ++videoControlCmdSeq,
        slideIndex: slideId,
        mediaId: mediaId,
        command: resolvedCmd,
        value: value
    };
    if (mudouSlide) {
        setTimeout(function() {
            broadcastCommand('VIDEO_CONTROL', payload);
        }, 120);
    } else {
        broadcastCommand('VIDEO_CONTROL', payload);
    }
}

// ==========================================
// RASTREAMENTO SEMÂNTICO E RESOLUÇÃO DE SLIDES
// ==========================================
function obterInfoSlideAtivo(slideIdx) {
    if (typeof slideIdx !== 'number' || slideIdx <= 0 || !Array.isArray(projecao) || projecao.length === 0) {
        return { isTelaPadraoGlobal: true };
    }
    var currentSlide = 1;
    for (var i = 0; i < projecao.length; i++) {
        var item = projecao[i];
        var itemCount = 0;
        if (item.type === "s") {
            if (typeof dados !== 'undefined' && dados && dados[item.folderId] && dados[item.folderId].songs && dados[item.folderId].songs[item.id]) {
                var sObj = dados[item.folderId].songs[item.id];
                if (Array.isArray(sObj.slides) && sObj.slides.length > 0) {
                    itemCount = sObj.slides.length;
                } else {
                    var content = sObj.content || "";
                    itemCount = content ? content.split("\n\n").length : 1;
                }
            }
        } else if (item.type === "b") {
            itemCount = Math.max(0, (item.to - item.from + 1));
        } else if (item.type === "i" || item.type === "w") {
            itemCount = 1;
        }

        var itemTotalSlides = itemCount + 1; // Estrofes/versículos + tela padrão intermediária
        if (slideIdx >= currentSlide && slideIdx < currentSlide + itemTotalSlides) {
            var subOffset = slideIdx - currentSlide;
            var isEndPadrao = (subOffset === itemCount);
            return {
                queueIndex: i,
                itemRef: item,
                subOffset: subOffset,
                isEndPadrao: isEndPadrao,
                isTelaPadraoGlobal: false
            };
        }
        currentSlide += itemTotalSlides;
    }
    return { isTelaPadraoGlobal: true };
}

function resolverNovoSlideAtivo(activeInfo) {
    if (!activeInfo || activeInfo.isTelaPadraoGlobal || !activeInfo.itemRef || !Array.isArray(projecao) || projecao.length === 0) {
        return 0;
    }
    var currentSlide = 1;
    for (var i = 0; i < projecao.length; i++) {
        var item = projecao[i];
        var itemCount = 0;
        if (item.type === "s") {
            if (typeof dados !== 'undefined' && dados && dados[item.folderId] && dados[item.folderId].songs && dados[item.folderId].songs[item.id]) {
                var sObj2 = dados[item.folderId].songs[item.id];
                if (Array.isArray(sObj2.slides) && sObj2.slides.length > 0) {
                    itemCount = sObj2.slides.length;
                } else {
                    var content = sObj2.content || "";
                    itemCount = content ? content.split("\n\n").length : 1;
                }
            }
        } else if (item.type === "b") {
            itemCount = Math.max(0, (item.to - item.from + 1));
        } else if (item.type === "i" || item.type === "w") {
            itemCount = 1;
        }

        var itemTotalSlides = itemCount + 1;
        if (item === activeInfo.itemRef) {
            if (activeInfo.isEndPadrao) {
                return currentSlide + itemCount;
            }
            var targetSub = Math.min(activeInfo.subOffset, Math.max(0, itemCount - 1));
            return currentSlide + targetSub;
        }
        currentSlide += itemTotalSlides;
    }
    return 0;
}

function removerItemDaProjecao(index) {
    if (isNaN(index) || index < 0 || !Array.isArray(projecao) || index >= projecao.length) return;
    var activeInfo = obterInfoSlideAtivo(projecaoAtiva);
    projecao.splice(index, 1);
    if (projecao.length === 0) {
        projecaoAtiva = 0;
    }
    reloadProjectionList(activeInfo);
    if (typeof window.limparCacheMidiasInativas === 'function') {
        window.limparCacheMidiasInativas();
    }
}

if (typeof window !== 'undefined') {
    window.obterInfoSlideAtivo = obterInfoSlideAtivo;
    window.resolverNovoSlideAtivo = resolverNovoSlideAtivo;
    window.removerItemDaProjecao = removerItemDaProjecao;
}

// ==========================================
// MOTOR DE CONSTRUÇÃO DE SLIDES LITÚRGICOS
// ==========================================
function generateLiveList(activeInfoPreset){ 
    window.slidesVersion = (window.slidesVersion || 0) + 1;
    var activeInfo = activeInfoPreset || (typeof obterInfoSlideAtivo === 'function' ? obterInfoSlideAtivo(projecaoAtiva) : null);
    var telaPadraoPainel = '<td>Tela Padrão</td><td></td>';
    // Libera decodificadores de miniatura de vídeo antes de reconstruir a tabela
    document.querySelectorAll('#livesongs video').forEach(function(v) {
        try { v.pause(); v.removeAttribute('src'); } catch(e){}
    });
    $("#livesongs tbody").html(""); 
    $('#livesongs tbody').append('<tr data-id="0">'+telaPadraoPainel+'</tr>');
    viewSlides="<section"+getBackgroundForSection(1)+telaPadrao;
    var f = 1;
    
    $.each(projecao, function(i, item) { 
        if(item.type == "s"){
            if (!dados || !dados[item.folderId] || !dados[item.folderId].songs || !dados[item.folderId].songs[item.id]) {
                console.warn("Louvor órfão ou inválido ignorado na fila de projeção:", item);
                return; // Ignora item órfão ou inválido
            }
            var songObj = dados[item.folderId].songs[item.id];
            if (!Array.isArray(songObj.slides) && !songObj.content) {
                $('#livesongs tbody').append('<tr data-id="'+f+'"><td>'+songObj.title+'</td><td><em>Carregando slides...</em></td></tr>');
                $("#projections tbody tr[data-id='"+i+"'] td:first-child").attr("data-goto", f);
                viewSlides+="<section"+getBackgroundForSection(2)+">\n<p>Carregando...</p>\n</section>\n";
                f++;
                if (!songObj._loadingSlides && typeof HymnDB !== 'undefined') {
                    songObj._loadingSlides = true;
                    HymnDB.ensureSongLoaded(songObj).then(function() {
                        songObj._loadingSlides = false;
                        if (typeof reloadProjectionList === 'function') reloadProjectionList();
                    });
                }
                $('#livesongs tbody').append('<tr data-id="'+f+'">'+telaPadraoPainel+'</tr>');
                f++;
                viewSlides+="<section"+getBackgroundForSection(1)+telaPadrao;
                return;
            }

            var slidesArr = Array.isArray(songObj.slides)
                ? songObj.slides
                : songObj.content.split("\n\n").map(function(estrofe) {
                    return { role: 'verse', label: '', rawText: estrofe.replace(/<[^>]+>/g, ''), renderedHtml: estrofe.replace(/\n/g, '<br>'), annotations: [], _legacyRaw: estrofe };
                });

            var cssEscTitle = function(str) {
                return String(str || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            };

            $.each(slidesArr, function(j, slideObj) { 
                var hasStructured = Array.isArray(songObj.slides);
                var innerHtml = hasStructured
                    ? (slideObj.renderedHtml || (typeof construirHtmlSlideEstruturado === 'function' ? construirHtmlSlideEstruturado(slideObj) : ''))
                    : slideObj._legacyRaw.replace(/\n/g, "<br>");
                var isRichSlide = (slideObj.role === 'rich') || (innerHtml && innerHtml.indexOf('rich-slide-canvas') !== -1);

                // Conteúdo legível para a lista Ao Vivo (#livesongs) com tags visuais de gráficos/papel
                var textoPainel = hasStructured
                    ? String(slideObj.rawText || '').replace(/\n/g, '<br>')
                    : slideObj._legacyRaw.replace(/\n/g, '<br>');
                var badgesHtml = '';
                if (isRichSlide) {
                    badgesHtml += '<span class="badge badge-info mr-1"><i class="fas fa-film"></i> CIA Animado</span>';
                } else if (slideObj.role === 'chorus' && !/^CORO\b/i.test(String(slideObj.rawText || ''))) {
                    badgesHtml += '<span class="badge badge-warning text-dark mr-1">CORO</span>';
                } else if (slideObj.role === 'final' && !/^FINAL\b/i.test(String(slideObj.rawText || ''))) {
                    badgesHtml += '<span class="badge badge-danger mr-1">FINAL</span>';
                }
                if (Array.isArray(slideObj.annotations) && slideObj.annotations.length > 0) {
                    slideObj.annotations.forEach(function(ann) {
                        badgesHtml += '<span class="badge badge-info mr-1">} ' + String(ann.label || ann.kind || 'BIS').toUpperCase() + '</span>';
                    });
                }
                $('#livesongs tbody').append('<tr data-id="'+f+'"><td>'+songObj.title+'</td><td>'+badgesHtml + (textoPainel || '<em class="text-muted">(Slide gráfico)</em>')+'</td></tr>');

                if (j == 0) {
                    $("#projections tbody tr[data-id='"+i+"'] td:first-child").attr("data-goto", f);
                }

                if (isRichSlide) {
                    var safeTitleAttr = String(songObj.title || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
                    viewSlides += "<section class=\"rich-cia-section\" data-rich-slide=\"true\" data-song-title=\"" + safeTitleAttr + "\" data-background=\"#000000\">\n" + innerHtml + "\n</section>\n";
                    f++;
                    return;
                }
                
                // Normaliza contagem de caracteres sem tags litúrgicas para não diminuir indevidamente a fonte
                var basePlain = slideObj.rawText !== undefined ? String(slideObj.rawText) : String(slideObj._legacyRaw || '');
                var textoLimpo = basePlain.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
                var textoSemRotulos = textoLimpo.replace(/^(CORO|FINAL:?|REFRÃO:?)\s*/i, '').trim();
                let charCount = textoSemRotulos.length;

                var linhasVisiveis = basePlain.split(/\r?\n|<br\s*\/?>/i).filter(function(l) { return l.replace(/<[^>]+>/g, '').trim().length > 0; });
                let totalLinhas = linhasVisiveis.length;

                let fontSizePercent = 100;
                if (charCount > 380 || totalLinhas >= 8) fontSizePercent = 80;
                else if (charCount > 280 || totalLinhas >= 7) fontSizePercent = 88;
                else if (charCount > 200 || totalLinhas >= 6) fontSizePercent = 94;
                else fontSizePercent = 100;
                
                var estrofeFormatada;
                if (hasStructured && innerHtml.indexOf('verse-container') !== -1) {
                    estrofeFormatada = innerHtml.replace('<div class="verse-container">', `<div class="verse-container" style="font-size: ${fontSizePercent}%; height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; width: 100%;">`);
                } else {
                    estrofeFormatada = `<div class="verse-container" style="font-size: ${fontSizePercent}%; height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; width: 100%;"><div class="verse-text" style="max-width: 95%; line-height: 1.25;">${innerHtml}</div></div>`;
                }

                var fimState = "";
                var fimStyle = "";
                if(j+1 == slidesArr.length){
                    fimState = " showfim";
                    fimStyle = "<style>.showfim footer{ display: block; }</style>\n" 
                } 
                if(j == 0){
                    if(songObj.title.length > 32){
                        var titulodividido = songObj.title.split(" ");
                        var indexDivision = Math.round(titulodividido.length/2);
                        var part1 = cssEscTitle(titulodividido.slice(0, indexDivision + 1).join(" "));
                        var part2 = cssEscTitle(titulodividido.slice(indexDivision + 1).join(" "));
                        viewSlides+="<section"+getBackgroundForSection(2)+" data-state=\"showtitle"+item.folderId+"_"+item.id+fimState+"\">\n<style>\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle2 #titulo:before { content: \""+part1+"\"; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle2 #titulo:after { content: \""+part2+"\"; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle2{ display: table; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle2 #titulo{ display: table; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle2 #logo{ display: table; }</style>\n"+fimStyle; 
                    } else {
                        viewSlides+="<section"+getBackgroundForSection(2)+" data-state=\"showtitle"+item.folderId+"_"+item.id+fimState+"\">\n<style>\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle #titulo:after { content: \""+cssEscTitle(songObj.title)+"\"; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle{ display: table; }\n.showtitle"+item.folderId+"_"+item.id+" header.winetitle #logo{ display: table; }</style>\n"+fimStyle;
                    } 
                } else {
                    viewSlides+="<section"+getBackgroundForSection(2)+" data-state=\"showlogo"+item.folderId+"_"+item.id+"_"+j+fimState+"\" data-background-transition=\"none\">\n<style>\n.showlogo"+item.folderId+"_"+item.id+"_"+j+" header.whitelogo{ display: block; }\n.showlogo"+item.folderId+"_"+item.id+"_"+j+" header.whitelogo #logo{ display: block; }</style>\n"+fimStyle;
                }
                
                viewSlides+=estrofeFormatada+"\n</section>\n";
                f++;
            });
            $('#livesongs tbody').append('<tr data-id="'+f+'">'+telaPadraoPainel+'</tr>');
            f++;
            viewSlides+="<section"+getBackgroundForSection(1)+telaPadrao;
        }
        
        if(item.type == "b"){
            $("#projections tbody tr[data-id='"+i+"'] td:first-child").attr("data-goto", f);
            var bibleData = (item.version && typeof obterBaseBiblicaPorVersao === 'function')
                ? (obterBaseBiblicaPorVersao(item.version) || (typeof bible !== 'undefined' ? bible : null))
                : (typeof bible !== 'undefined' ? bible : null);
            if (bibleData && bibleData[item.b] && bibleData[item.b].chapters && bibleData[item.b].chapters[item.c]) {
                for (var vIdx = item.from; vIdx <= item.to; vIdx++) {
                    var label = bibleData[item.b].name+" "+(item.c+1)+":"+(vIdx+1)+(item.version ? (" (" + String(item.version).toUpperCase() + ")") : "");
                    var scripture = bibleData[item.b].chapters[item.c][vIdx];
                    var refverse = "b"+item.b+"c"+item.c+"v"+vIdx;
                    $('#livesongs tbody').append('<tr data-id="'+f+'" class="row-scripture"><td class="scripture-label">'+label+'</td><td class="scripture-text">'+scripture+'</td></tr>');
                    viewSlides+="<section"+getBackgroundForSection(3)+" data-state=\"scriptures "+refverse+"\" data-background-transition=\"none\">\n<style>\n."+refverse+" footer.scripturetitle small:after{ content: \""+label+"\"; }\n."+refverse+" footer.scripturetitle{ display: block; }\n</style>\n<p>"+scripture+"</p>\n</section>\n";
                    f++;
                }
            } else {
                $('#livesongs tbody').append('<tr data-id="'+f+'" class="row-scripture"><td class="scripture-label">Texto Bíblico</td><td class="scripture-text">Carregando Bíblia...</td></tr>');
                viewSlides+="<section"+getBackgroundForSection(3)+">\n<p>Carregando Texto Bíblico...</p>\n</section>\n";
                f++;
            }
            $('#livesongs tbody').append('<tr data-id="'+f+'">'+telaPadraoPainel+'</tr>');
            f++;
            viewSlides+="<section"+getBackgroundForSection(1)+telaPadrao; 
        }
        
        if(item.type == "i"){
            var media = item.mediaItem || (item.folderId >= 0 && dados[item.folderId] && dados[item.folderId].media ? dados[item.folderId].media[item.id] : imagens[item.id]);
            var mediaSrc = resolverUrlMidiaSync(media);
            var mediaName = media ? (media.name || "Mídia") : "Mídia";
            var isVid = media ? (media.type === "video" || isVideoFile(mediaSrc) || isVideoFile(media.fileName)) : false;

            $("#projections tbody tr[data-id='"+i+"'] td:first-child").attr("data-goto", f);
            
            var escAttr = function(val) {
                return String(val || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            };
            var fileName = media ? (media.fileName || media.name || "") : "";
            var mediaId = (media && media.id) ? media.id : ("media_fallback_" + i + "_" + fileName.replace(/\W/g, ""));
            var attrId = escAttr(mediaId);
            var attrName = escAttr(fileName);
            var attrSrc = escAttr(mediaSrc);

            if (!mediaSrc && media && !media._resolvingMediaUrl && typeof resolverUrlMidia === 'function') {
                media._resolvingMediaUrl = true;
                (function(mRef) {
                    resolverUrlMidia(mRef).then(function(resolvedU) {
                        mRef._resolvingMediaUrl = false;
                        if (resolvedU && resolvedU !== mediaSrc) {
                            mRef.src = resolvedU;
                            if (typeof generateLiveList === 'function') generateLiveList(activeInfo);
                        }
                    }).catch(function() { mRef._resolvingMediaUrl = false; });
                })(media);
            }

            if (isVid) {
                var videoSrcAttr = attrSrc ? (' src="' + attrSrc + '"') : '';
                var controlsHtml =
                    '<div class="d-flex align-items-center" style="gap: 10px;">' +
                        '<video class="thumb-video-preview" style="max-height: 70px; max-width: 120px; min-width: 90px; object-fit: contain; border-radius: 4px; background: #000;"' + videoSrcAttr + ' muted preload="metadata"></video>' +
                        '<div class="video-ctrl-box flex-grow-1" data-slide-id="'+f+'" data-media-id="'+attrId+'" style="min-width: 210px;">' +
                            '<div class="d-flex align-items-center flex-wrap mb-1" style="gap: 4px;">' +
                                '<button type="button" class="btn btn-sm btn-primary btn-vid-toggle" title="Reproduzir"><i class="fas fa-play"></i></button>' +
                                '<button type="button" class="btn btn-sm btn-secondary btn-vid-restart" title="Reiniciar do início"><i class="fas fa-redo-alt"></i></button>' +
                                '<button type="button" class="btn btn-sm btn-secondary btn-vid-back10" title="Retroceder 10 segundos"><i class="fas fa-backward"></i> 10s</button>' +
                                '<button type="button" class="btn btn-sm btn-secondary btn-vid-fwd10" title="Avançar 10 segundos">10s <i class="fas fa-forward"></i></button>' +
                                '<span class="ml-auto font-weight-bold vid-time-label" style="font-size: 0.82rem; font-family: monospace; white-space: nowrap;">00:00 / 00:00</span>' +
                            '</div>' +
                            '<input type="range" class="custom-range vid-progress-slider" min="0" max="100" step="0.1" value="0" style="width: 100%; cursor: pointer;">' +
                        '</div>' +
                    '</div>';
                $('#livesongs tbody').append('<tr data-id="'+f+'" data-video-row="true" data-media-id="'+attrId+'"><td><i class="fas fa-video text-info"></i>&nbsp;'+mediaName+'</td><td>'+controlsHtml+'</td></tr>');
                viewSlides+="<section data-background=\"#000000\" data-media-slide=\"true\" data-media-type=\"video\" data-media-id=\""+attrId+"\" data-file-name=\""+attrName+"\" data-media-src=\""+attrSrc+"\"></section>\n";
            } else {
                $('#livesongs tbody').append('<tr data-id="'+f+'"><td><i class="fas fa-image text-warning"></i>&nbsp;'+mediaName+'</td><td><img class="responsive-img" src="'+mediaSrc+'" style="max-height: 80px; max-width: 130px; object-fit: contain; border-radius: 4px;"></td></tr>');
                viewSlides+="<section data-background=\"#000000\" data-media-slide=\"true\" data-media-type=\"image\" data-media-id=\""+attrId+"\" data-file-name=\""+attrName+"\" data-media-src=\""+attrSrc+"\"></section>\n";
            }

            f++;
            $('#livesongs tbody').append('<tr data-id="'+f+'">'+telaPadraoPainel+'</tr>');
            f++;
            viewSlides+="<section"+getBackgroundForSection(1)+telaPadrao; 
        }

        if(item.type == "w"){
            var aviso = item.warningItem || (item.folderId >= 0 && dados[item.folderId] && dados[item.folderId].warnings ? dados[item.folderId].warnings[item.id] : avisos[item.id]);
            var avisoName = aviso ? (aviso.name || "Aviso") : "Aviso";
            var avisoTitle = (aviso && aviso.warning && aviso.warning.content) ? aviso.warning.content.title : (aviso ? aviso.title : "Aviso");
            var avisoBody = (aviso && aviso.warning && aviso.warning.content) ? aviso.warning.content.body : (aviso ? aviso.body : "");
            var avisoBodyHtml = converterTextoParaHtmlAviso(avisoBody);

            $("#projections tbody tr[data-id='"+i+"'] td:first-child").attr("data-goto", f);
            $('#livesongs tbody').append('<tr data-id="'+f+'"><td><i class="fas fa-exclamation-triangle text-warning"></i>&nbsp;'+avisoName+'</td><td><strong>'+avisoTitle+'</strong><br>'+avisoBodyHtml+'</td></tr>');
            viewSlides+="<section data-background=\"imagens/madeira_bg.jpg\">\n<table class=\"reveal warning-table\">\n<tr height=\"10vh\">\n<td class=\"warning-title\" width=\"80%\">"+avisoTitle+"</td>\n<td width=\"20%\"><div id=\"fancypart\" class=\"warning-logo\"><i class=\"icon-logo_bold\"></i></div></td>\n</tr>\n<tr>\n<td colspan=\"2\">\n<div style=\"display: table;\">\n<div class=\"warning-body\">"+avisoBodyHtml+"</div>\n</div>\n</td>\n</tr>\n</table>\n</section>\n";
            f++;
            $('#livesongs tbody').append('<tr data-id="'+f+'">'+telaPadraoPainel+'</tr>');
            f++;
            viewSlides+="<section"+getBackgroundForSection(1)+telaPadrao; 
        }
    });

    // Pré-carrega duração nas miniaturas de vídeo e garante mudo absoluto na lista
    document.querySelectorAll('#livesongs tr[data-video-row="true"]').forEach(function(row) {
        var thumbVid = row.querySelector('video.thumb-video-preview');
        var slider = row.querySelector('.vid-progress-slider');
        var label = row.querySelector('.vid-time-label');
        if (thumbVid) {
            thumbVid.muted = true;
            thumbVid.defaultMuted = true;
            try { thumbVid.volume = 0; } catch(e) {}
            thumbVid.addEventListener('loadedmetadata', function() {
                if (thumbVid.duration && isFinite(thumbVid.duration)) {
                    if (slider) slider.max = thumbVid.duration;
                    if (label) label.textContent = formatarTempoVideo(0) + ' / ' + formatarTempoVideo(thumbVid.duration);
                }
            });
        }
    });

    $('#livesongs > tbody > tr').click(function(e) { 
        if ($(e.target).closest('.video-ctrl-box').length > 0) return;
        projecaoAtiva = parseInt($(this).attr("data-id"));
        mudaProjecaoAtiva();
    });

    // Preserva a estrofe/slide ativo usando rastreamento semântico, impedindo retorno indesejado à tela padrão
    var novoSlideAtivo = (typeof resolverNovoSlideAtivo === 'function') ? resolverNovoSlideAtivo(activeInfo) : projecaoAtiva;
    if (typeof novoSlideAtivo === 'number' && novoSlideAtivo >= 0 && novoSlideAtivo < f) {
        projecaoAtiva = novoSlideAtivo;
    } else {
        projecaoAtiva = 0;
    }
    mudaProjecaoAtiva();
    updateViewSlides(projecaoAtiva);
}

function updateViewSlides(targetSlide){
    var slide = (typeof targetSlide === 'number') ? targetSlide : projecaoAtiva;
    broadcastCommand('RELOAD_SLIDES', { html: viewSlides, currentSlide: slide });
}

function mudaProjecaoAtiva(){ 
    $('#livesongs > tbody > tr').each(function(i, item) { 
        if($(item).attr("data-id") == projecaoAtiva){
            $(item).addClass("active");
            var sb = document.getElementById('scrollblock');
            if (sb && $('#live').hasClass('active')) {
                var offset = $(item).offset();
                var tableOffset = $('#livesongs').offset();
                if (offset && tableOffset) {
                    sb.scrollTop = Math.max(0, offset.top - tableOffset.top - 40);
                }
            }
        } else {
            $(item).removeClass("active");
            var btnT = item.querySelector ? item.querySelector('.btn-vid-toggle') : null;
            if (btnT) definirEstadoBotaoPlayPause(btnT, true);
        }
    });
    
    if (!isFrozen) {
        broadcastCommand('CHANGE_SLIDE', projecaoAtiva);
    } else {
        // Quando congelado, atualiza apenas a prévia local para preparar o próximo slide
        var iframePreview = document.getElementById('iframeProjection') || document.getElementById('viewIframe');
        if (iframePreview && iframePreview.contentWindow) {
            try {
                iframePreview.contentWindow.postMessage(JSON.stringify({
                    host: 'projection-html5',
                    function: 'CHANGE_SLIDE',
                    data: projecaoAtiva,
                    timestamp: Date.now()
                }), "*");
            } catch(e) {}
        }
    }
    if (typeof window.notificarEstadoRemoto === 'function') window.notificarEstadoRemoto(false);
}

function reloadProjectionList(activeInfoPreset){
    $('#projections tbody').html("");

    if (!Array.isArray(projecao) || projecao.length === 0) {
        $('#no-projection-msg').show();
    } else {
        $('#no-projection-msg').hide();
    }

    $.each(projecao, function(i, item) {
        var removeBtn = '<button type="button" class="btn btn-sm btn-link p-0 text-danger float-right btn-remover-projecao" data-index="'+i+'" style="cursor: pointer; line-height: 1;" title="Remover da lista"><i class="fas fa-times-circle"></i></button>';
        if(item.type == "s"){
            if (dados[item.folderId] && dados[item.folderId].songs && dados[item.folderId].songs[item.id]) {
                $('#projections tbody').append('<tr data-id="'+i+'"><td>'+dados[item.folderId].songs[item.id].title + removeBtn + '</td></tr>');
            }
        } else if(item.type == "b"){
            var bBase = (item.version && typeof obterBaseBiblicaPorVersao === 'function')
                ? (obterBaseBiblicaPorVersao(item.version) || (typeof bible !== 'undefined' ? bible : null))
                : (typeof bible !== 'undefined' ? bible : null);
            var bLabel = (bBase && bBase[item.b]) ? bBase[item.b].name : "Texto Bíblico";
            var bVerBadge = item.version ? (' <span class="badge badge-info text-uppercase">' + String(item.version).toUpperCase() + '</span>') : '';
            $('#projections tbody').append('<tr data-id="'+i+'"><td>'+bLabel+' '+(item.c+1)+':'+(item.from+1)+'-'+(item.to+1) + bVerBadge + removeBtn + '</td></tr>');
        } else if(item.type == "i"){
            var mItem = item.mediaItem || (item.folderId >= 0 && dados[item.folderId] && dados[item.folderId].media ? dados[item.folderId].media[item.id] : imagens[item.id]);
            var mName = mItem ? (mItem.name || "Mídia") : "Mídia";
            var isVid = mItem ? (mItem.type === "video" || isVideoFile(mItem.src || mItem.image || mItem.fileName)) : false;
            var iconHtml = isVid ? '<i class="fas fa-video text-info"></i> ' : '<i class="fas fa-image text-warning"></i> ';
            $('#projections tbody').append('<tr data-id="'+i+'"><td>'+iconHtml + mName + removeBtn + '</td></tr>');
        } else if(item.type == "w"){
            var wItem = item.warningItem || (item.folderId >= 0 && dados[item.folderId] && dados[item.folderId].warnings ? dados[item.folderId].warnings[item.id] : avisos[item.id]);
            var wName = wItem ? (wItem.name || "Aviso") : "Aviso";
            $('#projections tbody').append('<tr data-id="'+i+'"><td><i class="fas fa-exclamation-triangle text-warning"></i> '+wName + removeBtn + '</td></tr>');
        }
    });

    generateLiveList(activeInfoPreset);
}

// Configuração de eventos da barra de projeção e lista para projeção (delegados)
$(document).ready(function() {
    $('#projections').off('click', 'tbody > tr > td:first-child').on('click', 'tbody > tr > td:first-child', function(e) {
        if ($(e.target).closest('.btn-remover-projecao').length > 0) return;
        var gotoIdx = parseInt($(this).attr("data-goto"));
        if (!isNaN(gotoIdx)) {
            projecaoAtiva = gotoIdx;
            mudaProjecaoAtiva();
        }
    });

    $('#projections').off('click', '.btn-remover-projecao').on('click', '.btn-remover-projecao', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var index = parseInt($(this).attr('data-index'));
        if (!isNaN(index) && index >= 0 && index < projecao.length) {
            removerItemDaProjecao(index);
        }
    });

    $('#btnLaunchView, #btnTelao, #btnLaunchTelao, #btnAbrirTelaoBanner, [data-action="start-projection"]').off('click').on('click', function(e) {
        e.preventDefault();
        startProjection();
    });

    $('#btnDispensarBannerTelao').off('click').on('click', function() {
        ocultarAvisoPopUpTelao();
    });

    $("#btnLaunchObs").off('click').on('click', function(e) {
        if (e && e.preventDefault) e.preventDefault();
        windowObs = window.open("obs.html", "OBS_Projection", "width=1920,height=1080,resizable=yes");
        if (windowObs) {
            try { windowObs.opener = window; } catch(err){}
            try { windowObs.focus(); } catch(err){}
            setTimeout(function() { updateViewSlides(projecaoAtiva); }, 350);
            setTimeout(function() { updateViewSlides(projecaoAtiva); }, 900);
        }
    });

    $('#btnBlackout').off('click').on('click', function() {
        toggleBlackout();
    });

    $('#btnFreeze').off('click').on('click', function() {
        toggleFreeze();
    });

    $('#btnCountdown, #alertCountdownActive').off('click').on('click', function() {
        atualizarUiCountdown();
        $('#modalCountdown').modal('show');
    });

    $('.btn-cd-preset').off('click').on('click', function() {
        $('.btn-cd-preset').removeClass('active');
        $(this).addClass('active');
        var min = parseInt($(this).data('min'), 10) || 5;
        $('#cdInputMinutos').val(min);
        $('#cdInputSegundos').val(0);
        if (!countdownState.active) {
            atualizarUiCountdown();
        }
    });

    $('#cdInputMinutos, #cdInputSegundos').off('input change').on('input change', function() {
        if (!countdownState.active) {
            atualizarUiCountdown();
        }
    });

    $('#cdBtnStart').off('click').on('click', function() {
        iniciarCountdown();
    });

    $('#cdBtnPause').off('click').on('click', function() {
        pausarRetomarCountdown();
    });

    $('#cdBtnStop').off('click').on('click', function() {
        pararCountdown();
    });

    $('#cdBtnAdd1Min').off('click').on('click', function() {
        if (countdownState.active) {
            ajustarTempoCountdown(60);
        } else {
            var m = parseInt($('#cdInputMinutos').val(), 10) || 0;
            $('#cdInputMinutos').val(m + 1);
            atualizarUiCountdown();
        }
    });

    $('#cdBtnSub1Min').off('click').on('click', function() {
        if (countdownState.active) {
            ajustarTempoCountdown(-60);
        } else {
            var m = parseInt($('#cdInputMinutos').val(), 10) || 0;
            if (m > 0) $('#cdInputMinutos').val(m - 1);
            atualizarUiCountdown();
        }
    });

    // Controles de reprodução de vídeo na lista Ao Vivo (#livesongs)
    $('#livesongs').off('click', '.btn-vid-toggle').on('click', '.btn-vid-toggle', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var box = this.closest('.video-ctrl-box');
        if (!box) return;
        enviarComandoControleVideo(parseInt(box.getAttribute('data-slide-id'), 10), 'toggle');
    });

    $('#livesongs').off('click', '.btn-vid-restart').on('click', '.btn-vid-restart', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var box = this.closest('.video-ctrl-box');
        if (!box) return;
        enviarComandoControleVideo(parseInt(box.getAttribute('data-slide-id'), 10), 'restart');
    });

    $('#livesongs').off('click', '.btn-vid-back10').on('click', '.btn-vid-back10', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var box = this.closest('.video-ctrl-box');
        if (!box) return;
        enviarComandoControleVideo(parseInt(box.getAttribute('data-slide-id'), 10), 'seekBy', -10);
    });

    $('#livesongs').off('click', '.btn-vid-fwd10').on('click', '.btn-vid-fwd10', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var box = this.closest('.video-ctrl-box');
        if (!box) return;
        enviarComandoControleVideo(parseInt(box.getAttribute('data-slide-id'), 10), 'seekBy', 10);
    });

    $('#livesongs').off('mousedown touchstart', '.vid-progress-slider').on('mousedown touchstart', '.vid-progress-slider', function(e) {
        e.stopPropagation();
        this.dataset.dragging = 'true';
    });

    $('#livesongs').off('input', '.vid-progress-slider').on('input', '.vid-progress-slider', function(e) {
        e.stopPropagation();
        var box = this.closest('.video-ctrl-box');
        var label = box ? box.querySelector('.vid-time-label') : null;
        if (label) {
            label.textContent = formatarTempoVideo(parseFloat(this.value) || 0) + ' / ' + formatarTempoVideo(parseFloat(this.max) || 0);
        }
    });

    $('#livesongs').off('change', '.vid-progress-slider').on('change', '.vid-progress-slider', function(e) {
        e.stopPropagation();
        delete this.dataset.dragging;
        var box = this.closest('.video-ctrl-box');
        if (!box) return;
        enviarComandoControleVideo(parseInt(box.getAttribute('data-slide-id'), 10), 'seek', parseFloat(this.value) || 0);
    });

    $('#livesongs').off('mouseup touchend', '.vid-progress-slider').on('mouseup touchend', '.vid-progress-slider', function(e) {
        e.stopPropagation();
        delete this.dataset.dragging;
    });

    $('#livesongs').off('click', '.vid-progress-slider').on('click', '.vid-progress-slider', function(e) {
        e.stopPropagation();
    });

    if (typeof carregarPreferenciasVisuaisCountdown === 'function') {
        carregarPreferenciasVisuaisCountdown();
    }

    $('#cdBgImgInput').off('change').on('change', async function() {
        var file = this.files && this.files[0];
        if (!file) return;
        try {
            var dataUrl = await lerImagemCountdownComoDataUrl(file);
            countdownState.bgImageMode = 'custom';
            countdownState.bgImageSrc = dataUrl;
            await salvarPreferenciasVisuaisCountdown();
            if (countdownState.active) sincronizarCountdownTelao(true);
        } catch (err) {
            console.error("Erro ao carregar imagem de fundo da contagem:", err);
        } finally {
            this.value = '';
        }
    });

    $('#cdBgImgRemoveBtn').off('click').on('click', async function() {
        countdownState.bgImageMode = 'none';
        countdownState.bgImageSrc = '';
        await salvarPreferenciasVisuaisCountdown();
        if (countdownState.active) sincronizarCountdownTelao(true);
    });

    $('#cdBgImgDefaultBtn').off('click').on('click', async function() {
        countdownState.bgImageMode = 'default';
        countdownState.bgImageSrc = '';
        await salvarPreferenciasVisuaisCountdown();
        if (countdownState.active) sincronizarCountdownTelao(true);
    });

    $('#cdLogoImgInput').off('change').on('change', async function() {
        var file = this.files && this.files[0];
        if (!file) return;
        try {
            var dataUrl = await lerImagemCountdownComoDataUrl(file);
            countdownState.logoImageMode = 'custom';
            countdownState.logoImageSrc = dataUrl;
            await salvarPreferenciasVisuaisCountdown();
            if (countdownState.active) sincronizarCountdownTelao(true);
        } catch (err) {
            console.error("Erro ao carregar logo da contagem:", err);
        } finally {
            this.value = '';
        }
    });

    $('#cdLogoImgRemoveBtn').off('click').on('click', async function() {
        countdownState.logoImageMode = 'none';
        countdownState.logoImageSrc = '';
        await salvarPreferenciasVisuaisCountdown();
        if (countdownState.active) sincronizarCountdownTelao(true);
    });

    $('#cdLogoImgDefaultBtn').off('click').on('click', async function() {
        countdownState.logoImageMode = 'default';
        countdownState.logoImageSrc = '';
        await salvarPreferenciasVisuaisCountdown();
        if (countdownState.active) sincronizarCountdownTelao(true);
    });

    if (typeof atualizarUiCountdown === 'function') {
        atualizarUiCountdown();
    }
});

if (typeof window !== 'undefined') {
    window.normalizarTextoAviso = normalizarTextoAviso;
    window.converterTextoParaHtmlAviso = converterTextoParaHtmlAviso;
    window.ajustarAspectPreview = ajustarAspectPreview;
    window.alternarProximaProporcaoPreview = alternarProximaProporcaoPreview;
    window.restaurarAspectPreviewPadrao = restaurarAspectPreviewPadrao;
    window.iniciarCountdown = iniciarCountdown;
    window.pausarRetomarCountdown = pausarRetomarCountdown;
    window.ajustarTempoCountdown = ajustarTempoCountdown;
    window.pararCountdown = pararCountdown;
    window.obterEstadoCountdown = obterEstadoCountdown;
    window.sincronizarCountdownTelao = sincronizarCountdownTelao;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports.normalizarTextoAviso = normalizarTextoAviso;
    module.exports.converterTextoParaHtmlAviso = converterTextoParaHtmlAviso;
    module.exports.ajustarAspectPreview = ajustarAspectPreview;
    module.exports.alternarProximaProporcaoPreview = alternarProximaProporcaoPreview;
    module.exports.restaurarAspectPreviewPadrao = restaurarAspectPreviewPadrao;
    module.exports.iniciarCountdown = iniciarCountdown;
    module.exports.pausarRetomarCountdown = pausarRetomarCountdown;
    module.exports.ajustarTempoCountdown = ajustarTempoCountdown;
    module.exports.pararCountdown = pararCountdown;
    module.exports.obterEstadoCountdown = obterEstadoCountdown;
    module.exports.sincronizarCountdownTelao = sincronizarCountdownTelao;
}
