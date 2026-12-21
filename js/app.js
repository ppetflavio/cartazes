(() => {
  'use strict';

  // ================== Configuração ==================
  const BASE_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQmZOJGwXb0VoeBWFqP68Ek-wtKkhvnv7lynzD4SJ-O0-es_jjjb8dev7EAE-qk1A/pub?output=csv';
  const BASE_FALLBACK_URL = 'produtos.csv';     // cópia local opcional (usada se a planilha publicada não responder)
  const EMBUTIDO = window.self !== window.top;   // rodando dentro de um iframe (prévia)
  const BASE_TTL_H = 12;                       // recarrega a base automaticamente após 12h
  const SCREENSHOT_URL = new URL('js/vendor/modern-screenshot.mjs', document.baseURI).href;
  const SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
  const LS_ESTADO = 'ppet.cartazes.estado.v1';
  const LS_BASE = 'ppet.cartazes.base.v1';

  const MODELOS = {
    super:   { nome: 'Super Oferta',   img: 'assets/topo-super-oferta.webp', campos: ['de'],             rotuloPor: 'Preço POR (R$) *', precoMax: 30 },
    preco:   { nome: 'Preço Baixo',    img: 'assets/topo-preco-baixo.webp',  campos: [],                 rotuloPor: 'Preço (R$) *',      precoMax: 32 },
    leve:    { nome: 'Leve + Pague -', img: 'assets/topo-leve-pague.webp',   campos: ['de', 'leve'],     rotuloPor: 'Preço total do kit (R$) *', precoMax: 26 },
    superVerao: { grupo: 'Verão', nome: 'Super Oferta Verão',   img: 'assets/topo-super-oferta-verao.webp', base: 'super', tema: 'verao', campos: ['de'],         rotuloPor: 'Preço POR (R$) *',          precoMax: 30 },
    leveVerao:  { grupo: 'Verão', nome: 'Leve + Pague - Verão', img: 'assets/topo-leve-pague-verao.webp',   base: 'leve',  tema: 'verao', campos: ['de', 'leve'], rotuloPor: 'Preço total do kit (R$) *', precoMax: 26 },
    liquida: { nome: 'Liquida Pop',    img: 'assets/topo-liquida-pop.webp',  campos: ['de', 'validade'], rotuloPor: 'Preço POR (R$) *', precoMax: 24 }
  };
  const FORMATOS = {
    a4:      { nome: 'A4', sub: '1 por folha',            n: 1, cls: 'f1', paisagem: false },
    aereo:   { nome: 'A5', sub: '2 por folha (horizontal)', n: 2, cls: 'f2', paisagem: true },
    gondola: { nome: 'A7', sub: '8 por folha (2 × 4)',     n: 8, cls: 'f8', paisagem: true }
  };
  const PAPEL = { A4: [210, 297], A3: [297, 420] };

  // ================== Utilidades ==================
  const $ = s => document.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const brl = n => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dataBR = iso => iso ? iso.split('-').reverse().join('/') : '';

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
    let s = String(v).replace(/[R$\s]/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  function dataISO(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10); // serial Excel
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : '';
  }

  let toastTimer;
  function toast(msg, erro = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('erro', erro);
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), erro ? 6000 : 3000);
  }

  // CSV com aspas; detecta ; ou ,
  function parseCSV(txt) {
    txt = txt.replace(/^\ufeff/, '');
    const primeira = txt.slice(0, txt.indexOf('\n') + 1 || undefined);
    const sep = (primeira.split(';').length > primeira.split(',').length) ? ';' : ',';
    const linhas = []; let campo = '', linha = [], aspas = false;
    for (let i = 0; i < txt.length; i++) {
      const c = txt[i];
      if (aspas) {
        if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
        else campo += c;
      } else if (c === '"') aspas = true;
      else if (c === sep) { linha.push(campo); campo = ''; }
      else if (c === '\n') { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); linha = []; campo = ''; }
      else campo += c;
    }
    if (campo !== '' || linha.length) { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); }
    return linhas;
  }

  // ================== Estado ==================
  const estado = Object.assign(
    { modelo: 'super', formato: 'a4', papel: 'A4', mostrarCodigo: true, zoom: null, itens: [] },
    (() => { try { return JSON.parse(localStorage.getItem(LS_ESTADO)) || {}; } catch { return {}; } })()
  );
  if (!MODELOS[estado.modelo]) estado.modelo = 'super';
  const salvarEstado = () => localStorage.setItem(LS_ESTADO, JSON.stringify(estado));
  let editandoId = null;

  // ================== Base de produtos ==================
  const base = { linhas: [], porCodigo: new Map(), porEan: new Map(), descNorm: [], ts: 0 };

  function indexar(linhas, ts) {
    base.linhas = linhas; base.ts = ts;
    base.porCodigo = new Map(); base.porEan = new Map();
    base.descNorm = new Array(linhas.length);
    linhas.forEach((l, i) => {
      base.porCodigo.set(l[0], l);
      if (l[1]) base.porEan.set(l[1], l);
      base.descNorm[i] = norm(l[2]);
    });
    atualizarStatusBase();
  }
  function atualizarStatusBase(erro) {
    const el = $('#baseStatus');
    if (erro && !base.linhas.length) { el.textContent = 'Base indisponível: busca desativada'; el.classList.add('erro'); return; }
    el.classList.toggle('erro', !!erro);
    const quando = base.ts ? new Date(base.ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    el.textContent = `Base: ${base.linhas.length.toLocaleString('pt-BR')} produtos · ${quando}${erro ? ' (offline, usando cache)' : ''}`;
  }
  async function baixarBase() {
    const btn = $('#btnAtualizarBase'); btn.disabled = true;
    try {
      let r = await fetch(BASE_CSV_URL, { cache: 'no-store' }).catch(() => null);
      if (!r?.ok) r = await fetch(BASE_FALLBACK_URL, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const csv = parseCSV(await r.text());
      const cab = csv.shift().map(norm);
      const iCod = cab.findIndex(h => h.startsWith('PRODUTO') || h.startsWith('CODIGO'));
      const iEan = cab.findIndex(h => h.startsWith('EAN'));
      const iDesc = cab.findIndex(h => h.startsWith('DESCRI'));
      const iSec = cab.findIndex(h => h.startsWith('SECAO') || h.startsWith('SETOR'));
      if (iCod < 0 || iDesc < 0) throw new Error('colunas PRODUTO/DESCRIÇÃO não encontradas');
      const linhas = [];
      for (const l of csv) {
        const cod = String(l[iCod] ?? '').trim();
        if (!cod) continue;
        linhas.push([cod, String(l[iEan] ?? '').trim(), String(l[iDesc] ?? '').trim(), String(l[iSec] ?? '').trim()]);
      }
      const ts = Date.now();
      indexar(linhas, ts);
      try { localStorage.setItem(LS_BASE, JSON.stringify({ ts, linhas })); } catch { /* cota cheia: segue só em memória */ }
      return true;
    } catch (e) {
      console.error('Falha ao carregar base', e);
      atualizarStatusBase(true);
      toast('Não consegui atualizar a base de produtos. ' + (base.linhas.length ? 'Usando a cópia salva.' : 'Digite a descrição manualmente.'), true);
      return false;
    } finally { btn.disabled = false; }
  }
  function iniciarBase() {
    let cache = null;
    try { cache = JSON.parse(localStorage.getItem(LS_BASE)); } catch { /* ignora */ }
    if (cache?.linhas?.length) indexar(cache.linhas, cache.ts);
    const velha = !cache || (Date.now() - cache.ts) > BASE_TTL_H * 36e5;
    if (velha) baixarBase();
  }

  function buscar(q, limite = 25) {
    q = q.trim();
    if (!q || !base.linhas.length) return [];
    const out = [], vistos = new Set();
    const add = l => { if (l && !vistos.has(l[0])) { vistos.add(l[0]); out.push(l); } };
    if (/^\d+$/.test(q)) {
      add(base.porCodigo.get(q));
      add(base.porEan.get(q));
      for (const l of base.linhas) { if (out.length >= limite) break; if (l[0].startsWith(q) || (q.length >= 5 && l[1].includes(q))) add(l); }
      return out;
    }
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    for (let i = 0; i < base.linhas.length && out.length < limite; i++) {
      const d = base.descNorm[i];
      if (tokens.every(t => d.includes(t))) add(base.linhas[i]);
    }
    // produtos ativos primeiro (sem prefixo "D - ")
    return out.sort((a, b) => (a[2].startsWith('D - ') ? 1 : 0) - (b[2].startsWith('D - ') ? 1 : 0));
  }
  const limparDesc = d => String(d || '').replace(/^D\s*-\s*/i, '').trim();
  function avisosProduto(l) {
    if (!l) return '';
    const a = [];
    if (/^D\s*-/i.test(l[2])) a.push('Produto marcado com "D -" na base (possível descontinuado). Confirme antes de imprimir.');
    if (/NAO USAR/.test(norm(l[3]))) a.push('Seção "NÃO USAR" na base.');
    return a.join(' ');
  }

  // Tipo-base do modelo: as versões sazonais (ex.: Verão) reaproveitam regras e layout do tipo original
  const tipo = (m = estado.modelo) => MODELOS[m]?.base || m;

  // ================== Regras por modelo ==================
  function validar(it, modelo = tipo()) {
    if (!it.descricao) return 'Sem descrição';
    if (!(it.preco_por > 0)) return 'Sem preço';
    if (modelo === 'super' && !(it.preco_de > it.preco_por)) return 'DE deve ser maior que POR';
    if (modelo === 'liquida') {
      if (!(it.preco_de > it.preco_por)) return 'DE deve ser maior que POR';
      if (!it.validade) return 'Sem data de validade';
    }
    if (modelo === 'leve') {
      if (!(it.leve >= 2)) return 'Leve deve ser 2 ou mais';
      if (it.preco_de && !(it.preco_de > it.preco_por / it.leve)) return 'Preço unitário do kit não é menor que o DE';
    }
    return '';
  }

  // ================== Render do cartaz ==================
  function htmlPreco(v, comRS = true) {
    const [i, c] = brl(v).split(',');
    return `<div class="p-preco" data-n="${i.length}">${comRS ? '<span class="rs">R$</span>' : ''}<span class="int">${i}</span><span class="cent">,${c}</span></div>`;
  }
  function htmlCod(it) {
    if (!estado.mostrarCodigo || (!it.ean && !it.codigo)) return '';
    return `<div class="p-cod"><span>Cód.: ${esc(it.ean)}</span><span>${esc(it.codigo)}</span></div>`;
  }
  function htmlCartaz(it) {
    const cfg = MODELOS[estado.modelo], m = tipo();
    const desc = `<h3 class="p-desc">${esc(it.descricao)}</h3>${htmlCod(it)}`;
    const topo = `<img class="p-topo" src="${cfg.img}" alt="">`;
    let corpo = '';
    if (m === 'super') {
      corpo = `${topo}<div class="p-corpo">${desc}</div>
        <div class="p-de">DE: R$ ${it.preco_de ? brl(it.preco_de) : '—'}</div>
        <div class="p-label">POR R$</div>${htmlPreco(it.preco_por, false)}
        <div class="p-rodape">APROVEITE!</div>`;
    } else if (m === 'preco') {
      corpo = `${topo}<div class="p-corpo">${desc}</div>
        <div class="p-label">POR APENAS R$</div>${htmlPreco(it.preco_por, false)}
        <div class="p-rodape">TODO DIA É DIA NA POPULAR PET</div>`;
    } else if (m === 'leve') {
      const un = it.leve ? it.preco_por / it.leve : 0;
      const de = it.preco_de ? `DE: R$ ${brl(it.preco_de)}<br>` : '';
      corpo = `${topo}<div class="p-corpo">${desc}</div>
        <div class="p-un">${de}POR: R$ ${brl(un)} Und</div>
        <div class="p-label">LEVE ${it.leve || '?'} POR</div>${htmlPreco(it.preco_por)}
        <div class="p-rodape">APROVEITE!</div>`;
    } else if (m === 'liquida') {
      const eco = it.preco_de ? it.preco_de - it.preco_por : 0;
      const pct = it.preco_de ? Math.round((eco / it.preco_de) * 100) : 0;
      corpo = `<div class="faixa">PRODUTO PRÓXIMO AO VENCIMENTO</div>${topo}
        <div class="p-corpo">${desc}</div>
        <div class="lp-de"><span class="lbl">De: R$</span><span class="valor">${it.preco_de ? brl(it.preco_de) : '—'}</span></div>
        <div class="lp-meio"><span class="por">Por Apenas</span><span class="economia"><small>VOCÊ ECONOMIZOU</small><b>R$ ${brl(Math.max(eco, 0))}</b></span></div>
        ${htmlPreco(it.preco_por)}
        <div class="desc-pct">${pct > 0 ? pct + '% DESCONTO' : '&nbsp;'}</div>
        <div class="faixa">PRODUTO PRÓXIMO AO VENCIMENTO</div>
        <div class="validade">DATA DE VALIDADE: <b>${dataBR(it.validade) || '__/__/____'}</b></div>`;
    }
    return `<article class="cartaz m-${m}${cfg.tema ? ' tema-' + cfg.tema : ''}" data-id="${it.id}" title="Clique para editar">${corpo}</article>`;
  }

  // Ajuste fino por cartaz (funciona com qualquer fonte instalada, ex.: Century Gothic no Windows):
  // 1) cada linha de uma só linha cabe na largura; 2) o preço cabe na largura;
  // 3) a descrição cabe inteira, sem corte, e o rodapé fica sempre visível —
  //    reduz primeiro a descrição (até 4,4cqh), depois o preço (até 70%), depois a descrição de novo.
  function ajustarFontes(raiz = document) {
    const max = MODELOS[estado.modelo].precoMax;
    const descMax = tipo() === 'liquida' ? 5.6 : 6.4;
    raiz.querySelectorAll('.cartaz[data-id]').forEach(c => {
      const H = c.clientHeight / 100; if (!H) return;
      const preco = c.querySelector('.p-preco'), desc = c.querySelector('.p-desc'), corpo = c.querySelector('.p-corpo');
      // linhas únicas: encolhe proporcionalmente se passar da largura
      c.querySelectorAll('.p-de,.p-un,.p-label,.p-rodape,.faixa,.lp-de,.validade,.p-cod,.desc-pct').forEach(el => {
        el.style.fontSize = '';
        if (el.scrollWidth > el.clientWidth + 1) {
          const cq = parseFloat(getComputedStyle(el).fontSize) / H;
          el.style.fontSize = (cq * el.clientWidth / el.scrollWidth * 0.97).toFixed(2) + 'cqh';
        }
      });
      if (!preco || !desc || !corpo) return;
      let fp = max, fd = descMax;
      const set = () => { preco.style.setProperty('--fs-int', fp + 'cqh'); desc.style.fontSize = fd.toFixed(1) + 'cqh'; };
      const estoura = () => corpo.scrollHeight > corpo.clientHeight || c.scrollHeight > c.clientHeight + 1 || preco.scrollHeight > preco.clientHeight + 1;
      set();
      while (preco.scrollWidth > preco.clientWidth + 1 && fp > 8) { fp -= 1; set(); }
      while (estoura() && fd > 4.4) { fd -= 0.2; set(); }
      while (estoura() && fp > max * 0.7) { fp -= 1; set(); }
      while (estoura() && fd > 2.2) { fd -= 0.2; set(); }
    });
  }

  function renderFolhas() {
    const f = FORMATOS[estado.formato];
    let [w, h] = PAPEL[estado.papel];
    if (f.paisagem) [w, h] = [h, w];
    document.documentElement.style.setProperty('--fw', w + 'mm');
    document.documentElement.style.setProperty('--fh', h + 'mm');
    $('#page-size').textContent = `@page{size:${estado.papel} ${f.paisagem ? 'landscape' : 'portrait'};margin:0}`;

    const fila = estado.itens.flatMap(it => Array(it.copias || 1).fill(it));
    const folhas = [];
    for (let i = 0; i < fila.length; i += f.n) {
      const slots = fila.slice(i, i + f.n).map(htmlCartaz);
      while (slots.length < f.n) slots.push('<div class="cartaz vazio"></div>');
      folhas.push(`<div class="folha ${f.cls}">${slots.join('')}</div>`);
    }
    $('#folhas').innerHTML = folhas.join('') || '<div class="vazio-preview">Busque um produto e adicione à lista para ver o cartaz aqui.</div>';
    $('#infoFolhas').textContent = fila.length
      ? `${fila.length} cartaz(es) · ${folhas.length} folha(s) ${estado.papel} · ${MODELOS[estado.modelo].nome} · ${f.nome} (${f.sub})`
      : '—';
    ajustarFontes();
  }

  function renderLista() {
    $('#qtdItens').textContent = estado.itens.length;
    $('#lista').innerHTML = estado.itens.length ? estado.itens.map(it => {
      const erro = validar(it);
      const preco = tipo() === 'leve' ? `Leve ${it.leve} por R$ ${brl(it.preco_por)}` : `${it.preco_de && tipo() !== 'preco' ? `De ${brl(it.preco_de)} · ` : ''}Por ${brl(it.preco_por || 0)}`;
      return `<li data-id="${it.id}" class="${it.id === editandoId ? 'ativo' : ''}">
        <div class="nome">${erro ? '⚠️ ' : ''}${esc(it.descricao)}
          <small>${it.codigo ? 'Cód. ' + esc(it.codigo) + ' · ' : ''}${preco}${it.copias > 1 ? ' · ' + it.copias + ' cópias' : ''}${erro ? ' · <b style="color:#c0182b">' + esc(erro) + '</b>' : ''}</small>
        </div>
        <div class="ops">
          <button type="button" data-acao="editar" title="Editar">✏️</button>
          <button type="button" data-acao="duplicar" title="Duplicar">⧉</button>
          <button type="button" data-acao="excluir" title="Excluir">🗑️</button>
        </div>
      </li>`;
    }).join('') : '<li class="vazia">Nenhum produto na lista.</li>';
  }

  const render = () => { renderFolhas(); renderLista(); };

  // ================== Seletores de modelo / formato ==================
  function montarSeletores() {
    // Agrupa os tipos por tema (Padrão primeiro, depois as campanhas sazonais)
    const grupos = {};
    for (const [k, m] of Object.entries(MODELOS)) (grupos[m.grupo || 'Padrão'] ||= []).push([k, m]);
    $('#modelos').innerHTML = Object.entries(grupos).map(([g, itens]) =>
      `<div class="grupo-modelos"><h3>${esc(g)}</h3><div class="grade-modelos">${itens.map(([k, m]) =>
        `<button type="button" class="modelo" role="radio" data-modelo="${k}" aria-checked="${k === estado.modelo}"><img src="${m.img}" alt=""><span>${m.nome.replace(/ Verão$/, '')}</span></button>`).join('')}</div></div>`).join('');
    $('#formatos').innerHTML = Object.entries(FORMATOS).map(([k, f]) =>
      `<button type="button" role="radio" data-formato="${k}" aria-checked="${k === estado.formato}">${f.nome}<small>${f.sub}</small></button>`).join('');
    $('#papel').value = estado.papel;
    $('#mostrarCodigo').checked = estado.mostrarCodigo;
  }
  $('#modelos').addEventListener('click', e => {
    const b = e.target.closest('[data-modelo]'); if (!b) return;
    estado.modelo = b.dataset.modelo; salvarEstado();
    document.querySelectorAll('[data-modelo]').forEach(x => x.setAttribute('aria-checked', x === b));
    camposDoModelo(); render();
  });
  $('#formatos').addEventListener('click', e => {
    const b = e.target.closest('[data-formato]'); if (!b) return;
    estado.formato = b.dataset.formato; salvarEstado();
    document.querySelectorAll('[data-formato]').forEach(x => x.setAttribute('aria-checked', x === b));
    renderFolhas(); zoomAuto();
  });
  $('#papel').addEventListener('change', e => { estado.papel = e.target.value; salvarEstado(); renderFolhas(); zoomAuto(); });
  $('#mostrarCodigo').addEventListener('change', e => { estado.mostrarCodigo = e.target.checked; salvarEstado(); renderFolhas(); });

  // ================== Formulário ==================
  const form = $('#form');
  const F = form.elements;

  function camposDoModelo() {
    const cfg = MODELOS[estado.modelo];
    form.querySelectorAll('[data-so]').forEach(el => { el.hidden = !cfg.campos.includes(el.dataset.so); });
    $('#rotuloPor').textContent = cfg.rotuloPor;
    F.validade.required = tipo() === 'liquida';
    calcInfo();
  }
  function calcInfo() {
    const de = num(F.preco_de.value), por = num(F.preco_por.value), leve = parseInt(F.leve.value, 10);
    let txt = '';
    if (tipo() === 'leve' && por && leve >= 2) {
      const un = por / leve;
      txt = `Sai R$ ${brl(un)} por unidade` + (de ? ` · economia de ${Math.round((1 - un / de) * 100)}% sobre o DE` : '');
    } else if ((tipo() === 'super' || tipo() === 'liquida') && de && por) {
      txt = de > por ? `Desconto de ${Math.round((1 - por / de) * 100)}% · economia de R$ ${brl(de - por)}` : '⚠️ O preço DE precisa ser maior que o POR';
    }
    $('#calcInfo').textContent = txt; $('#calcInfo').hidden = !txt;
  }
  ['input', 'change'].forEach(ev => form.addEventListener(ev, e => { if (['preco_de', 'preco_por', 'leve'].includes(e.target.name)) calcInfo(); }));

  function selecionarProduto(l) {
    F.codigo.value = l[0]; F.ean.value = l[1];
    F.descricao.value = limparDesc(l[2]);
    const av = avisosProduto(l);
    $('#avisoProduto').textContent = av; $('#avisoProduto').hidden = !av;
    $('#busca').value = ''; fecharSugestoes();
    (tipo() === 'preco' ? F.preco_por : (MODELOS[estado.modelo].campos.includes('de') ? F.preco_de : F.preco_por)).focus();
  }

  // Cartaz sem SKU: descrição livre (ex.: "TODA LINHA DE AREIAS"), sem código/EAN
  function modoLivre(texto = '') {
    F.codigo.value = ''; F.ean.value = '';
    $('#avisoProduto').hidden = true;
    if (texto) F.descricao.value = texto.toUpperCase();
    $('#busca').value = ''; fecharSugestoes();
    F.descricao.focus(); F.descricao.select();
  }
  $('#btnLivre').addEventListener('click', () => modoLivre());

  function preencherForm(it) {
    editandoId = it.id;
    F.codigo.value = it.codigo || ''; F.ean.value = it.ean || '';
    F.descricao.value = it.descricao;
    F.preco_de.value = it.preco_de ? brl(it.preco_de) : '';
    F.preco_por.value = it.preco_por ? brl(it.preco_por) : '';
    F.leve.value = it.leve || 2; F.validade.value = it.validade || ''; F.copias.value = it.copias || 1;
    const l = base.porCodigo.get(String(it.codigo)); const av = avisosProduto(l);
    $('#avisoProduto').textContent = av; $('#avisoProduto').hidden = !av;
    $('#tituloForm').textContent = '3 · Editar produto';
    $('#btnSalvar').textContent = 'Salvar alterações';
    $('#btnCancelar').hidden = false;
    calcInfo(); renderLista();
    if (matchMedia('(max-width:980px)').matches) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    F.descricao.focus();
  }
  function limparForm() {
    const validade = F.validade.value;
    form.reset();
    F.validade.value = validade; // mantém a validade para cadastro em sequência
    editandoId = null;
    $('#avisoProduto').hidden = true;
    $('#tituloForm').textContent = '3 · Adicionar produto';
    $('#btnSalvar').textContent = 'Adicionar à lista';
    $('#btnCancelar').hidden = true;
    calcInfo(); renderLista();
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const it = {
      id: editandoId || uid(),
      codigo: F.codigo.value.trim(), ean: F.ean.value.trim(),
      descricao: F.descricao.value.trim().toUpperCase(),
      preco_de: num(F.preco_de.value), preco_por: num(F.preco_por.value),
      leve: parseInt(F.leve.value, 10) || null,
      validade: F.validade.value || '',
      copias: Math.min(Math.max(parseInt(F.copias.value, 10) || 1, 1), 99)
    };
    const erro = validar(it);
    if (erro) { toast(erro, true); return; }
    const i = estado.itens.findIndex(x => x.id === it.id);
    if (i >= 0) estado.itens[i] = it; else estado.itens.push(it);
    salvarEstado();
    toast(i >= 0 ? 'Cartaz atualizado' : 'Cartaz adicionado');
    limparForm(); renderFolhas();
    $('#busca').focus();
  });
  $('#btnCancelar').addEventListener('click', limparForm);

  // ================== Busca com sugestões ==================
  const busca = $('#busca'), sug = $('#sugestoes');
  let resultados = [], idxSel = -1, timerBusca;
  function fecharSugestoes() { sug.hidden = true; idxSel = -1; }
  function mostrarSugestoes() {
    if (!busca.value.trim()) { fecharSugestoes(); return; }
    resultados = buscar(busca.value);
    idxSel = resultados.length ? 0 : -1;
    const txt = busca.value.trim();
    const livre = /^\d+$/.test(txt) ? '' : `<li role="option" class="usar-livre" data-livre="1">✍️ Usar “${esc(txt.toUpperCase())}” como descrição genérica</li>`;
    sug.innerHTML = (resultados.length
      ? resultados.map((l, i) => `<li role="option" data-i="${i}" aria-selected="${i === idxSel}">${esc(l[2])}<small>Cód. ${esc(l[0])} · EAN ${esc(l[1] || '—')} · ${esc(l[3])}</small></li>`).join('')
      : `<li class="vazia">${base.linhas.length ? 'Nenhum produto encontrado.' : 'Base de produtos indisponível.'}</li>`) + livre;
    sug.hidden = false;
  }
  busca.addEventListener('input', () => { clearTimeout(timerBusca); timerBusca = setTimeout(mostrarSugestoes, 120); });
  busca.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timerBusca);
      if (sug.hidden) mostrarSugestoes();
      if (resultados[idxSel]) selecionarProduto(resultados[idxSel]);
      else if (busca.value.trim() && !/^\d+$/.test(busca.value.trim())) modoLivre(busca.value.trim());
      return;
    }
    if (sug.hidden || !resultados.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      idxSel = (idxSel + (e.key === 'ArrowDown' ? 1 : -1) + resultados.length) % resultados.length;
      sug.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', i === idxSel));
      sug.children[idxSel]?.scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Escape') fecharSugestoes();
  });
  sug.addEventListener('mousedown', e => {
    const livre = e.target.closest('li[data-livre]');
    if (livre) { e.preventDefault(); modoLivre(busca.value.trim()); return; }
    const li = e.target.closest('li[data-i]'); if (!li) return;
    e.preventDefault(); selecionarProduto(resultados[+li.dataset.i]);
  });
  busca.addEventListener('blur', () => setTimeout(fecharSugestoes, 150));

  // ================== Lista ==================
  $('#lista').addEventListener('click', e => {
    const b = e.target.closest('button[data-acao]'); if (!b) return;
    const id = b.closest('li').dataset.id, i = estado.itens.findIndex(x => x.id === id);
    if (i < 0) return;
    if (b.dataset.acao === 'editar') preencherForm(estado.itens[i]);
    if (b.dataset.acao === 'duplicar') { estado.itens.splice(i + 1, 0, { ...estado.itens[i], id: uid() }); salvarEstado(); render(); }
    if (b.dataset.acao === 'excluir') { estado.itens.splice(i, 1); if (editandoId === id) limparForm(); salvarEstado(); render(); }
  });
  $('#folhas').addEventListener('click', e => {
    const c = e.target.closest('.cartaz[data-id]'); if (!c) return;
    const it = estado.itens.find(x => x.id === c.dataset.id); if (it) preencherForm(it);
  });
  $('#btnLimpar').addEventListener('click', () => {
    if (!estado.itens.length) return;
    if (!EMBUTIDO && !confirm(`Remover os ${estado.itens.length} produtos da lista?`)) return;
    estado.itens = []; salvarEstado(); limparForm(); render();
  });

  // ================== Importação de planilha ==================
  const ALIAS = {
    codigo: ['CODIGO', 'PRODUTO', 'COD', 'COD_PRODUTO', 'SKU'],
    descricao: ['DESCRICAO', 'DESCRICAO_CARTAZ', 'NOME'],
    preco_de: ['PRECO_DE', 'DE', 'PRECO_NORMAL', 'PRECO_ANTIGO'],
    preco_por: ['PRECO_POR', 'POR', 'PRECO', 'PRECO_OFERTA', 'PRECO_KIT'],
    leve: ['LEVE', 'QTD_LEVE'],
    validade: ['VALIDADE', 'DATA_VALIDADE', 'VENCIMENTO'],
    copias: ['COPIAS', 'QTD', 'QUANTIDADE', 'QTDE']
  };
  const chave = s => norm(s).trim().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  function carregarSheetJS() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = SHEETJS_URL; s.onload = ok; s.onerror = () => falha(new Error('não foi possível carregar o leitor de Excel'));
      document.head.appendChild(s);
    });
  }
  async function lerArquivo(file) {
    if (/\.csv$/i.test(file.name)) {
      const linhas = parseCSV(await file.text());
      const cab = linhas.shift() || [];
      return linhas.map(l => Object.fromEntries(cab.map((h, i) => [h, l[i] ?? ''])));
    }
    await carregarSheetJS();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
  }
  $('#btnImportar').addEventListener('click', () => $('#arquivo').click());
  $('#arquivo').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const linhas = await lerArquivo(file);
      const novos = [], erros = [];
      linhas.forEach((linha, n) => {
        const k = {}; for (const [c, v] of Object.entries(linha)) k[chave(c)] = v;
        const o = {}; for (const [campo, nomes] of Object.entries(ALIAS)) { const h = nomes.find(x => k[x] !== undefined && k[x] !== ''); if (h) o[campo] = k[h]; }
        if (!o.codigo && !o.descricao && !o.preco_por) return;
        const prod = o.codigo !== undefined ? (base.porCodigo.get(String(o.codigo).trim()) || base.porEan.get(String(o.codigo).trim())) : null;
        const it = {
          id: uid(),
          codigo: prod ? prod[0] : String(o.codigo ?? '').trim(),
          ean: prod ? prod[1] : '',
          descricao: String(o.descricao || (prod ? limparDesc(prod[2]) : '')).trim().toUpperCase(),
          preco_de: num(o.preco_de), preco_por: num(o.preco_por),
          leve: parseInt(o.leve, 10) || (tipo() === 'leve' ? 2 : null),
          validade: dataISO(o.validade),
          copias: Math.min(Math.max(parseInt(o.copias, 10) || 1, 1), 99)
        };
        if (o.codigo && !prod && !o.descricao) { erros.push(`Linha ${n + 2}: código ${o.codigo} não encontrado na base`); return; }
        const erro = validar(it);
        if (erro) erros.push(`Linha ${n + 2}: ${erro}`);
        novos.push(it); // importa mesmo com aviso; fica marcado com ⚠️ na lista
      });
      if (!novos.length) { toast('Nenhum produto válido no arquivo. ' + (erros[0] || ''), true); return; }
      estado.itens = estado.itens.concat(novos); salvarEstado(); render();
      toast(`${novos.length} produto(s) importado(s)` + (erros.length ? ` · ${erros.length} com aviso (veja ⚠️ na lista)` : ''), erros.length > 0);
      if (erros.length) console.warn('Avisos da importação:\n' + erros.join('\n'));
    } catch (err) { toast('Erro ao ler o arquivo: ' + err.message, true); }
  });
  $('#btnModelo').addEventListener('click', () => {
    const linhas = [
      'codigo;descricao;preco_de;preco_por;leve;validade;copias',
      '925;;199,90;169,90;;;1',
      '1200;RAÇÃO EXEMPLO COM DESCRIÇÃO PRÓPRIA;;89,90;;;2',
      '34852;;100,00;50,00;;31/12/2026;1'
    ];
    const blob = new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'modelo_importacao_cartazes.csv' });
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
  });

  // ================== Impressão ==================
  $('#btnImprimir').addEventListener('click', () => {
    if (!estado.itens.length) { toast('A lista está vazia.', true); return; }
    const comErro = estado.itens.filter(it => validar(it));
    if (comErro.length) { toast(`${comErro.length} produto(s) com pendência (⚠️ na lista). Corrija antes de imprimir.`, true); return; }
    if (EMBUTIDO) { toast('Nesta prévia a impressão é bloqueada. No link do GitHub Pages o botão abre a tela de PDF/impressão.', true); return; }
    window.print();
  });
  // Impressão sai em zoom 1: ajusta as fontes nessa escala e volta ao zoom da tela depois
  addEventListener('beforeprint', () => { $('#zoomWrap').style.setProperty('--zoom', 1); ajustarFontes(); });
  addEventListener('afterprint', () => aplicarZoom());


  // ================== Exportar imagem (PNG por folha) ==================
  let libShot = null;
  async function carregarShot() {
    if (!libShot) libShot = await import(SCREENSHOT_URL);
    return libShot;
  }
  $('#btnImagem').addEventListener('click', async () => {
    if (!estado.itens.length) { toast('A lista está vazia.', true); return; }
    const comErro = estado.itens.filter(it => validar(it));
    if (comErro.length) { toast(`${comErro.length} produto(s) com pendência (⚠️ na lista). Corrija antes de exportar.`, true); return; }
    if (EMBUTIDO) { toast('Nesta prévia o download é bloqueado. No link do GitHub Pages as imagens são baixadas.', true); return; }
    const btn = $('#btnImagem'); btn.disabled = true;
    const zoomAnterior = estado.zoom;
    try {
      toast('Gerando imagens…');
      const { domToPng } = await carregarShot();
      estado.zoom = 1; $('#zoomWrap').style.setProperty('--zoom', 1); ajustarFontes();
      const folhas = [...document.querySelectorAll('#folhas .folha')];
      const data = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < folhas.length; i++) {
        const url = await domToPng(folhas[i], { scale: 2, backgroundColor: '#ffffff' });
        const a = Object.assign(document.createElement('a'), { href: url, download: `cartazes_${MODELOS[estado.modelo].nome.replace(/\W+/g, '-').toLowerCase()}_${data}_${String(i + 1).padStart(2, '0')}.png` });
        document.body.appendChild(a); a.click(); a.remove();
        await new Promise(r => setTimeout(r, 250));
      }
      toast(`${folhas.length} imagem(ns) gerada(s)`);
    } catch (err) {
      console.error(err);
      toast('Não foi possível gerar a imagem: ' + err.message, true);
    } finally {
      estado.zoom = zoomAnterior; aplicarZoom(); btn.disabled = false;
    }
  });

  // ================== Zoom ==================
  const zoom = $('#zoom');
  // O texto quebra linha de forma um pouco diferente em cada zoom: reajusta as fontes sempre que o zoom muda
  let timerAjuste;
  function aplicarZoom() {
    $('#zoomWrap').style.setProperty('--zoom', estado.zoom); zoom.value = estado.zoom;
    clearTimeout(timerAjuste); timerAjuste = setTimeout(() => ajustarFontes(), 120);
  }
  function zoomAuto() {
    const f = FORMATOS[estado.formato];
    let [w, h] = PAPEL[estado.papel]; if (f.paisagem) [w, h] = [h, w];
    const disp = $('.area-preview').clientWidth - 4;
    estado.zoom = Math.max(0.2, Math.min(1.2, Math.floor((disp / (w * 3.7795)) * 20) / 20));
    aplicarZoom();
  }
  zoom.addEventListener('input', () => { estado.zoom = +zoom.value; salvarEstado(); aplicarZoom(); });
  let timerResize;
  addEventListener('resize', () => { clearTimeout(timerResize); timerResize = setTimeout(zoomAuto, 200); });

  $('#btnAtualizarBase').addEventListener('click', async () => { if (await baixarBase()) toast('Base de produtos atualizada'); });

  // Após a tela de senha: a prévia estava oculta, então recalcula zoom e fontes
  addEventListener('cartazes:liberado', () => { zoomAuto(); renderFolhas(); });

  // ================== Início ==================
  montarSeletores();
  camposDoModelo();
  zoomAuto();
  render();
  iniciarBase();
  if (document.fonts?.ready) document.fonts.ready.then(() => ajustarFontes());
})();
