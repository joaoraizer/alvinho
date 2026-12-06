/*!
 * Alvinho — assistente de vinhos e harmonizações (v1.0)
 * Quiz guiado + conversa por palavras-chave (sem IA), lendo o catálogo pelo feed XML (formato Google Shopping).
 *
 * Uso: defina window.ALVINHO_CONFIG = { feedUrl: "URL do feed XML" }
 * e carregue este arquivo com defer (veja o LEIA-ME.md).
 */
(function () {
  'use strict';
  if (window.__alvinho) return;
  window.__alvinho = true;

  var CFG = Object.assign({
    feedUrl: '',          // URL do feed XML de produtos (mesmo domínio da loja ou com CORS liberado)
    api: '',              // opcional: URL do Worker que repassa o feed (usa api + '/feed' se feedUrl estiver vazio)
    products: null,       // opcional: lista de produtos pronta (modo demonstração)
    storeName: 'All Wines 4U',
    color: '',            // cor principal; vazio = usa a cor do tema da loja (meta theme-color)
    accent: '#c9a227',    // cor de destaque (gravata e tampa do mascote)
    font: '',             // fonte; vazio = usa a mesma fonte do site
    teaserDelay: 6000,    // ms até o balãozinho de convite aparecer (0 desliga)
    side: 'right'         // 'right' ou 'left'
  }, window.ALVINHO_CONFIG || {});
  var API = String(CFG.api || '').replace(/\/+$/, '');

  /* ------------------------------------------------- cores e fonte da loja */
  function hexRgb(h) {
    h = String(h || '').trim().replace('#', '');
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }) : null;
  }
  function mix(h1, h2, t) { // t = quanto de h2
    var a = hexRgb(h1), b = hexRgb(h2);
    return '#' + a.map(function (v, i) { return ('0' + Math.round(v + (b[i] - v) * t).toString(16)).slice(-2); }).join('');
  }
  var themeMeta = document.querySelector('meta[name="theme-color"]');
  var C = hexRgb(CFG.color) ? String(CFG.color) : (themeMeta && hexRgb(themeMeta.content) ? themeMeta.content : '#7a1f3d');
  if (C.charAt(0) !== '#') C = '#' + C;
  var T = {
    main: C,
    dark: mix(C, '#000000', 0.35),     // fim do degradê do cabeçalho
    bg: mix(C, '#ffffff', 0.96),       // fundo do painel
    line: mix(C, '#ffffff', 0.86),     // bordas
    soft: mix(C, '#ffffff', 0.55),     // texto secundário
    ink: mix(C, '#111111', 0.6)        // texto principal
  };
  var FONT = CFG.font || (function () {
    try { return getComputedStyle(document.body || document.documentElement).fontFamily; } catch (e) { return ''; }
  })() || 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
  FONT = String(FONT).replace(/[<>{};]/g, '') + ',system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

  /* ------------------------------------------------------------------ util */
  function mkStore(kind) {
    var mem = {}; // reserva quando o navegador bloqueia o storage
    return {
      get: function (k) { try { var v = window[kind].getItem('alvinho_' + k); if (v != null) return JSON.parse(v); } catch (e) { /* sem storage */ } return k in mem ? mem[k] : null; },
      set: function (k, v) { mem[k] = v; try { window[kind].setItem('alvinho_' + k, JSON.stringify(v)); } catch (e) { /* sem storage */ } }
    };
  }
  var ses = mkStore('sessionStorage');
  var loc = mkStore('localStorage');

  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rich(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }
  function brl(n) { return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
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

  /* ------------------------------------------------- conhecimento de vinho */
  // [nome, palavras-chave, cor, corpo 1-3]
  var GRAPES = [
    ['Cabernet Franc', ['cabernet franc'], 'tinto', 2],
    ['Cabernet Sauvignon', ['cabernet sauvignon', 'cab sauv', 'cabernet'], 'tinto', 3],
    ['Malbec', ['malbec'], 'tinto', 3],
    ['Merlot', ['merlot'], 'tinto', 2],
    ['Pinot Noir', ['pinot noir', 'pinot nero'], 'tinto', 1],
    ['Syrah', ['syrah', 'shiraz'], 'tinto', 3],
    ['Carménère', ['carmenere'], 'tinto', 2],
    ['Tannat', ['tannat'], 'tinto', 3],
    ['Tempranillo', ['tempranillo', 'tinta roriz', 'aragonez', 'rioja', 'ribera del duero'], 'tinto', 2],
    ['Sangiovese', ['sangiovese', 'chianti', 'brunello'], 'tinto', 2],
    ['Nebbiolo', ['nebbiolo', 'barolo', 'barbaresco'], 'tinto', 3],
    ['Primitivo', ['primitivo', 'zinfandel'], 'tinto', 3],
    ['Montepulciano', ['montepulciano'], 'tinto', 2],
    ['Touriga Nacional', ['touriga nacional', 'touriga'], 'tinto', 3],
    ['Garnacha', ['garnacha', 'grenache'], 'tinto', 2],
    ['Barbera', ['barbera'], 'tinto', 2],
    ['Gamay', ['gamay', 'beaujolais'], 'tinto', 1],
    ['Lambrusco', ['lambrusco'], 'tinto', 1],
    ['Bonarda', ['bonarda'], 'tinto', 2],
    ['Petit Verdot', ['petit verdot'], 'tinto', 3],
    ['Corvina', ['amarone', 'valpolicella', 'corvina'], 'tinto', 3],
    ['Chardonnay', ['chardonnay'], 'branco', 2],
    ['Sauvignon Blanc', ['sauvignon blanc', 'fume blanc'], 'branco', 1],
    ['Riesling', ['riesling'], 'branco', 1],
    ['Alvarinho', ['alvarinho', 'albarino'], 'branco', 1],
    ['Pinot Grigio', ['pinot grigio', 'pinot gris'], 'branco', 1],
    ['Torrontés', ['torrontes'], 'branco', 1],
    ['Viognier', ['viognier'], 'branco', 2],
    ['Gewürztraminer', ['gewurztraminer'], 'branco', 1],
    ['Chenin Blanc', ['chenin blanc', 'chenin'], 'branco', 1],
    ['Moscato', ['moscato', 'moscatel', 'muscat'], 'branco', 1],
    ['Glera', ['prosecco', 'glera'], 'espumante', 1]
  ];
  var COUNTRIES = [
    ['Argentina', ['argentina', 'argentino', 'mendoza', 'salta', 'patagonia', 'valle de uco', 'vale de uco', 'lujan de cuyo']],
    ['Chile', ['chile', 'chileno', 'chilena', 'maipo', 'colchagua', 'casablanca', 'rapel', 'maule', 'aconcagua', 'valle central', 'leyda']],
    ['Portugal', ['portugal', 'portugues', 'portuguesa', 'douro', 'alentejo', 'dao', 'vinho verde', 'lisboa', 'setubal', 'bairrada', 'tejo', 'porto']],
    ['Espanha', ['espanha', 'spain', 'espanol', 'espanhol', 'rioja', 'ribera del duero', 'priorat', 'rueda', 'rias baixas', 'la mancha', 'jumilla', 'cava']],
    ['França', ['franca', 'france', 'frances', 'francesa', 'bordeaux', 'bourgogne', 'borgonha', 'champagne', 'rhone', 'loire', 'languedoc', 'provence', 'alsace', 'beaujolais', 'chateau']],
    ['Itália', ['italia', 'italy', 'italiano', 'italiana', 'toscana', 'chianti', 'piemonte', 'veneto', 'puglia', 'sicilia', 'prosecco', 'montalcino', 'abruzzo', 'barolo', 'valpolicella', 'amarone']],
    ['Brasil', ['brasil', 'brasileiro', 'brasileira', 'nacional', 'serra gaucha', 'campanha gaucha', 'vale dos vinhedos', 'serra catarinense', 'pinto bandeira', 'vale do sao francisco']],
    ['Uruguai', ['uruguai', 'uruguay', 'uruguaio', 'canelones']],
    ['África do Sul', ['africa do sul', 'south africa', 'sul-africano', 'sul africano', 'stellenbosch']],
    ['Austrália', ['australia', 'australiano', 'barossa']],
    ['Nova Zelândia', ['nova zelandia', 'new zealand', 'marlborough']],
    ['Estados Unidos', ['california', 'americano', 'napa', 'sonoma', 'estados unidos', 'eua', 'oregon']],
    ['Alemanha', ['alemanha', 'germany', 'alemao', 'mosel']]
  ];
  var KW = {
    spark: ['espumante', 'espumantes', 'champagne', 'champanhe', 'prosecco', 'cava', 'cremant', 'brut', 'extra brut', 'nature', 'frisante', 'lambrusco', 'asti', 'spumante', 'sekt'],
    dessert: ['porto', 'vinho do porto', 'port', 'colheita tardia', 'late harvest', 'licoroso', 'fortificado', 'madeira', 'jerez', 'sherry', 'marsala', 'sauternes', 'tokaji', 'sobremesa', 'moscatel de setubal', 'ice wine'],
    rose: ['rose', 'rosado', 'rosato'],
    white: ['branco', 'blanc', 'blanco', 'bianco', 'white', 'blanca'],
    red: ['tinto', 'rouge', 'rosso', 'red'],
    sweet: ['suave', 'dulce', 'dulce natural', 'doux', 'demi-sec', 'demi sec', 'doce', 'dolce', 'amabile', 'moscato', 'moscatel', 'colheita tardia', 'late harvest', 'licoroso', 'semi-seco', 'semi seco', 'semisseco', 'adocicado', 'porto'],
    full: ['reserva', 'gran reserva', 'grande reserva', 'crianza', 'barrica', 'carvalho', 'oak', 'premium', 'icone'],
    light: ['leve', 'jovem', 'joven', 'fresco', 'light'],
    accessory: ['taca', 'tacas', 'saca-rolhas', 'saca rolhas', 'saca-rolha', 'saca rolha', 'abridor', 'kit taca', 'porta vinho', 'porta-vinho', 'suporte', 'gel', 'decanter', 'adega', 'balde', 'cooler', 'aerador', 'cartao presente', 'vale presente', 'gift card', 'rolha', 'termometro']
  };

  var TYPE_TXT = { tinto: 'Tinto', branco: 'Branco', rose: 'Rosé', espumante: 'Espumante', sobremesa: 'Vinho de sobremesa' };
  var TYPE_COLOR = { tinto: '#6d1430', branco: '#d9c46b', rose: '#e79aa6', espumante: '#e8d79a', sobremesa: '#8a3b12' };

  /* ---------------------------------------------- perfis de harmonização */
  var PROFILES = {
    churrasco: { label: 'carne vermelha / churrasco', types: { tinto: 3 }, grapes: { 'Malbec': 3, 'Cabernet Sauvignon': 3, 'Tannat': 3, 'Syrah': 2, 'Carménère': 2, 'Touriga Nacional': 2, 'Primitivo': 2, 'Petit Verdot': 2 }, body: 3, why: 'tem estrutura e taninos pra encarar a gordura e o tostado da carne' },
    massa_vermelha: { label: 'massa com molho vermelho', types: { tinto: 3, rose: 1 }, grapes: { 'Sangiovese': 3, 'Montepulciano': 3, 'Barbera': 3, 'Primitivo': 2, 'Tempranillo': 2, 'Merlot': 2, 'Garnacha': 2 }, body: 2, why: 'tem acidez pra acompanhar o tomate sem brigar com o molho' },
    massa_branca: { label: 'massa com molho branco ou risoto', types: { branco: 3, espumante: 1, rose: 1 }, grapes: { 'Chardonnay': 3, 'Viognier': 2, 'Pinot Grigio': 2, 'Pinot Noir': 1 }, body: 2, why: 'tem textura pra acompanhar a cremosidade e frescor pra limpar a boca' },
    peixes: { label: 'peixes e frutos do mar', types: { branco: 3, espumante: 2, rose: 1 }, grapes: { 'Sauvignon Blanc': 3, 'Alvarinho': 3, 'Riesling': 2, 'Pinot Grigio': 2, 'Chardonnay': 1, 'Glera': 1 }, body: 1, why: 'é fresco e cítrico, realça o sabor do mar sem cobri-lo' },
    aves: { label: 'frango e aves', types: { branco: 2, tinto: 2, rose: 2 }, grapes: { 'Chardonnay': 3, 'Pinot Noir': 3, 'Merlot': 2, 'Gamay': 2, 'Viognier': 1 }, body: 2, why: 'é versátil e macio, na medida pra carne branca' },
    japonesa: { label: 'comida japonesa', types: { espumante: 3, branco: 2, rose: 1 }, grapes: { 'Riesling': 3, 'Sauvignon Blanc': 2, 'Alvarinho': 2, 'Glera': 2 }, body: 1, why: 'tem borbulhas e acidez que limpam o paladar entre um sushi e outro' },
    pizza: { label: 'pizza', types: { tinto: 3, rose: 1, espumante: 1 }, grapes: { 'Sangiovese': 3, 'Montepulciano': 2, 'Lambrusco': 3, 'Merlot': 2, 'Primitivo': 2, 'Barbera': 2 }, body: 2, why: 'é suculento e descomplicado, combina com queijo e molho de tomate' },
    queijos: { label: 'tábua de queijos', types: { tinto: 2, sobremesa: 2, branco: 2, espumante: 1 }, grapes: { 'Merlot': 2, 'Cabernet Sauvignon': 2, 'Chardonnay': 2, 'Pinot Noir': 2 }, body: 2, why: 'vai bem dos queijos mais suaves aos mais intensos' },
    sobremesa: { label: 'sobremesa ou chocolate', types: { sobremesa: 3, espumante: 2 }, grapes: { 'Moscato': 3 }, sweet: true, body: null, why: 'é pelo menos tão doce quanto a sobremesa, a regra de ouro pra nada amargar' },
    apimentada: { label: 'comida apimentada', types: { branco: 2, rose: 2, espumante: 2 }, grapes: { 'Riesling': 3, 'Gewürztraminer': 3, 'Moscato': 2, 'Torrontés': 2 }, body: 1, sweetBonus: 1, why: 'tem fruta e frescor que acalmam a pimenta' },
    livre: { label: 'beber sem compromisso', types: { tinto: 1, branco: 1, rose: 1, espumante: 1 }, grapes: {}, body: null, why: 'é gostoso de beber sozinho, sem precisar de prato' },
    romantico: { label: 'jantar romântico', types: { espumante: 3, tinto: 2, rose: 2 }, grapes: { 'Pinot Noir': 3, 'Merlot': 2, 'Glera': 1 }, body: 2, premium: 1, why: 'é elegante e fácil de agradar, perfeito pra um brinde a dois' },
    festa: { label: 'festa ou comemoração', types: { espumante: 4 }, grapes: { 'Glera': 2, 'Chardonnay': 1 }, body: 1, why: 'borbulha é sinônimo de comemoração e agrada todo mundo' },
    calor: { label: 'dia quente / piscina', types: { rose: 3, branco: 3, espumante: 2 }, grapes: { 'Sauvignon Blanc': 2, 'Alvarinho': 2, 'Torrontés': 2, 'Moscato': 1 }, body: 1, why: 'é leve e refrescante, feito pra servir bem gelado' },
    presente_expert: { label: 'presente pra quem entende', types: { tinto: 3, sobremesa: 2, espumante: 2, branco: 1 }, grapes: { 'Nebbiolo': 3, 'Corvina': 3, 'Touriga Nacional': 2, 'Cabernet Sauvignon': 2, 'Pinot Noir': 2, 'Tannat': 2 }, body: 3, premium: 3, why: 'é um rótulo com personalidade, daqueles que fazem bonito na mão de quem conhece' },
    presente_iniciante: { label: 'presente pra quem está começando', types: { espumante: 3, tinto: 2, rose: 2, branco: 1 }, grapes: { 'Merlot': 2, 'Pinot Noir': 2, 'Moscato': 2, 'Malbec': 2 }, body: 2, premium: 1, why: 'é macio e fácil de gostar, ótimo pra quem está descobrindo vinhos' },
    presente_neutro: { label: 'presente', types: { tinto: 3, espumante: 3 }, grapes: { 'Malbec': 2, 'Cabernet Sauvignon': 2, 'Touriga Nacional': 2, 'Tempranillo': 2 }, body: 2, premium: 2, why: 'é um clássico que agrada a maioria dos paladares' }
  };

  /* ---------------------------------------------------- catálogo / feed */
  var decoder = document.createElement('textarea');
  function decode(s) {
    s = String(s || '');
    if (s.indexOf('&') < 0) return s;
    decoder.innerHTML = s;
    return decoder.value;
  }
  function enrich(raw) {
    var title = decode(raw.title || raw.name || '').trim();
    if (!title) return null;
    var tt = norm(title + ' ' + (raw.product_type || '') + ' ' + (raw.category || ''));
    var td = norm(raw.description || '').slice(0, 600);
    if (anyKw(norm(title), KW.accessory)) return null;
    // precisa de um sinal claro de vinho no nome/categoria: palavra "vinho", espumante etc. ou uma uva
    var wineWord = anyKw(tt, ['vinho', 'vinhos', 'vino', 'vinos', 'wine', 'wines', 'vin', 'espumante', 'espumantes', 'champagne', 'champanhe', 'prosecco', 'cava', 'cremant', 'frisante', 'lambrusco', 'spumante', 'vinho do porto', 'porto', 'tawny', 'colheita tardia', 'late harvest', 'licoroso', 'sauternes', 'tokaji', 'jerez', 'sherry', 'marsala']);

    var type = null;
    if (anyKw(tt, KW.spark)) type = 'espumante';
    else if (anyKw(tt, KW.dessert)) type = 'sobremesa';
    else if (anyKw(tt, KW.rose)) type = 'rose';
    else if (anyKw(tt, KW.white)) type = 'branco';
    else if (anyKw(tt, KW.red)) type = 'tinto';

    var findGrapes = function (t) {
      var out = [];
      GRAPES.forEach(function (g) {
        if (out.length < 3 && anyKw(t, g[1]) && out.indexOf(g[0]) < 0) out.push(g[0]);
      });
      // "cabernet" sozinho não pode duplicar o Cabernet Franc
      if (out.indexOf('Cabernet Franc') >= 0 && out.indexOf('Cabernet Sauvignon') >= 0 && !anyKw(t, ['cabernet sauvignon', 'cab sauv'])) out.splice(out.indexOf('Cabernet Sauvignon'), 1);
      return out;
    };
    var grapes = findGrapes(tt);
    if (!wineWord && !grapes.length) return null; // não é vinho (ex.: "Black & White", "Wild Rose" de cosméticos)
    if (!grapes.length) grapes = findGrapes(td);
    var gInfo = GRAPES.filter(function (g) { return grapes.indexOf(g[0]) >= 0; });

    if (!type && gInfo.length) type = gInfo[0][2];

    var body = gInfo.length ? Math.max.apply(null, gInfo.map(function (g) { return g[3]; })) : ({ tinto: 2, branco: 1, rose: 1, espumante: 1, sobremesa: 3 }[type] || 2);
    if (type === 'tinto' && anyKw(tt, KW.full)) body = Math.min(3, body + 1);
    if (anyKw(tt, KW.light)) body = Math.max(1, body - 1);
    if (type === 'espumante' || type === 'rose') body = Math.min(body, 2);

    var sweet = type === 'sobremesa' || anyKw(tt, KW.sweet);
    var vol = norm(title).match(/(\d+(?:[.,]\d+)?)\s*(litros?|lts?|l)(?![a-z])/);
    var big = !!(vol && parseFloat(vol[1].replace(',', '.')) >= 3);
    var country = '';
    for (var i = 0; i < COUNTRIES.length && !country; i++) if (anyKw(tt, COUNTRIES[i][1])) country = COUNTRIES[i][0];
    for (i = 0; i < COUNTRIES.length && !country; i++) if (anyKw(td, COUNTRIES[i][1])) country = COUNTRIES[i][0];

    var price = parseFloat(String(raw.sale_price || '').replace(',', '.')) || 0;
    var base = parseFloat(String(raw.price || '').replace(',', '.')) || 0;
    if (!price || (base && base < price)) price = base;
    var avail = norm(raw.availability || 'in stock');
    var available = !/(out.of.stock|esgotado|indisponivel|sold.out)/.test(avail);

    return {
      id: String(raw.id || raw.link || title),
      name: title,
      link: raw.link || '#',
      image: raw.image || raw.image_link || '',
      price: price,
      oldPrice: base > price ? base : 0,
      available: available,
      type: type,
      grapes: grapes,
      body: body,
      sweet: sweet,
      big: big,
      country: country,
      text: norm(title + ' ' + (raw.product_type || '') + ' ' + grapes.join(' ') + ' ' + country)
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
            if (ln === arguments[a]) {
              var v = (el.textContent || '').trim() || el.getAttribute('href') || '';
              if (v) return v;
            }
          }
        }
        return '';
      }
      return enrich({
        id: get('id'),
        title: get('title'),
        description: get('description', 'summary'),
        link: get('link'),
        image: get('image_link'),
        price: get('price'),
        sale_price: get('sale_price'),
        availability: get('availability'),
        product_type: get('product_type', 'google_product_category')
      });
    }).filter(Boolean);
  }

  var PRODUCTS = [];
  var BY_ID = {};
  var catalogPromise = null;
  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    var done = function (list) {
      PRODUCTS = list || [];
      BY_ID = {};
      PRODUCTS.forEach(function (p) { BY_ID[p.id] = p; });
      return PRODUCTS;
    };
    if (Array.isArray(CFG.products)) return (catalogPromise = Promise.resolve(done(CFG.products.map(enrich).filter(Boolean))));
    var cached = ses.get('cat');
    if (cached && Date.now() - cached.t < 3600e3 && cached.items && cached.items.length) return (catalogPromise = Promise.resolve(done(cached.items)));
    // Tenta o feed primeiro pelo próprio domínio da loja (evita bloqueio de CORS quando o
    // link copiado da Loja Integrada é do endereço sualoja.lojaintegrada.com.br) e depois pelo link original.
    var urls = [];
    if (CFG.feedUrl) {
      try {
        var u = new URL(CFG.feedUrl, location.href);
        if (u.origin !== location.origin) urls.push(location.origin + u.pathname + u.search);
        urls.push(u.href);
      } catch (e) { urls.push(CFG.feedUrl); }
    }
    if (API) urls.push(API + '/feed');
    if (!urls.length) return (catalogPromise = Promise.resolve(done([])));
    var tryFetch = function (i) {
      return fetch(urls[i]).then(function (r) {
        if (!r.ok) throw new Error('feed ' + r.status);
        return r.text();
      }).then(function (xml) {
        if (xml.indexOf('<item') < 0 && xml.indexOf('<entry') < 0) throw new Error('não parece um feed');
        var total = (xml.match(/<item[\s>]/g) || xml.match(/<entry[\s>]/g) || []).length;
        console.info('[Alvinho] feed lido de ' + urls[i] + ': ' + total + ' produtos no XML');
        return xml;
      }).catch(function (e) {
        console.warn('[Alvinho] falhou em ' + urls[i] + ':', e && e.message ? e.message : e);
        if (i + 1 < urls.length) return tryFetch(i + 1);
        throw e;
      });
    };
    catalogPromise = tryFetch(0)
      .then(function (xml) {
        var items = parseFeed(xml);
        console.info('[Alvinho] ' + items.length + ' reconhecidos como vinho', items.slice(0, 5).map(function (p) { return p.name + ' → ' + metaLine(p); }));
        ses.set('cat', { t: Date.now(), items: items });
        return done(items);
      })
      .catch(function (e) { console.warn('[Alvinho] não consegui ler o feed:', e); catalogPromise = null; return done([]); });
    return catalogPromise;
  }

  /* ---------------------------------------------------- recomendação */
  function typeLabel(p) {
    var t = TYPE_TXT[p.type] || 'Vinho';
    if (p.type === 'tinto') t += p.sweet ? ' suave' : [' leve', ' de corpo médio', ' encorpado'][p.body - 1];
    else if (p.type === 'branco') t += p.sweet ? ' suave' : (p.body === 3 ? ' encorpado' : p.body === 1 ? ' leve e fresco' : '');
    else if (p.type === 'espumante' && p.sweet) t += ' doce';
    return t;
  }
  function metaLine(p) { return [typeLabel(p), p.grapes.join(' + '), p.country].filter(Boolean).join(' · '); }

  function recommend(profKey, prefs) {
    var prof = PROFILES[profKey] || PROFILES.livre;
    prefs = prefs || {};
    var cands = PRODUCTS.filter(function (p) { return p.available && p.price > 0; });
    var isType = function (p) { return p.type === prefs.type || (prefs.type === 'tinto' && p.grapes.indexOf('Lambrusco') >= 0); };
    if (prefs.type) {
      var typed = cands.filter(isType);
      if (typed.length) cands = typed;
    }
    var relaxed = false;
    var b = prefs.budget;
    if (b) {
      var inb = cands.filter(function (p) { return p.price >= b[0] && p.price <= b[1]; });
      if (inb.length) cands = inb; else relaxed = true;
    }
    var logs = cands.map(function (p) { return Math.log(p.price); });
    var lo = Math.min.apply(null, logs), hi = Math.max.apply(null, logs);
    var scored = cands.map(function (p) {
      var s = (prof.types[p.type] || 0) * 3;
      var g = 0;
      p.grapes.forEach(function (x) { g = Math.max(g, prof.grapes[x] || 0); });
      s += g * 2;
      if (prof.body) s += 2 - Math.abs(p.body - prof.body) * 1.5;
      if (prefs.body) s += 3 - Math.abs(p.body - prefs.body) * 2;
      if (prof.sweet) s += p.sweet ? 5 : -4;
      if (prof.sweetBonus && p.sweet) s += prof.sweetBonus * 2;
      if (prefs.sweet === 'seco' && !prof.sweet) s += p.sweet ? -6 : 1;
      if (prefs.sweet === 'suave') s += p.sweet ? 5 : -2;
      if (!p.type) s -= 2;
      if (p.big) s -= 10; // garrafões de 3 litros ou mais só aparecem se não houver outra opção
      if (prefs.type) s += isType(p) ? 8 : -8;
      if (prof.premium && hi > lo) s += prof.premium * (Math.log(p.price) - lo) / (hi - lo);
      if (relaxed && b) s -= Math.min(6, Math.abs((p.price < b[0] ? b[0] - p.price : p.price - b[1])) / 40);
      return { p: p, s: s + Math.random() * 0.3 };
    }).sort(function (a, b2) { return b2.s - a.s; });
    var seen = {}, out = [];
    var best = scored.length ? scored[0].s : 0;
    scored.forEach(function (x) {
      var k = norm(x.p.name);
      // descarta sugestões muito piores que a melhor (catálogo com poucas opções daquele estilo)
      if (!seen[k] && (out.length < 1 || x.s >= best - 10)) { seen[k] = 1; out.push(x.p); }
    });
    return { list: out, relaxed: relaxed, prof: prof };
  }

  function reasonFor(p, prof) {
    return '✓ Combina porque ' + prof.why + '.';
  }

  /* ---------------------------------------------- entendendo texto livre */
  var INTENTS = [
    ['massa_branca', ['molho branco', 'carbonara', 'quatro queijos', '4 queijos', 'alfredo', 'risoto', 'risotto', 'bechamel']],
    ['japonesa', ['sushi', 'sashimi', 'temaki', 'japones', 'japonesa', 'niguiri', 'uramaki', 'poke']],
    ['churrasco', ['churrasco', 'picanha', 'carne', 'costela', 'bife', 'hamburguer', 'cordeiro', 'fraldinha', 'maminha', 'file mignon', 'cupim', 'linguica', 'steak', 'ancho', 'chorizo', 'carne vermelha']],
    ['massa_vermelha', ['massa', 'macarrao', 'lasanha', 'bolonhesa', 'molho de tomate', 'espaguete', 'nhoque', 'ragu', 'canelone', 'parmegiana']],
    ['peixes', ['peixe', 'bacalhau', 'salmao', 'camarao', 'frutos do mar', 'ostra', 'moqueca', 'lula', 'polvo', 'atum', 'tilapia', 'mexilhao', 'paella']],
    ['aves', ['frango', 'peru', 'chester', 'pato', 'galinha', 'ave', 'aves', 'codorna']],
    ['pizza', ['pizza', 'pizzas']],
    ['queijos', ['queijo', 'queijos', 'fondue', 'tabua', 'brie', 'gorgonzola', 'parmesao', 'camembert', 'frios']],
    ['sobremesa', ['sobremesa', 'chocolate', 'bolo', 'torta', 'pudim', 'doces', 'brigadeiro', 'panetone', 'tiramisu']],
    ['apimentada', ['apimentada', 'apimentado', 'pimenta', 'picante', 'mexicana', 'tailandesa', 'indiana', 'curry', 'thai']],
    ['festa', ['festa', 'comemorar', 'comemoracao', 'aniversario', 'reveillon', 'ano novo', 'brinde', 'casamento', 'formatura']],
    ['romantico', ['romantico', 'romantica', 'namorada', 'namorado', 'esposa', 'marido', 'dia dos namorados', 'a dois']],
    ['calor', ['calor', 'piscina', 'praia', 'verao', 'gelado', 'refrescante']],
    ['presente_neutro', ['presente', 'presentear', 'dar de presente', 'lembranca']]
  ];
  function detectIntent(text) {
    var t = norm(text);
    var r = { prof: null, budget: null, sweet: null, body: null, type: null };
    if (anyKw(t, ['tinto', 'tintos'])) r.type = 'tinto';
    else if (anyKw(t, ['branco', 'brancos'])) r.type = 'branco';
    else if (anyKw(t, ['rose', 'roses'])) r.type = 'rose';
    else if (anyKw(t, ['espumante', 'espumantes', 'champagne', 'prosecco'])) r.type = 'espumante';
    for (var i = 0; i < INTENTS.length && !r.prof; i++) if (anyKw(t, INTENTS[i][1])) r.prof = INTENTS[i][0];
    if (!r.prof) {
      if (anyKw(t, ['espumante', 'champagne', 'prosecco'])) r.prof = 'festa';
      else if (anyKw(t, ['branco'])) r.prof = 'peixes';
      else if (anyKw(t, ['rose'])) r.prof = 'calor';
      else if (anyKw(t, ['tinto', 'vinho'])) r.prof = null;
    }
    var m = t.match(/(?:ate|menos de|abaixo de|no maximo|max\.?)\s*r?\$?\s*(\d{2,5})/);
    if (m) r.budget = [0, +m[1]];
    m = t.match(/(?:acima de|mais de|a partir de)\s*r?\$?\s*(\d{2,5})/);
    if (m) r.budget = [+m[1], 1e9];
    m = t.match(/(?:entre|de)\s*r?\$?\s*(\d{2,5})\s*(?:e|a|ate)\s*r?\$?\s*(\d{2,5})/);
    if (m) r.budget = [+m[1], +m[2]];
    if (anyKw(t, ['suave', 'docinho', 'adocicado', 'doce'])) r.sweet = 'suave';
    if (anyKw(t, ['seco'])) r.sweet = 'seco';
    if (anyKw(t, ['encorpado', 'intenso', 'forte'])) r.body = 3;
    if (anyKw(t, ['leve', 'levinho'])) r.body = 1;
    return r;
  }

  var FAQ = [
    [['temperatura', 'gelar', 'gelado', 'servir', 'geladeira'], 'Regrinha rápida 🌡️: espumantes e brancos leves entre 6 e 10 °C; brancos encorpados e rosés entre 10 e 12 °C; tintos leves 13 a 15 °C; tintos encorpados 16 a 18 °C. No calor brasileiro, até o tinto agradece uns 15 minutinhos de geladeira!'],
    [['aberto', 'abri', 'dura quanto', 'quanto tempo dura', 'guardar', 'sobrou'], 'Depois de aberto, tampe bem e guarde na geladeira: tintos e brancos ficam bons por uns 2 a 3 dias; espumante com tampa própria, 1 a 2 dias. Vinhos fortificados, como o Porto, aguentam semanas.'],
    [['decantar', 'decanter', 'respirar'], 'Decantar ajuda tintos jovens e encorpados a "abrir" os aromas (30 a 60 minutos fazem diferença) e separa a borra de vinhos mais antigos. Brancos e tintos leves normalmente não precisam.'],
    [['diferenca entre seco e suave', 'seco ou suave', 'o que e suave', 'o que e seco'], 'Vinho **seco** tem pouquíssimo açúcar; **suave** (ou demi-sec) tem um docinho perceptível. Se está começando, um tinto macio como Merlot ou Pinot Noir é uma ótima ponte entre os dois mundos.'],
    [['taninos', 'tanino'], 'Taninos são aquela sensação de "secar a boca" que vem da casca da uva e da madeira. Por isso tintos tânicos brilham com carne: a gordura e a proteína amaciam os taninos e vice-versa.'],
    [['frete', 'entrega', 'prazo', 'pagamento', 'parcel', 'pix', 'troca', 'devolucao', 'cupom', 'pedido'], 'Sobre frete, prazos, pagamento e trocas, a informação certinha está na página do produto e no carrinho, ou com a equipe da loja. Eu cuido da parte gostosa: escolher o vinho! 😄']
  ];
  function faqAnswer(text) {
    var t = norm(text);
    for (var i = 0; i < FAQ.length; i++) if (anyKw(t, FAQ[i][0])) return FAQ[i][1];
    return null;
  }

  /* -------------------------------------------------------------- visual */
  var MASCOT = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M27 10h10v10H27z" fill="#4a0f24"/><rect x="26" y="4" width="12" height="7" rx="2" fill="' + CFG.accent + '"/><rect x="17" y="18" width="30" height="42" rx="12" fill="#5c1530"/><path d="M21 24c-1 6-1 22 0 30" stroke="#fff" stroke-opacity=".22" stroke-width="2.4" fill="none" stroke-linecap="round"/><rect x="21" y="28" width="23" height="22" rx="6" fill="#f6ead8"/><circle cx="28" cy="37" r="2.7" fill="#2b0a16"/><circle cx="36.5" cy="37" r="2.7" fill="#2b0a16"/><circle cx="28.8" cy="36.1" r=".9" fill="#fff"/><circle cx="37.3" cy="36.1" r=".9" fill="#fff"/><circle cx="24.6" cy="42" r="2" fill="#e88a9a" opacity=".75"/><circle cx="40" cy="42" r="2" fill="#e88a9a" opacity=".75"/><path d="M28.5 42.2q3.8 4 7.6 0" stroke="#2b0a16" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M25 19l6-3.2v6.4zM39.5 19l-6-3.2v6.4z" fill="' + CFG.accent + '"/><circle cx="32.2" cy="19" r="1.8" fill="' + CFG.accent + '"/></svg>';

  function bottleImg(type) {
    var c = TYPE_COLOR[type] || '#6d1430';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 90"><rect width="60" height="90" fill="#f7f1ea"/><rect x="25" y="6" width="10" height="20" rx="2" fill="#3a2a22"/><rect x="17" y="24" width="26" height="60" rx="8" fill="' + c + '"/><rect x="20" y="46" width="20" height="22" rx="3" fill="#fff" opacity=".85"/></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  var CSS = '' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:' + FONT + '}' +
    '.wrap{position:fixed;bottom:18px;' + (CFG.side === 'left' ? 'left' : 'right') + ':18px;z-index:2147483000;color:' + T.ink + '}' +
    '.launcher{width:66px;height:66px;border-radius:50%;border:0;padding:6px;cursor:pointer;background:radial-gradient(circle at 35% 30%,#fff,#f4e8dc);box-shadow:0 8px 24px rgba(60,10,25,.28),0 0 0 3px ' + T.main + ';display:block;margin-left:auto;transition:transform .2s}' +
    '.launcher:hover{transform:scale(1.06) rotate(-4deg)}.launcher svg{width:100%;height:100%;animation:bob 3.2s ease-in-out infinite}' +
    '@keyframes bob{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-3px) rotate(3deg)}}' +
    '@keyframes wave{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}' +
    '.teaser{position:absolute;bottom:78px;' + (CFG.side === 'left' ? 'left' : 'right') + ':0;width:230px;background:#fff;border-radius:14px 14px 4px 14px;padding:12px 30px 12px 14px;font-size:14px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.16);cursor:pointer;animation:pop .35s ease-out}' +
    '.teaser .tx{position:absolute;top:4px;right:6px;border:0;background:none;font-size:18px;cursor:pointer;color:#8a7a80}' +
    '@keyframes pop{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}' +
    '.panel{position:absolute;bottom:80px;' + (CFG.side === 'left' ? 'left' : 'right') + ':0;width:380px;height:min(600px,calc(100vh - 110px));background:' + T.bg + ';border-radius:18px;box-shadow:0 18px 50px rgba(40,5,20,.32);display:flex;flex-direction:column;overflow:hidden;animation:pop .25s ease-out}' +
    '[hidden]{display:none!important}' +
    'header{display:flex;align-items:center;gap:10px;padding:12px 12px 12px 14px;background:linear-gradient(135deg,' + T.main + ',' + T.dark + ');color:#fff}' +
    'header .av{width:42px;height:42px;border-radius:50%;background:#f6ead8;padding:3px;flex:none}header .av svg{width:100%;height:100%}' +
    'header .av.wave svg{animation:wave .9s ease-in-out 2}' +
    'header .ti{flex:1;line-height:1.2}header strong{font-size:16px;display:block}header small{font-size:12px;opacity:.85}' +
    'header button{background:rgba(255,255,255,.14);border:0;color:#fff;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:17px;line-height:1}header button:hover{background:rgba(255,255,255,.28)}' +
    '.log{flex:1;overflow-y:auto;padding:14px 12px 6px;display:flex;flex-direction:column;gap:8px;scroll-behavior:smooth}' +
    '.msg{max-width:86%;padding:9px 12px;border-radius:16px;font-size:14px;line-height:1.45;animation:pop .2s ease-out;word-wrap:break-word}' +
    '.bot{align-self:flex-start;background:#fff;border:1px solid ' + T.line + ';border-bottom-left-radius:4px}' +
    '.user{align-self:flex-end;background:' + T.main + ';color:#fff;border-bottom-right-radius:4px}' +
    '.typing{display:inline-flex;gap:4px;padding:12px 14px}.typing i{width:7px;height:7px;border-radius:50%;background:#c9b3bb;animation:bl 1s infinite}.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}' +
    '@keyframes bl{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}' +
    '.cards{display:flex;flex-direction:column;gap:8px;align-self:stretch;animation:pop .3s ease-out}' +
    '.card{display:flex;gap:10px;background:#fff;border:1px solid ' + T.line + ';border-radius:14px;padding:9px;box-shadow:0 2px 6px rgba(60,10,25,.05)}' +
    '.card img{width:62px;height:84px;object-fit:contain;border-radius:8px;background:#f7f1ea;flex:none}' +
    '.ci{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}' +
    '.cn{font-weight:700;font-size:14px;line-height:1.25}.cm{font-size:12px;color:' + T.soft + '}.cr{font-size:12.5px;line-height:1.35;color:' + T.ink + '}' +
    '.cb{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:3px}.pr{font-weight:800;color:' + T.main + ';font-size:15px}.pr s{font-weight:400;color:#a99;font-size:12px;margin-right:4px}' +
    '.go{background:' + T.main + ';color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:7px 12px;border-radius:20px;white-space:nowrap}.go:hover{filter:brightness(1.15)}' +
    '.chips{display:flex;flex-wrap:wrap;gap:6px;padding:6px 12px 8px}' +
    '.chip{border:1.5px solid ' + T.main + ';background:#fff;color:' + T.main + ';border-radius:18px;padding:7px 12px;font-size:13px;font-weight:600;cursor:pointer;animation:pop .2s ease-out;text-align:left}' +
    '.chip:hover{background:' + T.main + ';color:#fff}' +
    'form{display:flex;gap:6px;padding:8px 10px;border-top:1px solid ' + T.line + ';background:#fff}' +
    'input{flex:1;border:1px solid ' + T.line + ';border-radius:22px;padding:10px 14px;font-size:14px;outline:none;background:' + T.bg + ';color:' + T.ink + '}input:focus{border-color:' + T.main + '}' +
    'form button{width:40px;height:40px;border-radius:50%;border:0;background:' + T.main + ';color:#fff;font-size:16px;cursor:pointer}' +
    '.legal{font-size:10.5px;color:#8a7a80;text-align:center;padding:0 10px 8px;background:#fff}' +
    '@media (max-width:480px){.wrap.open .launcher,.wrap.open .teaser{display:none}.panel{position:fixed;inset:0;width:auto;height:auto;border-radius:0;bottom:0}.teaser{width:200px}}';

  /* ----------------------------------------------------------------- UI */
  var host = document.createElement('div');
  host.id = 'alvinho-widget';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  root.innerHTML = '<style>' + CSS + '</style>' +
    '<div class="wrap">' +
      '<div class="teaser" hidden><button class="tx" aria-label="Fechar convite">×</button><span>Psiu! 🍷 Quer ajuda pra escolher o vinho certo?</span></div>' +
      '<section class="panel" role="dialog" aria-label="Alvinho, assistente de vinhos" hidden>' +
        '<header><div class="av">' + MASCOT + '</div><div class="ti"><strong>Alvinho</strong><small>Sommelier da ' + esc(CFG.storeName) + '</small></div>' +
        '<button class="restart" title="Começar de novo" aria-label="Começar de novo">↺</button><button class="close" aria-label="Fechar">×</button></header>' +
        '<div class="log" aria-live="polite"></div>' +
        '<div class="chips"></div>' +
        '<form><input type="text" maxlength="500" placeholder="Pergunte ao Alvinho…" aria-label="Mensagem para o Alvinho"><button type="submit" aria-label="Enviar">➤</button></form>' +
        '<div class="legal">Aprecie com moderação. Venda proibida para menores de 18 anos.</div>' +
      '</section>' +
      '<button class="launcher" aria-label="Abrir o Alvinho, assistente de vinhos">' + MASCOT + '</button>' +
    '</div>';

  var $ = function (s) { return root.querySelector(s); };
  var panel = $('.panel'), log = $('.log'), chipsEl = $('.chips'), form = $('form'), input = $('input'), teaser = $('.teaser'), avatar = $('header .av');
  var state = { started: false, flow: null, prefs: {}, profKey: null, results: [], page: 0, busy: false, minor: false };

  function scrollDown() { requestAnimationFrame(function () { log.scrollTop = log.scrollHeight; }); }
  function addMsg(html, who) {
    var d = document.createElement('div');
    d.className = 'msg ' + who;
    d.innerHTML = html;
    log.appendChild(d);
    scrollDown();
    return d;
  }
  function say(text, delay) {
    var t = document.createElement('div');
    t.className = 'msg bot typing';
    t.innerHTML = '<i></i><i></i><i></i>';
    log.appendChild(t);
    scrollDown();
    return sleep(delay == null ? Math.min(1400, 450 + text.length * 9) : delay).then(function () {
      t.remove();
      addMsg(rich(text), 'bot');
    });
  }
  function you(text) { addMsg(esc(text), 'user'); }
  function setChips(list) {
    chipsEl.innerHTML = '';
    (list || []).forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = c[0];
      b.onclick = function () { if (state.busy) return; chipsEl.innerHTML = ''; you(c[0]); c[1](); };
      chipsEl.appendChild(b);
    });
    scrollDown();
  }
  function showCards(products, prof) {
    var box = document.createElement('div');
    box.className = 'cards';
    products.forEach(function (p, i) {
      var c = document.createElement('div');
      c.className = 'card';
      var href = p.link;
      c.innerHTML =
        '<img alt="" loading="lazy" src="' + esc(p.image || bottleImg(p.type)) + '">' +
        '<div class="ci"><div class="cn">' + esc(p.name) + '</div>' +
        '<div class="cm">' + esc(metaLine(p)) + '</div>' +
        (prof ? '<div class="cr">' + esc(reasonFor(p, prof)) + '</div>' : '') +
        '<div class="cb"><span class="pr">' + (p.oldPrice ? '<s>' + brl(p.oldPrice) + '</s>' : '') + brl(p.price) + '</span>' +
        '<a class="go" href="' + esc(href) + '">Ver vinho</a></div></div>';
      c.querySelector('img').onerror = function () { this.onerror = null; this.src = bottleImg(p.type); };
      c.querySelector('.go').onclick = function () {
        track('alvinho_clique_produto', { item_id: p.id, item_name: p.name, price: p.price, posicao: i + 1 });
        ses.set('back', true);
      };
      box.appendChild(c);
    });
    log.appendChild(box);
    scrollDown();
    ses.set('last', { ids: products.map(function (p) { return p.id; }), prof: state.profKey });
  }

  function busy(fn) {
    return function () {
      if (state.busy) return;
      state.busy = true;
      return Promise.resolve(fn.apply(null, arguments)).catch(function (e) { console.warn('[Alvinho]', e); }).then(function () { state.busy = false; });
    };
  }

  /* -------------------------------------------------------------- fluxos */
  var BUDGETS = [['Até R$ 80', [0, 80]], ['R$ 80 a 150', [80, 150]], ['R$ 150 a 300', [150, 300]], ['Acima de R$ 300', [300, 1e9]], ['Tanto faz 🤷', null]];

  function mainMenu(text) {
    return say(text || pick(['Como posso te ajudar agora?', 'E aí, por onde a gente começa?', 'Bora escolher? Me diz o que você procura:'])).then(function () {
      setChips([
        ['🍽️ Harmonizar com um prato', flowDish],
        ['🎁 Escolher um presente', flowGift],
        ['🎉 Vinho pra uma ocasião', flowOccasion],
        ['💬 Perguntar do meu jeito', flowChat]
      ]);
    });
  }

  function start() {
    state.started = true;
    log.innerHTML = '';
    state.prefs = {}; state.profKey = null;
    if (loc.get('adulto') !== true) {
      return say('Oi! Eu sou o **Alvinho** 🍷, o sommelier de bolso da ' + CFG.storeName + '.', 500).then(function () {
        return say('Antes de tudo, uma pergunta rapidinha: você tem 18 anos ou mais?');
      }).then(function () {
        setChips([
          ['Sim, tenho 18+', function () { loc.set('adulto', true); mainMenu('Show! Então vamos nessa. 🥂 Como posso te ajudar?'); }],
          ['Não', function () {
            state.minor = true;
            say('Então vou ficar te devendo essa! A venda de bebidas alcoólicas é só para maiores de 18 anos. Volte quando puder brindar com a gente. 😉');
            form.hidden = true;
          }]
        ]);
      });
    }
    var last = ses.get('last');
    if (ses.get('back') && last && last.ids && last.ids.length) {
      ses.set('back', false);
      return loadCatalog().then(function () {
        var ps = last.ids.map(function (id) { return BY_ID[id]; }).filter(Boolean);
        if (!ps.length) return mainMenu('Oi de novo! 👋 Como posso te ajudar?');
        state.profKey = last.prof;
        return say('Voltei! 👋 Suas últimas sugestões continuam aqui:', 500).then(function () {
          showCards(ps, PROFILES[last.prof]);
          afterResults();
        });
      });
    }
    return say('Oi! Eu sou o **Alvinho** 🍷, o sommelier de bolso da ' + CFG.storeName + '.', 500).then(function () { return mainMenu(); });
  }

  function flowDish() {
    state.flow = 'prato';
    say(pick(['Hum, adoro essa parte! O que vai pro prato?', 'Me conta: o que vai ser servido?', 'Qual é o cardápio?'])).then(function () {
      setChips([
        ['🥩 Carne / churrasco', function () { pickDish('churrasco'); }],
        ['🍝 Massa ao sugo', function () { pickDish('massa_vermelha'); }],
        ['🧀 Massa branca / risoto', function () { pickDish('massa_branca'); }],
        ['🐟 Peixes e frutos do mar', function () { pickDish('peixes'); }],
        ['🍗 Frango e aves', function () { pickDish('aves'); }],
        ['🍣 Comida japonesa', function () { pickDish('japonesa'); }],
        ['🍕 Pizza', function () { pickDish('pizza'); }],
        ['🧀 Queijos', function () { pickDish('queijos'); }],
        ['🍫 Sobremesa', function () { pickDish('sobremesa'); }],
        ['🌶️ Apimentada', function () { pickDish('apimentada'); }],
        ['🍷 Só beber mesmo', function () { pickDish('livre'); }]
      ]);
    });
  }
  function pickDish(key) {
    state.profKey = key;
    track('alvinho_quiz', { etapa: 'prato', valor: key });
    var lines = {
      churrasco: 'Churrasco pede tinto de respeito! 🔥', massa_vermelha: 'Clássico italiano, adoro! 🇮🇹', massa_branca: 'Cremosidade boa pede um vinho à altura.',
      peixes: 'Sabor do mar, hein? 🌊', aves: 'Frango é coringa, combina com muita coisa!', japonesa: 'Sushi e borbulhas: casamento perfeito. 🍣',
      pizza: 'Pizza e vinho, noite garantida! 🍕', queijos: 'Tábua de queijos é minha festa favorita. 🧀', sobremesa: 'Ah, a parte doce da vida! 🍫',
      apimentada: 'Pimenta pede um vinho esperto. 🌶️', livre: 'Sem compromisso, do jeito que eu gosto. 😎'
    };
    say(lines[key] || 'Boa!').then(function () {
      if (key === 'sobremesa') { state.prefs.sweet = 'suave'; return askBudget(); }
      if (key === 'livre') return askStyle();
      return askStyle();
    });
  }
  function askStyle() {
    return say('E você curte vinho mais…').then(function () {
      setChips([
        ['Leve e refrescante', function () { state.prefs.body = 1; askSweet(); }],
        ['Equilibrado', function () { state.prefs.body = 2; askSweet(); }],
        ['Encorpado e intenso', function () { state.prefs.body = 3; askSweet(); }],
        ['Me surpreenda! ✨', function () { state.prefs.body = null; askSweet(); }]
      ]);
    });
  }
  function askSweet() {
    return say('Seco ou suave?').then(function () {
      setChips([
        ['Seco', function () { state.prefs.sweet = 'seco'; askBudget(); }],
        ['Suave (mais docinho)', function () { state.prefs.sweet = 'suave'; askBudget(); }],
        ['Tanto faz', function () { state.prefs.sweet = null; askBudget(); }]
      ]);
    });
  }
  function askBudget() {
    return say(pick(['Última pergunta: quanto você quer investir na garrafa?', 'E o orçamento, quanto por garrafa?'])).then(function () {
      setChips(BUDGETS.map(function (b) {
        return [b[0], function () { state.prefs.budget = b[1]; track('alvinho_quiz', { etapa: 'orcamento', valor: b[0] }); showResults(); }];
      }));
    });
  }

  function flowGift() {
    state.flow = 'presente';
    say('Que gentileza! 🎁 Pra quem é o presente?').then(function () {
      setChips([
        ['Alguém que entende de vinho', function () { state.profKey = 'presente_expert'; say('Então vamos caprichar num rótulo com personalidade. 🍷').then(askBudget); }],
        ['Alguém começando agora', function () { state.profKey = 'presente_iniciante'; say('Boa! Vou pensar em algo fácil de gostar.').then(askBudget); }],
        ['Não faço ideia 😅', function () { state.profKey = 'presente_neutro'; say('Relaxa, vou no clássico que agrada quase todo mundo.').then(askBudget); }]
      ]);
    });
  }
  function flowOccasion() {
    state.flow = 'ocasiao';
    say('Adoro uma ocasião! Qual é a boa?').then(function () {
      setChips([
        ['💕 Jantar romântico', function () { state.profKey = 'romantico'; say('Que clima! 🕯️').then(askBudget); }],
        ['🎉 Festa / comemoração', function () { state.profKey = 'festa'; say('Comemoração pede borbulha! 🥂').then(askBudget); }],
        ['🔥 Churrasco com amigos', function () { state.profKey = 'churrasco'; say('Churrasco com a galera, já gostei!').then(askBudget); }],
        ['🧀 Noite de queijos e vinhos', function () { state.profKey = 'queijos'; say('Programa perfeito pro frio (ou não!).').then(askBudget); }],
        ['☀️ Dia quente / piscina', function () { state.profKey = 'calor'; say('Calor pede vinho geladinho! 🧊').then(askBudget); }]
      ]);
    });
  }
  function flowChat() {
    state.flow = 'chat';
    say('Manda ver! Me diz o prato, a ocasião, o estilo ou o preço, do seu jeito. Também respondo dúvidas de temperatura, conservação, seco x suave… 😉').then(function () {
      input.focus();
      setChips([
        ['Qual vinho vai com bacalhau?', function () { handleText('Qual vinho vai com bacalhau?'); }],
        ['Um tinto suave até R$ 80', function () { handleText('Um tinto suave até R$ 80'); }],
        ['Qual a temperatura certa pra servir?', function () { handleText('Qual a temperatura certa pra servir?'); }]
      ]);
    });
  }

  var showResults = busy(function () {
    return say(pick(['Deixa eu dar uma olhada na adega… 🍇', 'Separando as melhores garrafas pra você…', 'Hum, tenho umas ideias…']), 600).then(loadCatalog).then(function () {
      var r = recommend(state.profKey || 'livre', state.prefs);
      state.results = r.list; state.page = 0;
      if (!r.list.length) {
        return say('Poxa, não consegui consultar a adega agora. 😕 Dá uma olhada direto nas categorias da loja ou tente de novo daqui a pouco!').then(function () {
          setChips([['Tentar de novo', showResults], ['Começar de novo', start]]);
        });
      }
      track('alvinho_recomendacao', { perfil: state.profKey, orcamento: state.prefs.budget ? state.prefs.budget.join('-') : 'livre', qtd: Math.min(3, r.list.length) });
      var one = r.list.length === 1;
      var intro = r.relaxed ? 'Não achei nada nessa faixa de preço pra ' + r.prof.label + ', mas ' + (one ? 'esta opção chega bem perto:' : 'olha estas opções bem próximas:')
        : one ? 'Pra ' + r.prof.label + ', a minha aposta na adega hoje é esta:'
        : pick(['Achei! Pra ' + r.prof.label + ', minhas apostas são estas:', 'Pronto! Pra ' + r.prof.label + ', eu iria nestes:', 'Olha só o que separei pra ' + r.prof.label + ':']);
      return say(intro).then(function () { showCards(r.list.slice(0, 3), r.prof); afterResults(); });
    });
  });

  function afterResults() {
    var opts = [];
    if (state.results.length > (state.page + 1) * 3) opts.push(['🔄 Outras opções', moreResults]);
    opts.push(['💰 Mudar o orçamento', function () { askBudget(); }]);
    opts.push(['💬 Tirar uma dúvida', flowChat]);
    opts.push(['↺ Começar de novo', function () { mainMenu('Bora de novo! O que você procura agora?'); }]);
    setChips(opts);
  }
  function moreResults() {
    state.page++;
    var slice = state.results.slice(state.page * 3, state.page * 3 + 3);
    say(pick(['Tenho mais estas na manga:', 'Que tal estas?', 'Olha estas outras:'])).then(function () {
      showCards(slice, PROFILES[state.profKey]);
      afterResults();
    });
  }

  /* --------------------------------------------------------- texto livre */
  function localAnswer(text, intent) {
    var faq = faqAnswer(text);
    if (faq && !intent.prof) return say(faq).then(function () { afterChat(); });
    if (intent.prof === 'presente_neutro' && !intent.budget) return flowGift();
    if (intent.prof || intent.budget || intent.sweet || intent.body || intent.type) {
      state.profKey = intent.prof || state.profKey || 'livre';
      state.prefs = { budget: intent.budget, sweet: intent.sweet, body: intent.body, type: intent.type };
      var r = recommend(state.profKey, state.prefs);
      state.results = r.list; state.page = 0;
      if (!r.list.length) return say('Hmm, não encontrei nada assim na adega agora. 😕 Quer tentar outro estilo?').then(function () { mainMenu('Me diz de outro jeito: o que você procura?'); });
      return say((r.relaxed ? 'Nessa faixa de preço não achei, mas chegam pertinho: ' : 'Entendi! Pra ' + r.prof.label + ', eu iria nestes:')).then(function () {
        showCards(r.list.slice(0, 3), r.prof);
        afterResults();
      });
    }
    return say('Hum, essa eu não peguei direito. 🤔 Me conta o prato, a ocasião ou o estilo de vinho que você procura (ex.: "tinto suave até R$ 80" ou "vinho pra sushi").').then(function () { afterChat(); });
  }
  function afterChat() {
    setChips([
      ['🍽️ Harmonizar um prato', flowDish],
      ['🎁 Presente', flowGift],
      ['↺ Menu inicial', function () { mainMenu(); }]
    ]);
  }

  var handleText = busy(function (text, silent) {
    text = String(text || '').trim().slice(0, 500);
    if (!text) return;
    if (state.minor) return;
    chipsEl.innerHTML = '';
    if (!silent) you(text);
    if (loc.get('adulto') !== true) {
      return say('Antes de conversar, preciso confirmar: você tem 18 anos ou mais? É só tocar numa das opções aqui embaixo. 🙂').then(function () {
        setChips([
          ['Sim, tenho 18+', function () { loc.set('adulto', true); state.busy = false; handleText(text, true); }],
          ['Não', function () { state.minor = true; say('Então fico te devendo! Venda de bebidas só para maiores de 18. 😉'); form.hidden = true; }]
        ]);
      });
    }
    track('alvinho_conversa', { tamanho: text.length });
    return loadCatalog().then(function () { return localAnswer(text, detectIntent(text)); });
  });

  /* ------------------------------------------------------------- eventos */
  function open() {
    panel.hidden = false;
    $('.wrap').classList.add('open');
    teaser.hidden = true;
    ses.set('teased', true);
    avatar.classList.remove('wave'); void avatar.offsetWidth; avatar.classList.add('wave');
    loadCatalog();
    if (!state.started || ses.get('back')) start();
    track('alvinho_abrir', {});
    if (window.matchMedia && !window.matchMedia('(max-width:480px)').matches) setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
  }
  function close() { panel.hidden = true; $('.wrap').classList.remove('open'); }
  $('.launcher').onclick = function () { panel.hidden ? open() : close(); };
  $('.close').onclick = close;
  $('.restart').onclick = function () { if (!state.busy && !state.minor) { ses.set('back', false); start(); } };
  teaser.onclick = function (e) { if (e.target.classList.contains('tx')) { teaser.hidden = true; ses.set('teased', true); e.stopPropagation(); return; } open(); };
  form.onsubmit = function (e) { e.preventDefault(); var v = input.value; input.value = ''; handleText(v); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });

  function mount() {
    document.body.appendChild(host);
    if (CFG.teaserDelay && !ses.get('teased')) setTimeout(function () { if (panel.hidden) teaser.hidden = false; }, CFG.teaserDelay);
    if (ses.get('back')) setTimeout(function () { teaser.querySelector('span').textContent = 'Voltei! 👋 Quer rever as suas sugestões de vinho?'; teaser.hidden = false; }, 1500);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  // API pública mínima (útil pra testes e pra abrir o Alvinho por um botão da loja)
  window.Alvinho = { open: open, close: close, _parseFeed: parseFeed, _enrich: enrich, _recommend: function (k, p) { return loadCatalog().then(function () { return recommend(k, p); }); } };
})();
