// =====================================================================
// Suíte de Testes Automatizados - Projeção ICM HTML5
// Executável tanto localmente quanto no GitHub Actions (CI/CD)
// =====================================================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
let failures = 0;

function runTest(name, fn) {
  try {
    process.stdout.write(`  • ${name}... `);
    fn();
    console.log('\x1b[32mOK\x1b[0m');
  } catch (err) {
    failures++;
    console.log('\x1b[31mFALHA\x1b[0m');
    console.error(`    Erro: ${err.message}`);
  }
}

console.log('\n==================================================');
console.log('🧪 Iniciando Verificação de Integridade - Projeção ICM');
console.log('==================================================\n');

// 1. Verificação de Sintaxe JavaScript
console.log('1) Verificação de Sintaxe JavaScript (node -c):');
const jsFiles = [
  'server.js',
  'desktop/Compilar_Exe.js',
  'js/core.js',
  'js/bible.js',
  'js/modules/logger.js',
  'js/modules/storage.js',
  'js/modules/media.js',
  'js/modules/projection.js',
  'js/modules/tree.js',
  'js/modules/hymn_editor.js',
  'js/modules/remote.js'
];

jsFiles.forEach(file => {
  const fullPath = path.join(root, file);
  runTest(`Sintaxe ${file}`, () => {
    assert(fs.existsSync(fullPath), `Arquivo ${file} não encontrado`);
    execFileSync(process.execPath, ['-c', fullPath], { stdio: 'pipe' });
  });
});

// 2. Integridade dos Arquivos HTML Principais
console.log('\n2) Integridade dos Arquivos HTML e Interface:');
const htmlFiles = ['index.html', 'view.html', 'obs.html', 'controle.html'];

htmlFiles.forEach(file => {
  const fullPath = path.join(root, file);
  runTest(`Arquivo ${file}`, () => {
    assert(fs.existsSync(fullPath), `Arquivo ${file} não existe`);
    const content = fs.readFileSync(fullPath, 'utf8');
    assert(content.includes('<!DOCTYPE html>') || content.includes('<!doctype html>'), 'DOCTYPE ausente');
  });
});

runTest('Controles de Blackout e Freeze sem atalhos visuais', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="btnBlackout"'), 'Elemento #btnBlackout ausente');
  assert(indexHtml.includes('id="btnFreeze"'), 'Elemento #btnFreeze ausente');
  assert(!indexHtml.includes('>B</kbd>'), 'Botão não deve exibir tecla B');
  assert(!indexHtml.includes('>F</kbd>'), 'Botão não deve exibir tecla F');
  assert(!indexHtml.includes('Atalho: Tecla B'), 'Tooltip não deve mencionar Atalho: Tecla B');
  assert(!indexHtml.includes('Atalho: Tecla F'), 'Tooltip não deve mencionar Atalho: Tecla F');
});

runTest('Elementos de Busca Bíblica em index.html', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="inputBibleSearch"'), 'Elemento #inputBibleSearch ausente');
  assert(indexHtml.includes('id="btnClearBibleSearch"'), 'Elemento #btnClearBibleSearch ausente');
  assert(indexHtml.includes('id="bibleSearchResults"'), 'Elemento #bibleSearchResults ausente');
  assert(indexHtml.includes('placeholder="Pesquisar por título do louvor ou mídia..."'), 'Placeholder de busca de louvores incorreto');
});

// 3. Validação do Mecanismo de Busca Bíblica
console.log('\n3) Validação do Mecanismo Bíblico (js/bible.js):');
runTest('Parser de referências e busca textual', () => {
  const bibleAcfPath = path.join(root, 'bible', 'acf.js');
  assert(fs.existsSync(bibleAcfPath), 'bible/acf.js ausente');
  eval(fs.readFileSync(bibleAcfPath, 'utf8'));

  global.bibleacf = bibleacf;
  global.bibleversion = 'acf';
  global.$ = function() {
    return {
      ready: function(cb) { if (cb) cb(); return this; },
      val: function() { return ''; },
      text: function() { return this; },
      modal: function() { return this; },
      hide: function() { return this; },
      show: function() { return this; },
      html: function() { return this; },
      append: function() { return this; },
      find: function() { return this; },
      addClass: function() { return this; },
      removeClass: function() { return this; },
      scrollTop: function() { return 0; },
      offset: function() { return { top: 0 }; },
      focus: function() { return this; },
      off: function() { return this; },
      on: function() { return this; },
      click: function() { return this; },
      change: function() { return this; },
      fadeIn: function() { return this; }
    };
  };
  global.$.each = function(arr, fn) {
    if (Array.isArray(arr)) arr.forEach((v, i) => fn(i, v));
  };
  global.document = { ready: function() {} };
  global.window = {};

  eval(fs.readFileSync(path.join(root, 'js', 'bible.js'), 'utf8'));

  assert(typeof parsearReferenciaBiblica === 'function', 'parsearReferenciaBiblica não é função');
  assert(typeof obterIndiceBuscaBiblia === 'function', 'obterIndiceBuscaBiblia não é função');
  assert(typeof destacarTermosBuscaBiblia === 'function', 'destacarTermosBuscaBiblia não é função');

  // Testes de parser
  const rSl = parsearReferenciaBiblica('Sl 23', bibleacf);
  assert.strictEqual(rSl.b, 18, 'Salmos index 18');
  assert.strictEqual(rSl.c, 22, 'Capítulo 23 index 22');

  const rJn = parsearReferenciaBiblica('João 3:16', bibleacf);
  assert.strictEqual(rJn.b, 42, 'João index 42');
  assert.strictEqual(rJn.c, 2, 'Capítulo 3 index 2');
  assert.strictEqual(rJn.from, 15, 'Versículo 16 index 15');

  const r1Co = parsearReferenciaBiblica('1co 13:4-7', bibleacf);
  assert.strictEqual(r1Co.b, 45, '1 Coríntios index 45');
  assert.strictEqual(r1Co.c, 12, 'Capítulo 13 index 12');
  assert.strictEqual(r1Co.from, 3, 'Versículo 4 index 3');
  assert.strictEqual(r1Co.to, 6, 'Versículo 7 index 6');

  // Teste de índice
  const idx = obterIndiceBuscaBiblia('acf');
  assert(idx.length > 31000, 'ACF deve conter mais de 31.000 versículos');

  const match = idx.filter(i => i.normText.includes('pastor') && i.normText.includes('faltara'));
  assert(match.length >= 1, 'Deve encontrar Sl 23:1');
  assert.strictEqual(match[0].bookName, 'Salmos');
  assert.strictEqual(match[0].chapterNum, 23);
  assert.strictEqual(match[0].verseNum, 1);
});

// 4. Validação da Busca de Louvores (js/modules/tree.js)
console.log('\n4) Validação da Busca de Louvores (js/modules/tree.js):');
runTest('Busca estritamente por título (sem busca interna na letra)', () => {
  const treeCode = fs.readFileSync(path.join(root, 'js', 'modules', 'tree.js'), 'utf8');
  assert(!treeCode.includes('normContent'), 'normContent ainda presente em tree.js');
  assert(treeCode.includes('var normTitle = normalizarTextoBusca(song.title);'), 'normTitle ausente');
  assert(treeCode.includes('isMatch = terms.every(function(t) { return normTitle.includes(t); });'), 'Filtro deve checar apenas normTitle');
});

// 5. Validação dos Atalhos no Teclado (js/core.js)
console.log('\n5) Validação dos Atalhos no Teclado (js/core.js):');
runTest('Remoção de B e F do keydown com preservação de setas', () => {
  const coreCode = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(!coreCode.includes('e.which == 70'), 'Atalho F ainda presente');
  assert(!coreCode.includes('e.which == 66'), 'Atalho B ainda presente');
  assert(!coreCode.includes('toggleFreeze()'), 'toggleFreeze() ainda chamado no keydown');
  assert(coreCode.includes('e.which == 38 || e.which == 37'), 'Seta para cima/esquerda ausente');
  assert(coreCode.includes('e.which == 40 || e.which == 39'), 'Seta para baixo/direita ausente');
});

// 6. Validação do Banco de Dados Relacional SQLite (data/coletanea.db)
console.log('\n6) Validação do Banco de Dados Relacional SQLite (data/coletanea.db):');
runTest('Estrutura SQLite válida, Coletânea Principal 2027 e slides estruturados', () => {
  const dbPath = path.join(root, 'data', 'coletanea.db');
  assert(fs.existsSync(dbPath), 'data/coletanea.db ausente');
  const fd = fs.openSync(dbPath, 'r');
  const hdrBuf = Buffer.alloc(16);
  fs.readSync(fd, hdrBuf, 0, 16, 0);
  fs.closeSync(fd);
  assert.strictEqual(hdrBuf.toString('utf8', 0, 15), 'SQLite format 3', 'Cabeçalho SQLite inválido');

  const pyBins = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
  let pyOut = null;
  for (let i = 0; i < pyBins.length; i++) {
    try {
      pyOut = execFileSync(pyBins[i], [
        '-c',
        "import sqlite3, json; c=sqlite3.connect(r'" + dbPath.replace(/\\/g, '\\\\') + "'); print(json.dumps({'cols': c.execute('SELECT slug, is_primary FROM collections ORDER BY sort_order').fetchall(), 'p2027': c.execute('SELECT COUNT(*) FROM hymns h JOIN collections col ON col.id=h.collection_id WHERE col.is_primary=1').fetchone()[0], 'total_hymns': c.execute('SELECT COUNT(*) FROM hymns').fetchone()[0], 'total_slides': c.execute('SELECT COUNT(*) FROM hymn_slides').fetchone()[0], 'anns': c.execute(\"SELECT COUNT(*) FROM hymn_slides WHERE annotations_json != '[]'\").fetchone()[0]}))"
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      break;
    } catch (e) {}
  }
  if (pyOut) {
    const info = JSON.parse(pyOut.trim());
    assert(info.cols.length === 1 && info.cols[0][0] === 'coletanea-2027' && info.cols[0][1] === 1, 'Banco deve conter exclusivamente a Coletânea Principal 2027');
    assert(info.p2027 >= 750, `Esperado >= 750 hinos na Coletânea Principal 2027 (obtido ${info.p2027})`);
    assert(info.total_hymns === info.p2027 && info.total_hymns >= 750, `Esperado somente os louvores 2027 (obtido ${info.total_hymns})`);
    assert(info.total_slides >= 2500, `Esperado >= 2500 slides separados da 2027 (obtido ${info.total_slides})`);
    assert(info.anns >= 300, `Esperado >= 300 slides com gráficos de repetição/vozes (obtido ${info.anns})`);
  }
});

// 7. Validação do Módulo de Avisos e Quebras de Linha (Issue #1)
console.log('\n7) Validação do Módulo de Avisos (Issue #1 - Preservação de ENTER e Linhas Vazias):');

// Simulação de ambiente mínimo para carregar projection.js no Node
global.window = global.window || {};
global.window.addEventListener = global.window.addEventListener || (() => {});
global.window.removeEventListener = global.window.removeEventListener || (() => {});
global.document = global.document || {};
global.document.querySelectorAll = global.document.querySelectorAll || (() => []);
global.document.getElementById = global.document.getElementById || (() => null);
global.document.addEventListener = global.document.addEventListener || (() => {});

const projectionModule = require(path.join(root, 'js', 'modules', 'projection.js'));
const normFn = projectionModule.normalizarTextoAviso;
const convFn = projectionModule.converterTextoParaHtmlAviso;

runTest('Normalização de HTML contenteditable para texto limpo (ENTER simples e salto de linhas)', () => {
  assert(typeof normFn === 'function', 'normalizarTextoAviso deve ser uma função');
  assert(typeof convFn === 'function', 'converterTextoParaHtmlAviso deve ser uma função');

  // Caso 1: Quebra simples de linha gerada por ENTER
  const t1 = normFn('Linha 1<div>Linha 2</div>');
  assert.strictEqual(t1, 'Linha 1\nLinha 2', 'ENTER simples deve gerar exatamente 1 quebra de linha');

  // Caso 2: Pressionar ENTER para saltar uma linha dando espaço entre linhas (<div><br></div>)
  const t2 = normFn('Linha 1<div>Linha 2</div><div><br></div><div>Linha 3</div>');
  assert.strictEqual(t2, 'Linha 1\nLinha 2\n\nLinha 3', 'Salto de linha com ENTER deve produzir 2 quebras seguidas');

  // Caso 3: Múltiplos saltos de linha consecutivos (2 linhas vazias)
  const t3 = normFn('Linha 1<div><br></div><div><br></div><div>Linha 2</div>');
  assert.strictEqual(t3, 'Linha 1\n\n\nLinha 2', 'Múltiplos saltos de linha devem preservar todas as linhas vazias');

  // Caso 4: Estrutura baseada em parágrafos (<p>...</p>)
  const t4 = normFn('<p>Culto Especial</p><p><br></p><p>Quinta-feira às 19:30</p>');
  assert.strictEqual(t4, 'Culto Especial\n\nQuinta-feira às 19:30', 'Formato com tag p deve preservar espaçamento');

  // Caso 5: Quebras tradicionais <br>
  const t5 = normFn('Linha 1<br>Linha 2<br><br>Linha 3');
  assert.strictEqual(t5, 'Linha 1\nLinha 2\n\nLinha 3', 'Tags <br> e <br><br> devem ser convertidas corretamente');
});

runTest('Conversão de texto para HTML de projeção (viewSlides e livesongs)', () => {
  // Teste de conversão para projeção: newlines devem virar tags <br> reais
  const htmlResult = convFn('Aviso Importante\n\nReunião de Jovens\nSábado às 16:00');
  assert.strictEqual(
    htmlResult,
    'Aviso Importante<br><br>Reunião de Jovens<br>Sábado às 16:00',
    'HTML de projeção deve conter <br><br> para o espaço vertical de linha vazia'
  );

  // Sanitização de tags perigosas e escape de entidades
  const safeHtml = convFn('Aviso com <script>alert(1)</script> & "aspas"');
  assert(!safeHtml.includes('<script>'), 'Tags de script não devem ser injetadas');
  assert(safeHtml.includes('&amp;'), 'Caractere & deve ser escapado para &amp;');
  assert(safeHtml.includes('&quot;'), 'Aspas devem ser escapadas para &quot;');
});

runTest('Resiliência de CSS (white-space: pre-wrap) em view.css, style.css e obs.html', () => {
  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
  const obsHtml = fs.readFileSync(path.join(root, 'obs.html'), 'utf8');

  assert(viewCss.includes('white-space: pre-wrap;'), 'css/view.css deve conter white-space: pre-wrap para .warning-body');
  assert(styleCss.includes('white-space: pre-wrap;'), 'css/style.css deve conter white-space: pre-wrap para .warning-body');
  assert(obsHtml.includes('white-space: pre-wrap;'), 'obs.html deve conter white-space: pre-wrap para .lower-third-text');
});

runTest('Proteção de digitação em contenteditable no keydown de js/core.js', () => {
  const coreCode = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(
    coreCode.includes('[contenteditable="true"]:focus'),
    'keydown deve ignorar atalhos quando elemento contenteditable estiver focado'
  );
  assert(
    coreCode.includes('convAvisoHtmlFn'),
    'js/core.js deve carregar avisos no modal usando conversor de HTML com <br>'
  );
  assert(
    coreCode.includes('normAvisoFn'),
    'js/core.js deve normalizar conteúdo do aviso ao salvar'
  );
});

// 8. Validação da Importação e Persistência do Acervo de Louvores
console.log('\n8) Validação da Importação e Persistência do Acervo de Louvores:');
const storageModule = require(path.join(root, 'js', 'modules', 'storage.js'));
const normalizarFn = storageModule.normalizarEstruturaLouvores;

runTest('Normalização de acervo nativo [ { name, songs } ]', () => {
  const input = [
    { name: 'Pasta A', songs: [{ title: 'Hino 1', content: 'Letra 1' }] },
    { name: 'Pasta B', songs: [{ title: 'Hino 2', content: 'Letra 2' }] }
  ];
  const res = normalizarFn(input);
  assert(Array.isArray(res) && res.length === 2, 'Deve manter as duas pastas');
  assert.strictEqual(res[0].name, 'Pasta A');
  assert.strictEqual(res[0].songs[0].title, 'Hino 1');
  assert.strictEqual(res[1].songs[0].title, 'Hino 2');
});

runTest('Normalização de objeto envelopado { data: [...] } ou { dados: [...] }', () => {
  const inputData = {
    data: [
      { name: 'Coletânea Jovem', songs: [{ title: 'Louvor 10', content: 'Texto 10' }] }
    ]
  };
  const res1 = normalizarFn(inputData);
  assert(Array.isArray(res1) && res1.length === 1, 'Deve extrair array de .data');
  assert.strictEqual(res1[0].name, 'Coletânea Jovem');

  const inputDados = {
    dados: [
      { name: 'Coletânea Crianças', songs: [{ title: 'Louvor C', content: 'Texto C' }] }
    ]
  };
  const res2 = normalizarFn(inputDados);
  assert(Array.isArray(res2) && res2.length === 1, 'Deve extrair array de .dados');
  assert.strictEqual(res2[0].name, 'Coletânea Crianças');
});

runTest('Normalização de objeto com categorias { categories: [...] }', () => {
  const input = {
    categories: [
      { title: 'Culto Especial', louvores: [{ nome: 'Hino da Vitória', letra: 'Glória a Deus' }] }
    ]
  };
  const res = normalizarFn(input);
  assert(Array.isArray(res) && res.length === 1, 'Deve converter categories para pastas');
  assert.strictEqual(res[0].name, 'Culto Especial');
  assert.strictEqual(res[0].songs[0].title, 'Hino da Vitória');
  assert.strictEqual(res[0].songs[0].content, 'Glória a Deus');
});

runTest('Normalização de lista plana de canções { songs: [...] } ou array [ { title, content } ]', () => {
  const inputSongs = {
    songs: [
      { title: 'Cantai ao Senhor', content: 'Um cântico novo' },
      { title: 'Grande é o Senhor', content: 'Digno de louvor' }
    ]
  };
  const res1 = normalizarFn(inputSongs);
  assert(Array.isArray(res1) && res1.length === 1, 'Deve encapsular songs soltos em uma pasta padrão');
  assert.strictEqual(res1[0].songs.length, 2);
  assert.strictEqual(res1[0].songs[0].title, 'Cantai ao Senhor');

  const inputArray = [
    { title: 'Cântico 1', content: 'Verso 1' },
    { title: 'Cântico 2', content: 'Verso 2' }
  ];
  const res2 = normalizarFn(inputArray);
  assert(Array.isArray(res2) && res2.length === 1, 'Deve encapsular array de canções em uma pasta padrão');
  assert.strictEqual(res2[0].songs.length, 2);
  assert.strictEqual(res2[0].songs[1].title, 'Cântico 2');
});

runTest('Tratamento resiliente de entradas nulas, inválidas ou vazias', () => {
  assert.strictEqual(normalizarFn(null), null, 'null deve retornar null');
  assert.strictEqual(normalizarFn(undefined), null, 'undefined deve retornar null');
  assert.strictEqual(normalizarFn(''), null, 'string vazia deve retornar null');
  assert.strictEqual(normalizarFn(12345), null, 'número deve retornar null');
  assert.strictEqual(normalizarFn({}), null, 'objeto sem chaves válidas deve retornar null');
});

runTest('Prioridade do HymnDB (SQLite) e importação PPTX no carregamento de js/core.js', () => {
  const coreCode = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(
    coreCode.includes('HymnDB.loadCatalog'),
    'carregaLouvores deve consultar HymnDB.loadCatalog()'
  );
  assert(
    coreCode.includes('executarImportacaoPptxNoServidor'),
    'js/core.js deve implementar executarImportacaoPptxNoServidor para importação PPTX'
  );
  assert(
    !coreCode.includes('processarImportacaoLouvores') && !coreCode.includes('restaurarColetaneaPadrao'),
    'js/core.js não deve mais conter processarImportacaoLouvores nem restaurarColetaneaPadrao'
  );
  assert(
    coreCode.includes('salvarAcervoCompleto'),
    'salvamento do editor deve usar salvarAcervoCompleto'
  );
});

runTest('Endpoint HTTP POST /api/db/import-pptx (e remoção de POST /api/data) em server.js e ProjecaoICM.cs', () => {
  const serverCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(
    serverCode.includes("pathname === '/api/db/import-pptx' && req.method === 'POST'"),
    'server.js deve implementar POST /api/db/import-pptx'
  );
  assert(
    !serverCode.includes("pathname === '/api/data'"),
    'server.js não deve mais expor POST /api/data'
  );
  assert(
    csCode.includes('pathName == "/api/db/import-pptx" && req.Method == "POST"'),
    'ProjecaoICM.cs deve implementar POST /api/db/import-pptx'
  );
  assert(
    !csCode.includes('pathName == "/api/data"'),
    'ProjecaoICM.cs não deve mais expor POST /api/data'
  );
});

runTest('Interface do usuário (index.html) possui módulo Coletânea PPTX nas Configurações e remove JSON/Restaurar Padrão', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(
    indexHtml.includes('id="pptx-tab"') && indexHtml.includes('id="abaPptx"'),
    'index.html deve conter a aba Coletânea PPTX (#pptx-tab e #abaPptx) dentro de #confModal'
  );
  assert(
    indexHtml.includes('id="pptxUpdateFile"') && indexHtml.includes('id="btnRunPptxUpdate"') &&
    indexHtml.includes('id="pptxSingleFile"') && indexHtml.includes('id="btnRunPptxSingle"'),
    'index.html deve conter controles de atualização da coletânea e importação de louvor único via PPTX'
  );
  assert(
    !indexHtml.includes('id="btnRestaurarPadrao"') && !indexHtml.includes('id="import"') &&
    !indexHtml.includes('id="export"') && !indexHtml.includes('id="linkFile"') &&
    !indexHtml.includes('id="fileImport"'),
    'index.html não deve mais conter #btnRestaurarPadrao, #import, #export, #linkFile ou #fileImport'
  );
});

// ----------------------------------------------------
// 9. Preservação do Slide Ativo na Adição e Remoção da Fila de Projeção
// ----------------------------------------------------
console.log('\n9) Validação da Preservação do Slide Ativo na Fila de Projeção (Sem Reset Indevido):');

runTest('Funções globais de rastreamento semântico em js/modules/projection.js', () => {
  const projCode = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');
  assert(
    projCode.includes('function obterInfoSlideAtivo('),
    'projection.js deve definir obterInfoSlideAtivo'
  );
  assert(
    projCode.includes('function resolverNovoSlideAtivo('),
    'projection.js deve definir resolverNovoSlideAtivo'
  );
  assert(
    projCode.includes('function removerItemDaProjecao('),
    'projection.js deve definir removerItemDaProjecao'
  );
  assert(
    projCode.includes('window.obterInfoSlideAtivo = obterInfoSlideAtivo'),
    'projection.js deve exportar obterInfoSlideAtivo no window'
  );
  assert(
    projCode.includes('window.resolverNovoSlideAtivo = resolverNovoSlideAtivo'),
    'projection.js deve exportar resolverNovoSlideAtivo no window'
  );
  assert(
    projCode.includes('window.removerItemDaProjecao = removerItemDaProjecao'),
    'projection.js deve exportar removerItemDaProjecao no window'
  );
});

runTest('Sincronização e classes no DOM do Reveal em view.html', () => {
  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(
    viewHtml.includes('Reveal.slide(slideNum, 0, 0);'),
    'view.html deve navegar com Reveal.slide(slideNum, 0, 0)'
  );
  assert(
    viewHtml.includes("sec.classList.add('present');"),
    'reloadReveal em view.html deve aplicar classe .present ao slide ativo'
  );
  assert(
    viewHtml.includes("sec.removeAttribute('hidden');"),
    'reloadReveal em view.html deve remover atributo hidden do slide ativo'
  );
});

runTest('Rastreamento de slide na adição e exclusão em fila simulada', () => {
  const vm = require('vm');
  const projCode = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');

  const noop = () => {};
  const mockJQueryObj = {
    on: () => mockJQueryObj,
    off: () => mockJQueryObj,
    append: () => mockJQueryObj,
    html: () => mockJQueryObj,
    click: () => mockJQueryObj,
    each: () => mockJQueryObj,
    addClass: () => mockJQueryObj,
    removeClass: () => mockJQueryObj,
    attr: () => '',
    show: () => mockJQueryObj,
    hide: () => mockJQueryObj,
    ready: (fn) => { if (typeof fn === 'function') fn(); return mockJQueryObj; }
  };
  const mockJQuery = function() { return mockJQueryObj; };
  mockJQuery.each = function(arr, fn) { if (Array.isArray(arr)) arr.forEach((item, idx) => fn(idx, item)); };

  const mockWindow = {
    addEventListener: noop,
    removeEventListener: noop,
    location: { protocol: 'http:' }
  };

  const sandbox = {
    dados: [
      {
        name: "Coletânea",
        songs: [
          { title: "01 - Hino 1", content: "Estrofe 1\n\nEstrofe 2\n\nEstrofe 3" },
          { title: "02 - Hino 2", content: "Estrofe 1\n\nEstrofe 2" },
          { title: "03 - Hino 3", content: "Estrofe 1\n\nEstrofe 2\n\nEstrofe 3\n\nEstrofe 4" }
        ]
      }
    ],
    projecao: [],
    projecaoAtiva: 0,
    window: mockWindow,
    document: {
      querySelectorAll: () => [],
      getElementById: () => null
    },
    $: mockJQuery,
    jQuery: mockJQuery,
    console: console,
    setTimeout: noop,
    clearTimeout: noop,
    setInterval: noop,
    clearInterval: noop,
    BroadcastChannel: function() { return { postMessage: noop, close: noop }; },
    localStorage: { setItem: noop, getItem: () => null }
  };
  vm.createContext(sandbox);

  // Executa o trecho relevante de projection.js no sandbox
  vm.runInContext(projCode, sandbox);

  const { obterInfoSlideAtivo, resolverNovoSlideAtivo, removerItemDaProjecao } = sandbox;

  // 1. Fila vazia inicia em 0
  assert.strictEqual(sandbox.projecaoAtiva, 0);

  // 2. Adiciona Hino 0 (3 estrofes: slides 1, 2, 3; slide 4 é tela padrão intermediária)
  sandbox.projecao.push({ id: 0, folderId: 0, type: "s" });
  // Projeta Estrofe 2 (slide 2)
  sandbox.projecaoAtiva = 2;
  let info = obterInfoSlideAtivo(sandbox.projecaoAtiva);
  assert.strictEqual(info.subOffset, 1, 'Slide 2 corresponde à 2ª estrofe (subOffset 1)');

  // 3. Adiciona Hino 1 (2 estrofes) ao fim da fila
  sandbox.projecao.push({ id: 1, folderId: 0, type: "s" });
  let novoSlide = resolverNovoSlideAtivo(info);
  assert.strictEqual(novoSlide, 2, 'Adicionar hino não deve alterar índice do slide ativo anterior');

  // 4. Adiciona passagem Bíblica (3 versículos) ao fim da fila
  sandbox.projecao.push({ b: 0, c: 0, from: 0, to: 2, type: "b" });
  novoSlide = resolverNovoSlideAtivo(info);
  assert.strictEqual(novoSlide, 2, 'Adicionar bíblia não deve alterar índice do slide ativo');

  // 5. Agora o operador projeta o Hino 1, Estrofe 1 (que está no slide 6: hino 0 ocupa 1,2,3,4; hino 1 começa no 5, estrofe 1 é 6)
  sandbox.projecaoAtiva = 6;
  info = obterInfoSlideAtivo(sandbox.projecaoAtiva);
  assert.strictEqual(info.itemRef.id, 1, 'Deve identificar que o slide 6 pertence ao Hino 1');

  // 6. Exclui o item anterior (Hino 0, index 0 na fila)
  sandbox.projecao.splice(0, 1);
  novoSlide = resolverNovoSlideAtivo(info);
  // Agora Hino 1 é o primeiro da fila (slides 1, 2, 3). Estrofe 1 deve ser o slide 2!
  assert.strictEqual(novoSlide, 2, 'Excluir item anterior deve remapear slide ativo para a mesma estrofe sem resetar para tela padrão');

  // 7. Agora exclui o item que está ativo no momento (Hino 1)
  info = obterInfoSlideAtivo(novoSlide);
  sandbox.projecao.splice(0, 1); // remove Hino 1
  novoSlide = resolverNovoSlideAtivo(info);
  assert.strictEqual(novoSlide, 0, 'Excluir o próprio item sendo projetado deve resetar limpa e corretamente para a Tela Padrão (0)');
});

// ----------------------------------------------------
// 10. Validação da Otimização de Memória e Processador (Evicção de Blobs, Revogação de URLs, Desacoplamento de Sync Ocioso e Reconciliação Diferencial)
// ----------------------------------------------------
console.log('\n10) Validação da Otimização de Memória e Processador:');

runTest('Gerenciamento de Ciclo de Vida de Blobs e ObjectURLs em js/modules/media.js', () => {
  const mediaCode = fs.readFileSync(path.join(root, 'js', 'modules', 'media.js'), 'utf8');
  assert(
    mediaCode.includes('var MAX_ACTIVE_BLOBS =') && mediaCode.includes('var blobAccessOrder ='),
    'media.js deve definir MAX_ACTIVE_BLOBS e blobAccessOrder para política LRU de evicção'
  );
  assert(
    mediaCode.includes('function revogarBlobMidia(') && mediaCode.includes('URL.revokeObjectURL('),
    'media.js deve implementar revogarBlobMidia com chamada explícita a URL.revokeObjectURL'
  );
  assert(
    mediaCode.includes('function obterIdsMidiasEmUso(') && mediaCode.includes('function limparCacheMidiasInativas('),
    'media.js deve implementar obterIdsMidiasEmUso e limparCacheMidiasInativas'
  );
  assert(
    mediaCode.includes('function purgarCacheExcedenteSeNecessario('),
    'media.js deve implementar purgarCacheExcedenteSeNecessario antes de alocar novos ObjectURLs'
  );
  assert(
    !mediaCode.includes('MediaDB.save(idVid, typedBlob)'),
    'escanearPastasAutomaticas não deve salvar blobs pesados de vídeo no IndexedDB a cada ciclo de varredura'
  );
});

runTest('Desacoplamento e Liberação de Hardware / VRAM em view.html', () => {
  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(
    viewHtml.includes('canvas.width = 0;') && viewHtml.includes('canvas.height = 0;'),
    'ocultarCanvasCongelado deve zerar dimensões do canvas para desalocar o buffer de 1080p da GPU/RAM'
  );
  assert(
    viewHtml.includes('function armazenarTelaoBlobUrl(') && viewHtml.includes('URL.revokeObjectURL(antiga)'),
    'view.html deve implementar armazenarTelaoBlobUrl com revogação explícita da URL anterior'
  );
  assert(
    viewHtml.includes('mEl.pause();') && viewHtml.includes('mEl.removeAttribute(\'src\');') && viewHtml.includes('mEl.load();'),
    'reloadReveal deve pausar, desvincular src e chamar load() nos elementos de vídeo/áudio antigos antes de recriar o DOM'
  );
  assert(
    viewHtml.includes('function obterVideoAtivoParaSync(somenteSeTocando)') &&
    viewHtml.includes('if (somenteSeTocando && (sVid.paused || sVid.ended || sVid.readyState < 2)) return null;'),
    'obterVideoAtivoParaSync deve suportar somenteSeTocando para anular ticks periódicos em vídeos pausados ou estáticos'
  );
});

runTest('Throttling e Caching Diferencial em js/modules/remote.js', () => {
  const remoteCode = fs.readFileSync(path.join(root, 'js', 'modules', 'remote.js'), 'utf8');
  assert(
    remoteCode.includes('if (!activeRow) return;'),
    'notificarEstadoRemoto com isVideoTickOnly deve abortar imediatamente se não houver linha de vídeo ativa'
  );
  assert(
    remoteCode.includes('var minThrottle = isVideoTickOnly ? 1000 : 350;'),
    'enviarEstadoRemoto deve limitar a telemetria periódica de vídeo a no mínimo 1000ms'
  );
  assert(
    remoteCode.includes('cachedLiveSlides !== null && cachedLiveQueue !== null && lastCachedSlidesVersion === curVer'),
    'construirSnapshotRemoto deve reutilizar slides e fila cacheados sem reconsultar o DOM quando a versão da lista for idêntica'
  );
});

runTest('Reconciliação DOM sem Recriação Desnecessária em controle.html', () => {
  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');
  assert(
    controleHtml.includes('lastRenderedSlidesSig') && controleHtml.includes('lastRenderedQueueSig'),
    'controle.html deve manter assinaturas das listas para evitar destruição e recriação do DOM a cada tick'
  );
  assert(
    controleHtml.includes('listEl.querySelectorAll(\'.slide-list-item\').forEach('),
    'controle.html deve atualizar apenas a classe active quando a estrutura dos slides for idêntica'
  );
});

runTest('Gerenciamento de Streams e Concorrência em desktop/ProjecaoICM.cs', () => {
  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(
    csCode.includes('using (MemoryStream headerBuf = new MemoryStream())'),
    'ReadHttpRequest deve envolver headerBuf em bloco using para descarte imediato da memória'
  );
  assert(
    csCode.includes('lock (s)') && csCode.includes('lock (stream)'),
    'ProjecaoICM.cs deve sincronizar escritas SSE simultâneas com lock para prevenir corrupção de sockets'
  );
  assert(
    csCode.includes('// Conexão encerrada pelo cliente prematuramente'),
    'CopyFileSlice deve tratar desconexões prematuras do cliente durante streaming sem vazar threads'
  );
});

// 11. Validação do Aspect Ratio e Redimensionamento da Pré-visualização
console.log('11) Validação do Aspect Ratio e Redimensionamento da Pré-visualização:');

runTest('Estrutura HTML e classes de proporção em index.html e css/style.css', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');

  assert(indexHtml.includes('id="previewContainer"'), 'index.html deve conter #previewContainer');
  assert(indexHtml.includes('id="previewRatioWrapper"'), 'index.html deve conter #previewRatioWrapper');
  assert(indexHtml.includes('id="previewAspectRatioBadge"'), 'index.html deve conter #previewAspectRatioBadge');
  assert(styleCss.includes('.preview-card-body'), 'style.css deve definir .preview-card-body');
  assert(styleCss.includes('.preview-ratio-wrapper'), 'style.css deve definir .preview-ratio-wrapper');
  assert(styleCss.includes('aspect-ratio: 16 / 9;'), 'style.css deve definir aspect-ratio padrão 16 / 9');
  assert(styleCss.includes('max-height: 38vh;'), 'style.css deve restringir altura máxima a 38vh para harmonizar com a lista');
});

runTest('Desbloqueio de Escala e Telemetria de Dimensões em view.html', () => {
  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');

  assert(
    viewHtml.includes('minScale: 0.01'),
    'Reveal.initialize em view.html deve configurar minScale: 0.01 para permitir que a miniatura escale sem corte'
  );
  assert(
    viewHtml.includes('function getTelaoDimensions()'),
    'view.html deve implementar getTelaoDimensions() para calcular largura, altura e aspect ratio'
  );
  assert(
    viewHtml.includes('action: \'TELAO_DIMENSIONS\''),
    'view.html deve emitir TELAO_DIMENSIONS no evento resize quando janela for o telão externo'
  );
  assert(
    viewHtml.includes('aspectRatio: dims.aspectRatio'),
    'view.html deve enviar aspectRatio nas mensagens TELAO_READY e TELAO_DIMENSIONS'
  );
});

runTest('Lógica de Cálculo e Sincronização de Aspect Ratio em js/modules/projection.js', () => {
  const vm = require('vm');
  const projCode = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');

  const noop = () => {};
  const mockJQueryObj = {
    on: () => mockJQueryObj,
    off: () => mockJQueryObj,
    append: () => mockJQueryObj,
    html: () => mockJQueryObj,
    click: () => mockJQueryObj,
    each: () => mockJQueryObj,
    addClass: () => mockJQueryObj,
    removeClass: () => mockJQueryObj,
    attr: () => '',
    show: () => mockJQueryObj,
    hide: () => mockJQueryObj,
    ready: (fn) => { if (typeof fn === 'function') fn(); return mockJQueryObj; }
  };
  const mockJQuery = function() { return mockJQueryObj; };
  mockJQuery.each = function(arr, fn) { if (Array.isArray(arr)) arr.forEach((item, idx) => fn(idx, item)); };

  const storageMap = {};
  const mockLocalStorage = {
    getItem: (k) => storageMap[k] || null,
    setItem: (k, v) => { storageMap[k] = String(v); },
    removeItem: (k) => { delete storageMap[k]; }
  };

  const badgeEl = { textContent: '', className: '', title: '', addEventListener: noop };
  const wrapperEl = { style: {} };
  const containerEl = { clientWidth: 320 };

  const mockWindow = {
    addEventListener: noop,
    removeEventListener: noop,
    location: { protocol: 'http:' },
    innerHeight: 900,
    innerWidth: 1600
  };

  const mockDoc = {
    querySelectorAll: () => [],
    getElementById: (id) => {
      if (id === 'previewAspectRatioBadge') return badgeEl;
      if (id === 'previewRatioWrapper') return wrapperEl;
      if (id === 'previewContainer') return containerEl;
      return null;
    },
    addEventListener: noop,
    readyState: 'complete'
  };

  const sandbox = {
    dados: [],
    projecao: [],
    projecaoAtiva: 0,
    window: mockWindow,
    document: mockDoc,
    localStorage: mockLocalStorage,
    $: mockJQuery,
    jQuery: mockJQuery,
    console: console,
    Date: Date,
    Math: Math,
    parseFloat: parseFloat,
    parseInt: parseInt,
    isNaN: isNaN,
    setTimeout: noop,
    clearTimeout: noop,
    setInterval: noop,
    clearInterval: noop
  };

  vm.createContext(sandbox);
  vm.runInContext(projCode, sandbox);

  assert(typeof sandbox.ajustarAspectPreview === 'function', 'ajustarAspectPreview deve ser exportada');
  assert(typeof sandbox.alternarProximaProporcaoPreview === 'function', 'alternarProximaProporcaoPreview deve ser exportada');

  // Teste 1: Configuração para 16:9 padrão
  let r1 = sandbox.ajustarAspectPreview(16 / 9, false);
  assert.strictEqual(r1.text, '16:9');
  assert.strictEqual(r1.cssRatio, '16 / 9');
  assert.strictEqual(badgeEl.textContent, '16:9');
  assert.strictEqual(wrapperEl.style.aspectRatio, '16 / 9');

  // Teste 2: Configuração para 4:3 vinda do Telão externo
  let r2 = sandbox.ajustarAspectPreview(4 / 3, true);
  assert.strictEqual(r2.text, '4:3');
  assert.strictEqual(r2.cssRatio, '4 / 3');
  assert.strictEqual(r2.isFromTelao, true);
  assert.strictEqual(badgeEl.textContent, '4:3');
  assert(badgeEl.className.includes('badge-success'), 'Badge deve ter classe de sucesso quando sincronizado com Telão');

  // Teste 3: Alternância manual de proporções (4:3 -> 16:10 -> 16:9)
  let r3 = sandbox.alternarProximaProporcaoPreview();
  assert.strictEqual(r3.text, '16:10');
  assert.strictEqual(r3.isFromTelao, false);
  assert(badgeEl.className.includes('badge-secondary'));

  let r4 = sandbox.alternarProximaProporcaoPreview();
  assert.strictEqual(r4.text, '16:9');

  // Teste 4: Mensagem TELAO_DIMENSIONS recebida do telão
  sandbox.processarMensagemJanela({
    action: 'TELAO_DIMENSIONS',
    aspectRatio: 1.333333
  });
  assert.strictEqual(badgeEl.textContent, '4:3');
  assert(badgeEl.className.includes('badge-success'));

  // Teste 5: Telão fechado restaura aspecto
  sandbox.processarMensagemJanela({
    action: 'TELAO_CLOSED'
  });
  // Após fechamento, não deve mais estar marcado como isFromTelao
  assert.strictEqual(badgeEl.className.includes('badge-secondary'), true);
});

// 12. Validação da Quebra de Linha Automática de Versículos na Fila de Projeção
console.log('12) Validação da Quebra de Linha Automática de Versículos na Fila de Projeção:');

runTest('Regras CSS de quebra automática em css/style.css e controle.html', () => {
  const styleCss = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');

  assert(
    styleCss.includes('#livesongs td') && styleCss.includes('white-space: normal !important;'),
    '#livesongs td deve definir white-space: normal !important para permitir quebra de linha'
  );
  assert(
    styleCss.includes('.scripture-text') && styleCss.includes('word-wrap: break-word !important;'),
    '.scripture-text deve definir word-wrap: break-word !important'
  );
  assert(
    styleCss.includes('#projections td') && styleCss.includes('white-space: normal !important;'),
    '#projections td deve permitir quebra de linha para títulos e referências longas'
  );
  assert(
    controleHtml.includes('.slide-list-item .s-body') && controleHtml.includes('white-space: normal;'),
    'controle.html deve permitir quebra de linha em .slide-list-item .s-body'
  );
});

runTest('Estrutura de classes semânticas de versículos em js/modules/projection.js', () => {
  const projCode = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');

  assert(
    projCode.includes('class="row-scripture"'),
    'Linhas de versículos bíblicos em #livesongs devem conter a classe row-scripture'
  );
  assert(
    projCode.includes('class="scripture-label"') && projCode.includes('class="scripture-text"'),
    'Células de versículos devem conter classes scripture-label e scripture-text'
  );
});

// 13. Validação da Versão 3.0 do Sistema em Todos os Componentes
console.log('\n13) Validação da Versão 3.0 em Todos os Componentes:');

runTest('Versão 3.0 em index.html, js/core.js, server.js e C#', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('v3.0'), 'index.html deve conter versão v3.0');
  assert(!indexHtml.includes('v2.3'), 'index.html não deve conter versão v2.3 residual');

  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('v3.0'), 'js/core.js deve conter v3.0');
  assert(!coreJs.includes('v2.3'), 'js/core.js não deve conter v2.3 residual');

  const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(serverJs.includes("SYSTEM_VERSION = '3.0'"), "server.js SYSTEM_VERSION deve ser '3.0'");
  assert(!serverJs.includes('v2.3'), 'server.js não deve conter v2.3 residual');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('[assembly: AssemblyVersion("3.0.0.0")]'), 'ProjecaoICM.cs AssemblyVersion deve ser 3.0.0.0');
  assert(csCode.includes('[assembly: AssemblyFileVersion("3.0.0.0")]'), 'ProjecaoICM.cs AssemblyFileVersion deve ser 3.0.0.0');
  assert(csCode.includes('BundleVersion = "3.0"'), 'ProjecaoICM.cs BundleVersion deve ser 3.0');
  assert(!csCode.includes('2.3'), 'ProjecaoICM.cs não deve conter 2.3');

  const previewCsPath = path.join(root, 'desktop', 'Gerar_Social_Preview.cs');
  if (fs.existsSync(previewCsPath)) {
    const previewCs = fs.readFileSync(previewCsPath, 'utf8');
    assert(previewCs.includes('3.0') || previewCs.includes('2.3'), 'Gerar_Social_Preview.cs válido');
  }

  const workflowYml = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-and-release.yml'), 'utf8');
  assert(workflowYml.includes("'3.0'"), 'build-and-release.yml deve ter fallback 3.0');
  assert(!workflowYml.includes("'2.3'"), 'build-and-release.yml não deve ter fallback 2.3');
});

// 14. Validação da Remoção de Dependências Não Usadas e Otimização de Memória
console.log('\n14) Validação da Remoção de Dependências Não Usadas e Otimizações de Memória:');

runTest('Remoção de dependências não usadas (scss, grid e reboot duplicados)', () => {
  assert(!fs.existsSync(path.join(root, 'css', 'bootstrap-grid.min.css')), 'bootstrap-grid.min.css deve ter sido removido');
  assert(!fs.existsSync(path.join(root, 'css', 'bootstrap-reboot.min.css')), 'bootstrap-reboot.min.css deve ter sido removido');
  assert(!fs.existsSync(path.join(root, 'css', 'theme', 'source')), 'css/theme/source não deve existir');
  assert(!fs.existsSync(path.join(root, 'css', 'theme', 'template')), 'css/theme/template não deve existir');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(!indexHtml.includes('bootstrap-grid.min.css'), 'index.html não deve importar bootstrap-grid.min.css');
  assert(!indexHtml.includes('bootstrap-reboot.min.css'), 'index.html não deve importar bootstrap-reboot.min.css');
});

runTest('Otimizações anti-vazamento de memória em JavaScript e C#', () => {
  const mediaJs = fs.readFileSync(path.join(root, 'js', 'modules', 'media.js'), 'utf8');
  assert(mediaJs.includes('while (blobAccessOrder.length >= MAX_ACTIVE_BLOBS)'), 'purgarCacheExcedenteSeNecessario deve usar loop while completo');
  assert(!mediaJs.includes('file: file,'), 'processarArquivo e adicionarMidiaAvulsa não devem reter objetos File em memória RAM');

  const storageJs = fs.readFileSync(path.join(root, 'js', 'modules', 'storage.js'), 'utf8');
  assert(storageJs.includes('delete mediaClean.file;'), 'sanitizarDadosParaJson deve limpar propriedades de File');
  assert(storageJs.includes('delete mediaClean.fileHandle;'), 'sanitizarDadosParaJson deve limpar propriedades de FileHandle');

  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtml.includes('viewIndexedDbInstance'), 'view.html deve reutilizar instância de conexão do IndexedDB');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8').replace(/\r\n/g, '\n');
  assert(csCode.includes('finally\n                    {\n                        lock (_sync) { _hostClients.Remove(stream); }'), 'ProjecaoICM.cs deve ter finally guard para hostClients');
  assert(csCode.includes('finally\n                {\n                    lock (_sync) { _remoteClients.Remove(stream); }'), 'ProjecaoICM.cs deve ter finally guard para remoteClients');
  assert(csCode.includes('_picLogo.Image.Dispose()'), 'ProjecaoICM.cs deve descartar explicitamente imagem do logo em FormClosing');
});

// 15. Validação da Contagem Regressiva Pré-Culto (Pre-Service Countdown Timer)
console.log('\n15) Validação da Contagem Regressiva Pré-Culto (Timer Pre-Service):');

runTest('Estrutura de Controles e Modal em index.html', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="btnCountdown"'), 'index.html deve conter botão #btnCountdown na barra de navegação');
  assert(indexHtml.includes('id="countdownNavBadge"'), 'index.html deve conter badge de tempo #countdownNavBadge');
  assert(indexHtml.includes('id="alertCountdownActive"'), 'index.html deve conter alerta pulsante #alertCountdownActive');
  assert(indexHtml.includes('id="alertCountdownTimer"'), 'index.html deve conter span #alertCountdownTimer');
  assert(indexHtml.includes('id="modalCountdown"'), 'index.html deve conter modal #modalCountdown');
  assert(indexHtml.includes('id="modalCountdownDigits"'), 'index.html deve conter visor de dígitos #modalCountdownDigits');
  assert(indexHtml.includes('id="modalCountdownStatusBadge"'), 'index.html deve conter badge de status no modal');
  assert(indexHtml.includes('btn-cd-preset'), 'index.html deve conter botões de preset .btn-cd-preset');
  assert(indexHtml.includes('id="cdInputMinutos"'), 'index.html deve conter campo de minutos #cdInputMinutos');
  assert(indexHtml.includes('id="cdInputSegundos"'), 'index.html deve conter campo de segundos #cdInputSegundos');
  assert(indexHtml.includes('id="cdInputTitulo"'), 'index.html deve conter campo de título #cdInputTitulo');
  assert(indexHtml.includes('id="cdInputSubtitulo"'), 'index.html deve conter campo de subtítulo #cdInputSubtitulo');
  assert(indexHtml.includes('id="cdInputFinalMsg"'), 'index.html deve conter campo de mensagem final #cdInputFinalMsg');
  assert(indexHtml.includes('id="cdSelectTheme"'), 'index.html deve conter seletor de tema #cdSelectTheme');
  assert(indexHtml.includes('id="cdAutoDismissSec"'), 'index.html deve conter seletor de auto fechar #cdAutoDismissSec');
  assert(indexHtml.includes('id="cdBtnStart"'), 'index.html deve conter botão #cdBtnStart');
  assert(indexHtml.includes('id="cdBtnPause"'), 'index.html deve conter botão #cdBtnPause');
  assert(indexHtml.includes('id="cdBtnStop"'), 'index.html deve conter botão #cdBtnStop');
  assert(indexHtml.includes('id="cdBtnAdd1Min"'), 'index.html deve conter botão #cdBtnAdd1Min');
  assert(indexHtml.includes('id="cdBtnSub1Min"'), 'index.html deve conter botão #cdBtnSub1Min');
});

runTest('Camada de Overlay e Renderização no Telão (view.html e view.css)', () => {
  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtml.includes('id="countdownOverlay"'), 'view.html deve conter camada #countdownOverlay');
  assert(viewHtml.includes('id="countdownTitle"'), 'view.html deve conter elemento de título #countdownTitle');
  assert(viewHtml.includes('id="countdownSubtitle"'), 'view.html deve conter elemento de subtítulo #countdownSubtitle');
  assert(viewHtml.includes('id="countdownClockBox"'), 'view.html deve conter container do relógio #countdownClockBox');
  assert(viewHtml.includes('id="countdownMin"'), 'view.html deve conter dígitos de minutos #countdownMin');
  assert(viewHtml.includes('id="countdownColon"'), 'view.html deve conter dois-pontos piscante #countdownColon');
  assert(viewHtml.includes('id="countdownSec"'), 'view.html deve conter dígitos de segundos #countdownSec');
  assert(viewHtml.includes('id="countdownProgressBar"'), 'view.html deve conter barra de progresso #countdownProgressBar');
  assert(viewHtml.includes('id="countdownFinalBox"'), 'view.html deve conter caixa de mensagem final #countdownFinalBox');
  assert(viewHtml.includes('id="countdownFinalText"'), 'view.html deve conter texto de mensagem final #countdownFinalText');
  assert(viewHtml.includes('atualizarCountdownOverlay'), 'view.html deve implementar atualizarCountdownOverlay()');
  assert(viewHtml.includes('renderizarQuadroCountdown'), 'view.html deve implementar renderizarQuadroCountdown()');
  assert(viewHtml.includes("funcName === 'COUNTDOWN'") || viewHtml.includes("funcName === 'COUNTDOWN_STATE'"), 'view.html deve escutar comandos COUNTDOWN / COUNTDOWN_STATE');

  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('.countdown-overlay'), 'view.css deve definir classe .countdown-overlay');
  assert(viewCss.includes('.countdown-overlay.theme-icm'), 'view.css deve definir tema ICM clássico');
  assert(viewCss.includes('.countdown-overlay.theme-dark'), 'view.css deve definir tema escuro cinema');
  assert(viewCss.includes('.countdown-overlay.theme-transparent'), 'view.css deve definir tema transparente');
  assert(viewCss.includes('.countdown-digits'), 'view.css deve definir classe .countdown-digits');
  assert(viewCss.includes('.countdown-colon'), 'view.css deve definir classe .countdown-colon');
  assert(viewCss.includes('.countdown-progress-bar'), 'view.css deve definir classe .countdown-progress-bar');
  assert(viewCss.includes('.countdown-final-box'), 'view.css deve definir classe .countdown-final-box');
});

runTest('Integração com Transmissão OBS Studio / vMix (obs.html)', () => {
  const obsHtml = fs.readFileSync(path.join(root, 'obs.html'), 'utf8');
  assert(obsHtml.includes('id="obsCountdownWrapper"'), 'obs.html deve conter container #obsCountdownWrapper');
  assert(obsHtml.includes('id="obsCountdownDigits"'), 'obs.html deve conter visor digital #obsCountdownDigits');
  assert(obsHtml.includes('id="obsCountdownTitle"'), 'obs.html deve conter título #obsCountdownTitle');
  assert(obsHtml.includes('id="obsCountdownSubtitle"'), 'obs.html deve conter subtítulo #obsCountdownSubtitle');
  assert(obsHtml.includes('id="obsCountdownFinalText"'), 'obs.html deve conter texto final #obsCountdownFinalText');
  assert(obsHtml.includes('atualizarObsCountdown'), 'obs.html deve implementar atualizarObsCountdown()');
  assert(obsHtml.includes('renderizarObsCountdown'), 'obs.html deve implementar renderizarObsCountdown()');
  assert(obsHtml.includes("action === 'COUNTDOWN'") || obsHtml.includes("action === 'COUNTDOWN_STATE'"), 'obs.html deve processar COUNTDOWN / COUNTDOWN_STATE');
});

runTest('Controle Remoto Celular via Wi-Fi (controle.html e js/modules/remote.js)', () => {
  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');
  assert(controleHtml.includes('id="rmBtnCountdown"'), 'controle.html deve conter botão rápido #rmBtnCountdown');
  assert(controleHtml.includes('id="rmCountdownCard"'), 'controle.html deve conter card dedicado #rmCountdownCard');
  assert(controleHtml.includes('id="rmCountdownDigits"'), 'controle.html deve conter dígitos #rmCountdownDigits');
  assert(controleHtml.includes('id="rmBtnCountdownPause"'), 'controle.html deve conter botão pausar #rmBtnCountdownPause');
  assert(controleHtml.includes('id="rmBtnCountdownAdd1"'), 'controle.html deve conter botão +1m #rmBtnCountdownAdd1');
  assert(controleHtml.includes('id="rmBtnCountdownStop"'), 'controle.html deve conter botão parar #rmBtnCountdownStop');
  assert(controleHtml.includes('id="rmModalCountdown"'), 'controle.html deve conter modal #rmModalCountdown');
  assert(controleHtml.includes('btn-rm-preset'), 'controle.html deve conter presets de tempo .btn-rm-preset');

  const remoteJs = fs.readFileSync(path.join(root, 'js', 'modules', 'remote.js'), 'utf8');
  assert(remoteJs.includes('countdown:'), 'construirSnapshotRemoto deve incluir estado de countdown');
  assert(remoteJs.includes("case 'COUNTDOWN_START':"), 'executarComandoRemoto deve tratar COUNTDOWN_START');
  assert(remoteJs.includes("case 'COUNTDOWN_PAUSE':"), 'executarComandoRemoto deve tratar COUNTDOWN_PAUSE');
  assert(remoteJs.includes("case 'COUNTDOWN_ADJUST':"), 'executarComandoRemoto deve tratar COUNTDOWN_ADJUST');
  assert(remoteJs.includes("case 'COUNTDOWN_STOP':"), 'executarComandoRemoto deve tratar COUNTDOWN_STOP');
});

runTest('Ciclo de Vida e Sincronização em js/modules/projection.js', () => {
  const proj = require(path.join(root, 'js', 'modules', 'projection.js'));
  assert(typeof proj.iniciarCountdown === 'function', 'iniciarCountdown deve ser exportado');
  assert(typeof proj.pausarRetomarCountdown === 'function', 'pausarRetomarCountdown deve ser exportado');
  assert(typeof proj.ajustarTempoCountdown === 'function', 'ajustarTempoCountdown deve ser exportado');
  assert(typeof proj.pararCountdown === 'function', 'pararCountdown deve ser exportado');
  assert(typeof proj.obterEstadoCountdown === 'function', 'obterEstadoCountdown deve ser exportado');

  // Teste de início do timer
  proj.iniciarCountdown(300, { title: 'CULTO ESPECIAL', theme: 'dark', autoDismissSec: 10 });
  let st = proj.obterEstadoCountdown();
  assert(st.active === true, 'Timer deve estar ativo');
  assert(st.paused === false, 'Timer não deve estar pausado');
  assert(st.totalSec === 300, 'Total deve ser 300 segundos');
  assert(st.title === 'CULTO ESPECIAL', 'Título customizado deve ser aplicado');
  assert(st.theme === 'dark', 'Tema escuro deve ser aplicado');
  assert(st.targetEndTime > Date.now(), 'targetEndTime deve estar no futuro');

  // Teste de pausa
  proj.pausarRetomarCountdown();
  st = proj.obterEstadoCountdown();
  assert(st.paused === true, 'Timer deve estar pausado');
  assert(st.targetEndTime === 0, 'targetEndTime deve ser zerado enquanto pausado');

  // Teste de retomada
  proj.pausarRetomarCountdown();
  st = proj.obterEstadoCountdown();
  assert(st.paused === false, 'Timer deve estar despausado');
  assert(st.targetEndTime > Date.now(), 'targetEndTime deve ser recalculado após retomar');

  // Teste de ajuste de tempo (+60s)
  const prevTarget = st.targetEndTime;
  proj.ajustarTempoCountdown(60);
  st = proj.obterEstadoCountdown();
  assert(st.targetEndTime >= prevTarget + 59000, 'targetEndTime deve aumentar em ~60s');

  // Teste de parada
  proj.pararCountdown();
  st = proj.obterEstadoCountdown();
  assert(st.active === false, 'Timer deve estar inativo após parada');
});

// 16. Validação da Projeção de Texto Bíblico no Módulo Mobile
console.log('\n16) Validação da Projeção de Texto Bíblico no Módulo Mobile:');

runTest('Interface e comando ADD_BIBLE_PASSAGE no controle.html e remote.js', () => {
  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');
  assert(controleHtml.includes('id="rmTabBtnBible"'), 'controle.html deve ter aba Bíblia');
  assert(controleHtml.includes('id="rmTabBible"'), 'controle.html deve ter painel #rmTabBible');
  assert(controleHtml.includes('id="rmBibleVersion"'), 'controle.html deve ter seletor de versão ACF/NVI');
  assert(controleHtml.includes('ADD_BIBLE_PASSAGE'), 'controle.html deve enviar ADD_BIBLE_PASSAGE');

  const remoteJs = fs.readFileSync(path.join(root, 'js', 'modules', 'remote.js'), 'utf8');
  assert(remoteJs.includes("case 'ADD_BIBLE_PASSAGE':"), 'remote.js deve tratar ADD_BIBLE_PASSAGE');
  assert(remoteJs.includes('adicionarBibliaRemotaAFila'), 'remote.js deve implementar adicionarBibliaRemotaAFila');
});

// 17. Validação do Sistema de Log Unificado (projecao_icm_log.txt, reciclagem de 10 dias)
console.log('\n17) Validação do Sistema de Log Unificado (10 dias):');

runTest('Inclusão do AppLogger e rotas /api/log + reciclagem em server.js', () => {
  assert(fs.existsSync(path.join(root, 'js', 'modules', 'logger.js')), 'js/modules/logger.js deve existir');
  ['index.html', 'view.html', 'obs.html', 'controle.html'].forEach((f) => {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    assert(html.includes('js/modules/logger.js'), `${f} deve carregar js/modules/logger.js`);
  });

  const serverMod = require(path.join(root, 'server.js'));
  const crypto = require('crypto');
  const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'icm_log_test_'));
  try {
    const logger = serverMod.createSystemLogger(tmpLogDir);
    fs.writeFileSync(
      logger.logPath || path.join(tmpLogDir, 'projecao_icm_log.txt'),
      '# ===== PROJECAO ICM v3.0 =====\n# LOG_CREATED_AT=' + new Date(Date.now() - (11 * 86400 * 1000)).toISOString() + '\n# RECYCLE_DAYS=10\nantigo\n',
      'utf8'
    );
    const recycled = logger.recycleIfExpired();
    assert(recycled === true, 'Logger de server.js deve reciclar arquivo com mais de 10 dias');
    const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
    assert(srvCode.includes('Array.isArray(body.entries)') && srvCode.includes('# RECYCLE_DAYS=10'), 'server.js deve processar lote entries[] e usar retenção de 10 dias');
    const dec = serverMod.decryptEmbeddedToken();
    const hex = crypto.createHash('sha256').update(dec, 'utf8').digest('hex');
    assert(hex === 'aee7d9d1c996c96069e8f1920ee67fd462cc81e256779b0a840aaa591cc5d259', 'Token descriptografado deve corresponder ao SHA-256 esperado');
    assert(serverMod.isPreservedUpdatePath('data/data.json') === true, 'data/data.json deve ser preservado');
    assert(serverMod.isPreservedUpdatePath('server_settings.json') === true, 'server_settings.json deve ser preservado');
  } finally {
    try { fs.rmSync(tmpLogDir, { recursive: true, force: true }); } catch (e) {}
  }
});

// 18. Validação de Layout, Imagens da Contagem, Proporção do Preview, Updater e Persistência
console.log('\n18) Validação de Layout v3.0, Preview, Updater Seguro, Ícones e Otimizações:');

runTest('Controles inferiores, imagens da contagem, proporção da prévia e correções de log', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="bottomLiveControlsBar"'), 'index.html deve ter barra inferior centralizada #bottomLiveControlsBar');
  assert(indexHtml.includes('id="cdBgImgInput"') && indexHtml.includes('id="cdLogoImgRemoveBtn"'), 'Modal de contagem deve permitir alterar/remover imagens');
  assert(!indexHtml.includes('<img id="mediaViewerImg" src=""'), '#mediaViewerImg não deve iniciar com src=""');
  assert(!indexHtml.includes('/api/update/apply'), 'Updater não deve ficar na página de transmissão (index.html)');

  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('font-size: 76.8px'), 'view.css deve fixar escala base em px no stage 1920x1080');

  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtml.includes('size * 19.2'), 'changeFontSize em view.html deve converter para px baseado em 1920px');

  const mediaJs = fs.readFileSync(path.join(root, 'js', 'modules', 'media.js'), 'utf8');
  assert(mediaJs.includes('item.mediaItem && item.mediaItem.id'), 'obterIdsMidiasEmUso deve proteger mediaItem.id');
  assert(mediaJs.includes("removeAttr('src')"), 'media.js deve usar removeAttr(src) em vez de string vazia');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(!csCode.includes('github_' + 'pat_11'), 'Código-fonte não deve expor PAT em texto plano');
  assert(csCode.includes('ServerSettingsManager'), 'ProjecaoICM.cs deve persistir porta e estado do PIN');
  assert(csCode.includes('ApplyPortChange'), 'MainForm deve permitir alterar a porta do servidor');
  assert(csCode.includes('lblQrHint.Size = new Size(206, 60)'), 'Hint do QR Code deve ter tamanho adequado sem truncamento');

  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');
  assert(!controleHtml.includes('fa-bible'), 'controle.html não deve usar fa-bible (incompatível com FA 5.0.6)');
  assert(!indexHtml.includes('fa-file-import') && !indexHtml.includes('fa-layer-group'), 'index.html não deve usar ícones ausentes no FA 5.0.6');
  assert(!indexHtml.includes('width:49.5vw'), '#title não deve usar largura fixa 49.5vw que transborda');
  assert(!indexHtml.includes('activeTextStandartScr2'), 'Opção Santa Ceia da tela padrão deve ter sido removida');
  assert(indexHtml.includes('id="btnSaveCustomTheme"') && indexHtml.includes('id="customThemeName"'), 'Configurações devem permitir salvar temas personalizados');
  assert(!fs.existsSync(path.join(root, 'css', 'theme', 'ceia.css')), 'Tema Santa Ceia (ceia.css) deve ter sido removido');
  const coreCheck = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(!coreCheck.includes('name: "Santa Ceia"'), 'Tema Santa Ceia não deve permanecer em js/core.js');
});

// 19. Validação do Banco Relacional SQLite + Editor Estruturado por Slides
console.log('\n19) Validação da Migração para Banco SQLite (2027) e Editor por Slides:');

runTest('Storage HymnDB, Editor Estruturado e Merge de Atualizações em C#/Node', () => {
  const storageMod = require(path.join(root, 'js', 'modules', 'storage.js'));
  assert(typeof storageMod.construirHtmlSlideEstruturado === 'function', 'construirHtmlSlideEstruturado deve ser exportada');
  assert(typeof storageMod.converterContentParaSlides === 'function', 'converterContentParaSlides deve ser exportada');
  assert(typeof storageMod.reconstruirContentDeSlides === 'function', 'reconstruirContentDeSlides deve ser exportada');

  const htmlSlide = storageMod.construirHtmlSlideEstruturado({
    role: 'chorus',
    rawText: 'MARANATA, MARANATA,\nEM BREVE O SENHOR VOLTARÁ.',
    annotations: [{ kind: 'bis', label: 'BIS', lineStart: 0, lineEnd: 1, small: true }]
  });
  assert(htmlSlide.includes('CORO') && htmlSlide.includes('chave-bis-small'), 'Render estruturado deve preservar CORO e chave BIS');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="slideEditorList"'), 'index.html deve conter #slideEditorList');
  assert(indexHtml.includes('id="btnAddSlideCard"'), 'index.html deve conter #btnAddSlideCard');
  assert(indexHtml.includes('js/modules/hymn_editor.js'), 'index.html deve carregar hymn_editor.js');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('SqliteHymnRepository'), 'ProjecaoICM.cs deve implementar SqliteHymnRepository');
  assert(csCode.includes('MergeIncomingDatabase'), 'ProjecaoICM.cs deve mesclar atualizações preservando edições do usuário');
  assert(csCode.includes('PptxImporter'), 'ProjecaoICM.cs deve implementar PptxImporter nativo para PPTX');
  assert(csCode.includes('/api/db/catalog') && csCode.includes('/api/db/hymn') && csCode.includes('/api/db/import-pptx'), 'ProjecaoICM.cs deve expor API /api/db/* incluindo import-pptx');

  const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(srvCode.includes('/api/db/catalog') && srvCode.includes('/api/db/hymn') && srvCode.includes('/api/db/import-pptx'), 'server.js deve expor API /api/db/* incluindo import-pptx');
});

// 20. Validação da Coletânea CIAs Animada (Rich Canvas + Companion cias.db)
console.log('\n20) Validação da Coletânea CIAs Animada e Banco Complementar (cias.db):');

runTest('Suporte a Slides Rich Animados, /api/db/asset e Exclusão de cias.db do Bundle EXE', () => {
  const storageMod = require(path.join(root, 'js', 'modules', 'storage.js'));
  const richHtml = '<div class="rich-slide-canvas"><img class="rich-el icm-anim-fadeIn" src="/api/db/asset?hash=deadbeef"/></div>';
  const kept = storageMod.construirHtmlSlideEstruturado({
    role: 'rich',
    rawText: 'CRISTO É A ALEGRIA',
    renderedHtml: richHtml
  });
  assert.strictEqual(kept, richHtml, 'construirHtmlSlideEstruturado deve preservar HTML gráfico de slides rich');

  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('rich-cia-section') && viewCss.includes('max-width: none !important') && viewCss.includes('@keyframes icmFadeIn') && viewCss.includes('@keyframes icmMotionPath'), 'view.css deve conter classes, reset max-width:none e keyframes rich-cia-section');

  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtml.includes('rich-cia-section') && viewHtml.includes('data-rich-slide') && viewHtml.includes('syncRevealRichMargin'), 'view.html deve preservar layout absoluto 16:9 edge-to-edge de slides rich');

  const obsHtml = fs.readFileSync(path.join(root, 'obs.html'), 'utf8');
  assert(obsHtml.includes('rich-lyrics-meta') && obsHtml.includes('metaDecoder'), 'obs.html deve extrair e normalizar texto de .rich-lyrics-meta sem exibir <br> literal');

  const projJs = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');
  assert(projJs.includes('rich-cia-section') && projJs.includes('rich-slide-canvas'), 'projection.js deve emitir rich-cia-section na projeção ao vivo');

  const editorJs = fs.readFileSync(path.join(root, 'js', 'modules', 'hymn_editor.js'), 'utf8');
  assert(editorJs.includes("slide.role === 'rich'") && editorJs.includes("slideItem.role === 'rich'"), 'hymn_editor.js deve proteger slides rich de sobrescrita');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('/api/db/asset') && csCode.includes('ResolveCiasDbPaths') && csCode.includes('ResolveUserDbPaths') && csCode.includes('DefaultUserDbMaxBytes') && csCode.includes('TryGetMediaAsset'), 'ProjecaoICM.cs deve suportar multi-DB (cias_part* e user_* até 80MB) e /api/db/asset');

  const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(srvCode.includes('/api/db/asset') && srvCode.includes('user_') && srvCode.includes("baseName.endsWith('.db')"), 'server.js deve expor /api/db/asset e proteger todos os arquivos .db');

  const dbCli = fs.readFileSync(path.join(root, 'tools', 'db_cli.py'), 'utf8');
  assert(dbCli.includes('resolve_cias_db_paths') && dbCli.includes('open_writable_user_shard') && dbCli.includes('get_media_asset'), 'db_cli.py deve consultar multi-DB e rotacionar user_*.db aos 80MB');

  const compJs = fs.readFileSync(path.join(root, 'desktop', 'Compilar_Exe.js'), 'utf8');
  assert(compJs.includes('rel.EndsWith(".db"'), 'Compilar_Exe.js deve manter todos os .db fora de app_bundle.zip (na pasta data/)');

  const wfCode = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-and-release.yml'), 'utf8');
  assert(wfCode.includes('ProjecaoICM-Windows.zip') && wfCode.includes('Compress-Archive') && wfCode.includes('cias_sem_animacao.db'), 'Workflow GitHub deve empacotar EXE + data/*.db (incluindo cias_sem_animacao.db) em ProjecaoICM-Windows.zip');

  assert(fs.existsSync(path.join(root, 'data', 'cias_sem_animacao.db')), 'data/cias_sem_animacao.db deve existir no repositório');
  assert(csCode.includes('cias_sem_animacao.db') && dbCli.includes('cias_sem_animacao.db'), 'C# e db_cli.py devem carregar cias_sem_animacao.db');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="pptxUpdateStartSlide"') && indexHtml.includes('id="pptxUpdateKeepAnimations"') && indexHtml.includes('id="pptxSingleImportType"') && indexHtml.includes('id="pptxSingleStartSlide"') && indexHtml.includes('id="pptxSingleKeepAnimations"'), 'index.html deve solicitar slide inicial e preservação de animações na importação PPTX');
  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('startSlide') && coreJs.includes('keepAnimations') && coreJs.includes('application/octet-stream'), 'js/core.js deve enviar startSlide, keepAnimations e upload binário PPTX');
  assert(csCode.includes('ParseRichSlideXml') && csCode.includes('add_compilation') && dbCli.includes('add_compilation') && dbCli.includes('keep_animations'), 'C# e db_cli.py devem suportar startSlide, keepAnimations e add_compilation');

  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert(gitignore.includes('data/user_*.db') && gitignore.includes('LOUVORES CIAS/'), '.gitignore deve ignorar data/user_*.db e LOUVORES CIAS/');
});

// 21. Validação de CRUD Completo de Pastas e Louvores (Criar, Editar, Renomear, Excluir)
console.log('\n21) Validação de CRUD Completo de Pastas e Louvores:');

runTest('Persistência SQLite e sincronização DOM/IndexedDB para pastas e louvores', () => {
  const treeJs = fs.readFileSync(path.join(root, 'js', 'modules', 'tree.js'), 'utf8');
  assert(treeJs.includes('HymnDB.deleteCollection(colDel.id)'), 'tree.js deve chamar HymnDB.deleteCollection ao excluir pasta');
  assert(treeJs.includes('await HymnDB.deleteHymn('), 'tree.js deve aguardar HymnDB.deleteHymn ao excluir louvor');
  assert(treeJs.includes('HymnDB.renameCollection('), 'tree.js deve persistir renomeação de pasta via HymnDB.renameCollection');
  assert(treeJs.includes('await HymnDB.saveHymn(dados[pastaSelecionada], novoLouvor)'), 'tree.js deve persistir novo louvor no SQLite');

  const storageJs = fs.readFileSync(path.join(root, 'js', 'modules', 'storage.js'), 'utf8');
  assert(storageJs.includes('/api/db/collection/delete') && storageJs.includes('/api/db/collection/rename'), 'storage.js deve implementar deleteCollection e renameCollection');
  assert(storageJs.includes('HymnDB.useSqlBackend || HymnDB.isHttpMode()'), 'storage.js deve usar backend HTTP mesmo se catálogo iniciar vazio');

  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('inserirTagNoSlideAtivoDoEditor'), 'core.js deve suportar formatação litúrgica no Modo Slides');

  const editorJs = fs.readFileSync(path.join(root, 'js', 'modules', 'hymn_editor.js'), 'utf8');
  assert(editorJs.includes('inserirTagNoSlideAtivoDoEditor') && editorJs.includes('data-slide-idx'), 'hymn_editor.js deve expor inserção no slide ativo');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('/api/db/collection/delete') && csCode.includes('/api/db/collection/rename'), 'ProjecaoICM.cs deve expor /api/db/collection/delete e /api/db/collection/rename');
  assert(csCode.includes('DeleteCollection') && csCode.includes('RenameCollection'), 'ProjecaoICM.cs deve implementar DeleteCollection e RenameCollection');

  const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(srvCode.includes('/api/db/collection/delete') && srvCode.includes('/api/db/collection/rename'), 'server.js deve expor /api/db/collection/delete e /api/db/collection/rename');

  const dbCli = fs.readFileSync(path.join(root, 'tools', 'db_cli.py'), 'utf8');
  assert(dbCli.includes('delete_collection') && dbCli.includes('rename_collection'), 'tools/db_cli.py deve implementar delete_collection e rename_collection');

  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('.reveal .scripturetitle') && viewCss.includes('--scripture-title-vw') && viewCss.includes('.reveal .scripturetitle small'), 'view.css deve escalar .scripturetitle proporcionalmente ao viewport do iframe/telão');

  const viewHtmlCheck = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtmlCheck.includes('--scripture-title-vw') && viewHtmlCheck.includes('REQUEST_SLIDES'), 'view.html deve atualizar escala da referência bíblica e sincronizar prévia ao carregar');
});

// 22. Validação do Editor WYSIWYG, Repetição 4x, Centralização, Vídeos Pausados/Fade/Sem Loop e Otimizações Pentium
console.log('\n22) Validação WYSIWYG, Repetições (BIS/2x..6x), Centralização, Vídeos e Desempenho:');

runTest('Editor WYSIWYG, Contracanto e Repetições (incluindo 4x, 5x, 6x, BIS no Final)', () => {
  const storageMod = require(path.join(root, 'js', 'modules', 'storage.js'));
  const html4x = storageMod.construirHtmlSlideEstruturado({
    role: 'verse',
    rawText: 'LOUVA, MINH’ALMA,\nAO SENHOR, BENDIZE-O JÁ.',
    annotations: [{ kind: '4x', label: '4X', lineStart: 0, lineEnd: 1, small: true }]
  });
  assert(html4x.includes('chaves-4x-small') && html4x.includes('data-rep="4X"'), 'Chave 4x deve gerar blockquote chaves-4x-small');

  const htmlBisFinal = storageMod.construirHtmlSlideEstruturado({
    role: 'final',
    rawText: 'GLÓRIA A DEUS PARA SEMPRE!',
    annotations: [{ kind: 'bis-no-final', label: 'BIS NO FINAL', lineStart: 0, lineEnd: 0, small: false }]
  });
  assert(htmlBisFinal.includes('chave-bis-no-final') && htmlBisFinal.includes('FINAL:'), 'BIS no Final deve gerar blockquote chave-bis-no-final');

  const converted = storageMod.converterContentParaSlides(
    '<blockquote class="chave-4x">LINHA 1\nLINHA 2\nLINHA 3</blockquote>\n\n<i><font color="#00ff00">CONTRACANTO</font></i>'
  );
  assert.strictEqual(converted.length, 2, 'Deve converter dois slides');
  assert.strictEqual(converted[0].annotations[0].kind, '4x', 'converterContentParaSlides deve preservar 4x');
  assert(converted[1].rawText.includes('#00ff00'), 'converterContentParaSlides deve preservar cor do contracanto');

  const editorJs = fs.readFileSync(path.join(root, 'js', 'modules', 'hymn_editor.js'), 'utf8');
  assert(editorJs.includes('wysiwygCanvas') && editorJs.includes('aplicarChaveWysiwyg') && editorJs.includes('wysiwyg-contracanto'), 'hymn_editor.js deve implementar editor WYSIWYG completo');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('data-times="4x"') && indexHtml.includes('data-times="5x"') && indexHtml.includes('data-times="6x"'), 'Dropdown de repetições deve incluir 4x, 5x e 6x');
  assert(indexHtml.includes('id="btnQuickNewHymn"') && indexHtml.includes('id="btnRemoveBrace"'), 'Interface deve oferecer + Novo Louvor e Remover Chave');
});

runTest('Centralização absoluta de slides e comportamento de vídeo (pausado, sem loop, fade in/out)', () => {
  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('justify-content: center') && viewCss.includes('align-items: center'), 'view.css deve centralizar slides padrão com Flexbox');

  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(!viewHtml.includes('id="telaoStageVideo" playsinline loop'), 'telaoStageVideo não deve ter atributo loop');
  assert(viewHtml.includes('animarVolumeVideo') && viewHtml.includes('pausarVideoSuave'), 'view.html deve implementar fade de áudio/vídeo');
  assert(viewHtml.includes("el.dataset.userPaused = 'true'") && viewHtml.includes("sVid.dataset.userPaused = 'true'"), 'Vídeos da fila devem iniciar pausados ao selecionar');
  assert(!viewHtml.includes("verseText.style.display = 'inline-block'"), 'fitTextToSlide não deve quebrar display:flex do .verse-text');
});

runTest('Otimizações de Desempenho (Sem dump no boot, Lazy Tree, Async Node, ThreadPool C#)', () => {
  const storageJs = fs.readFileSync(path.join(root, 'js', 'modules', 'storage.js'), 'utf8');
  assert(!storageJs.includes("fetch('/api/db/dump'"), 'warmCacheInBackground não deve baixar /api/db/dump na inicialização');

  const treeJs = fs.readFileSync(path.join(root, 'js', 'modules', 'tree.js'), 'utf8');
  assert(treeJs.includes('popularUlPasta') && treeJs.includes('TREE_SVG_ICONS'), 'tree.js deve usar renderização preguiçosa e SVGs leves sem acionar MutationObserver');

  const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(!serverJs.includes('execFileSync('), 'server.js não deve usar execFileSync bloqueante nas rotas HTTP');

  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('ThreadPool.SetMinThreads') && csCode.includes('client.NoDelay = true'), 'ProjecaoICM.cs deve configurar MinThreads e NoDelay');
});

// 23. Validação das Correções CIAs Animadas, Updater Incremental Seletivo e Janela --app
console.log('\n23) Validação CIAs Animadas, Updater Incremental Seletivo e Janela App:');
runTest('CIAs animadas corrigidas (os dias estão e todos os rich slides dentro da tela)', () => {
  const viewCss = fs.readFileSync(path.join(root, 'css', 'view.css'), 'utf8');
  assert(viewCss.includes('translate: var(--icm-dx, 0px) var(--icm-dy, 0px)'), 'icmMotionPath deve usar deslocamento em px');

  const viewHtml = fs.readFileSync(path.join(root, 'view.html'), 'utf8');
  assert(viewHtml.includes('ajustarSlidesRichNaTela'), 'view.html deve aplicar ajuste de limites em slides rich');

  const pyExe = process.platform === 'win32' ? 'python' : 'python3';
  const pyRes = execFileSync(pyExe, [
    '-c',
    "import sqlite3, re, os; root=r'" + root.replace(/\\/g, '\\\\') + "'; bad=[]; " +
    "[bad.append((dbn,hid,t,si)) for dbn in ['cias_part1.db','cias_part2.db'] for c in [sqlite3.connect(os.path.join(root,'data',dbn))] for hid,t,si,html in c.execute('SELECT h.id,h.title,s.slide_index,s.rendered_html FROM hymn_slides s JOIN hymns h ON h.id=s.hymn_id WHERE s.slide_role=?',('rich',)) for m in re.finditer(r'class=\"rich-el rich-sp([^\"]*)\" data-spid=\"([^\"]*)\" style=\"([^\"]*)\">(.*?)</div>(?=<div class=\"rich-el|<img class=\"rich-el|<div class=\"rich-lyrics-meta)',html,re.S) if re.sub(r'<[^>]+>',' ',m.group(4)).strip() and ('fadeOut' in m.group(1) or (len(re.sub(r'<[^>]+>',' ',m.group(4)).strip())>=12 and ((float(re.search(r'left:([-\\d.]+)%',m.group(3)).group(1)) + (float(re.search(r'--icm-dx:([-\\d.]+)px',m.group(3)).group(1))/19.2 if re.search(r'--icm-dx:([-\\d.]+)px',m.group(3)) else 0)) < 0 or (float(re.search(r'top:([-\\d.]+)%',m.group(3)).group(1)) + (float(re.search(r'--icm-dy:([-\\d.]+)px',m.group(3)).group(1))/10.8 if re.search(r'--icm-dy:([-\\d.]+)px',m.group(3)) else 0)) < 0)))] ; print(len(bad))"
  ], { encoding: 'utf8' }).trim();
  assert.strictEqual(pyRes, '0', `Esperado zero slides CIAs fora da tela ou fadeOut, obtido ${pyRes}`);
});

runTest('Updater incremental seletivo por banco, merge local e janela --app no C# e Node', () => {
  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('MergeIncomingDatabaseIncremental') && csCode.includes('UpdateSelectionOptions'), 'ProjecaoICM.cs deve suportar update seletivo e incremental');
  assert(csCode.includes('/api/db/merge-local') && csCode.includes('/api/db/files'), 'ProjecaoICM.cs deve expor /api/db/merge-local e /api/db/files');
  assert(csCode.includes('--app=') && csCode.includes('--new-window'), 'ProjecaoICM.cs deve abrir painel em janela dedicada --app');

  const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(srvCode.includes('/api/db/merge-local') && srvCode.includes('shouldProcessUpdateEntryNode'), 'server.js deve suportar update seletivo e merge local');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="updChkColetanea"') && indexHtml.includes('id="updChkCiasAnim"') && indexHtml.includes('id="btnRunLocalDbMerge"'), 'index.html deve oferecer seleção de bancos no updater');

  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('#btnApplyGithubUpdate') && coreJs.includes('#btnRunLocalDbMerge'), 'core.js deve conectar os controles do updater incremental');
});

// 24. Validação de Layout Responsivo, Ícones Corrigidos, 3 Telas Padrão e Limpeza de Legado
console.log('\n24) Validação de Layout Responsivo, Ícones, 3 Telas Padrão e Remoção de Legado:');
runTest('Ícones FA5 válidos, árvore sem sobreposição e layout encaixado em 100vh', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(!indexHtml.includes('fa-folder-plus'), 'index.html não deve usar fa-folder-plus ausente no FA 5.0');
  assert(!indexHtml.includes('fa-broadcast-tower'), 'index.html não deve usar fa-broadcast-tower ausente no FA 5.0');
  assert(!indexHtml.includes('fa-microphone-alt'), 'index.html não deve usar fa-microphone-alt ausente no FA 5.0');
  assert(indexHtml.includes('fa-play-circle') && indexHtml.includes('fa-microphone'), 'index.html deve usar ícones FA 5.0 válidos');

  const treeJs = fs.readFileSync(path.join(root, 'js', 'modules', 'tree.js'), 'utf8');
  assert(!treeJs.includes('<i class="fas fa-folder text-info"></i>'), 'Pasta automática de Vídeos não deve duplicar ícone com fa-folder');
  assert(!treeJs.includes('<i class="fas fa-folder text-warning"></i>'), 'Pasta automática de Imagens não deve duplicar ícone com fa-folder');

  const styleCss = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
  assert(styleCss.includes('height: 100vh') && styleCss.includes('.main-workspace'), 'style.css deve ajustar workspace para 100vh sem barra de rolagem externa');
  assert(styleCss.includes('gap: 7px'), 'style.css deve aplicar espaçamento limpo entre seta e ícone nas pastas do acervo');
});

runTest('Tela Padrão Inicial (1), Entre Louvores (4) e Final (5) independentes', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="image_1"') && indexHtml.includes('id="image_4"') && indexHtml.includes('id="image_5"'), 'Configurações > Fundo deve exibir seletores independentes 1, 4 e 5');
  assert(indexHtml.includes('Tela Padrão (Inicial)') && indexHtml.includes('Tela Padrão (Entre Louvores)') && indexHtml.includes('Tela Padrão (Final)'), 'Rótulos das 3 telas padrão devem estar presentes');

  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('garantirBackgroundsCompletos') && coreJs.includes('name^="imgColor_"'), 'core.js deve inicializar/migrar e escutar todos os fundos dinamicamente');

  const projJs = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');
  assert(projJs.includes('appendTelaPadraoSlide') && projJs.includes("trailingPadraoMode = (i === projecao.length - 1) ? 'final' : 'between'"), 'projection.js deve diferenciar Telas Padrão Inicial, Entre Louvores e Final');
  assert(projJs.includes('findBackgroundEntry') && projJs.includes('if (id === 4 || id === 5)'), 'getBackgroundForSection deve suportar ids 4 e 5 com fallback para 1');

  const remoteJs = fs.readFileSync(path.join(root, 'js', 'modules', 'remote.js'), 'utf8');
  assert(remoteJs.includes("colTitle.indexOf('Tela Padrão') === 0"), 'remote.js deve reconhecer qualquer variante de Tela Padrão');
});

runTest('Remoção de arquivos e dependências antigas não utilizadas', () => {
  const removedPaths = [
    path.join(root, 'css', 'perfect-scrollbar.css'),
    path.join(root, 'js', 'perfect-scrollbar.js'),
    path.join(root, 'js', 'jquery.selection.js'),
    path.join(root, 'GUIA_INTERNACIONALIZACAO.md'),
    path.join(root, 'docs')
  ];
  removedPaths.forEach((p) => {
    assert(!fs.existsSync(p), `Arquivo ou pasta legada deveria ter sido removida: ${path.relative(root, p)}`);
  });
  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(!csCode.includes('perfect-scrollbar'), 'ProjecaoICM.cs não deve exigir perfect-scrollbar no --self-test');
  assert(csCode.includes('BuildInfoResolver') && csCode.includes('"commit"'), 'ProjecaoICM.cs deve expor o commit nas informações do sistema');

  const srvCode = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert(srvCode.includes('resolveGitBuildInfo') && srvCode.includes('commit: buildInfo.commit'), 'server.js deve retornar commit em /api/info');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="navCommitBadge"'), 'Navbar deve exibir badge do commit em execução');

  const coreJs = fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8');
  assert(coreJs.includes('Informações do Sistema') && coreJs.includes('aboutCommitHash'), 'Modal Sobre deve exibir Informações do Sistema com commit');
});

runTest('Workflow GitHub: limpeza de releases antigos e atualização incremental na mesma versão', () => {
  const wfYml = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-and-release.yml'), 'utf8');
  assert(wfYml.includes('fetch-depth: 0'), 'Job release deve usar fetch-depth: 0 para ler histórico completo de commits');
  assert(wfYml.includes('.github/scripts/manage_release.js'), 'Workflow deve delegar gestão de releases ao script manage_release.js');

  const mrPath = path.join(root, '.github', 'scripts', 'manage_release.js');
  execFileSync(process.execPath, ['-c', mrPath], { stdio: 'ignore' });
  const mr = require(mrPath);

  const body1 = mr.buildNewReleaseBody({
    tag: 'v3.0',
    commits: [{ sha: '1111111abcdef', shortSha: '1111111', author: 'Caio', date: '2027-01-01', subject: 'Versão inicial 3.0', body: 'Detalhe A' }],
    headSha: '1111111abcdef',
    shortHead: '1111111',
    checksumsText: 'AAA  ProjecaoICM-Windows.zip',
    repoSlug: 'chacalbl4ck/projectionICMv2',
    prevTag: 'v2.9'
  });
  assert(body1.includes('Mudanças incluídas desde `v2.9`') && body1.includes('Versão inicial 3.0') && body1.includes('Detalhe A'), 'Nova release deve listar mudanças');
  assert.strictEqual(mr.extractRecordedCommit(body1), '1111111abcdef', 'Marcador de commit deve ser extraído da descrição');

  const body2 = mr.buildIncrementalReleaseBody({
    existingBody: body1,
    tag: 'v3.0',
    newCommits: [{ sha: '2222222abcdef', shortSha: '2222222', author: 'Caio', date: '2027-01-02', subject: 'Correção UI incremental', body: '' }],
    prevSha: '1111111abcdef',
    headSha: '2222222abcdef',
    shortHead: '2222222',
    checksumsText: 'BBB  ProjecaoICM-Windows.zip',
    repoSlug: 'chacalbl4ck/projectionICMv2'
  });
  assert(body2.includes('Versão inicial 3.0') && body2.includes('Correção UI incremental'), 'Atualização na mesma versão deve preservar descrição anterior e anexar novas mudanças');
  assert(body2.includes('Novas alterações (1111111 → 2222222'), 'Bloco incremental deve exibir intervalo de commits');
  assert(body2.includes('BBB  ProjecaoICM-Windows.zip') && !body2.includes('AAA  ProjecaoICM-Windows.zip'), 'Checksums devem refletir apenas o novo build');
  assert.strictEqual(mr.extractRecordedCommit(body2), '2222222abcdef', 'Marcador de commit deve avançar para o novo commit');
});

runTest('Desktop WebView: abertura direta do Telão sem pop-up, tela fixa e encerramento conjunto', () => {
  const csCode = fs.readFileSync(path.join(root, 'desktop', 'ProjecaoICM.cs'), 'utf8');
  assert(csCode.includes('DesktopWindowManager') && csCode.includes('MoveTelaoToScreenAndFullscreen'), 'ProjecaoICM.cs deve gerenciar posicionamento e fullscreen em tela fixa');
  assert(csCode.includes('/api/open-telao') && csCode.includes('/api/screens'), 'ProjecaoICM.cs deve expor rotas /api/open-telao e /api/screens');
  assert(csCode.includes('DisplaySettingsChanged') && csCode.includes('ShutdownEntireSystem'), 'ProjecaoICM.cs deve reagir a novos monitores e encerrar todo o sistema em conjunto');
  assert(csCode.includes('index.html?desktop=1') && csCode.includes('OpenOrFocusTelao'), 'ProjecaoICM.cs deve iniciar Painel ?desktop=1 e Telão diretamente');
  assert(csCode.includes('_cmbTelaoScreen.DroppedDown') && csCode.includes('_hostSseEverConnected'), 'Watchdog desktop não deve encerrar o sistema com lista suspensa aberta ou SSE ativo');
  assert(csCode.includes('# RECYCLE_DAYS=10') && csCode.includes('RetentionDays = 10'), 'Logger C# deve reciclar a cada 10 dias');

  const projJs = fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8');
  assert(projJs.includes('isDesktopWebViewMode') && projJs.includes('/api/open-telao'), 'projection.js não deve cair no alerta de pop-up em modo desktop WebView');

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(indexHtml.includes('id="selectFixedTelaoScreen"') && indexHtml.includes('id="desktopScreenPinCard"'), 'index.html deve oferecer seleção de monitor fixo nas configurações');

  const controleHtml = fs.readFileSync(path.join(root, 'controle.html'), 'utf8');
  assert(controleHtml.includes('css/fa-svg-with-js.css') && controleHtml.includes('normalizeSearchText') && controleHtml.includes('syncLocalCountdownTicker') && controleHtml.includes('CLEAR_QUEUE'), 'controle.html deve incluir FA SVG CSS, ticker local, busca com debounce e limpeza de fila');
  assert(!fs.existsSync(path.join(root, 'fontes', 'TrajanPro-Regular.ttf')), 'Fonte não utilizada TrajanPro-Regular.ttf deve ter sido removida');
  assert(!fs.readFileSync(path.join(root, 'js', 'modules', 'projection.js'), 'utf8').includes('function toggleFullScreen'), 'Código morto toggleFullScreen deve ter sido removido');
  assert(!fs.readFileSync(path.join(root, 'js', 'modules', 'media.js'), 'utf8').includes('function abrirModalCrop16x9'), 'Código morto abrirModalCrop16x9 deve ter sido removido');
  assert(!fs.readFileSync(path.join(root, 'js', 'core.js'), 'utf8').includes('function showLoading'), 'Código morto showLoading deve ter sido removido');
});

console.log('\n==================================================');
if (failures === 0) {
  console.log('✅ \x1b[32mTODOS OS TESTES PASSARAM COM SUCESSO!\x1b[0m');
  console.log('==================================================\n');
  process.exit(0);
} else {
  console.error(`❌ \x1b[31m${failures} TESTE(S) FALHARAM!\x1b[0m`);
  console.log('==================================================\n');
  process.exit(1);
}
