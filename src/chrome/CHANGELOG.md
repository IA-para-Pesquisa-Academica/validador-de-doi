# Mudanças — Validador de DOI & PMID

Este arquivo registra o que mudou em cada versão **lançada** da extensão do
Chrome. A versão é a do `manifest.json`, e cada uma corresponde a uma tag:
`v<versão>` neste repositório, que publica a Release com o `.zip`, e
`extensao-v<versão>` no repositório de trabalho, que é de onde sai o envio à
Chrome Web Store.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e
o versionamento é [semântico](https://semver.org/lang/pt-BR/). As entradas
descrevem o que a pessoa que usa a extensão passa a ver, não o que mudou no
código: para isso existe o histórico do Git.

## [1.0.1] — 2026-12-31

### Corrigido

- O pacote `.zip` deixa de levar `README.md` e `CHANGELOG.md` dentro. O que
  vai no pacote é legível por qualquer pessoa que o descompacte, e
  documentação de repositório não é lugar dele. O `CHANGELOG` continua na
  raiz do repositório, que é onde a página de Releases o procura.

Nenhuma mudança de comportamento: a extensão instalada faz exatamente o
mesmo que a 1.0.0.

## [1.0.0] — 2026-12-31

Primeira versão enviada à Chrome Web Store. O que as versões internas
anteriores (0.1 a 0.4) construíram chega aqui como um conjunto só.

Esta versão não chegou à loja: a ficha foi recusada por excesso de nomes
próprios na descrição — uma lista de onze servidores de preprint, que a
extensão reconhece por prefixo sem falar com nenhum deles. A descrição passou
a dizer a mesma coisa por categoria. O pacote não tinha problema.

### Acrescentado

- **Varredura em um clique** de DOIs e PubMed IDs (PMID) em páginas de
  periódicos, Google Docs, Word Online, campos de texto e PDFs abertos em
  abas do Chrome, com marca verde para encontrado e vermelha para não
  verificado.
- **Sete registros consultados** conforme as fontes que você liga ou desliga:
  Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI e Unpaywall.
- **Três perguntas além de "existe"**, respondidas pelo próprio registro: se a
  obra foi **retratada** ou tem aviso de preocupação; se o **preprint** já saiu
  publicado, e com que DOI; e se **ano, primeiro autor e veículo** citados no
  texto batem com o que o registro traz. A extensão mostra o que o registro
  diz e deixa a comparação com quem lê — ela não afirma que uma referência foi
  inventada nem que foi escrita por IA.
- **Leitor de PDF próprio**, que marca os identificadores no documento aberto
  e abre o balão de inspeção ao passar o cursor.
- **Relatório em CSV e XLSX** com uma linha por identificador.
- **Painel em português, inglês e espanhol**, com tema diurno, noturno e
  automático.
- **Suplemento para o Microsoft Word**, distribuído à parte, com o mesmo
  núcleo de verificação.

### Privacidade

- Nenhum servidor intermediário: a extensão fala apenas com as APIs públicas
  dos registros. Não há conta, login, telemetria, analytics, pixel, cookie de
  terceiro nem código remoto.
- **O texto do seu documento nunca sai do navegador.** Saem os identificadores,
  e só quando você clica. É o que permite usar a ferramenta sobre manuscrito
  inédito e sobre parecer sob sigilo sem esbarrar no art. 7º da Portaria CNPq
  nº 3.004/2026 nem no art. 18 da Portaria CAPES nº 494/2026, que vedam
  submeter esse material a serviços de terceiros.
- A instalação **não pede `<all_urls>`**. O acesso amplo a sites é permissão
  opcional, pedida na hora em que você manda varrer uma página fora da lista
  de endereços de base.

### Notas

- Em páginas de preprint do bioRxiv e do medRxiv, a versão e a rota vêm
  coladas no DOI dentro dos links da própria página (`…v1.full.pdf`). A
  extensão poda esses sufixos, de modo que um artigo com dez links não vira
  dez identificadores diferentes em vermelho.
- A Elsevier deposita o aviso de retratação em direção invertida em pelo menos
  um registro conhecido (`10.1016/S0140-6736(20)31180-6`); a extensão trata os
  dois sentidos.

[1.0.1]: https://github.com/IA-para-Pesquisa-Academica/validador-de-doi/releases/tag/v1.0.1
[1.0.0]: https://github.com/IA-para-Pesquisa-Academica/validador-de-doi/releases/tag/v1.0.0
