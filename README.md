# Projeção ICM HTML5 `v3.0`

[![CI/CD - Projeção ICM](https://github.com/chacalbl4ck/projectionICMv2/actions/workflows/build-and-release.yml/badge.svg)](https://github.com/chacalbl4ck/projectionICMv2/actions/workflows/build-and-release.yml)
![Versão](https://img.shields.io/badge/vers%C3%A3o-3.0-blue.svg)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%20%7C%20Web%20%7C%20Mobile-brightgreen)
![Zero Dependências](https://img.shields.io/badge/depend%C3%AAncias-zero-orange)

Sistema moderno, modular e 100% offline de projeção e transmissão de louvores, textos bíblicos, avisos e mídias para cultos da **Igreja Cristã Maranata**.

> **Aviso Importante:** Este software **não é um software oficial nem é endossado pela Igreja Cristã Maranata (ICM)**. Trata-se de um projeto independente, feito por membros para os membros.

![Projeção ICM](imagens/social-preview.png)

---

## 🚀 Principais Recursos (`v3.0`)

### 1. Arquitetura Multi-Banco Relacional SQLite (Pasta `data/`) & Coletâneas
* **Bancos Externos na Pasta `data/`:** Dados armazenados em bancos relacionais **SQLite** independentes mantidos **fora do executável** (na pasta `data/` ao lado de `ProjecaoICM.exe`), com tabelas normalizadas (`collections`, `hymns`, `hymn_slides`, `collection_assets`, `media_assets`, `app_meta`) e cache offline sob demanda em IndexedDB (`HymnDB`):
  * [`data/coletanea.db`](data/coletanea.db): **Coletânea Principal (Edição 2027)** — `754` louvores (`3.051` slides estruturados) com `CORO`, `FINAL`, `[H]`, `[M]` e chaves gráficas (`BIS`, `2X..6X`).
  * [`data/cias_part1.db`](data/cias_part1.db) e [`data/cias_part2.db`](data/cias_part2.db): **Coletânea CIAs (Animada)** — `225` louvores (`1.058` slides gráficos em palco `1920x1080` com animações CSS calibradas para permanecer dentro da tela e mídias servidas sob demanda via `/api/db/asset`).
  * [`data/cias_sem_animacao.db`](data/cias_sem_animacao.db): **Coletânea CIAs (Sem Animação)** — `241` louvores (`955` slides em texto leve estruturado).
  * **`data/user_1.db`, `data/user_2.db`, ... *(geração automática)*:** Novos louvores criados ou importados pelo operador são gravados em bancos separados de usuário com limite de **80 MB** por arquivo; ao atingir esse tamanho, o próximo shard sequencial é criado automaticamente e preservado nas atualizações.
* **Updater Incremental Seletivo (`Configurações → Coletânea PPTX`):** Permite selecionar exatamente **quais bancos** atualizar (*Coletânea Principal*, *CIAs Animada*, *CIAs Sem Animação*), baixando direto do GitHub ou a partir de um arquivo `.db` local. A sincronização é **incremental**: adiciona novos louvores, atualiza ou remove apenas itens oficiais alterados e **preserva louvores criados ou editados pelo usuário**.
* **Importação via PPTX:** Permite importar um novo louvor avulso em `.pptx` para qualquer pasta ou atualizar a Coletânea Principal com um arquivo `.pptx` oficial (tanto no `ProjecaoICM.exe` com parser C# nativo quanto via `server.js`).

### 2. Editor Visual WYSIWYG de Louvores & Chaves Litúrgicas
* **Editor WYSIWYG Direto no Texto (`js/modules/hymn_editor.js`):** Edição fluida em um único documento com divisores visuais de slide (*Enter duplo* ou botão **Quebrar Slide**), alternância para **Modo Texto** quando desejado e criação rápida (**+ Novo Louvor**).
* **Formatação Litúrgica em 1 Clique:** Botões dedicados para **CORO**, **FINAL**, **Instr.**, **Contracanto** (verde itálico) e destaque em amarelo itálico.
* **Repetições e Chaves Gráficas:** Aplicação visual e renderização fiel no Telão para `} BIS`, `} 2x`, `} 3x`, `} 4x`, `} 5x`, `} 6x`, `} BIS no Final`, `} [H]`, `} [M]` ou chave personalizada.
* **Centralização Absoluta no Telão (`css/view.css` / `view.html`):** Slides de letras e citações utilizam posicionamento Flexbox centralizado e dimensionamento dinâmico preservado (`fitTextToSlide`) para impedir deslocamentos fora de centro.

### 3. Três Telas Padrão Independentes & Temas Personalizados
* **Telas Padrão Separadas (`Configurações → Fundo`):** Permite escolher imagem, vídeo ou cor sólida **independentes** para:
  * **Tela Padrão (Inicial):** exibida antes do início dos itens da fila.
  * **Tela Padrão (Entre Louvores):** exibida entre um louvor/item e outro durante o culto.
  * **Tela Padrão (Final):** exibida após o último item da fila ao encerramento.
* **Texto "MARANATA | O Senhor Jesus vem!" Opcional:** Configurável na aba **Tela Padrão**.
* **Temas Personalizados (`Configurações → Tema`):** Salve, atualize e remova seus próprios conjuntos de fundos, cores, fonte e tela padrão.

### 4. Reprodução Segura de Vídeos, Pastas Automáticas & Desempenho
* **Vídeos sem Autoplay Abrupto e Sem Loop:** Vídeos na fila de projeção iniciam **pausados** ao serem selecionados, executam **fade-in/fade-out suave** de imagem e áudio (`pausarVideoSuave` / `animarVolumeVideo`) e **não repetem automaticamente** após terminarem (só tocam novamente se o operador pressionar Play).
* **Áudio Exclusivo no Telão:** A pré-visualização no painel permanece muda para evitar eco, enquanto o operador controla Play/Pause, Reinício, ±10s e barra de progresso inline na aba **Ao Vivo**.
* **Pastas Automáticas (`videos/` e imagens locais):** Monitoramento com cache local (`IndexedDB`), reconexão de permissões sob demanda e referenciamento direto de mídia sem copiar arquivos para o banco.
* **Desempenho Otimizado para Hardware Modesto (Windows 11 / CPUs Pentium):** Carregamento sem despejo completo de banco no boot (consulta de catálogo leve `/api/db/catalog` e carga de slides sob demanda), renderização preguiçosa da árvore (`tree.js`), execução assíncrona no Node.js e `ThreadPool` + `NoDelay` ajustados no servidor C#.

### 5. Executável Windows Portátil (`ProjecaoICM.exe`) & Janela Nativa `--app`
* **Execução Simples em Janela Dedicada (`--app`):** Ao iniciar [`ProjecaoICM.exe`](ProjecaoICM.exe), o painel abre automaticamente em janela dedicada limpa (sem abas ou barras do navegador), mantém bandeja do sistema com QR Code e PIN do controle Wi-Fi e inicia em seguida a janela do Telão (`view.html`).
* **Pacote Portátil (~7 MB + pasta `data/`):** Embute toda a interface web, Bootstrap 4, FontAwesome 5 local, Reveal.js, jQuery, fontes tipográficas, chaves gráficas, Bíblia `ACF`/`NVI`, parser PPTX e gerador de QR Code offline.

### 6. Bíblia (`ACF` / `NVI`), Edição da Bíblia, OBS Studio & Controle Remoto Wi-Fi
* **Aba Bíblia e Busca Inteligente (`js/bible.js`):** Carga sob demanda para manter o boot rápido, busca por palavras-chave ou referências (ex.: `Sl 23`, `João 3:16`, `1co 13:4-7`) e aba dedicada **Edição da Bíblia** com salvamento local e exportação `.js`.
* **Controles Litúrgicos (`Congelar`, `Blackout`, `Contagem`):** Barra inferior fixa centralizada ao alcance imediato sem barras de rolagem externas em resoluções a partir de `1280x720` / `1366x768`.
* **Saída OBS Studio / vMix ([`obs.html`](obs.html)):** Lower thirds transparentes (`1920x1080`) com sincronia em tempo real via `BroadcastChannel`.
* **Controle Remoto Mobile ([`controle.html`](controle.html)):** Controle completo via Wi-Fi com QR Code, PIN de 4 dígitos, Server-Sent Events (SSE), controle de vídeo e envio direto de versículos bíblicos.

---

## 🛠️ Estrutura do Projeto

```text
projectionICMv2/
├── ProjecaoICM.exe          # Executável Windows autônomo (.NET Framework 4.x)
├── index.html               # Painel de controle do operador
├── view.html                # Janela de projeção (Telão em Reveal.js)
├── obs.html                 # Saída transparente (Lower Thirds para OBS/vMix)
├── controle.html            # Interface mobile para controle remoto via Wi-Fi
├── server.js                # Servidor HTTP/SSE alternativo em Node.js
├── bible/                   # Bases bíblicas carregadas sob demanda (acf.js, nvi.js)
├── css/                     # Estilos do painel, telão e tema ICM (Bootstrap 4 local)
├── data/                    # Bancos SQLite externos (coletanea.db, cias_*.db, user_*.db)
├── desktop/                 # Código-fonte C# (ProjecaoICM.cs), ícone e compilador
├── fontes/                  # Fontes tipográficas e ícone vetorial da ICM
├── imagens/                 # Planos de fundo padrão, chaves de repetição e ícones
├── js/modules/              # Módulos: storage, hymn_editor, media, projection, tree, remote, logger
├── test/                    # Suíte automatizada de integridade (test_suite.js)
└── tools/                   # Utilitários Python para inspeção e geração dos bancos SQLite
```

---

## 📖 Como Usar

### 1. Executável Desktop Windows (`ProjecaoICM-Windows.zip`) — Recomendado

> **⚠️ Requisito dos Bancos de Dados:** Os louvores ficam na pasta **`data/`** externa ao executável. Mantenha sempre `ProjecaoICM.exe` ao lado da pasta `data/`:
> ```text
> ProjecaoICM-Windows/
> ├── ProjecaoICM.exe
> ├── README.md
> └── data/
>     ├── coletanea.db          (Coletânea Principal 2027)
>     ├── cias_part1.db         (CIAs Animada - Parte 1)
>     ├── cias_part2.db         (CIAs Animada - Parte 2)
>     ├── cias_sem_animacao.db  (CIAs Sem Animação)
>     └── user_1.db             (Criado automaticamente ao salvar novos louvores — até 80 MB)
> ```

1. Baixe **`ProjecaoICM-Windows.zip`** na aba **Releases** do GitHub e **extraia todo o conteúdo** preservando a pasta `data/`.
2. Execute [`ProjecaoICM.exe`](ProjecaoICM.exe). O aplicativo inicia o servidor local embutido, carrega os bancos SQLite da pasta `data/`, abre o Painel de Controle e o Telão (`view.html`) e exibe o QR Code/PIN do Controle Wi-Fi.
3. No painel esquerdo (**Acervo**), dê duplo clique em qualquer louvor, aviso ou mídia (ou selecione versículos na aba **Bíblia**) para montar a fila.
4. Na aba **Ao Vivo**, clique nos slides ou use as setas do teclado para conduzir o culto.

### 2. Modo Alternativo via Node.js
1. Execute `node server.js` na raiz do projeto (requer [Node.js LTS](https://nodejs.org/)).
2. Acesse `http://localhost:3000/index.html` no Chrome ou Edge; o Telão ([`view.html`](view.html)) abrirá automaticamente para ser posicionado no projetor/TV em tela cheia (`F11`).

### 3. Controle Remoto pelo Celular no Wi-Fi
1. Conecte o celular na mesma rede Wi-Fi do computador.
2. Leia o **QR Code** exibido na janela do `ProjecaoICM.exe` (ou no botão **Wi-Fi** do painel) e digite o **PIN de 4 dígitos**.
3. Pelo celular (`controle.html`), navegue pelos slides, acione **Blackout**, **Congelar**, **Contagem Regressiva**, controle vídeos e pesquise/adicione hinos ou versículos da Bíblia.

### 4. Transmissão para OBS Studio / vMix (Lower Thirds)
1. Adicione uma fonte **Navegador** (*Browser Source*) apontando para `http://localhost:3000/obs.html` *(ou a porta configurada)*.
2. Defina **Largura:** `1920` e **Altura:** `1080`.
3. O terço inferior acompanha automaticamente letras, Bíblia e avisos, ocultando-se nas telas padrão, Blackout e mídias.

---

## ⌨️ Atalhos do Operador

Atalho | Ação
:---:|:---
`▲` / `◄` | Estrofe ou slide anterior
`▼` / `►` | Próxima estrofe ou slide
`Ctrl + S` | Salvar o louvor em edição (na aba **Edição**)

> **Obs.:** Para evitar disparos acidentais durante buscas textuais, **Blackout** e **Congelar** são acionados exclusivamente pelos botões da barra inferior e pelo controle remoto mobile.

---

## 🤖 Desenvolvimento, Testes e Compilação

O pipeline em [`.github/workflows/build-and-release.yml`](.github/workflows/build-and-release.yml) executa os testes em Node.js, compila o executável nativo Windows com `csc.exe`, valida o `--self-test` e publica os artefatos com `SHA256SUMS.txt`.

### Comandos Locais
```bash
# Executar a suíte completa de testes
node test/test_suite.js

# Compilar ProjecaoICM.exe (usa csc.exe nativo do .NET Framework 4.x)
node desktop/Compilar_Exe.js

# Executar autoteste integrado do executável compilado
ProjecaoICM.exe --self-test
```

---

## 👤 Autoria e Manutenção

### Manutenedores do Projeto (`v3.0`)
* **ICM — Leopoldina / MG**
  * **Caio Monteiro** — [caiormleo@outlook.com.br](mailto:caiormleo@outlook.com.br) • GitHub: [@chacalbl4ck](https://github.com/chacalbl4ck)
  * **André Castilho** — [atendimento@amcast.com.br](mailto:atendimento@amcast.com.br)

### Desenvolvimento Original
* **Desenvolvido originalmente por:** Ítalo Carvalho Zaina
* **Revisores originais:** Ítalo, Sinvaldo, Geff
