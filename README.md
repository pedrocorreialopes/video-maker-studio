# Video Maker Studio

Editor de vídeos completo no navegador, inspirado no Microsoft Windows Movie Maker: linha do tempo com 6 faixas, pré-visualização em tempo real, biblioteca de mídias, efeitos, transições, textos animados, áudio mixado e **exportação real de vídeo** (MP4/H.264 ou WebM com áudio).

Aplicativo 100% estático (HTML + CSS + JavaScript ES Modules), sem backend. Todos os dados ficam no navegador do usuário (IndexedDB).

## Como usar

1. Abra `index.html` no navegador (ou publique com Hosted Deploy).
2. Na primeira visita, um **projeto de demonstração** é criado automaticamente e o **tutorial interativo** é exibido.
3. Importe seus arquivos no painel **Mídia** (arraste e solte ou clique em "Importar arquivos"), arraste-os para a linha do tempo e edite.
4. Clique em **Exportar Vídeo** para gerar e baixar o arquivo final.

Para melhores resultados de exportação (MP4/H.264), use Chrome ou Edge atualizados. O Firefox grava WebM.

## Recursos implementados

### Interface
- Barra superior com nome do app, nome editável do projeto, menu **Projetos** (novo, abrir, salvar, duplicar, renomear, excluir, tutorial, sobre, exportar/importar JSON), botões Novo/Abrir/Salvar, Desfazer/Refazer e **Exportar Vídeo**.
- Tema escuro profissional com detalhes em azul, tooltips em todos os controles.
- Layout responsivo: desktop, notebook, tablet (inspetor em gaveta) e celular (painéis em folha inferior + barra de ações rápida).
- Modais para novo projeto, lista de projetos, exportação, tutorial, legendas, confirmações e avisos.

### Importação e biblioteca (`js/media.js`)
- Vídeos (MP4, WebM, MOV e outros suportados pelo navegador), imagens (JPG, PNG, GIF, WebP, SVG…), áudios (MP3, WAV, AAC, OGG, FLAC…).
- Importação múltipla, arrastar e soltar, miniaturas (vídeo/imagem), duração, resolução, tamanho, filtro por categoria (Todas/Vídeos/Imagens/Áudios), pré-visualização, remoção e duplicação por arrastar.
- Validação de formato com avisos; falhas de decodificação são informadas e não deixam lixo no banco.

### Linha do tempo (`js/timeline.js`)
- Faixas independentes: **Textos, Imagens, Vídeos, Efeitos sonoros, Narração, Música**.
- Arrastar clipes horizontalmente (e entre faixas compatíveis), redimensionar pelas bordas, encaixe magnético (playhead, início/fim de clipes), bloqueio de sobreposição nas faixas de mídia, camadas automáticas na faixa de Textos.
- Dividir no playhead (botão, inspetor ou tecla `S`), duplicar, copiar/colar, excluir, seleção múltipla (Shift/Ctrl + clique), selecionar tudo.
- Zoom (controle deslizante, +/−, ajustar à janela), régua com marcações de tempo, playhead vermelho, rolagem automática durante a reprodução, drop de mídias da biblioteca diretamente na faixa desejada.
- Ondas sonoras desenhadas nos clipes de áudio.

### Pré-visualização e composição (`js/compositor.js`)
- Canvas 2D em tempo real: vídeos, imagens, textos e emojis compostos por faixa, com transições, animações de entrada/saída, filtros e efeitos.
- Controles: reproduzir/pausar, início, retroceder/avançar, barra de progresso clicável, volume geral, tela cheia, tempo atual/duração.
- Reprodução sincronizada com a linha do tempo (áudio + vídeo).

### Edição de vídeo e imagem
- Cortar início/fim (bordas ou campos de tempo), dividir, remover, duplicar, velocidade (0.1×–8×, com atalhos 0.25×/0.5×/1×/1.5×/2×), câmera lenta/aceleração, **congelar quadro**, ajustar velocidade à duração.
- Girar (90° e controle fino), espelhar H/V, escala, posição, opacidade, bordas arredondadas, molduras decorativas.
- Ajustes: brilho, contraste, saturação, temperatura de cor.
- Filtros prontos: Original, Vívido, Frio, Quente, P&B, Vintage, Cinema, Suave.
- Efeitos com intensidade: Preto e branco, Sépia, Vintage, Desfoque, Nitidez, Vinheta, Brilho/Luz, Filme antigo, Cores cinematográficas, Feixes de luz, Glitch, Pixelização.
- Fotos: duração, enquadramento, zoom, **efeito Ken Burns** (9 movimentos), molduras, filters, apresentação automática de fotos.

### Textos (`js/panels.js` – painel Texto + inspetor)
- Título inicial, subtítulo, créditos finais, legenda, texto sobreposto, texto animado, balão de diálogo e texto personalizado.
- Personalização: fonte, tamanho, cor, negrito, itálico, alinhamento, sombra, contorno + cor, fundo + cor + opacidade, posição (controles + grade de 9 pontos), animações de entrada/saída (fade, slides, zoom, máquina de escrever), espaçamento de linhas/letras, duração.
- **Gerador de legendas**: ditado por voz (Web Speech API, quando disponível) ou digitação; cria clipes de legenda sincronizados automaticamente.

### Transições (`js/panels.js` + inspetor)
- Biblioteca com 13 transições: Dissolver, Esmaecer, Desvanecer, Cortina, Deslizar ←/→, Zoom, Giro, Revelação, Sobreposição, Circular, Mosaico, Partículas.
- Cada clipe visual tem transição de entrada configurável: tipo, duração, intensidade e direção; botão "Aplicar a todos".

### Áudio (`js/audio.js`, `js/generated.js`)
- Web Audio API: mixagem em tempo real de músicas, narração e efeitos sonoros + áudio dos vídeos.
- Volume, fade-in, fade-out, silenciar clipe, silenciar trechos (dados), loop/repetir até o fim, velocidade, ponto de entrada, ondas sonoras.
- **Gravação de narração** pelo microfone e **extração de áudio de vídeo** (quando decodificável).
- Biblioteca original sintetizada pelo app: 4 músicas (Amanhecer, Chuva Calma, Noite Neon, Festa) e 8 efeitos sonoros (Whoosh, Ding, Pop, Carrilhão, Câmera, Impacto, Brilho mágico, Rufar de tambor) — sem conteúdo protegido.

### Elementos, modelos e demonstração
- Emojis, adesivos vetoriais (estrela, coração, selo, explosão, seta, sublinhado + cor), molduras (branca, dourada, película, polaroid), fundos ilustrados.
- 8 Modelos prontos: Aniversário, Comemorativo, Institucional, Redes Sociais (9:16), Promocional (1:1), Introdução, Encerramento, Apresentação de Fotos. Cada modelo gera cenas ilustradas próprias, títulos, créditos e música.
- Projeto de demonstração criado no primeiro uso.

### Formatos do projeto
- Proporções: 16:9, 9:16, 1:1, 4:5, 4:3 (e base configurável).
- Resoluções: 480p, 720p HD, 1080p Full HD, 2K, 4K.
- FPS: 24, 30 ou 60. Cor de fundo configurável. Saída exibida em px.

### Exportação real (`js/exporter.js`)
- Renderização quadro a quadro da composição em canvas na resolução escolhida + captura via `canvas.captureStream` + `MediaRecorder`, com áudio misturado pelo Web Audio (músicas, efeitos, narração e som dos vídeos).
- Formatos detectados dinamicamente: MP4 (H.264 + AAC) quando o navegador suporta, senão WebM (VP9/VP8 + Opus).
- Qualidade baixa/média/alta (bitrate escalado por resolução e FPS), opção com/sem áudio.
- Modal com barra de progresso, percentual, tempo decorrido, tempo restante estimado, cancelar, mensagem de conclusão, pré-visualização e botão de download.
- Avisos para resoluções pesadas.

### Projetos (`js/db.js`, `js/state.js`)
- Salvamento automático (debounce + flush a cada 20 s e ao ocultar/fechar a aba), salvamento manual (Ctrl+S).
- Novo projeto (com escolha de proporção, resolução, FPS e iniciar vazio ou com demonstração), abrir (lista com miniaturas, abrir, renomear, duplicar, excluir com confirmação), duplicar/renomear/excluir o projeto atual, recuperação do último projeto aberto.
- Exportar/importar a estrutura do projeto em JSON (`.vms.json`).
- Armazenamento em IndexedDB: `projects` (JSON), `media` (Blobs), `kv` (preferências). Solicita armazenamento persistente quando suportado. O JSON não embute arquivos binários (mídias ficam referenciadas por id no IndexedDB).

### Atalhos de teclado
`Espaço` reproduzir/pausar · `Ctrl+Z` desfazer · `Ctrl+Y` / `Ctrl+Shift+Z` refazer · `Delete` excluir · `Ctrl+C` copiar · `Ctrl+V` colar no playhead · `Ctrl+D` duplicar · `Ctrl+S` salvar · `Ctrl+A` selecionar tudo · `S` dividir no playhead · `←/→` 0,1 s (Shift = 1 s) · `↑/↓` 1 s · `Home/End` início/fim · `F` tela cheia · `Esc` limpar seleção.

## Estrutura de arquivos

```
index.html            Estrutura da interface
css/style.css         Tema escuro, layout responsivo
js/app.js             Bootstrap, projetos, atalhos, transporte, tutorial
js/defs.js            Constantes: faixas, formatos, efeitos, transições, presets
js/utils.js           Utilidades, modais, toasts, formatação
js/db.js              IndexedDB (projetos, blobs de mídia, kv)
js/state.js           Estado, histórico (undo/redo), operações em clipes, autosave
js/media.js           Importação, metadados, miniaturas, biblioteca, URLs
js/generated.js       Músicas/efeitos sintetizados, cenas, fundos, molduras, adesivos
js/audio.js           Motor de áudio (Web Audio): mixagem, envelopes, ondas
js/compositor.js      Renderização em Canvas 2D (efeitos, transições, textos)
js/timeline.js        Linha do tempo interativa
js/inspector.js       Painel de propriedades do clipe e do projeto
js/panels.js          Painéis: Texto, Transições, Efeitos, Áudio, Elementos, Modelos
js/templates.js       Modelos prontos, apresentação de fotos, demo
js/exporter.js        Exportação real (MediaRecorder + captura de canvas/áudio)
```

## Armazenamento

- **IndexedDB `vms-studio`**: `projects` (metadados + clipes + referências de mídia), `media` (Blobs dos arquivos importados/gerados), `kv` (preferências: `lastProjectId`, `tutorialSeen`).
- Nenhum dado é enviado a servidores. Limpar os dados do site no navegador remove os projetos locais.

## Limitações conhecidas / próximos passos

- Exportação e áudio são em tempo real (a duração da gravação é igual à do vídeo). Abas em segundo plano podem causar perda de quadros; o app avisa para manter a aba visível.
- MP4/H.264 depende do suporte do navegador ao `MediaRecorder`; caso contrário, exporta em WebM.
- Codecs de vídeo não suportados pelo navegador (ex.: alguns MOV/AVI) não podem ser importados — o app mostra um aviso.
- Exportar/importar JSON leva apenas a estrutura: os arquivos de mídia permanecem no IndexedDB do navegador de origem (a importação em outro navegador mostra os clipes sem imagem até reimportar as mídias).
- Extração de áudio de vídeo e decodificação de áudio dependem do suporte do navegador.
- Integração futura com renderização no servidor (FFmpeg.wasm/servidor) possível: `exporter.js` isola o pipeline de renderização/captura.
