/*!
 * Achadito — assistente de skincare, cabelo e higiene pessoal (v1.0)
 * Quiz guiado + conversa por palavras-chave (sem IA), lendo o catálogo pelo feed XML (formato Google Shopping).
 * Uso: defina window.ACHADITO_CONFIG = { feedUrl: "URL do feed XML" } e carregue este arquivo com defer.
 */
(function () {
  'use strict';
  if (window.__achadito) return;
  window.__achadito = true;

  var CFG = Object.assign({
    feedUrl: '',          // URL do feed XML de produtos (mesmo domínio da loja)
    storeName: 'AchadoCerto',
    color: '',            // cor principal; vazio = usa a cor do tema da loja (meta theme-color)
    accent: '#7ac142',    // cor de destaque (verde do "certo")
    font: '',             // fonte; vazio = usa a mesma fonte do site
    teaserDelay: 6000,    // ms até o balãozinho de convite aparecer (0 desliga)
    side: 'left'          // 'right' ou 'left'
  }, window.ACHADITO_CONFIG || {});

  /* ------------------------------------------------------------------ util */
  function mkStore(kind) {
    var mem = {};
    return {
      get: function (k) { try { var v = window[kind].getItem('achadito_' + k); if (v != null) return JSON.parse(v); } catch (e) { /* sem storage */ } return k in mem ? mem[k] : null; },
      set: function (k, v) { mem[k] = v; try { window[kind].setItem('achadito_' + k, JSON.stringify(v)); } catch (e) { /* sem storage */ } }
    };
  }
  var ses = mkStore('sessionStorage');

  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rich(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }
  function brl(n) { return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  var reCache = {};
  function hasKw(t, kw) {
    var re = reCache[kw] || (reCache[kw] = new RegExp('(^|[^a-z0-9])' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)'));
    return re.test(t);
  }
  function anyKw(t, list) { for (var i = 0; i < list.length; i++) if (hasKw(t, list[i])) return true; return false; }
  function track(name, params) {
    try {
      if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
      else if (Array.isArray(window.dataLayer)) window.dataLayer.push(Object.assign({ event: name }, params || {}));
    } catch (e) { /* ignora */ }
  }
  var decoder = document.createElement('textarea');
  function decode(s) { s = String(s || ''); if (s.indexOf('&') < 0) return s; decoder.innerHTML = s; return decoder.value; }

  /* ------------------------------------------------- cores e fonte da loja */
  function hexRgb(h) {
    h = String(h || '').trim().replace('#', '');
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }) : null;
  }
  function mix(h1, h2, t) {
    var a = hexRgb(h1), b = hexRgb(h2);
    return '#' + a.map(function (v, i) { return ('0' + Math.round(v + (b[i] - v) * t).toString(16)).slice(-2); }).join('');
  }
  var themeMeta = document.querySelector('meta[name="theme-color"]');
  var C = hexRgb(CFG.color) ? String(CFG.color) : (themeMeta && hexRgb(themeMeta.content) ? themeMeta.content : '#1f4fa3');
  if (C.charAt(0) !== '#') C = '#' + C;
  var A = hexRgb(CFG.accent) ? String(CFG.accent) : '#7ac142';
  if (A.charAt(0) !== '#') A = '#' + A;
  var T = { main: C, dark: mix(C, '#000000', 0.35), bg: mix(C, '#ffffff', 0.96), line: mix(C, '#ffffff', 0.86), soft: mix(C, '#ffffff', 0.45), ink: mix(C, '#111111', 0.65), accent: A, accentBg: mix(A, '#ffffff', 0.85) };
  var FONT = CFG.font || (function () { try { return getComputedStyle(document.body || document.documentElement).fontFamily; } catch (e) { return ''; } })();
  FONT = String(FONT || '').replace(/[<>{};]/g, '') + (FONT ? ',' : '') + 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

  /* ------------------------------------------------ conhecimento do catálogo */
  var AREA_TXT = { pele: 'Cuidado facial', sol: 'Protetor solar', corpo: 'Cuidado do corpo', cabelo: 'Cabelo', bucal: 'Saúde bucal', desodorante: 'Desodorante', barbear: 'Barbear e depilação', repelente: 'Repelente', sabonete: 'Sabonete' };
  var AREA_ICON = { pele: '🧴', sol: '☀️', corpo: '🧴', cabelo: '💇', bucal: '🦷', desodorante: '🌿', barbear: '🪒', repelente: '🦟', sabonete: '🫧' };

  // categoria da Loja Integrada → área
  var AREA_CAT = [
    ['sol', ['protetor solar']],
    ['pele', ['cuidado facial']],
    ['corpo', ['cuidado do corpo']],
    ['cabelo', ['cabelos', 'shampoo e condicionador']],
    ['bucal', ['saude bucal', 'cuidados bucais']],
    ['desodorante', ['desodorante', 'desodorantes']],
    ['barbear', ['barbear']],
    ['repelente', ['repelentes', 'repelente']],
    ['sabonete', ['sabonete liquido', 'sabonetes']]
  ];
  // palavras do nome → área (quando a categoria não ajuda)
  var AREA_KW = [
    ['repelente', ['repelente', 'icaridina']],
    ['desodorante', ['desodorante', 'antitranspirante', 'rollon', 'roll-on', 'roll on']],
    ['barbear', ['barbear', 'depilar', 'espuma de barbear', 'gel de barbear', 'mach 3', 'prestobarba']],
    ['bucal', ['escova dental', 'creme dental', 'pasta de dente', 'fio dental', 'enxaguante', 'bucal', 'interdental', 'oral-b', 'curaprox', 'sensodyne', 'colgate', 'escova']],
    ['sol', ['protetor solar', 'fps', 'bronzeador']],
    ['cabelo', ['shampoo', 'condicionador', 'cabelo', 'cabelos', 'capilar', 'fios', 'frizz', 'leave in', 'finalizador', 'anticaspa', 'creme para pentear', 'mascara capilar']],
    ['pele', ['facial', 'rosto', 'serum', 'micelar', 'olhos', 'antirrugas', 'clareador', 'acne', 'vitamina c', 'retinol', 'protetor labial', 'gel creme', 'gel-creme', 'peeling']],
    ['corpo', ['corporal', 'hidratante corporal', 'locao']],
    ['sabonete', ['sabonete']]
  ];
  var EXCLUDE = ['vinho', 'vinhos', 'espumante', 'whisky', 'licor', 'cerveja', 'pilha', 'pilhas', 'bateria', 'glade', 'aromatizador', 'copo', 'copos', 'caneca', 'suplemento', 'capsulas', 'comprimidos', 'comp', 'leite em po', 'nutren', 'lavatorio', 'limpeza pesada', 'desinfetante', 'detergente'];
  var EXCLUDE_CAT = ['bebidas', 'casa e utilidades', 'vitaminas e suplementos', 'pilhas', 'limpeza'];

  // [chave, palavras-chave, frase usada no "Por que combina"]
  var TAGS = [
    ['acne', ['acne', 'espinha', 'espinhas', 'cravo', 'cravos', 'oleosidade', 'oleosa', 'oil control', 'matte', 'effaclar', 'dermopure', 'theracne', 'salicilico', 'antibacteriano', 'purificante'], 'ajuda a controlar a oleosidade e as espinhas'],
    ['manchas', ['mancha', 'manchas', 'antimanchas', 'clareador', 'clareadora', 'vitamina c', 'vit c', 'c12', 'uniform', 'uniformiza', 'niacinamida', 'klassis', 'clair', 'glycolic', 'glicolico', 'luminosidade', 'iluminador'], 'atua nas manchas e deixa o tom mais uniforme'],
    ['hidratacao', ['hidratante', 'hidratacao', 'hialuronico', 'hyalu', 'b5', 'soft', 'nutritivo', 'preenchedor', 'regeneradora'], 'hidrata e deixa a pele macia'],
    ['antissinais', ['antissinais', 'antirrugas', 'anti-idade', 'anti idade', 'rugas', 'retinol', 'colageno', 'collagen', 'collagel', 'lifting', 'liftactiv', 'neovadiol', 'firmeza', 'peptideo', 'peptideos'], 'ajuda nas linhas finas e na firmeza da pele'],
    ['limpeza', ['micelar', 'sabonete', 'limpeza', 'demaquilante', 'esfoliante', 'peeling', 'gel de limpeza', 'espuma de limpeza'], 'limpa e prepara a pele para o resto da rotina'],
    ['olhos', ['olhos', 'olheiras', 'palpebras'], 'é feito para a área delicada dos olhos'],
    ['toque_seco', ['toque seco', 'matte', 'oil control', 'gel-creme', 'gel creme', 'sun fresh', 'fresh'], 'tem textura leve e toque seco'],
    ['sensivel', ['sensivel', 'sensiveis', 'sensitive', 'sem perfume', 'hipoalergenico', 'calmante', 'sem acidos', 'delicada'], 'é pensado para pele sensível'],
    ['acidos', ['retinol', 'acido', 'acidos', 'glycolic', 'glicolico', 'peeling', 'salicilico'], null],
    ['kids', ['kids', 'infantil', 'crianca', 'criancas', 'baby', 'bebe', 'princesa', 'hot wheels'], 'é feito para crianças'],
    ['rosto', ['facial', 'rosto', 'face', 'sun fresh'], null],
    ['corporal', ['corporal', 'corpo', 'body'], null],
    ['bronze', ['bronzeador', 'bronze'], null],
    ['frizz', ['frizz', 'selagem', 'amino-silk', 'lamelar', 'pentear', 'alisamento', 'disciplina'], 'controla o frizz e alinha os fios'],
    ['reparo', ['reparo', 'repair', 'reconstrucao', 'reconstrutor', 'resgate', 'bond', 'molecular', 'regeneracao', 'queratina', 'massa', 'danificado', 'danificados', 'quimica', 'elasticidade', 'lifter'], 'repara fios danificados e quebradiços'],
    ['queda', ['queda', 'antiqueda', 'aminexil', 'fortalecedor', 'fortalecimento', 'energy', 'crescimento'], 'fortalece os fios e ajuda contra a queda'],
    ['caspa', ['caspa', 'anticaspa', 'detox', 'raiz oleosa', 'couro cabeludo', 'seborreia'], 'cuida do couro cabeludo e da oleosidade'],
    ['brilho', ['brilho', 'glow', 'diamond', 'oleo', 'oleos', 'extraordinario', 'finalizador', 'platinize', 'sublime', 'milagroso'], 'dá brilho e acabamento aos fios'],
    ['termico', ['termico', 'protetor termico', 'calor', 'chapinha', 'secador'], 'protege os fios do calor do secador e da chapinha'],
    ['hidrata_cabelo', ['hidratacao', 'hydra', 'hidratante', 'leave in', 'leave-in', 'umectacao', 'nutricao', 'mascara'], 'hidrata e nutre os fios'],
    ['dente_sensivel', ['sensodyne', 'sensivel', 'sensibilidade', 'ultra soft', 'extra macia', 'extra suave', 'gentle', 'slim soft', 'gengiva', 'gengivas'], 'tem cerdas bem macias, ideal para dentes e gengivas sensíveis'],
    ['clareamento', ['white', 'branqueamento', 'clareador', 'clareamento', 'whitening'], 'ajuda a tirar manchas dos dentes'],
    ['interdental', ['fio dental', 'interdental', 'passador', 'zig zag', 'floss'], 'limpa entre os dentes, onde a escova não alcança'],
    ['familia', ['familia', 'pack'], 'vem em pack e rende para a família'],
    ['sem_mancha', ['black e white', 'black & white', 'black white', 'invisible', 'clear', 'sem manchas', 'invisivel'], 'não deixa marca branca nem mancha amarela na roupa'],
    ['deo_sensivel', ['sensitive', 'sensivel', 'sem alcool', 'derma', 'pele sensivel', 'calming'], 'é suave para a pele sensível'],
    ['longa', ['72h', '96h', '48h', 'clinical', 'extra forte', 'maxima protecao', 'motionsense'], 'garante proteção de longa duração'],
    ['masc', ['men', 'masculino', 'for men', 'homem', 'mach 3', 'mach3', 'prestobarba'], null],
    ['fem', ['women', 'feminino', 'woman', 'venus', 'mulher'], null],
    ['aerosol', ['aerosol', 'aero', 'jato seco'], null],
    ['rollon', ['rollon', 'roll-on', 'roll on'], null],
    ['barra', ['barra', 'stick', 'bastao'], null]
  ];
  var TAG_TXT = {};
  TAGS.forEach(function (t) { TAG_TXT[t[0]] = t[2]; });

  /* ---------------------------------------------------- catálogo / feed */
  function enrich(raw) {
    var title = decode(raw.title || raw.name || '').trim();
    if (!title) return null;
    var cat = norm(decode(raw.product_type || raw.category || ''));
    var nt = norm(title);
    var td = norm(decode(raw.description || '')).slice(0, 500);
    if (anyKw(cat, EXCLUDE_CAT) || anyKw(nt, EXCLUDE)) return null;

    var area = null, i;
    for (i = 0; i < AREA_CAT.length && !area; i++) if (anyKw(cat, AREA_CAT[i][1])) area = AREA_CAT[i][0];
    if ((!area || area === 'pele' || area === 'corpo') && anyKw(nt, ['protetor solar', 'fps', 'bronzeador'])) area = 'sol';
    for (i = 0; i < AREA_KW.length && !area; i++) if (anyKw(nt, AREA_KW[i][1])) area = AREA_KW[i][0];
    if (!area) return null;

    var tags = {};
    TAGS.forEach(function (t) {
      if (anyKw(nt, t[1])) tags[t[0]] = 1;
      else if (td && anyKw(td, t[1])) tags[t[0]] = 0.5;
    });
    if (area === 'pele' && anyKw(nt, ['protetor labial'])) tags.hidratacao = 1;

    var price = parseFloat(String(raw.sale_price || '').replace(',', '.')) || 0;
    var base = parseFloat(String(raw.price || '').replace(',', '.')) || 0;
    if (!price || (base && base < price)) price = base;
    var available = !/(out.of.stock|esgotado|indisponivel|sold.out)/.test(norm(raw.availability || 'in stock'));
    var size = (title.match(/\d+(?:[.,]\d+)?\s?(?:ml|g|kg|l|und|unds|unidades?)\b/i) || [''])[0];

    return {
      id: String(raw.id || raw.link || title), name: title, link: raw.link || '#', image: raw.image || raw.image_link || '',
      price: price, oldPrice: base > price ? base : 0, available: available,
      area: area, tags: tags, size: size, text: nt + ' ' + cat
    };
  }

  function parseFeed(xml) {
    var doc = new DOMParser().parseFromString(xml, 'text/xml');
    var items = [].slice.call(doc.getElementsByTagName('item'));
    if (!items.length) items = [].slice.call(doc.getElementsByTagName('entry'));
    return items.map(function (it) {
      function get() {
        for (var a = 0; a < arguments.length; a++) {
          for (var c = 0; c < it.children.length; c++) {
            var el = it.children[c];
            var ln = el.localName || String(el.nodeName).split(':').pop();
            if (ln === arguments[a]) { var v = (el.textContent || '').trim() || el.getAttribute('href') || ''; if (v) return v; }
          }
        }
        return '';
      }
      return enrich({ id: get('id'), title: get('title'), description: get('description', 'summary'), link: get('link'), image: get('image_link'), price: get('price'), sale_price: get('sale_price'), availability: get('availability'), product_type: get('product_type', 'google_product_category') });
    }).filter(Boolean);
  }

  var PRODUCTS = [], BY_ID = {}, catalogPromise = null;
  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    var done = function (list) { PRODUCTS = list || []; BY_ID = {}; PRODUCTS.forEach(function (p) { BY_ID[p.id] = p; }); return PRODUCTS; };
    if (Array.isArray(CFG.products)) return (catalogPromise = Promise.resolve(done(CFG.products.map(enrich).filter(Boolean))));
    var cached = ses.get('cat');
    if (cached && Date.now() - cached.t < 3600e3 && cached.items && cached.items.length) return (catalogPromise = Promise.resolve(done(cached.items)));
    var urls = [];
    if (CFG.feedUrl) {
      try { var u = new URL(CFG.feedUrl, location.href); if (u.origin !== location.origin) urls.push(location.origin + u.pathname + u.search); urls.push(u.href); } catch (e) { urls.push(CFG.feedUrl); }
    }
    if (!urls.length) return (catalogPromise = Promise.resolve(done([])));
    var tryFetch = function (i) {
      return fetch(urls[i]).then(function (r) { if (!r.ok) throw new Error('feed ' + r.status); return r.text(); })
        .then(function (xml) {
          if (xml.indexOf('<item') < 0 && xml.indexOf('<entry') < 0) throw new Error('não parece um feed');
          console.info('[Achadito] feed lido de ' + urls[i] + ': ' + (xml.match(/<item[\s>]/g) || []).length + ' produtos no XML');
          return xml;
        })
        .catch(function (e) { console.warn('[Achadito] falhou em ' + urls[i] + ':', e && e.message ? e.message : e); if (i + 1 < urls.length) return tryFetch(i + 1); throw e; });
    };
    catalogPromise = tryFetch(0).then(function (xml) {
      var items = parseFeed(xml);
      var por = {}; items.forEach(function (p) { por[p.area] = (por[p.area] || 0) + 1; });
      console.info('[Achadito] ' + items.length + ' produtos de cuidado pessoal reconhecidos', por);
      ses.set('cat', { t: Date.now(), items: items });
      return done(items);
    }).catch(function () { catalogPromise = null; return done([]); });
    return catalogPromise;
  }

  /* ---------------------------------------------------- recomendação */
  // want = { areas:[...], tags:{tag:peso}, avoid:{tag:peso}, gender:'masc'|'fem', kids:bool, budget:[min,max], why:'frase extra' }
  function score(p, w) {
    if (w.areas && w.areas.indexOf(p.area) < 0) return null;
    var s = 0, k;
    for (k in (w.tags || {})) if (p.tags[k]) s += w.tags[k] * p.tags[k];
    for (k in (w.avoid || {})) if (p.tags[k]) s -= w.avoid[k];
    if (w.kids) s += p.tags.kids ? 6 : -4; else if (p.tags.kids) s -= 6;
    if (w.gender === 'masc') s += p.tags.fem ? -8 : (p.tags.masc ? 2 : 0);
    if (w.gender === 'fem') s += p.tags.masc ? -8 : (p.tags.fem ? 2 : 0);
    return s;
  }
  function recommend(w) {
    var cands = PRODUCTS.filter(function (p) { return p.available && p.price > 0; });
    var scored = [];
    cands.forEach(function (p) { var s = score(p, w); if (s !== null) scored.push({ p: p, s: s + Math.random() * 0.3 }); });
    var relaxed = false;
    if (w.budget && scored.length) {
      var inb = scored.filter(function (x) { return x.p.price >= w.budget[0] && x.p.price <= w.budget[1]; });
      var bestAll = Math.max.apply(null, scored.map(function (x) { return x.s; }));
      var bestIn = inb.length ? Math.max.apply(null, inb.map(function (x) { return x.s; })) : -1e9;
      if (inb.length && bestIn >= bestAll - 6) scored = inb;
      else if (scored.length) {
        relaxed = true;
        scored.forEach(function (x) { var d = x.p.price < w.budget[0] ? w.budget[0] - x.p.price : x.p.price - w.budget[1]; x.s -= Math.min(6, Math.max(0, d) / 15); });
      }
    }
    scored.sort(function (a, b) { return b.s - a.s; });
    var best = scored.length ? scored[0].s : 0, seen = {}, out = [];
    var cut = best > 0 ? Math.max(best - 7, best * 0.5) : best - 7; // descarta o que pouco tem a ver com o pedido
    scored.forEach(function (x) {
      var key = norm(x.p.name).replace(/\d+\s?(ml|g|und|unds)\b/g, '');
      if (!seen[key] && (out.length < 1 || x.s >= cut)) { seen[key] = 1; out.push(x.p); }
    });
    var hasTagAsk = w.tags && Object.keys(w.tags).length;
    return { list: out, relaxed: relaxed, weak: hasTagAsk && best < 2 };
  }
  function reasonFor(p, w) {
    var parts = [];
    var order = Object.keys((w && w.tags) || {}).sort(function (a, b) { return w.tags[b] - w.tags[a]; });
    order.forEach(function (k) { if (p.tags[k] && TAG_TXT[k] && parts.length < 2) parts.push(TAG_TXT[k]); });
    if (!parts.length && w && w.kids && p.tags.kids) parts.push(TAG_TXT.kids);
    if (!parts.length) return '';
    return '✓ ' + cap(parts.join(' e ')) + '.';
  }
  function metaLine(p) { return [AREA_TXT[p.area], p.size].filter(Boolean).join(' · '); }

  /* --------------------------------------------------- perfis do quiz */
  var SKIN = {
    oleosa: { label: 'pele oleosa', tags: { toque_seco: 2, acne: 1 } },
    seca: { label: 'pele seca', tags: { hidratacao: 3 } },
    mista: { label: 'pele mista', tags: { toque_seco: 2, hidratacao: 1 } },
    sensivel: { label: 'pele sensível', tags: { sensivel: 4, hidratacao: 1 }, avoid: { acidos: 3 } },
    nao_sei: { label: '', tags: {} }
  };
  var SKIN_GOALS = {
    acne: { label: 'acne e oleosidade', areas: ['pele'], tags: { acne: 6 }, care: 'Se as espinhas forem doloridas, frequentes ou deixarem marcas, vale procurar um dermatologista.' },
    manchas: { label: 'manchas', areas: ['pele'], tags: { manchas: 6 }, care: 'Clareadores pedem protetor solar todos os dias, senão as manchas voltam.' },
    hidratacao: { label: 'hidratação', areas: ['pele'], tags: { hidratacao: 6 } },
    antissinais: { label: 'linhas e antissinais', areas: ['pele'], tags: { antissinais: 6 }, care: 'Retinol e ácidos vão à noite e pedem protetor solar no dia seguinte. Grávidas ou amamentando: converse com o médico antes.' },
    sol: { label: 'proteção solar', areas: ['sol'], tags: { rosto: 3, toque_seco: 1 }, avoid: { bronze: 6 } },
    limpeza: { label: 'limpeza', areas: ['pele', 'sabonete'], tags: { limpeza: 6 } },
    olhos: { label: 'área dos olhos', areas: ['pele'], tags: { olhos: 6, antissinais: 1 } }
  };
  var HAIR = {
    frizz: { label: 'frizz', tags: { frizz: 6 } },
    reparo: { label: 'fios danificados', tags: { reparo: 6 } },
    queda: { label: 'queda', tags: { queda: 6 }, care: 'Perder até uns 100 fios por dia é normal. Se a queda for intensa, repentina ou abrir falhas, procure um dermatologista.' },
    caspa: { label: 'caspa e oleosidade', tags: { caspa: 6 } },
    brilho: { label: 'brilho', tags: { brilho: 6 } },
    termico: { label: 'proteção contra o calor', tags: { termico: 6 } },
    hidrata_cabelo: { label: 'hidratação dos fios', tags: { hidrata_cabelo: 6, reparo: 1 } }
  };
  var BUCAL = {
    dente_sensivel: { label: 'dentes sensíveis', tags: { dente_sensivel: 6 }, avoid: { clareamento: 4 }, care: 'Se a gengiva sangra com frequência ou a sensibilidade é forte, vale uma visita ao dentista.' },
    clareamento: { label: 'dentes mais brancos', tags: { clareamento: 6 } },
    interdental: { label: 'limpeza entre os dentes', tags: { interdental: 6 } },
    kids: { label: 'crianças', tags: { kids: 4 }, kids: true },
    familia: { label: 'a família toda', tags: { familia: 6 } }
  };
  var GIFTS = {
    ela: { label: 'ela', slots: [
      { areas: ['pele'], tags: { hidratacao: 3, antissinais: 3, manchas: 2 }, gender: 'fem' },
      { areas: ['cabelo'], tags: { reparo: 3, brilho: 3 } },
      { areas: ['desodorante', 'corpo', 'sabonete'], tags: { hidratacao: 2, deo_sensivel: 1, fem: 2 }, gender: 'fem' }] },
    ele: { label: 'ele', slots: [
      { areas: ['barbear'], gender: 'masc', tags: { masc: 2 } },
      { areas: ['desodorante'], gender: 'masc', tags: { longa: 2, masc: 2 } },
      { areas: ['cabelo', 'pele'], tags: { caspa: 2, toque_seco: 2, acne: 1 }, gender: 'masc' }] },
    crianca: { label: 'criança', slots: [
      { areas: ['bucal'], kids: true, tags: { kids: 5 } },
      { areas: ['sol'], kids: true, tags: { kids: 5 } },
      { areas: ['repelente'], kids: true, tags: { kids: 5 } }] },
    skincare: { label: 'quem ama skincare', slots: [
      { areas: ['pele'], tags: { manchas: 4 } },
      { areas: ['pele'], tags: { olhos: 4, antissinais: 2 } },
      { areas: ['sol'], tags: { rosto: 3, toque_seco: 2 }, avoid: { bronze: 6 } }] }
  };

  /* ---------------------------------------------- entendendo texto livre */
  var INTENTS = [
    ['deo', ['desodorante', 'antitranspirante', 'suor', 'suando', 'transpiracao', 'axila', 'axilas', 'cece', 'mancha amarela', 'manchar a roupa', 'mancha na roupa', 'marca branca']],
    ['repelente', ['repelente', 'mosquito', 'mosquitos', 'pernilongo', 'pernilongos', 'dengue', 'borrachudo']],
    ['barbear', ['barba', 'barbear', 'depilar', 'depilacao', 'lamina', 'gilete', 'gillette', 'raspar']],
    ['bucal:dente_sensivel', ['dente sensivel', 'dentes sensiveis', 'sensibilidade nos dentes', 'gengiva', 'gengivas']],
    ['bucal:clareamento', ['clarear os dentes', 'clarear o dente', 'dente amarelo', 'dentes amarelos', 'dentes amarelados', 'dentes brancos', 'branqueamento', 'clareamento dental']],
    ['bucal:interdental', ['fio dental', 'entre os dentes', 'aparelho ortodontico', 'interdental']],
    ['cabelo:queda', ['queda', 'caindo', 'cabelo caindo', 'calvicie', 'entradas']],
    ['cabelo:caspa', ['caspa', 'couro cabeludo', 'coceira na cabeca', 'raiz oleosa', 'cabelo oleoso']],
    ['cabelo:frizz', ['frizz', 'arrepiado', 'rebelde']],
    ['cabelo:reparo', ['quebrado', 'quebradico', 'quebrando', 'danificado', 'elastico', 'descolorido', 'luzes', 'quimica', 'progressiva', 'pontas duplas']],
    ['cabelo:termico', ['chapinha', 'secador', 'babyliss', 'protetor termico']],
    ['cabelo:brilho', ['brilho', 'opaco', 'sem vida']],
    ['cabelo:hidrata_cabelo', ['cabelo seco', 'cabelo ressecado', 'hidratar o cabelo', 'hidratacao capilar', 'mascara capilar', 'cachos', 'cacheado', 'crespo']],
    ['cabelo', ['cabelo', 'cabelos', 'shampoo', 'condicionador', 'fios']],
    ['bucal', ['escova de dente', 'escova de dentes', 'escova dental', 'creme dental', 'pasta de dente', 'dente', 'dentes', 'bucal', 'halito', 'mau halito', 'escova']],
    ['pele:sol', ['protetor solar', 'protetor', 'fps', 'sol', 'praia', 'piscina', 'queimar', 'queimadura de sol']],
    ['pele:acne', ['acne', 'espinha', 'espinhas', 'cravo', 'cravos', 'oleosidade', 'pele oleosa', 'poros']],
    ['pele:manchas', ['mancha', 'manchas', 'melasma', 'clarear', 'tom uniforme', 'marcas de espinha']],
    ['pele:antissinais', ['ruga', 'rugas', 'antissinais', 'anti-idade', 'flacidez', 'envelhecimento', 'linhas de expressao', 'firmeza']],
    ['pele:olhos', ['olheira', 'olheiras', 'olhos', 'bolsas']],
    ['pele:hidratacao', ['pele seca', 'ressecada', 'ressecamento', 'hidratar', 'hidratante', 'descamando']],
    ['pele:limpeza', ['limpeza', 'limpar', 'micelar', 'demaquilar', 'maquiagem', 'sabonete facial']],
    ['rotina', ['rotina', 'skincare', 'skin care', 'passo a passo']],
    ['pele', ['pele', 'rosto', 'facial']],
    ['sabonete', ['sabonete', 'banho', 'hidratante corporal', 'corpo']],
    ['presente', ['presente', 'presentear', 'kit', 'lembrancinha', 'dia das maes', 'dia dos pais', 'aniversario', 'natal', 'amigo secreto']]
  ];
  var CARE = [
    [['gravida', 'gestante', 'gravidez', 'gestacao', 'amamentando', 'amamentacao', 'lactante'], 'Na gravidez e na amamentação, o ideal é não começar retinol nem ácidos sem orientação médica. Protetor solar e hidratante costumam ser liberados, mas confirme com o seu médico. 💛'],
    [['alergia', 'alergica', 'alergico', 'ferida', 'feridas', 'infeccao', 'micose', 'dermatite', 'psoriase', 'rosacea', 'irritacao forte', 'inflamado', 'inflamada'], 'Isso merece a avaliação de um dermatologista, tá? Eu não consigo avaliar a sua pele por aqui. Enquanto isso, posso te mostrar opções bem suaves, pensadas para pele sensível.']
  ];
  var FAQ = [
    [['ordem da rotina', 'qual a ordem', 'ordem dos produtos', 'como montar a rotina', 'passo a passo'], 'Rotina básica: **de manhã**, limpeza, tratamento (ex.: vitamina C), hidratante e protetor solar. **À noite**, limpeza, tratamento (ex.: retinol ou ácidos, um de cada vez) e hidratante. Comece com um ativo novo por vez para ver como a pele reage.'],
    [['reaplicar', 'quanto protetor', 'quantidade de protetor', 'protetor todo dia', 'dia nublado'], 'Protetor solar é todo dia, mesmo nublado ou em casa perto da janela. Para o rosto, use mais ou menos o comprimento de dois dedos de produto e reaplique a cada 2 a 3 horas se estiver ao ar livre, suando ou na água.'],
    [['vitamina c de dia', 'vitamina c a noite', 'retinol de dia', 'quando usar retinol', 'quando usar vitamina c', 'retinol e vitamina c'], 'Vitamina C costuma ir de manhã, antes do protetor solar. Retinol vai à noite e pede protetor no dia seguinte. Evite usar os dois juntos no começo.'],
    [['pele oleosa precisa de hidratante', 'hidratante pele oleosa', 'oleosa hidratante'], 'Precisa sim! Pele oleosa também desidrata. Prefira texturas em gel ou com "toque seco", que hidratam sem deixar brilho.'],
    [['agua micelar', 'precisa enxaguar', 'enxaguar a micelar'], 'Água micelar tira maquiagem e impurezas e pode ser usada sem enxágue. Quem tem pele oleosa costuma gostar de lavar o rosto com sabonete facial depois.'],
    [['trocar a escova', 'quando trocar', 'de quanto em quanto tempo'], 'Troque a escova a cada 3 meses ou antes, se as cerdas abrirem. Cerdas macias são as mais indicadas, e o fio dental entra uma vez por dia. 🦷'],
    [['desodorante ou antitranspirante', 'diferenca entre desodorante', 'antitranspirante faz mal'], 'O desodorante controla o cheiro; o antitranspirante também diminui o suor. Para não manchar a roupa, procure as versões "invisible" ou "black & white" e espere secar antes de se vestir.'],
    [['como usar protetor termico', 'protetor termico antes'], 'Aplique o protetor térmico nos fios antes do secador, da chapinha ou do babyliss, espalhando bem do meio às pontas. Siga o rótulo para saber se é com o cabelo úmido ou seco.'],
    [['frete', 'entrega', 'prazo', 'pagamento', 'parcel', 'pix', 'troca', 'devolucao', 'cupom', 'pedido', 'rastrear'], 'Frete, prazos, pagamento e trocas aparecem certinho na página do produto e no carrinho, ou é só falar com a equipe da loja pelo WhatsApp. Eu cuido da parte de achar o produto certo! 🔎']
  ];

  /* -------------------------------------------------------------- visual */
  var MASCOT = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<path d="M40.5 41.5l14 14" stroke="#4a3b30" stroke-width="8" stroke-linecap="round"/>' +
    '<path d="M44 45l3.5 3.5" stroke="' + A + '" stroke-width="8.4" stroke-linecap="butt"/>' +
    '<circle cx="27" cy="27" r="21" fill="' + C + '"/>' +
    '<circle cx="27" cy="27" r="16.5" fill="#eef6ff"/>' +
    '<path d="M15.5 21.5a12.5 12.5 0 0 1 9-7.5" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    '<circle cx="21.8" cy="26.5" r="2.6" fill="#1d1d2b"/><circle cx="32.2" cy="26.5" r="2.6" fill="#1d1d2b"/>' +
    '<circle cx="22.6" cy="25.6" r=".9" fill="#fff"/><circle cx="33" cy="25.6" r=".9" fill="#fff"/>' +
    '<circle cx="18.4" cy="31" r="2" fill="#f4a3b4" opacity=".8"/><circle cx="35.6" cy="31" r="2" fill="#f4a3b4" opacity=".8"/>' +
    '<path d="M23.2 31.2q3.8 4 7.6 0" stroke="#1d1d2b" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
    '<path d="M51 5l1.6 3.9L56.5 10.5l-3.9 1.6L51 16l-1.6-3.9-3.9-1.6 3.9-1.6z" fill="' + A + '"/>' +
    '</svg>';
  function placeholder(area) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 90"><rect width="60" height="90" fill="' + T.bg + '"/><text x="30" y="55" font-size="28" text-anchor="middle">' + (AREA_ICON[area] || '🔎') + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  var SIDE = CFG.side === 'right' ? 'right' : 'left';
  var CSS = '' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:' + FONT + '}' +
    '.wrap{position:fixed;bottom:18px;' + SIDE + ':18px;z-index:2147483000;color:' + T.ink + '}' +
    '.launcher{width:66px;height:66px;border-radius:50%;border:0;padding:5px;cursor:pointer;background:radial-gradient(circle at 35% 30%,#fff,' + T.bg + ');box-shadow:0 8px 24px rgba(10,10,40,.25),0 0 0 3px ' + T.main + ';display:block;transition:transform .2s}' +
    '.launcher:hover{transform:scale(1.06) rotate(-6deg)}.launcher svg{width:100%;height:100%;animation:look 4s ease-in-out infinite}' +
    '@keyframes look{0%,100%{transform:translate(0,0) rotate(0)}30%{transform:translate(-2px,-2px) rotate(-6deg)}60%{transform:translate(2px,-1px) rotate(5deg)}}' +
    '@keyframes wave{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}' +
    '.teaser{position:absolute;bottom:78px;' + SIDE + ':0;width:240px;background:#fff;border-radius:' + (SIDE === 'left' ? '14px 14px 14px 4px' : '14px 14px 4px 14px') + ';padding:12px 30px 12px 14px;font-size:14px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.16);cursor:pointer;animation:pop .35s ease-out}' +
    '.teaser .tx{position:absolute;top:4px;right:6px;border:0;background:none;font-size:18px;cursor:pointer;color:' + T.soft + '}' +
    '@keyframes pop{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}' +
    '.panel{position:absolute;bottom:80px;' + SIDE + ':0;width:380px;height:min(620px,calc(100vh - 110px));background:' + T.bg + ';border-radius:18px;box-shadow:0 18px 50px rgba(10,10,40,.3);display:flex;flex-direction:column;overflow:hidden;animation:pop .25s ease-out}' +
    '[hidden]{display:none!important}' +
    'header{display:flex;align-items:center;gap:10px;padding:12px 12px 12px 14px;background:linear-gradient(135deg,' + T.main + ',' + T.dark + ');color:#fff}' +
    'header .av{width:42px;height:42px;border-radius:50%;background:#fff;padding:3px;flex:none}header .av svg{width:100%;height:100%}' +
    'header .av.wave svg{animation:wave .9s ease-in-out 2}' +
    'header .ti{flex:1;line-height:1.2}header strong{font-size:16px;display:block}header small{font-size:12px;opacity:.85}' +
    'header button{background:rgba(255,255,255,.14);border:0;color:#fff;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:17px;line-height:1}header button:hover{background:rgba(255,255,255,.28)}' +
    '.log{flex:1;overflow-y:auto;padding:14px 12px 6px;display:flex;flex-direction:column;gap:8px;scroll-behavior:smooth}' +
    '.msg{max-width:86%;padding:9px 12px;border-radius:16px;font-size:14px;line-height:1.45;animation:pop .2s ease-out;word-wrap:break-word}' +
    '.bot{align-self:flex-start;background:#fff;border:1px solid ' + T.line + ';border-bottom-left-radius:4px}' +
    '.user{align-self:flex-end;background:' + T.main + ';color:#fff;border-bottom-right-radius:4px}' +
    '.note{align-self:flex-start;max-width:92%;font-size:12.5px;line-height:1.4;background:' + T.accentBg + ';border-radius:12px;padding:8px 11px;color:' + T.ink + '}' +
    '.typing{display:inline-flex;gap:4px;padding:12px 14px}.typing i{width:7px;height:7px;border-radius:50%;background:' + T.soft + ';animation:bl 1s infinite}.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}' +
    '@keyframes bl{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}' +
    '.cards{display:flex;flex-direction:column;gap:8px;align-self:stretch;animation:pop .3s ease-out}' +
    '.card{display:flex;gap:10px;background:#fff;border:1px solid ' + T.line + ';border-radius:14px;padding:9px;box-shadow:0 2px 6px rgba(10,10,40,.05)}' +
    '.card img{width:66px;height:80px;object-fit:contain;border-radius:8px;background:#fff;flex:none}' +
    '.ci{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}' +
    '.stp{align-self:flex-start;font-size:11px;font-weight:700;color:#fff;background:' + T.accent + ';border-radius:10px;padding:2px 8px}' +
    '.cn{font-weight:700;font-size:13.5px;line-height:1.25}.cm{font-size:12px;color:' + T.soft + '}.cr{font-size:12.5px;line-height:1.35;color:' + T.ink + '}' +
    '.cb{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:3px}.pr{font-weight:800;color:' + T.main + ';font-size:15px}.pr s{font-weight:400;color:' + T.soft + ';font-size:12px;margin-right:4px}' +
    '.go{background:' + T.main + ';color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:7px 12px;border-radius:20px;white-space:nowrap}.go:hover{filter:brightness(1.2)}' +
    '.total{align-self:stretch;text-align:right;font-size:13px;font-weight:700;color:' + T.main + ';padding:0 4px}' +
    '.chips{display:flex;flex-wrap:wrap;gap:6px;padding:6px 12px 8px;max-height:40%;overflow-y:auto}' +
    '.chip{border:1.5px solid ' + T.main + ';background:#fff;color:' + T.main + ';border-radius:18px;padding:7px 12px;font-size:13px;font-weight:600;cursor:pointer;animation:pop .2s ease-out;text-align:left}' +
    '.chip:hover{background:' + T.main + ';color:#fff}' +
    'form{display:flex;gap:6px;padding:8px 10px;border-top:1px solid ' + T.line + ';background:#fff}' +
    'input{flex:1;border:1px solid ' + T.line + ';border-radius:22px;padding:10px 14px;font-size:14px;outline:none;background:' + T.bg + ';color:' + T.ink + '}input:focus{border-color:' + T.main + '}' +
    'form button{width:40px;height:40px;border-radius:50%;border:0;background:' + T.main + ';color:#fff;font-size:16px;cursor:pointer}' +
    '.legal{font-size:10.5px;color:' + T.soft + ';text-align:center;padding:0 10px 8px;background:#fff}' +
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}' +
    '@media (max-width:480px){.wrap.open .launcher,.wrap.open .teaser{display:none}.panel{position:fixed;inset:0;width:auto;height:auto;border-radius:0;bottom:0}.teaser{width:210px}}';

  /* ----------------------------------------------------------------- UI */
  var host = document.createElement('div');
  host.id = 'achadito-widget';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  root.innerHTML = '<style>' + CSS + '</style>' +
    '<div class="wrap">' +
      '<div class="teaser" hidden><button class="tx" aria-label="Fechar convite">×</button><span>Oi! 🔎 Quer ajuda pra achar o produto certo pra sua pele, cabelo ou sorriso?</span></div>' +
      '<section class="panel" role="dialog" aria-label="Achadito, assistente de cuidados pessoais" hidden>' +
        '<header><div class="av">' + MASCOT + '</div><div class="ti"><strong>Achadito</strong><small>Caçador de achados da ' + esc(CFG.storeName) + '</small></div>' +
        '<button class="restart" title="Começar de novo" aria-label="Começar de novo">↺</button><button class="close" aria-label="Fechar">×</button></header>' +
        '<div class="log" aria-live="polite"></div>' +
        '<div class="chips"></div>' +
        '<form><input type="text" maxlength="500" placeholder="Pergunte ao Achadito…" aria-label="Mensagem para o Achadito"><button type="submit" aria-label="Enviar">➤</button></form>' +
        '<div class="legal">Dicas gerais de cuidado. Não substituem dermatologista ou dentista.</div>' +
      '</section>' +
      '<button class="launcher" aria-label="Abrir o Achadito, assistente de cuidados pessoais">' + MASCOT + '</button>' +
    '</div>';

  var $ = function (s) { return root.querySelector(s); };
  var panel = $('.panel'), log = $('.log'), chipsEl = $('.chips'), form = $('form'), input = $('input'), teaser = $('.teaser'), avatar = $('header .av'), wrap = $('.wrap');
  var state = { started: false, flow: null, want: null, results: [], page: 0, busy: false, skin: 'nao_sei', goal: null, extra: {} };

  function scrollDown() { requestAnimationFrame(function () { log.scrollTop = log.scrollHeight; }); }
  function addMsg(html, cls) { var d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; log.appendChild(d); scrollDown(); return d; }
  function note(text) { var d = document.createElement('div'); d.className = 'note'; d.innerHTML = '💡 ' + rich(text); log.appendChild(d); scrollDown(); }
  function say(text, delay) {
    var t = document.createElement('div');
    t.className = 'msg bot typing';
    t.innerHTML = '<i></i><i></i><i></i>';
    log.appendChild(t); scrollDown();
    return sleep(delay == null ? Math.min(1300, 400 + text.length * 8) : delay).then(function () { t.remove(); addMsg(rich(text), 'bot'); });
  }
  function you(text) { addMsg(esc(text), 'user'); }
  function setChips(list) {
    chipsEl.innerHTML = '';
    (list || []).forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = c[0];
      b.onclick = function () { if (state.busy) return; chipsEl.innerHTML = ''; you(c[0]); c[1](); };
      chipsEl.appendChild(b);
    });
    scrollDown();
  }
  function showCards(products, w, steps) {
    var box = document.createElement('div');
    box.className = 'cards';
    products.forEach(function (p, i) {
      var c = document.createElement('div');
      c.className = 'card';
      var why = reasonFor(p, steps ? steps[i].want : w);
      c.innerHTML =
        '<img alt="" loading="lazy" src="' + esc(p.image || placeholder(p.area)) + '">' +
        '<div class="ci">' + (steps ? '<span class="stp">' + esc(steps[i].label) + '</span>' : '') +
        '<div class="cn">' + esc(p.name) + '</div>' +
        '<div class="cm">' + esc(metaLine(p)) + '</div>' +
        (why ? '<div class="cr">' + esc(why) + '</div>' : '') +
        '<div class="cb"><span class="pr">' + (p.oldPrice ? '<s>' + brl(p.oldPrice) + '</s>' : '') + brl(p.price) + '</span>' +
        '<a class="go" href="' + esc(p.link) + '">Ver produto</a></div></div>';
      c.querySelector('img').onerror = function () { this.onerror = null; this.src = placeholder(p.area); };
      c.querySelector('.go').onclick = function () { track('achadito_clique_produto', { item_id: p.id, item_name: p.name, price: p.price, posicao: i + 1 }); ses.set('back', true); };
      box.appendChild(c);
    });
    log.appendChild(box);
    if (steps) {
      var tot = document.createElement('div');
      tot.className = 'total';
      tot.textContent = 'Total: ' + brl(products.reduce(function (s, p) { return s + p.price; }, 0));
      log.appendChild(tot);
    }
    scrollDown();
    ses.set('last', { ids: products.map(function (p) { return p.id; }), want: steps ? null : w });
  }
  function busy(fn) {
    return function () {
      if (state.busy) return;
      state.busy = true;
      return Promise.resolve(fn.apply(null, arguments)).catch(function (e) { console.warn('[Achadito]', e); }).then(function () { state.busy = false; });
    };
  }

  /* -------------------------------------------------------------- fluxos */
  var BUDGETS = [['Até R$ 30', [0, 30]], ['R$ 30 a 60', [30, 60]], ['R$ 60 a 120', [60, 120]], ['Acima de R$ 120', [120, 1e9]], ['Tanto faz 🤷', null]];
  var KIT_BUDGETS = [['Até R$ 80', [0, 80]], ['R$ 80 a 150', [80, 150]], ['R$ 150 a 300', [150, 300]], ['Tanto faz 🤷', null]];

  function mainMenu(text) {
    return say(text || pick(['Por onde a gente começa?', 'Me conta: o que você está procurando hoje?', 'Bora achar o produto certo? Escolha uma opção:'])).then(function () {
      setChips([
        ['✨ Cuidados com a pele', flowSkin],
        ['💇 Cabelo', flowHair],
        ['🦷 Higiene e saúde bucal', flowHygiene],
        ['🎁 Presente ou kit', flowGift],
        ['💬 Perguntar do meu jeito', flowChat]
      ]);
    });
  }
  function start() {
    state.started = true;
    log.innerHTML = '';
    state.want = null; state.skin = 'nao_sei'; state.goal = null; state.extra = {};
    var last = ses.get('last');
    if (ses.get('back') && last && last.ids && last.ids.length) {
      ses.set('back', false);
      return loadCatalog().then(function () {
        var ps = last.ids.map(function (id) { return BY_ID[id]; }).filter(Boolean);
        if (!ps.length) return mainMenu('Oi de novo! 👋 Como posso te ajudar?');
        return say('Voltei! 👋 As sugestões que eu achei pra você continuam aqui:', 500).then(function () {
          showCards(ps, last.want || {});
          setChips([['↺ Procurar outra coisa', function () { mainMenu(); }], ['💬 Tirar uma dúvida', flowChat]]);
        });
      });
    }
    return say('Oi! Eu sou o **Achadito** 🔎, o caçador de achados da ' + CFG.storeName + '. Te ajudo a escolher o produto certo pra pele, cabelo, sorriso e higiene.', 500).then(function () { return mainMenu(); });
  }

  // ---- pele
  function flowSkin() {
    state.flow = 'pele';
    say(pick(['Vamos cuidar dessa pele! ✨ Como ela é?', 'Primeiro: como é a sua pele?'])).then(function () {
      setChips([
        ['Oleosa (brilha ao longo do dia)', function () { setSkin('oleosa'); }],
        ['Seca (repuxa, descama)', function () { setSkin('seca'); }],
        ['Mista (oleosa na testa e nariz)', function () { setSkin('mista'); }],
        ['Sensível (fica vermelha fácil)', function () { setSkin('sensivel'); }],
        ['Não sei 🤔', function () { setSkin('nao_sei'); }]
      ]);
    });
  }
  function setSkin(k) {
    state.skin = k;
    track('achadito_quiz', { etapa: 'tipo_pele', valor: k });
    say(k === 'nao_sei' ? 'Sem problema! Um truque: lave o rosto, espere 1 hora sem passar nada e veja se brilha (oleosa), repuxa (seca) ou só brilha no T (mista). Agora me diz:' : 'Anotado! E qual é o seu objetivo principal?').then(askSkinGoal);
  }
  function askSkinGoal() {
    setChips([
      ['Acne e oleosidade', function () { pickSkinGoal('acne'); }],
      ['Manchas', function () { pickSkinGoal('manchas'); }],
      ['Hidratação', function () { pickSkinGoal('hidratacao'); }],
      ['Linhas e antissinais', function () { pickSkinGoal('antissinais'); }],
      ['Protetor solar', function () { pickSkinGoal('sol'); }],
      ['Limpeza', function () { pickSkinGoal('limpeza'); }],
      ['Área dos olhos', function () { pickSkinGoal('olhos'); }],
      ['🧴 Montar uma rotina completa', function () { state.goal = state.goal || 'hidratacao'; routine(); }]
    ]);
  }
  function skinWant(goal) {
    var g = SKIN_GOALS[goal], s = SKIN[state.skin] || SKIN.nao_sei, tags = {}, avoid = {}, k;
    for (k in g.tags) tags[k] = g.tags[k];
    for (k in s.tags) tags[k] = (tags[k] || 0) + s.tags[k];
    for (k in (g.avoid || {})) avoid[k] = g.avoid[k];
    for (k in (s.avoid || {})) avoid[k] = (avoid[k] || 0) + s.avoid[k];
    return { areas: g.areas, tags: tags, avoid: avoid, label: g.label + (s.label ? ' (' + s.label + ')' : ''), care: g.care };
  }
  function pickSkinGoal(goal) {
    state.goal = goal;
    track('achadito_quiz', { etapa: 'objetivo_pele', valor: goal });
    state.want = skinWant(goal);
    askBudget();
  }
  var routine = busy(function () {
    var base = SKIN[state.skin] || SKIN.nao_sei;
    var bud = state.want && state.want.budget ? state.want.budget : null;
    var add = function (w) { var t = {}, k; for (k in w.tags) t[k] = w.tags[k]; for (k in base.tags) t[k] = (t[k] || 0) + base.tags[k] * 0.6; return { areas: w.areas, tags: t, avoid: Object.assign({}, w.avoid || {}, base.avoid || {}), budget: bud }; };
    var goal = state.goal && state.goal !== 'limpeza' && state.goal !== 'sol' ? state.goal : 'hidratacao';
    var steps = [{ label: '1. Limpeza', want: add(SKIN_GOALS.limpeza) }, { label: '2. Tratamento', want: add(SKIN_GOALS[goal]) }];
    if (goal !== 'hidratacao') steps.push({ label: '3. Hidratação', want: add(SKIN_GOALS.hidratacao) });
    steps.push({ label: (steps.length + 1) + '. Protetor solar (manhã)', want: add(SKIN_GOALS.sol) });
    return say('Bora montar sua rotina! 🧴 Vou separar um produto pra cada passo…', 500).then(loadCatalog).then(function () {
      var used = {}, ps = [], st = [];
      steps.forEach(function (s) {
        var r = recommend(s.want).list.filter(function (p) { return !used[p.id]; });
        if (r.length) { used[r[0].id] = 1; ps.push(r[0]); st.push(s); }
      });
      if (!ps.length) return noStock();
      track('achadito_rotina', { pele: state.skin, objetivo: goal, qtd: ps.length });
      return say('Aqui está uma rotina simples' + (SKIN[state.skin].label ? ' pra ' + SKIN[state.skin].label : '') + ':').then(function () {
        showCards(ps, null, st);
        note('Use a limpeza de manhã e à noite, o tratamento conforme o rótulo e o protetor solar todas as manhãs. Comece um produto novo por vez.');
        if (SKIN_GOALS[goal].care) note(SKIN_GOALS[goal].care);
        afterResults(true);
      });
    });
  });

  // ---- cabelo
  function flowHair() {
    state.flow = 'cabelo';
    say(pick(['Cabelo é comigo! 💇 O que ele está pedindo?', 'Me conta: qual é o drama do seu cabelo?'])).then(function () {
      setChips(Object.keys(HAIR).map(function (k) {
        var lb = { frizz: 'Frizz', reparo: 'Danificado / quebradiço', queda: 'Queda', caspa: 'Caspa ou raiz oleosa', brilho: 'Sem brilho', termico: 'Uso secador/chapinha', hidrata_cabelo: 'Ressecado / cachos' }[k];
        return [lb, function () { state.want = { areas: ['cabelo'], tags: HAIR[k].tags, label: HAIR[k].label, care: HAIR[k].care }; track('achadito_quiz', { etapa: 'cabelo', valor: k }); askBudget(); }];
      }));
    });
  }

  // ---- higiene e bucal
  function flowHygiene() {
    state.flow = 'higiene';
    say('O que você está procurando?').then(function () {
      setChips([
        ['🦷 Escova, fio e saúde bucal', flowBucal],
        ['🌿 Desodorante', flowDeo],
        ['🪒 Barbear ou depilação', flowShave],
        ['🦟 Repelente', flowRepel],
        ['🫧 Sabonete e corpo', function () { state.want = { areas: ['sabonete', 'corpo'], tags: { hidratacao: 2 }, label: 'banho e corpo' }; showResults(); }]
      ]);
    });
  }
  function flowBucal() {
    say('Qual é a prioridade pro sorriso? 😁').then(function () {
      setChips(Object.keys(BUCAL).map(function (k) {
        var lb = { dente_sensivel: 'Dentes ou gengiva sensíveis', clareamento: 'Dentes mais brancos', interdental: 'Limpar entre os dentes', kids: 'Para crianças', familia: 'Pra família toda' }[k];
        return [lb, function () { var b = BUCAL[k]; state.want = { areas: ['bucal'], tags: b.tags, avoid: b.avoid, kids: b.kids, label: b.label, care: b.care }; showResults(); }];
      }));
    });
  }
  function flowDeo() {
    state.want = { areas: ['desodorante'], tags: {}, label: 'desodorante' };
    say('É pra quem?').then(function () {
      setChips([
        ['Masculino', function () { state.want.gender = 'masc'; state.want.tags.masc = 2; deoPriority(); }],
        ['Feminino', function () { state.want.gender = 'fem'; state.want.tags.fem = 2; deoPriority(); }],
        ['Tanto faz', deoPriority]
      ]);
    });
  }
  function deoPriority() {
    say('E o que é mais importante?').then(function () {
      setChips([
        ['Não manchar a roupa', function () { state.want.tags.sem_mancha = 6; deoFormat(); }],
        ['Pele sensível', function () { state.want.tags.deo_sensivel = 6; deoFormat(); }],
        ['Proteção bem forte', function () { state.want.tags.longa = 6; deoFormat(); }],
        ['Tanto faz', deoFormat]
      ]);
    });
  }
  function deoFormat() {
    say('Último detalhe: qual formato você prefere?').then(function () {
      setChips([
        ['Aerosol', function () { state.want.tags.aerosol = 3; showResults(); }],
        ['Roll-on', function () { state.want.tags.rollon = 3; showResults(); }],
        ['Barra / stick', function () { state.want.tags.barra = 3; showResults(); }],
        ['Tanto faz', showResults]
      ]);
    });
  }
  function flowShave() {
    say('Pra barba ou pra depilação?').then(function () {
      setChips([
        ['Barbear (masculino)', function () { state.want = { areas: ['barbear'], tags: { masc: 2 }, gender: 'masc', label: 'barbear' }; showResults(); }],
        ['Depilação (feminino)', function () { state.want = { areas: ['barbear'], tags: { fem: 2, sensivel: 1 }, gender: 'fem', label: 'depilação' }; showResults(); }]
      ]);
    });
  }
  function flowRepel() {
    say('É pra adulto ou criança?').then(function () {
      setChips([
        ['Adulto', function () { state.want = { areas: ['repelente'], tags: { longa: 1 }, label: 'repelente' }; showResults(); }],
        ['Criança', function () { state.want = { areas: ['repelente'], tags: { kids: 4 }, kids: true, label: 'repelente infantil', care: 'Confira no rótulo a idade mínima indicada para crianças.' }; showResults(); }]
      ]);
    });
  }

  // ---- presente / kit
  function flowGift() {
    state.flow = 'presente';
    say('Que delícia de presente! 🎁 Pra quem é?').then(function () {
      setChips([
        ['Pra ela', function () { state.extra.gift = 'ela'; askKitBudget(); }],
        ['Pra ele', function () { state.extra.gift = 'ele'; askKitBudget(); }],
        ['Pra criança', function () { state.extra.gift = 'crianca'; askKitBudget(); }],
        ['Pra quem ama skincare', function () { state.extra.gift = 'skincare'; askKitBudget(); }]
      ]);
    });
  }
  function askKitBudget() {
    say('Quanto você quer gastar no kit todo?').then(function () {
      setChips(KIT_BUDGETS.map(function (b) { return [b[0], function () { state.extra.kitBudget = b[1]; showKit(); }]; }));
    });
  }
  var showKit = busy(function () {
    var g = GIFTS[state.extra.gift];
    var bud = state.extra.kitBudget;
    return say('Montando um kit com 3 achados… 🎁', 600).then(loadCatalog).then(function () {
      var used = {}, ps = [], st = [];
      g.slots.forEach(function (slot, i) {
        var w = Object.assign({}, slot);
        if (bud) w.budget = [0, bud[1] / 3 * 1.4];
        var r = recommend(w).list.filter(function (p) { return !used[p.id]; });
        if (r.length) { used[r[0].id] = 1; ps.push(r[0]); st.push({ label: AREA_ICON[r[0].area] + ' ' + AREA_TXT[r[0].area], want: slot }); }
      });
      if (!ps.length) return noStock();
      track('achadito_kit', { para: state.extra.gift, qtd: ps.length });
      return say('Pronto! Um kit pra ' + g.label + ':').then(function () {
        showCards(ps, null, st);
        setChips([['🔄 Montar outro kit', flowGift], ['↺ Menu inicial', function () { mainMenu(); }]]);
      });
    });
  });

  // ---- resultados
  function askBudget() {
    return say(pick(['Quanto você quer investir?', 'E o orçamento, quanto mais ou menos?'])).then(function () {
      setChips(BUDGETS.map(function (b) { return [b[0], function () { state.want.budget = b[1]; showResults(); }]; }));
    });
  }
  function noStock() {
    return say('Poxa, não consegui consultar as prateleiras agora. 😕 Dá uma olhada nas categorias da loja ou tente de novo daqui a pouco!').then(function () {
      setChips([['Tentar de novo', function () { mainMenu(); }]]);
    });
  }
  var showResults = busy(function () {
    var w = state.want;
    return say(pick(['Deixa eu procurar com a minha lupa… 🔎', 'Caçando os melhores achados…', 'Hum, já tenho umas ideias…']), 600).then(loadCatalog).then(function () {
      var r = recommend(w);
      state.results = r.list; state.page = 0;
      if (!PRODUCTS.length) return noStock();
      if (!r.list.length) return say('Hmm, não encontrei nada disso na loja agora. 😕 Quer procurar outra coisa?').then(function () { mainMenu(); });
      track('achadito_recomendacao', { foco: w.label, qtd: Math.min(3, r.list.length) });
      var one = r.list.length === 1;
      var intro = r.weak ? 'Não achei algo específico pra ' + w.label + ', mas estes chegam mais perto:'
        : r.relaxed ? 'Nessa faixa de preço não achei, mas ' + (one ? 'este chega bem perto:' : 'estes chegam bem perto:')
        : one ? 'Pra ' + w.label + ', o meu achado é este:'
        : pick(['Achei! Pra ' + w.label + ', minhas apostas são:', 'Olha o que a lupa encontrou pra ' + w.label + ':', 'Pra ' + w.label + ', eu iria nestes:']);
      return say(intro).then(function () {
        showCards(r.list.slice(0, 3), w);
        if (w.care) note(w.care);
        afterResults(false);
      });
    });
  });
  function afterResults(isRoutine) {
    var opts = [];
    if (!isRoutine && state.results.length > (state.page + 1) * 3) opts.push(['🔄 Outras opções', moreResults]);
    if (!isRoutine && state.flow === 'pele') opts.push(['🧴 Montar a rotina completa', routine]);
    if (!isRoutine && state.want && state.want.budget !== undefined) opts.push(['💰 Mudar o orçamento', function () { askBudget(); }]);
    opts.push(['💬 Tirar uma dúvida', flowChat]);
    opts.push(['↺ Procurar outra coisa', function () { mainMenu('Bora! O que mais você procura?'); }]);
    setChips(opts);
  }
  function moreResults() {
    state.page++;
    var slice = state.results.slice(state.page * 3, state.page * 3 + 3);
    say(pick(['Tenho mais estes achados:', 'Que tal estes?', 'Olha estes outros:'])).then(function () { showCards(slice, state.want); afterResults(false); });
  }

  // ---- conversa
  function flowChat() {
    state.flow = 'chat';
    say('Manda ver! Me conta o que você precisa, do seu jeito. Ex.: "protetor solar pra pele oleosa", "cabelo com frizz até R$ 40", "desodorante que não mancha roupa". Também respondo dúvidas de rotina. 😉').then(function () {
      input.focus();
      setChips([
        ['Qual a ordem da rotina de skincare?', function () { handleText('Qual a ordem da rotina de skincare?', true); }],
        ['Desodorante masculino que não mancha', function () { handleText('Desodorante masculino que não mancha', true); }],
        ['Shampoo pra caspa', function () { handleText('Shampoo pra caspa', true); }]
      ]);
    });
  }
  function detect(text) {
    var t = norm(text), r = { intent: null, sub: null, budget: null, gender: null, kids: false, skin: null };
    for (var i = 0; i < INTENTS.length && !r.intent; i++) if (anyKw(t, INTENTS[i][1])) { var parts = INTENTS[i][0].split(':'); r.intent = parts[0]; r.sub = parts[1] || null; }
    var m = t.match(/(?:ate|menos de|abaixo de|no maximo)\s*r?\$?\s*(\d{1,4})/); if (m) r.budget = [0, +m[1]];
    m = t.match(/(?:acima de|mais de|a partir de)\s*r?\$?\s*(\d{1,4})/); if (m) r.budget = [+m[1], 1e9];
    m = t.match(/(?:entre|de)\s*r?\$?\s*(\d{1,4})\s*(?:e|a|ate)\s*r?\$?\s*(\d{1,4})/); if (m) r.budget = [+m[1], +m[2]];
    if (anyKw(t, ['masculino', 'homem', 'pra ele', 'para ele', 'marido', 'namorado', 'pai', 'men'])) r.gender = 'masc';
    if (anyKw(t, ['feminino', 'mulher', 'pra ela', 'para ela', 'esposa', 'namorada', 'mae', 'women'])) r.gender = 'fem';
    if (anyKw(t, ['crianca', 'criancas', 'infantil', 'filho', 'filha', 'bebe', 'kids'])) r.kids = true;
    if (anyKw(t, ['pele oleosa', 'oleosa'])) r.skin = 'oleosa';
    else if (anyKw(t, ['pele seca', 'seca', 'ressecada'])) r.skin = 'seca';
    else if (anyKw(t, ['pele mista', 'mista'])) r.skin = 'mista';
    else if (anyKw(t, ['pele sensivel', 'sensivel'])) r.skin = 'sensivel';
    if (anyKw(t, ['nao mancha', 'sem manchar', 'manchar', 'mancha amarela', 'marca branca'])) r.deoNoStain = true;
    return r;
  }
  function wantFromText(d) {
    var w = null;
    if (d.intent === 'deo') {
      w = { areas: ['desodorante'], tags: {}, gender: d.gender, label: 'desodorante' };
      if (d.gender) w.tags[d.gender] = 2;
      if (d.deoNoStain) w.tags.sem_mancha = 6;
      if (d.skin === 'sensivel') w.tags.deo_sensivel = 6;
    } else if (d.intent === 'repelente') w = { areas: ['repelente'], tags: d.kids ? { kids: 4 } : {}, kids: d.kids, label: d.kids ? 'repelente infantil' : 'repelente' };
    else if (d.intent === 'barbear') w = { areas: ['barbear'], tags: d.gender === 'fem' ? { fem: 2 } : { masc: 1 }, gender: d.gender, label: d.gender === 'fem' ? 'depilação' : 'barbear' };
    else if (d.intent === 'bucal') {
      var b = BUCAL[d.kids ? 'kids' : d.sub] || null;
      w = b ? { areas: ['bucal'], tags: b.tags, avoid: b.avoid, kids: b.kids || d.kids, label: b.label, care: b.care } : null;
    } else if (d.intent === 'cabelo' && d.sub) w = { areas: ['cabelo'], tags: HAIR[d.sub].tags, label: HAIR[d.sub].label, care: HAIR[d.sub].care };
    else if (d.intent === 'pele' && d.sub) {
      if (d.skin) state.skin = d.skin;
      w = skinWant(d.sub);
      if (d.sub === 'sol' && d.kids) w = { areas: ['sol'], tags: { kids: 4 }, kids: true, label: 'protetor solar infantil' };
      state.goal = d.sub;
    } else if (d.intent === 'sabonete') w = { areas: ['sabonete', 'corpo'], tags: { hidratacao: 2 }, label: 'banho e corpo' };
    if (w && d.budget) w.budget = d.budget;
    return w;
  }
  function localAnswer(text) {
    var t = norm(text), i;
    for (i = 0; i < CARE.length; i++) if (anyKw(t, CARE[i][0])) {
      var careText = CARE[i][1];
      return say(careText).then(function () {
        setChips([
          ['Ver opções para pele sensível', function () { state.skin = 'sensivel'; state.flow = 'pele'; state.want = skinWant('hidratacao'); showResults(); }],
          ['↺ Menu inicial', function () { mainMenu(); }]
        ]);
      });
    }
    for (i = 0; i < FAQ.length; i++) if (anyKw(t, FAQ[i][0])) return say(FAQ[i][1]).then(afterChat);
    var d = detect(text);
    if (d.intent === 'rotina') { if (d.skin) state.skin = d.skin; return routine(); }
    if (d.intent === 'presente') return flowGift();
    var w = wantFromText(d);
    if (w) { state.want = w; state.flow = d.intent === 'pele' ? 'pele' : d.intent; state.busy = false; return showResults(); }
    if (d.intent === 'pele') { if (d.skin) { state.skin = d.skin; return say('Entendi, ' + SKIN[d.skin].label + '! Qual é o objetivo principal?').then(askSkinGoal); } return flowSkin(); }
    if (d.intent === 'cabelo') return flowHair();
    if (d.intent === 'bucal') return flowBucal();
    return say('Hum, essa a minha lupa não pegou. 🤔 Me conta o que você precisa (ex.: "pele oleosa com espinhas", "cabelo com frizz", "escova pra dente sensível") ou escolha uma opção:').then(afterChat);
  }
  function afterChat() {
    setChips([
      ['✨ Pele', flowSkin], ['💇 Cabelo', flowHair], ['🦷 Higiene e bucal', flowHygiene], ['🎁 Presente', flowGift]
    ]);
  }
  var handleText = busy(function (text, silent) {
    text = String(text || '').trim().slice(0, 500);
    if (!text) return;
    chipsEl.innerHTML = '';
    if (!silent) you(text);
    track('achadito_conversa', { tamanho: text.length });
    return loadCatalog().then(function () { state.busy = false; return localAnswer(text); });
  });

  /* ------------------------------------------------------------- eventos */
  function open() {
    panel.hidden = false; teaser.hidden = true; wrap.classList.add('open');
    ses.set('teased', true);
    avatar.classList.remove('wave'); void avatar.offsetWidth; avatar.classList.add('wave');
    loadCatalog();
    if (!state.started || ses.get('back')) start();
    track('achadito_abrir', {});
    if (window.matchMedia && !window.matchMedia('(max-width:480px)').matches) setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
  }
  function close() { panel.hidden = true; wrap.classList.remove('open'); }
  $('.launcher').onclick = function () { panel.hidden ? open() : close(); };
  $('.close').onclick = close;
  $('.restart').onclick = function () { if (!state.busy) { ses.set('back', false); start(); } };
  teaser.onclick = function (e) { if (e.target.classList.contains('tx')) { teaser.hidden = true; ses.set('teased', true); e.stopPropagation(); return; } open(); };
  form.onsubmit = function (e) { e.preventDefault(); var v = input.value; input.value = ''; handleText(v); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });

  function mount() {
    document.body.appendChild(host);
    if (CFG.teaserDelay && !ses.get('teased')) setTimeout(function () { if (panel.hidden) teaser.hidden = false; }, CFG.teaserDelay);
    if (ses.get('back')) setTimeout(function () { teaser.querySelector('span').textContent = 'Voltei! 👋 Quer rever os achados que eu separei pra você?'; teaser.hidden = false; }, 1500);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  window.Achadito = { open: open, close: close, _parseFeed: parseFeed, _enrich: enrich, _recommend: function (w) { return loadCatalog().then(function () { return recommend(w); }); }, _detect: detect, _want: wantFromText, _skinWant: skinWant, _GOALS: SKIN_GOALS, _HAIR: HAIR, _BUCAL: BUCAL };
})();
