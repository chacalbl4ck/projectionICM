# Projeção ICM HTML5 `v3.0`

[![CI/CD - Projeção ICM](https://github.com/chacalbl4ck/projectionICMv2/actions/workflows/build-and-release.yml/badge.svg)](https://github.com/chacalbl4ck/projectionICMv2/actions/workflows/build-and-release.yml)
![Versão](https://img.shields.io/badge/vers%C3%A3o-3.0-blue.svg)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%20%7C%20Web%20%7C%20Mobile-brightgreen)
![Zero Dependências](https://img.shields.io/badge/depend%C3%AAncias-zero-orange)

Sistema moderno, modular e completo de projeção e transmissão de louvores, textos bíblicos, avisos e mídias para cultos da **Igreja Cristã Maranata**.

> **Aviso Importante:** Este software **não é um software oficial nem é endossado pela Igreja Cristã Maranata (ICM)**. Trata-se de um projeto independente, feito por membros para os membros.

Painel do Operador

![](/docs/assets/img/visao.gif)

---

## 🚀 Principais Recursos e Novidades (`v3.0`)

### 1. Novo Banco de Dados Relacional SQLite (`data/coletanea.db`) & Coletânea 2027
* **Armazenamento Relacional Estruturado:** Substituição definitiva do legado `data.json` por banco de dados **SQLite** ([`data/coletanea.db`](data/coletanea.db)) com tabelas normalizadas (`collections`, `hymns`, `hymn_slides`, `collection_assets`, `app_meta`) e cache offline sob demanda em IndexedDB (`HymnDB`).
* **Base Limpa — Edição 2027:** Acervo consolidado exclusivamente com a **Coletânea Principal (Edição 2027 — 754 louvores e 3.051 slides estruturados)**, removendo coletâneas antigas para máximo desempenho e carregamento instantâneo.
* **Editor Estruturado Slide a Slide (`js/modules/hymn_editor.js`):** Edição granular de cada slide com papéis litúrgicos (`Estrofe`, `CORO`, `FINAL`, `Instrumentos`) e anotações gráficas de repetição e vozes (`BIS`, `2X`, `3X`, `4X`, `[H]`, `[M]`), além de alternância rápida com modo texto puro.
* **Módulo Integrado de Importação/Atualização via PPTX:** Dentro de **Configurações → Coletânea PPTX**, permite:
  * **Atualizar Coletânea Principal** enviando um `.pptx` oficial (Slide 1 com índice e demais slides com letras e chaves gráficas), preservando louvores customizados pelo usuário.
  * **Importar Novo Louvor em PPTX Separado** diretamente para qualquer pasta escolhida, tanto no [`ProjecaoICM.exe`](ProjecaoICM.exe) (parser nativo C# sem Python) quanto no `server.js`.

### 2. Executável Windows 100% Autônomo e Zero-Download (`ProjecaoICM.exe`)
* **Todas as Dependências Embutidas:** O [`ProjecaoICM.exe`](ProjecaoICM.exe) empacota internamente todo o painel web, CSS/Bootstrap, FontAwesome local, bibliotecas JS, fontes tipográficas, imagens/chaves gráficas, textos bíblicos (`ACF` e `NVI`), banco SQLite `coletanea.db`, importador nativo de PPTX e gerador de QR Code offline — rodando em qualquer PC Windows sem precisar baixar nada nem instalar Node.js ou Python.
* **Gerenciamento de Porta, PIN Persistente & Atualização Segura:** Controle visual da porta HTTP (`server_settings.json`), persistência da ativação/desativação do PIN, log rotativo de 5 dias (`projecao_icm_log.txt`) e atualizador direto via GitHub preservando `data/coletanea.db` e configurações.

### 3. Sincronização de Aspect Ratio, Responsividade & Controle Mobile com Bíblia
* **Aspect Ratio Automático da Pré-visualização:** Sincroniza proporcionalmente com o telão físico (`16:9`, `4:3`, `16:10`), mantendo proporção fiel dos textos na miniatura e sem truncamentos em monitores menores.
* **Barra Inferior Centralizada:** Controles litúrgicos (**Congelar**, **Blackout**, **Contagem**) fixos e centralizados na base do painel.
* **Controle Remoto pelo Celular (`controle.html`):** Acesso instantâneo via QR Code e PIN pelo Wi-Fi (SSE em tempo real) com **Ao Vivo**, **Fila & Acervo** e **aba dedicada da Bíblia** (`ACF` / `NVI`) para buscar versículos/referências e enviar à fila ou projetar na hora.

### 4. Temas Personalizados Salvos & Contagem Regressiva Pré-Culto
* **Temas Personalizados (`Configurações → Tema / Fundo`):** Mantém apenas o tema **Padrão** integrado e permite que o operador salve, atualize e exclua seus próprios **temas personalizados** (armazenando imagens/vídeos de fundo, cores de fundo, tamanho da fonte e texto da tela padrão) no navegador (`localStorage` + `IndexedDB`).
* **Cronômetro Litúrgico Integrado:** Presets rápidos (1m a 15m), ajuste fino manual, `+1/-1 Min`, pausa/retomada e sincronização determinística entre Painel, Telão (`view.html`), Saída OBS (`obs.html`) e Celular (`controle.html`).
* **Fundo e Brasão Customizáveis:** Permite alterar ou remover tanto a imagem de fundo quanto a imagem/brasão exibida durante a contagem regressiva.

### 5. Aba Dedicada de Edição da Bíblia (`ACF` e `NVI`)
* **Editor Integrado (`js/bible.js`):** Aba **Edição da Bíblia** com seleção rápida por Versão (`ACF` / `NVI`), Livro e Capítulo, sincronizada automaticamente com a aba **Bíblia**.
* **Busca e Controle Granular:** Filtro instantâneo por número ou trecho do versículo (preservando versículos ocultos ao salvar), inserção de novo versículo e restauração individual ou de todo o capítulo para o texto original.
* **Persistência Leve e Exportação:** Salva somente as alterações em armazenamento local (`localStorage` + `MediaDB`), atualiza projeções bíblicas abertas em tempo real e permite exportar a base modificada em `.js`.

### 6. Controles de Vídeo ao Vivo, Reconexão Inteligente e Congelamento Real
* **Controles Inline de Vídeo:** Quando um vídeo está ativo na lista **Ao Vivo**, a própria linha exibe botões de **Play/Pause**, **Reiniciar**, **Retroceder 10s**, **Avançar 10s**, barra de progresso arrastável e minutagem (`MM:SS`), iniciando imediatamente a reprodução ao clicar em Play.
* **Resolução Direta de Pastas e `FileSystemFileHandle`:** Ao clicar em vídeos das pastas automáticas após reiniciar o navegador, o sistema reconecta a permissão da pasta no próprio gesto do usuário e transfere os dados diretamente para o Telão sem falhas 404.
* **Áudio Exclusivo no Telão e Sincronia:** A janela externa do Telão (`view.html`) e a pré-visualização permanecem sincronizadas no tempo de reprodução, mantendo a prévia sempre muda para evitar duplicidade ou eco na mesa de som.
* **Trava de Estado ao Minimizar/Restaurar:** Vídeos pausados pelo operador mantêm o estado de pausa mesmo se a janela do Telão for minimizada e restaurada.
* **Congelar Real:** Captura o último quadro exibido (imagens ou vídeos, incluindo fundos em movimento) respeitando o *aspect ratio* em tela cheia e **silencia imediatamente qualquer áudio de vídeo** enquanto permite ao operador preparar os próximos itens sem alterar o telão ao público.
* **Palco Fullscreen com Aspect Ratio:** Mídias e vídeos preenchem o telão respeitando proporcionalmente as dimensões da tela (`object-fit: contain`), sem cortes ou distorções.

### 7. Comunicação Nativa em Tempo Real (`BroadcastChannel`) & Saída OBS (`obs.html`)
* O painel (`index.html`), o telão externo (`view.html`), a saída transparente do OBS (`obs.html`) e a miniatura interna comunicam-se via `BroadcastChannel('projecao_icm_channel')` com monitor contínuo de conexão do Telão.
* **Saída OBS Lower Thirds:** Fundo 100% transparente em *glassmorphism* azul e dourado com badges contextuais (`LOUVOR`, `BÍBLIA`, `AVISO`), ocultamento automático em telas padrão/mídias e sincronia completa com **Blackout** e **Congelar**.

### 8. Pastas Automáticas (`videos/` e `imagens/`), Cache Offline e Mídias Sem Cópia
* **Pastas Automáticas Inteligentes:** Monitora pastas locais de vídeos e imagens com ordenação determinística, deduplicação por tipo e nome, preservação da seleção durante varreduras, cache offline em `IndexedDB` e reaproveitamento automático de permissões já concedidas.
* **Referenciamento Direto (Zero Cópia):** Mídias de vídeo (`.mp4`, `.avi`) e imagem (`.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`) selecionadas do disco não inflam o banco de dados.
* **Enquadramento 16:9 e Visualizador:** Modal de recorte interativo em `1920x1080` para imagens de fundo (Zoom e Posição X/Y) e pré-visualização de fotos/vídeos antes de enviar ao telão.

### 9. Busca por Título de Louvor, Busca Bíblica Avançada e Arquitetura Modular
* **Busca Otimizada de Louvores por Título:** Localiza louvores estritamente pelo título ou número (sem misturar com o texto interno da letra), garantindo resultados diretos e precisos no acervo. Mídias e avisos permanecem pesquisáveis por nome e conteúdo.
* **Mecanismo de Busca na Bíblia (ACF e NVI):** Campo de busca integrado na aba Bíblia que permite localizar instantaneamente qualquer versículo por termos e palavras-chave (ex: `amor nunca falha`, `pastor nada me faltara`) ou por referências abreviadas (ex: `Sl 23`, `João 3:16`, `1co 13:4-7`, `Ap 22:20`), com destaque visual dos termos, navegação automática nas listas e botão de adição direta (`+ Projetar`).
* **Carga Bíblica Sob Demanda:** Bases `bible/acf.js` e `bible/nvi.js` carregadas somente ao utilizar recursos bíblicos, mantendo abertura ágil do painel.
* **Banco de Dados & Cache Offline:** Persistência direta no SQLite ([`data/coletanea.db`](data/coletanea.db)) via `/api/db/*` com espelhamento em `IndexedDB` (`HymnDB` / `MediaDB`).
* Código organizado em módulos especializados:
  * [`js/modules/storage.js`](js/modules/storage.js): Camada `HymnDB` (SQLite + IndexedDB), `MediaDB` e construtor HTML estruturado de slides/chaves.
  * [`js/modules/hymn_editor.js`](js/modules/hymn_editor.js): Editor visual de louvores slide a slide com anotações gráficas (`BIS`, `2X..6X`, `[H]`, `[M]`).
  * [`js/modules/media.js`](js/modules/media.js): Mídias, cache de pastas automáticas, recorte 16:9 e visualizador.
  * [`js/modules/projection.js`](js/modules/projection.js): `BroadcastChannel`, fila Ao Vivo, controles de vídeo, Blackout, Congelar e Aspect Ratio.
  * [`js/modules/tree.js`](js/modules/tree.js): Árvore nativa de pastas, seleção e busca de louvores por título.
  * [`js/modules/remote.js`](js/modules/remote.js): Ponte Wi-Fi SSE, catálogo remoto, despacho de comandos e QR Code offline.
  * [`js/modules/logger.js`](js/modules/logger.js): Coletor local de logs integrado com rotação automática a cada 5 dias.

---

## 🛠️ Tecnologias Utilizadas

* **HTML5 / CSS3 / JavaScript Moderno (ES6+)**
* **SQLite (`data/coletanea.db` + `winsqlite3.dll`):** Banco relacional de alto desempenho para louvores, slides e chaves gráficas.
* **Desktop Autônomo C# / .NET Framework 4.x:** Servidor HTTP/SSE nativo, importador PPTX nativo, QR Code offline e interface tray.
* **Node.js (Módulos Nativos) & Python Stdlib (`tools/`):** Alternativa multiplataforma opcional para rodar via `node server.js`.
* **Reveal.js, Bootstrap 4, jQuery 3.3.1 & FontAwesome 5:** Todos embarcados localmente (zero dependência externa em nuvem).
* **BroadcastChannel API & Server-Sent Events (SSE):** Sincronização em tempo real entre Painel, Telão, OBS e Celular.
* **IndexedDB API (`HymnDB` / `MediaDB`):** Armazenamento local offline de alta capacidade.

---

## 🖥️ Compatibilidade

* **Google Chrome** (Recomendado)
* **Microsoft Edge** (Recomendado)
* **Mozilla Firefox / Opera / Brave**
* **Windows 10 / 11 (.NET Framework 4.x nativo):** executável [`ProjecaoICM.exe`](ProjecaoICM.exe) autônomo sem exigir Node.js
* **Node.js LTS** *(opcional — necessário apenas se optar por rodar `node server.js` manualmente em linha de comando ou Linux/macOS)*

---

## 📖 Como Usar

### 1. Executável Desktop Windows (`ProjecaoICM.exe`) — Recomendado
1. Dê um duplo clique em [`ProjecaoICM.exe`](ProjecaoICM.exe) (com o ícone oficial da Igreja Cristã Maranata).
2. O aplicativo inicia automaticamente o servidor local embutido *(sem exigir instalação do Node.js)*, abre o Painel de Controle e o **Telão** (`view.html`), exibe o **QR Code**, o link e o **PIN** do Controle Wi-Fi direto em sua janela e mantém o ícone disponível na barra de tarefas e na bandeja do sistema.
3. O executável também funciona de forma **portátil e autônoma** caso seja copiado sozinho para outra pasta ou outro computador Windows (extrai automaticamente os recursos em `%LocalAppData%\ProjecaoICM\app`).

### 2. Modo Tradicional via Navegador ou Servidor Node.js
1. Abra o arquivo [`index.html`](index.html) no navegador na tela de controle do operador *(ou execute `node server.js` no terminal caso esteja usando o **[Node.js LTS](https://nodejs.org/dist/v26.13.0/node-v26.13.0-x64.msi)** para habilitar o controle pelo celular sem o `.exe`)*.
2. O sistema abrirá **automaticamente** a janela do Telão ([`view.html`](view.html)) ao iniciar *(caso o navegador bloqueie o pop-up automático na primeira execução, autorize pop-ups para o endereço ou clique em **Abrir Telão agora** no aviso exibido)*. Arraste a janela para o projetor/TV e pressione **F11** para tela cheia.
3. No painel esquerdo, dê um **duplo clique** sobre qualquer hino, aviso ou mídia (ou selecione versículos nas abas **Bíblia** / **Edição da Bíblia**) para enviar à fila de projeção. As alterações nos louvores são gravadas automaticamente no banco relacional [`data/coletanea.db`](data/coletanea.db).
4. Para atualizar a Coletânea Principal com um novo `.pptx` oficial ou importar louvores avulsos em `.pptx`, acesse **Configurações → Coletânea PPTX**.
5. Na aba **Ao Vivo**, clique nos slides ou utilize as setas do teclado para conduzir o culto.

### 3. Controle Remoto pelo Celular no Wi-Fi
1. Inicie o sistema via [`ProjecaoICM.exe`](ProjecaoICM.exe) **ou** via `node server.js` no terminal *(caso opte por Node.js)*.
2. Escaneie o **QR Code** diretamente na janela do [`ProjecaoICM.exe`](ProjecaoICM.exe) **ou** clique em **Controle Wi-Fi** na barra superior do painel (`http://localhost:3000/index.html`).
3. Conecte o celular na **mesma rede Wi-Fi** do computador e escaneie o **QR Code** (ou acesse a URL exibida e informe o **PIN de 4 dígitos**).
4. Pelo celular (`controle.html`), acompanhe os slides ao vivo, avance/retroceda estrofes, acione **Blackout**, **Congelar**, **Tela Padrão**, controle vídeos e adicione itens do acervo à fila.

### 4. Transmissão para OBS Studio / vMix (Lower Thirds)
1. No painel principal, clique em **Saída OBS** ou adicione uma fonte do tipo **Navegador** (*Browser Source*) no OBS Studio apontando para [`obs.html`](obs.html) (`http://localhost:3000/obs.html` quando usando o servidor Wi-Fi ou `file:///.../obs.html` no modo direto).
2. Configure **Largura:** `1920` e **Altura:** `1080`.
3. As letras dos louvores, avisos e versículos aparecerão automaticamente no terço inferior com fundo transparente sobre a câmera.

---

## ⌨️ Tabela de Atalhos do Operador

Atalho | Ação
:---:|:---
`▲` / `◄` | Estrofe ou slide anterior
`▼` / `►` | Próxima estrofe ou slide
`Ctrl + S` | Salva o louvor em edição (quando na aba **Editar**)

> **Nota sobre Blackout e Congelar (Freeze):** Para assegurar total estabilidade ao digitar buscas de louvores, textos bíblicos e avisos (eliminando conflitos com as teclas `B` e `F`), o **Blackout** e o **Congelamento** são acionados exclusivamente pelos botões dedicados na interface e no controle remoto mobile.

---

## 🤖 Integração Contínua e Build Automatizado (GitHub Actions)

O repositório possui pipeline completo de CI/CD configurado em [`.github/workflows/build-and-release.yml`](.github/workflows/build-and-release.yml):

* **🧪 Testes de Integridade (Linux):** A cada *push* ou *pull request*, executa a suíte automatizada ([`test/test_suite.js`](test/test_suite.js)), validando a sintaxe de todos os módulos JavaScript, integridade das páginas HTML, funcionamento do parser de referências bíblicas, índice de busca e estrutura dos louvores no banco [`data/coletanea.db`](data/coletanea.db).
* **🪟 Compilação do Executável Windows (ProjecaoICM.exe):** Em ambiente Windows (`windows-latest`), compila o executável oficial com o compilador C# nativo (`csc.exe` do .NET Framework 4.8), embutindo o ícone oficial da Igreja Cristã Maranata e o pacote zip com todas as dependências da aplicação.
* **🛡️ Autoteste Automatizado (`--self-test`):** Executa em processo os testes de integridade dos ícones Win32, extração portátil completa, rotas HTTP/SSE, SQLite, importador PPTX e gerador de QR Code.
* **🔒 Checksum SHA-256 e Artefatos:** Gera automaticamente o hash criptográfico `SHA256SUMS.txt` e disponibiliza o executável compilado para download na aba **Actions** por 30 dias.
* **🚀 Publicação Automática de Releases:** Ao publicar uma tag de versão (ex: `git tag v3.0 && git push origin v3.0`) ou acionar manualmente via **Run workflow**, o GitHub Actions cria automaticamente uma nova Release no GitHub com os binários e hashes anexados.

### 🛠️ Comandos Úteis e Compilação Manual

#### 1. Executar a Suíte de Testes Localmente:
```bash
node test/test_suite.js
```

#### 2. Compilar o Executável Windows Manualmente:
A compilação do executável [`ProjecaoICM.exe`](ProjecaoICM.exe) utiliza o compilador C# padrão nativo do Windows (`csc.exe` do .NET Framework 4.x), dispensando dependências externas como Visual Studio ou MSBuild pesado.

* **Via script Node.js (Mais rápido e automatizado):**
  ```bash
  node desktop/Compilar_Exe.js
  ```
  O script executa os seguintes passos automáticos:
  1. Compila o gerador de ícones `Gerar_Icone_ICM.cs` e gera o `imagens/ProjecaoICM.ico` multicamada (16x16, 32x32, 48x48, 64x64, 128x128 e 256x256).
  2. Compacta a aplicação web (`index.html`, `view.html`, `obs.html`, `controle.html`, `bible`, `css`, `data`, `fontes`, `imagens`, `js`) em `app_bundle.zip`.
  3. Compila `desktop/ProjecaoICM.cs` em `ProjecaoICM.exe` com ícone Win32 e bundle embutido como `resource`.

* **Via PowerShell puro (sem Node.js instalado):**
  ```powershell
  # Localiza o csc.exe do .NET Framework 4.0/4.8
  $csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
  
  # Compilação direta usando o script desktop/Compilar_Exe.js ou csc nativo
  node desktop/Compilar_Exe.js
  ```

#### 3. Executar o Autoteste do Executável:
```powershell
cmd /c "ProjecaoICM.exe --self-test"
```

---

## 👤 Autoria e Manutenção

### Manutenedores do Projeto (`v3.0`)
* **ICM — Leopoldina / MG**
  * **Caio Monteiro**
    * **E-mail:** [caiormleo@outlook.com.br](mailto:caiormleo@outlook.com.br)
    * **GitHub:** [@chacalbl4ck](https://github.com/chacalbl4ck)
  * **André Castilho**
    * **E-mail:** [atendimento@amcast.com.br](mailto:atendimento@amcast.com.br)

### Desenvolvimento Original
* **Desenvolvido originalmente por:** Ítalo Carvalho Zaina
* **Revisores originais:** Ítalo, Sinvaldo, Geff
