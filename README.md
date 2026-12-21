# Cartazes Popular Pet

Gerador de cartazes de preço em HTML responsivo, substituindo as planilhas Excel
(Super Oferta, Preço Baixo, Leve + Pague -, Liquida Pop).

## Fluxo
1. **Formato**: A4 (1 por folha) · A5 (2 por folha A4 horizontal) · A7 (8 por folha, 2 × 4). Papel A4 ou A3.
2. **Tipo de cartaz**: Super Oferta · Preço Baixo · Leve + Pague - · Super Oferta Verão · Leve + Pague - Verão · Liquida Pop.
3. **Produto**: digite o SKU (código), o EAN ou parte da descrição. Nome e EAN vêm da base; informe os preços.
4. **Gerar**: `PDF / Imprimir` (escolha "Salvar como PDF") ou `Imagem` (um PNG por folha).

A lista fica salva no navegador (localStorage). Também é possível importar uma planilha
(`codigo; descricao; preco_de; preco_por; leve; validade; copias`), botão **Modelo** baixa o exemplo.

## Base de produtos
Lida ao vivo da planilha publicada no Google Sheets (`Base Dados Cartazes 2025`), colunas
`PRODUTO | EAN | DESCRIÇÃO | SEÇÃO`. Fica em cache no navegador por 12h; o botão **↻ Base** força a atualização.
Para trocar a fonte, altere `BASE_CSV_URL` em `js/app.js`.

## Regras aplicadas
- Super Oferta e Liquida Pop: DE precisa ser maior que POR.
- Liquida Pop: data de validade obrigatória; economia e % de desconto calculados.
- Leve + Pague -: informa a quantidade e o preço total do kit; o preço unitário é calculado.
- Descrição genérica: botão "✍️ Descrição genérica (sem SKU)" ou Enter numa busca sem resultado, para ofertas manuais (ex.: TODA LINHA DE AREIAS).
- Produtos com prefixo `D -` na base (possível descontinuado) ou seção `NÃO USAR` geram aviso.
- Itens com pendência ficam marcados com ⚠️ e bloqueiam a geração do PDF/imagem.

## Estrutura
```
index.html          página
css/app.css         layout da tela, dos cartazes e da impressão
js/app.js           lógica (base, busca, lista, render, exportação)
js/vendor/          modern-screenshot (exportar PNG)
assets/             artes de topo de cada tipo de cartaz
```
