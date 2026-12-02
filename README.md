# Fichário

Aplicativo pessoal para organizar e revisar a leitura de artigos científicos: fichamento estruturado, checklist de genômica, leitura e marcação de PDFs, projetos e temas, conexões entre artigos, busca e revisão espaçada.

Roda inteiramente no navegador (**Google Chrome** ou **Edge** no computador). Não há servidor: os dados ficam numa pasta do seu computador.

## Onde ficam os dados

Na primeira vez, o Fichário pede para você escolher uma pasta. Nela ficam:

| Arquivo/pasta     | Conteúdo                                                        |
| ----------------- | --------------------------------------------------------------- |
| `fichario.json`   | artigos, fichamentos, checklists, marcações, anotações, perguntas |
| `pdfs/`           | cópias dos PDFs                                                 |
| `backups/`        | um backup diário automático (últimos 14 dias)                   |

Coloque essa pasta dentro do Google Drive/Dropbox/OneDrive para ter backup na nuvem.
O Chrome pede confirmação para acessar a pasta a cada nova sessão — é uma proteção do navegador.

## Funcionalidades

- **Adicionar artigo** pelo DOI ou pelo PDF (o DOI é detectado no PDF). Título, autores, ano, periódico, volume, número e páginas vêm do Crossref/DataCite.
- **Referências ABNT (NBR 6023) e APA 7** geradas automaticamente, com botão de copiar que mantém negrito/itálico ao colar no Word.
- **Fichamento**: tema, objetivo, base teórica, contexto, achados, contribuições, sugestões para pesquisas futuras e como dar continuidade.
- **Checklist de genômica**: acessos de dados (BioProject/SRA/ENA/GEO/BioSample viram links), plataforma e cobertura, genoma de referência, softwares e parâmetros, desenho amostral, marcadores e filtros, análises, código, limitações.
- **Leitor de PDF com marcações** em 5 categorias: trecho importante, conceito, método, resultado e ideia — cada uma com comentário e página. Guarda a última página lida e o progresso.
- **Projetos e temas**, com um artigo podendo pertencer a vários.
- **Conexões** entre artigos (estende, contradiz, confirma, usa o método de…) e sugestões automáticas por temas e palavras em comum.
- **Busca global** (Ctrl+K) em títulos, autores, fichamentos, checklists, marcações, anotações e perguntas, ignorando acentos.
- **Revisões**: perguntas com repetição espaçada (SM-2) e revisitas periódicas aos artigos lidos (7 dias, 1, 3, 6 e 12 meses).
- **Importar do Zotero**: exporte a coleção como *Zotero RDF* com *Exportar arquivos* marcado e escolha a pasta exportada. Coleções viram projetos e tags manuais viram temas.
- **Exportar** backup JSON e referências em BibTeX.

## Desenvolvimento

```bash
npm install
npm run dev
```

Para testar sem escolher uma pasta, abra `http://localhost:5173/?opfs` (usa o armazenamento interno do navegador).

O deploy no GitHub Pages é feito pelo workflow em `.github/workflows/deploy.yml` a cada push na `main`.
