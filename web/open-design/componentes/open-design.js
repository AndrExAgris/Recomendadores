/* Open Design: preferências de aparência, painéis, diálogos, subtelas e toasts.
   Carregue no <head>, sem defer, depois de tokens/tokens.css e componentes/open-design.css: aplica a aparência antes de a página aparecer.
   O projeto declara os padrões no <html> (data-familia, data-densidade); o que o usuário escolher fica guardado e vence o padrão.
   Preferências e atributos que elas escrevem no <html>:
     familia      orange, teal, violet...                    data-familia      (cor de destaque)
     secundaria   teal, orange, violet...                    data-secundaria   (cor secundária, a complementar)
     superficie   padrao | ardosia | oled                    data-superficie   (fundo: cinza, cinza azulado ou preto)
     toque        afunda | fixo                              data-od-toque     (profundidade ao toque)
     movimento    completo | reduzido | nenhum               data-movimento    (sem escolha, segue o sistema)
     densidade    compacta | equilibrada | arejada           data-densidade
     recolhido    sim | nao                                  menu lateral recolhido */
(function () {
  var raiz = document.documentElement;
  var CHAVE = raiz.getAttribute('data-od-chave') || 'open-design';
  var reduzir = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var padrao = {
    familia: raiz.getAttribute('data-familia') || 'orange',
    secundaria: raiz.getAttribute('data-secundaria') || 'teal',
    superficie: raiz.getAttribute('data-superficie') || 'padrao',
    toque: raiz.getAttribute('data-od-toque') || 'afunda',
    movimento: '',
    densidade: raiz.getAttribute('data-densidade') || 'equilibrada',
    recolhido: 'nao'
  };
  var guardado = {};
  try { guardado = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch (e) {}
  var pref = {};
  for (var k in padrao) pref[k] = guardado[k] || padrao[k];

  /* Sem escolha guardada, as animações seguem o sistema: reduzidas se ele pedir, completas se não. */
  function movimentoReal() { return pref.movimento || (reduzir && reduzir.matches ? 'reduzido' : 'completo'); }
  function valor(chave) { return chave === 'movimento' ? movimentoReal() : pref[chave]; }

  function marcar() {
    var itens = document.querySelectorAll('[data-od-definir]');
    for (var i = 0; i < itens.length; i++) {
      var par = itens[i].getAttribute('data-od-definir').split('=');
      var ativo = valor(par[0]) === par[1];
      if (itens[i].type === 'checkbox') itens[i].checked = ativo;
      else if (itens[i].hasAttribute('aria-checked')) itens[i].setAttribute('aria-checked', ativo ? 'true' : 'false');
      else itens[i].setAttribute('aria-pressed', ativo ? 'true' : 'false');
    }
    /* data-od-valor="familia": mostra o nome da opção atual (o rótulo, o título da linha ou o texto do botão que a define). */
    var valores = document.querySelectorAll('[data-od-valor]');
    for (var v = 0; v < valores.length; v++) {
      var chave = valores[v].getAttribute('data-od-valor');
      var opcao = document.querySelector('[data-od-definir="' + chave + '=' + valor(chave) + '"]:not([type="checkbox"])');
      if (opcao) { var tt = opcao.querySelector('.linha-titulo') || opcao; valores[v].textContent = opcao.getAttribute('aria-label') || tt.textContent.trim(); }
    }
    var navs = document.querySelectorAll('.nav-lateral[data-od-recolhivel]');
    for (var j = 0; j < navs.length; j++) navs[j].setAttribute('data-recolhido', pref.recolhido === 'sim' ? 'true' : 'false');
  }

  function aplicar() {
    raiz.setAttribute('data-familia', pref.familia);
    raiz.setAttribute('data-secundaria', pref.secundaria);
    raiz.setAttribute('data-superficie', pref.superficie);
    raiz.setAttribute('data-od-toque', pref.toque);
    raiz.setAttribute('data-movimento', movimentoReal());
    raiz.setAttribute('data-densidade', pref.densidade);
    if (document.body) marcar();
    try { document.dispatchEvent(new CustomEvent('open-design:preferencias', { detail: copia() })); } catch (e) {}
  }

  function copia() { var c = {}; for (var k in pref) c[k] = pref[k]; c.movimentoAplicado = movimentoReal(); return c; }

  function definir(novas) {
    for (var k in novas) if (k in padrao) pref[k] = String(novas[k]);
    try { localStorage.setItem(CHAVE, JSON.stringify(pref)); } catch (e) {}
    aplicar();
  }

  /* Volta a aparência ao padrão (o estado do menu lateral recolhido é mantido). */
  function restaurar() {
    for (var k in padrao) if (k !== 'recolhido') pref[k] = padrao[k];
    try { localStorage.setItem(CHAVE, JSON.stringify(pref)); } catch (e) {}
    aplicar();
  }

  if (reduzir) {
    var mudou = function () { if (!pref.movimento) aplicar(); };
    if (reduzir.addEventListener) reduzir.addEventListener('change', mudou); else if (reduzir.addListener) reduzir.addListener(mudou);
  }

/* Ligações declarativas:
     data-od-definir="familia=teal"          botão que grava uma preferência; numa caixa ou interruptor, o valor de ligado
     data-od-desligado="fixo"                 o valor que a caixa grava ao ser desmarcada (sem ele, o padrão)
     data-od-alternar="id-do-painel"          abre e fecha um painel (menu de configurações, gaveta)
     data-od-recolher                         recolhe o menu lateral marcado com data-od-recolhivel
     data-od-menu                             abre e fecha o menu lateral como gaveta no celular
     [role=tablist] > [role=tab][aria-controls] abas com clique e setas
     data-od-dialogo="id" / data-od-fechar       abre e fecha <dialog> (diálogo central ou folha inferior)
     data-od-ir="id" / data-od-voltar            subtelas dentro de [data-od-telas]
     data-od-restaurar                           aparência padrão, com Desfazer
     OpenDesign.toast({ tipo, texto, acao })     notificação curta */
  document.addEventListener('click', function (e) {
    var alvo = e.target.closest ? e.target : e.target.parentElement;
    var def = alvo.closest('[data-od-definir]');
    if (def && def.type !== 'checkbox') {
      var par = def.getAttribute('data-od-definir').split('=');
      var o = {}; o[par[0]] = par[1]; definir(o);
    }
    if (alvo.closest('[data-od-recolher]')) definir({ recolhido: pref.recolhido === 'sim' ? 'nao' : 'sim' });
    var alt = alvo.closest('[data-od-alternar]');
    var abertos = document.querySelectorAll('[data-od-painel]:not([hidden])');
    var emToast = alvo.closest('.toasts');  /* Desfazer num toast não fecha o painel */
    for (var i = 0; i < abertos.length; i++) {
      if (!emToast && !abertos[i].contains(alvo) && (!alt || alt.getAttribute('data-od-alternar') !== abertos[i].id)) fechar(abertos[i]);
    }
    if (alt) {
      var painel = document.getElementById(alt.getAttribute('data-od-alternar'));
      if (painel) { if (painel.hidden) abrir(painel, alt); else fechar(painel); }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches && t.matches('input[type="checkbox"][data-od-definir]')) {
      var par = t.getAttribute('data-od-definir').split('=');
      var o = {}; o[par[0]] = t.checked ? par[1] : (t.getAttribute('data-od-desligado') || padrao[par[0]]); definir(o);
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var abertos = document.querySelectorAll('[data-od-painel]:not([hidden])');
    for (var i = 0; i < abertos.length; i++) fechar(abertos[i], true);
  });

  /* Menu lateral como gaveta no celular: botão com data-od-menu; fecha no véu, num link do menu ou com Esc. */
  function menu(abrirMenu) {
    if (abrirMenu) document.body.setAttribute('data-menu', 'aberto'); else document.body.removeAttribute('data-menu');
    var bs = document.querySelectorAll('[data-od-menu]');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-expanded', abrirMenu ? 'true' : 'false');
  }
  document.addEventListener('click', function (e) {
    var alvo = e.target.closest ? e.target : e.target.parentElement;
    if (alvo.closest('[data-od-menu]')) { menu(document.body.getAttribute('data-menu') !== 'aberto'); return; }
    if (document.body.getAttribute('data-menu') === 'aberto') {
      var nav = alvo.closest('.nav-lateral');
      if (!nav || alvo.closest('.nav-lateral a')) menu(false);
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.getAttribute('data-menu') === 'aberto') menu(false); });

  /* Abas: [role=tablist] > [role=tab][aria-controls]; clique e setas trocam o painel. */
  function selecionarAba(aba, focar) {
    var lista = aba.closest('[role="tablist"]');
    var todas = lista.querySelectorAll('[role="tab"]');
    for (var i = 0; i < todas.length; i++) {
      var ativa = todas[i] === aba;
      todas[i].setAttribute('aria-selected', ativa ? 'true' : 'false');
      todas[i].tabIndex = ativa ? 0 : -1;
      var painel = document.getElementById(todas[i].getAttribute('aria-controls'));
      if (painel) painel.hidden = !ativa;
    }
    if (focar) aba.focus();
  }
  document.addEventListener('click', function (e) {
    var aba = e.target.closest && e.target.closest('[role="tablist"] [role="tab"]');
    if (aba) selecionarAba(aba, false);
  });
  document.addEventListener('keydown', function (e) {
    var aba = e.target.closest && e.target.closest('[role="tablist"] [role="tab"]');
    if (!aba) return;
    var todas = Array.prototype.slice.call(aba.closest('[role="tablist"]').querySelectorAll('[role="tab"]'));
    var i = todas.indexOf(aba), n = todas.length, alvo = null;
    if (e.key === 'ArrowRight') alvo = todas[(i + 1) % n];
    else if (e.key === 'ArrowLeft') alvo = todas[(i - 1 + n) % n];
    else if (e.key === 'Home') alvo = todas[0];
    else if (e.key === 'End') alvo = todas[n - 1];
    if (alvo) { e.preventDefault(); selecionarAba(alvo, true); }
  });
  document.addEventListener('DOMContentLoaded', function () {
    var listas = document.querySelectorAll('[role="tablist"]');
    for (var i = 0; i < listas.length; i++) {
      var atual = listas[i].querySelector('[role="tab"][aria-selected="true"]') || listas[i].querySelector('[role="tab"]');
      if (atual) selecionarAba(atual, false);
    }
  });

  /* Diálogos e folhas inferiores: <dialog class="dialogo" id="x"> ou <dialog class="folha-inferior" id="x">.
     data-od-dialogo="x" abre (showModal: prende o foco e fecha com Esc); data-od-fechar fecha o diálogo em que está.
     Tocar fora fecha, exceto com data-od-fixo no <dialog>. O foco volta ao botão que abriu.
     O valor do botão de fechar fica em dialog.returnValue (data-od-fechar="confirmar"). */
  function abrirDialogo(d, botao) {
    if (!d || d.open) return;
    d._odBotao = botao || document.activeElement;
    d.returnValue = '';
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    var foco = d.querySelector('[autofocus]') || d.querySelector('.botao-primario, .folha-inferior .menu-item, button:not(.folha-alca), input, a');
    if (foco) foco.focus();
  }
  function fecharDialogo(d, valor) {
    if (!d || !d.open) return;
    if (d.close) d.close(valor || ''); else d.removeAttribute('open');
  }
  document.addEventListener('click', function (e) {
    var alvo = e.target.closest ? e.target : e.target.parentElement;
    var abre = alvo.closest('[data-od-dialogo]');
    if (abre) { abrirDialogo(document.getElementById(abre.getAttribute('data-od-dialogo')), abre); return; }
    var f = alvo.closest('[data-od-fechar]');
    if (f) { fecharDialogo(f.closest('dialog'), f.getAttribute('data-od-fechar')); return; }
    if (alvo.tagName === 'DIALOG' && alvo.open && !alvo.hasAttribute('data-od-fixo')) {
      var r = alvo.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fecharDialogo(alvo, 'fora');
    }
  });
  document.addEventListener('close', function (e) {
    var d = e.target;
    if (d && d.tagName === 'DIALOG' && d._odBotao && d._odBotao.focus) { d._odBotao.focus(); d._odBotao = null; }
  }, true);
  /* Arrastar a alça da folha para baixo: passou de 30% da altura (ou foi rápido), fecha; senão, volta. */
  document.addEventListener('pointerdown', function (e) {
    var alca = e.target.closest && e.target.closest('.folha-alca');
    if (!alca) return;
    var folha = alca.closest('dialog'); if (!folha) return;
    var y0 = e.clientY, t0 = Date.now(), dy = 0;
    folha.style.transition = 'none';
    try { alca.setPointerCapture(e.pointerId); } catch (x) {}
    function mover(ev) { dy = Math.max(0, ev.clientY - y0); folha.style.transform = 'translateY(' + dy + 'px)'; }
    function soltar() {
      alca.removeEventListener('pointermove', mover); alca.removeEventListener('pointerup', soltar); alca.removeEventListener('pointercancel', soltar);
      folha.style.transition = ''; folha.style.transform = '';
      var rapido = dy > 24 && dy / Math.max(1, Date.now() - t0) > 0.6;
      if (dy > folha.offsetHeight * 0.3 || rapido) fecharDialogo(folha, 'arrastar');
    }
    alca.addEventListener('pointermove', mover); alca.addEventListener('pointerup', soltar); alca.addEventListener('pointercancel', soltar);
  });

  /* Toasts: OpenDesign.toast({ tipo: 'sucesso'|'erro'|'aviso'|'info', texto, acao: { rotulo, ao: fn }, duracao })
     Some sozinho em duracao-toast (5 s); com ação, fica até a pessoa agir ou fechar. Pausa com o dedo ou o mouse em cima.
     No máximo três ao mesmo tempo (o mais antigo sai). Arrastar para o lado dispensa. Devolve { fechar }. */
  var ICONES_TOAST = {
    sucesso: '<path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M9 12l2 2l4 -4"/>',
    erro: '<path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M10 10l4 4m0 -4l-4 4"/>',
    aviso: '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z"/><path d="M12 16h.01"/>',
    info: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/>'
  };
  function regiaoToasts() {
    var r = document.querySelector('.toasts');
    if (!r) {
      r = document.createElement('div'); r.className = 'toasts';
      r.setAttribute('role', 'region'); r.setAttribute('aria-label', 'Notificações');
      (document.querySelector('.tela-app') || document.body).appendChild(r);
    }
    return r;
  }
  function duracaoPadrao() {
    var v = getComputedStyle(raiz).getPropertyValue('--duracao-toast');
    return parseFloat(v) || 5000;
  }
  function toast(op) {
    op = op || {};
    var tipo = op.tipo || 'sucesso';
    var regiao = regiaoToasts();
    var t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('data-tipo', tipo);
    t.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    t.innerHTML = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true">' + (ICONES_TOAST[tipo] || ICONES_TOAST.info) + '</svg><span class="toast-texto"></span>';
    t.querySelector('.toast-texto').textContent = op.texto || '';
    if (op.acao) {
      var b = document.createElement('button'); b.className = 'botao botao-terciario'; b.type = 'button';
      b.textContent = op.acao.rotulo || 'Desfazer';
      b.addEventListener('click', function () { if (op.acao.ao) op.acao.ao(); fechar(); });
      t.appendChild(b);
    }
    var x = document.createElement('button'); x.className = 'botao botao-terciario botao-icone'; x.type = 'button'; x.setAttribute('aria-label', 'Fechar');
    x.innerHTML = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-12 12"/><path d="M6 6l12 12"/></svg>';
    x.addEventListener('click', function () { fechar(); });
    t.appendChild(x);
    var lista = regiao.querySelectorAll('.toast:not([data-saindo])');
    if (lista.length >= 3 && lista[0]._odFechar) lista[0]._odFechar();
    regiao.appendChild(t);

    var resta = op.duracao != null ? op.duracao : (op.acao ? 0 : duracaoPadrao());
    var relogio = null, inicio = 0, fechado = false;
    function contar() { if (resta > 0) { inicio = Date.now(); relogio = setTimeout(fechar, resta); } }
    function pausar() { if (relogio) { clearTimeout(relogio); relogio = null; resta -= Date.now() - inicio; } }
    function fechar() {
      if (fechado) return; fechado = true; pausar();
      t.setAttribute('data-saindo', '');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 200);
      if (op.aoFechar) op.aoFechar();
    }
    t._odFechar = fechar;
    t.addEventListener('pointerenter', pausar); t.addEventListener('pointerleave', function () { if (!fechado) contar(); });
    t.addEventListener('focusin', pausar); t.addEventListener('focusout', function () { if (!fechado && !t.contains(document.activeElement)) contar(); });
    /* arrastar para o lado */
    t.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      var x0 = e.clientX, dx = 0;
      t.style.transition = 'none';
      function mover(ev) { dx = ev.clientX - x0; t.style.transform = 'translateX(' + dx + 'px)'; t.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 240)); }
      function soltar() {
        t.removeEventListener('pointermove', mover); t.removeEventListener('pointerup', soltar); t.removeEventListener('pointercancel', soltar);
        t.style.transition = '';
        if (Math.abs(dx) > 80) { t.style.transform = 'translateX(' + (dx > 0 ? 120 : -120) + '%)'; t.style.opacity = '0'; fechar(); }
        else { t.style.transform = ''; t.style.opacity = ''; }
      }
      try { t.setPointerCapture(e.pointerId); } catch (x) {}
      t.addEventListener('pointermove', mover); t.addEventListener('pointerup', soltar); t.addEventListener('pointercancel', soltar);
    });
    contar();
    return { fechar: fechar, elemento: t };
  }

  /* Subtelas (Configurações > Aparência): contêiner [data-od-telas] com filhos [data-od-tela="id"]; o primeiro é o inicial.
     data-od-ir="id" avança; data-od-voltar volta (com data-od-voltar-auto, some na tela inicial).
     O título com data-od-titulo-tela recebe o data-od-titulo da tela. Dentro de uma .tela-app, o botão Voltar
     do Android (ou do navegador) também volta. Funciona igual no painel de configurações do desktop. */
  var gruposComHistorico = [];
  function escopoDe(grupo) { return grupo.closest('.tela-app') || grupo; }
  function irPara(id, voltando) {
    var tela = document.querySelector('[data-od-tela="' + id + '"]'); if (!tela) return;
    var grupo = tela.closest('[data-od-telas]');
    var todas = grupo.querySelectorAll(':scope > [data-od-tela]');
    for (var i = 0; i < todas.length; i++) { todas[i].hidden = todas[i] !== tela; todas[i].classList.remove('tela-entrando', 'tela-voltando'); }
    void tela.offsetWidth; tela.classList.add(voltando ? 'tela-voltando' : 'tela-entrando');
    var rolagem = tela.closest('.tela-conteudo'); if (rolagem) rolagem.scrollTop = 0;
    var escopo = escopoDe(grupo);
    var t = tela.hasAttribute('data-od-titulo') ? tela : tela.querySelector('[data-od-titulo]');
    var alvoTitulo = escopo.querySelector('[data-od-titulo-tela]');
    if (t && alvoTitulo) alvoTitulo.textContent = t.getAttribute('data-od-titulo');
    var inicial = grupo.querySelector(':scope > [data-od-tela]') === tela;
    var voltar = escopo.querySelectorAll('[data-od-voltar-auto]');
    for (var j = 0; j < voltar.length; j++) voltar[j].hidden = inicial;
    grupo._odPilha = grupo._odPilha || [];
    if (inicial) grupo._odPilha = [];
  }
  function grupoDoBotao(b) {
    var g = b.closest('[data-od-telas]');
    if (g) return g;
    var app = b.closest('.tela-app, .menu-configuracoes');
    return app ? app.querySelector('[data-od-telas]') : null;
  }
  function voltarTela(g) { var anterior = g._odPilha.pop(); if (anterior) irPara(anterior, true); }
  document.addEventListener('click', function (e) {
    var alvo = e.target.closest ? e.target : e.target.parentElement;
    var ir = alvo.closest('[data-od-ir]');
    if (ir) {
      var id = ir.getAttribute('data-od-ir');
      var tela = document.querySelector('[data-od-tela="' + id + '"]'); if (!tela) return;
      var grupo = tela.closest('[data-od-telas]');
      var atual = grupo.querySelector(':scope > [data-od-tela]:not([hidden])');
      grupo._odPilha = grupo._odPilha || []; grupo._odPilha.push(atual ? atual.getAttribute('data-od-tela') : null);
      if (grupo.closest('.tela-app')) { gruposComHistorico.push(grupo); try { history.pushState({ odTela: id }, ''); } catch (x) {} }
      irPara(id, false); return;
    }
    var v = alvo.closest('[data-od-voltar]');
    if (v) {
      var g = grupoDoBotao(v);
      if (!g || !g._odPilha || !g._odPilha.length) return;
      if (gruposComHistorico.indexOf(g) >= 0) { try { history.back(); } catch (x) { voltarTela(g); } }
      else voltarTela(g);
    }
  });
  window.addEventListener('popstate', function () {
    var g = gruposComHistorico.pop();
    if (g && g._odPilha && g._odPilha.length) voltarTela(g);
  });
  document.addEventListener('DOMContentLoaded', function () {
    var grupos = document.querySelectorAll('[data-od-telas]');
    for (var i = 0; i < grupos.length; i++) { var p = grupos[i].querySelector(':scope > [data-od-tela]'); if (p) irPara(p.getAttribute('data-od-tela'), false); }
  });

  /* data-od-restaurar: volta a aparência ao padrão e oferece Desfazer num toast. */
  document.addEventListener('click', function (e) {
    var alvo = e.target.closest ? e.target : e.target.parentElement;
    if (!alvo.closest('[data-od-restaurar]')) return;
    var antes = copia();
    restaurar();
    toast({ texto: tx().restaurada, acao: { rotulo: tx().desfazer, ao: function () { definir(antes); } } });
  });

  function abrir(painel, botao) {
    var telas = painel.matches('[data-od-telas]') ? painel : painel.querySelector('[data-od-telas]');
    if (telas) { var p0 = telas.querySelector(':scope > [data-od-tela]'); if (p0) irPara(p0.getAttribute('data-od-tela'), false); }
    painel.hidden = false; painel._odBotao = botao;
    botao.setAttribute('aria-expanded', 'true');
    var foco = painel.querySelector('[aria-pressed="true"], button, a, input');
    if (foco) foco.focus();
  }
  function fechar(painel, devolverFoco) {
    painel.hidden = true;
    if (painel._odBotao) { painel._odBotao.setAttribute('aria-expanded', 'false'); if (devolverFoco) painel._odBotao.focus(); }
  }

  /* Aparência pronta, igual em todo projeto (seção 13 da especificação):
     <div data-od-aparencia></div>                                   recebe os controles (num menu de configurações, numa subtela ou numa página);
     <div class="lista-config" data-od-linha-aparencia="id-da-tela"></div>  recebe a linha que abre a subtela da Aparência. */
  var FAMILIAS = ['orange', 'teal', 'violet', 'plum', 'emerald', 'fern', 'copper', 'gold', 'steel', 'graphite', 'wine', 'abyssal'];
  /* Textos da Aparência em português e inglês, pelo lang do <html>. Página que troca de idioma chama OpenDesign.montarAparencia(true). */
  var TEXTOS = {
    pt: { familias: ['Laranja', 'Verde-petróleo', 'Violeta', 'Ameixa', 'Esmeralda', 'Samambaia', 'Cobre', 'Dourado', 'Aço', 'Grafite', 'Vinho', 'Azul abissal'],
      destaque: 'Cor de destaque', secundaria: 'Cor secundária', fundo: 'Fundo', cinza: 'Cinza', ardosia: 'Ardósia', oled: 'OLED',
      toque: 'Profundidade ao toque', toqueDescricao: 'Botões e cartões afundam de leve ao serem pressionados',
      animacoes: 'Animações', nenhum: 'Sem animação', reduzido: 'Reduzidas', completo: 'Completas',
      densidade: 'Densidade', compacta: 'Compacta', equilibrada: 'Padrão', arejada: 'Confortável',
      restaurar: 'Restaurar o padrão', restaurada: 'Aparência restaurada.', desfazer: 'Desfazer', aparencia: 'Aparência', resumoDensidade: 'densidade' },
    en: { familias: ['Orange', 'Teal', 'Violet', 'Plum', 'Emerald', 'Fern', 'Copper', 'Gold', 'Steel', 'Graphite', 'Wine', 'Abyssal blue'],
      destaque: 'Accent color', secundaria: 'Secondary color', fundo: 'Background', cinza: 'Gray', ardosia: 'Slate', oled: 'OLED',
      toque: 'Press depth', toqueDescricao: 'Buttons and cards sink slightly when pressed',
      animacoes: 'Animations', nenhum: 'No animation', reduzido: 'Reduced', completo: 'Full',
      densidade: 'Density', compacta: 'Compact', equilibrada: 'Default', arejada: 'Comfortable',
      restaurar: 'Restore defaults', restaurada: 'Appearance restored.', desfazer: 'Undo', aparencia: 'Appearance', resumoDensidade: 'density' }
  };
  function tx() { return /^en/i.test(raiz.getAttribute('lang') || '') ? TEXTOS.en : TEXTOS.pt; }
  function svg(d, cls) { return '<svg class="icone' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var MARCA = '<path d="M5 12l5 5l10 -10"/>';
  function segmentado(rotulo, chave, ops) {
    return '<div class="config-grupo"><span class="rotulo">' + rotulo + '</span><div class="segmentado" role="group" aria-label="' + rotulo + '">' +
      ops.map(function (o) { return '<button type="button" data-od-definir="' + chave + '=' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div></div>';
  }
  function interruptor(titulo, descricao, chave, ligado, desligado) {
    return '<label class="linha-config"><span class="linha-texto"><span class="linha-titulo">' + titulo + '</span><span class="linha-descricao">' + descricao + '</span></span>' +
      '<input class="interruptor" type="checkbox" role="switch" data-od-definir="' + chave + '=' + ligado + '" data-od-desligado="' + desligado + '"></label>';
  }
  /* Amostras de cor de uma preferência (familia ou secundaria); padrao é o índice da família padrão em FAMILIAS. */
  function amostras(x, rotulo, chave, padrao) {
    return '<div class="config-grupo"><span class="rotulo">' + rotulo + ': <span data-od-valor="' + chave + '">' + x.familias[padrao] + '</span></span><div class="amostras-cor" role="group" aria-label="' + rotulo + '">' +
      FAMILIAS.map(function (f, k) { var nome = x.familias[k]; return '<button type="button" class="amostra-cor" data-od-definir="' + chave + '=' + f + '" style="--cor:var(--primitive-color-' + f + '-action);--sobre:var(--primitive-color-' + f + '-on-action)" aria-label="' + nome + '" title="' + nome + '">' + svg(MARCA, 'icone-p') + '</button>'; }).join('') + '</div></div>';
  }
  /* refazer: monta de novo mesmo onde já há controles (depois de trocar o lang do <html>). */
  function montarAparencia(refazer) {
    var x = tx();
    var telas = document.querySelectorAll('[data-od-aparencia]');
    for (var i = 0; i < telas.length; i++) {
      if (telas[i].children.length && refazer !== true) continue;
      telas[i].innerHTML = amostras(x, x.destaque, 'familia', 0) + amostras(x, x.secundaria, 'secundaria', 1) +
        segmentado(x.fundo, 'superficie', [['padrao', x.cinza], ['ardosia', x.ardosia], ['oled', x.oled]]) +
        '<div class="lista-config">' +
        interruptor(x.toque, x.toqueDescricao, 'toque', 'afunda', 'fixo') +
        '</div>' +
        segmentado(x.animacoes, 'movimento', [['nenhum', x.nenhum], ['reduzido', x.reduzido], ['completo', x.completo]]) +
        segmentado(x.densidade, 'densidade', [['compacta', x.compacta], ['equilibrada', x.equilibrada], ['arejada', x.arejada]]) +
        '<div class="rodape-config"><button class="botao botao-terciario" type="button" data-od-restaurar>' + svg('<path d="M3.06 13a9 9 0 1 0 .49 -4.087"/><path d="M3 4.001v5h5"/>') + '<span>' + x.restaurar + '</span></button></div>';
    }
    var linhas = document.querySelectorAll('[data-od-linha-aparencia]');
    for (var j = 0; j < linhas.length; j++) {
      if (linhas[j].children.length && refazer !== true) continue;
      linhas[j].innerHTML = '<button class="linha-config" type="button" data-od-ir="' + linhas[j].getAttribute('data-od-linha-aparencia') + '">' +
        svg('<path d="M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25"/><path d="M7.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M11.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M15.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>') +
        '<span class="linha-texto"><span class="linha-titulo">' + x.aparencia + '</span><span class="linha-descricao"><span data-od-valor="familia">' + x.familias[0] + '</span>, ' + x.resumoDensidade + ' <span data-od-valor="densidade">' + x.equilibrada + '</span></span></span>' +
        svg('<path d="M9 6l6 6l-6 6"/>', 'linha-seta') + '</button>';
    }
    marcar();
  }
  document.addEventListener('DOMContentLoaded', function () { montarAparencia(false); });

  /* Deslizantes: o preenchimento da trilha (--valor) acompanha o valor, sem script na página. */
  function deslizantes(raizEl) {
    var els = (raizEl || document).querySelectorAll('input.deslizante');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], min = +el.min || 0, max = el.max === '' ? 100 : +el.max, v = +el.value;
      el.style.setProperty('--valor', (max > min ? (v - min) / (max - min) * 100 : 0) + '%');
    }
  }
  document.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('input.deslizante')) deslizantes(e.target.parentNode); });
  /* Deslizante duplo: pinta o intervalo e impede que o início passe do fim. */
  function duplos(raizEl, mexido) {
    var cs = (raizEl || document).querySelectorAll('.deslizante-duplo');
    for (var i = 0; i < cs.length; i++) {
      var ins = cs[i].querySelectorAll('input[type="range"]'); if (ins.length < 2) continue;
      var a = ins[0], b = ins[1], min = +a.min || 0, max = a.max === '' ? 100 : +a.max;
      if (+a.value > +b.value) { if (mexido === a) a.value = b.value; else b.value = a.value; }
      var pct = function (v) { return (max > min ? (v - min) / (max - min) * 100 : 0) + '%'; };
      cs[i].style.setProperty('--de', pct(+a.value)); cs[i].style.setProperty('--ate', pct(+b.value));
      a.style.zIndex = +a.value >= max - (+a.step || 1) ? 2 : 1;   // no fim, o ponto inicial fica por cima
    }
  }
  document.addEventListener('input', function (e) { var c = e.target.closest && e.target.closest('.deslizante-duplo'); if (c) duplos(c.parentNode, e.target); }, true);
  document.addEventListener('DOMContentLoaded', function () { duplos(); });
  document.addEventListener('DOMContentLoaded', function () { deslizantes(); });

  /* Texto sobre uma cor qualquer: tinta escura sobre fundo claro (luminância acima de 0,40), clara sobre escuro.
     Aceita #rgb, #rrggbb, rgb() e nomes de variável (--primitive-color-violet-action). Devolve 'escura' ou 'clara'. */
  function tintaSobre(cor) {
    if (/^--/.test(cor)) cor = getComputedStyle(raiz).getPropertyValue(cor).trim();
    var m = /^#([\da-f]{3}|[\da-f]{6})/i.exec(cor), r, g, b;
    if (m) { var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
    else { var n = (cor.match(/[\d.]+/g) || [0, 0, 0]).map(Number); r = n[0]; g = n[1]; b = n[2]; }
    function c(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b) > 0.40 ? 'escura' : 'clara';
  }

  /* Vibração: toque, peca, erro, vitoria, derrota. Obedece a <html data-od-vibrar="nao">.
     No app nativo (Capacitor), o projeto troca por Haptics; aqui é navigator.vibrate. */
  var VIBRAR = { toque: 8, peca: 15, erro: [40, 40, 40], vitoria: [30, 60, 30, 60, 60], derrota: [80] };
  function vibrar(evento) {
    if (raiz.getAttribute('data-od-vibrar') === 'nao') return;
    try { if (navigator.vibrate) navigator.vibrate(typeof evento === 'string' ? (VIBRAR[evento] || 15) : evento); } catch (e) { /* sem vibração */ }
  }

  /* Toque antes de navegar (6.3 da especificação). O pressionado aparece no pointerdown, no mesmo quadro (o :active do
     navegador móvel espera para saber se é rolagem): a classe .od-pressionado repete o visual do :active.
     Toque que leva a outra tela (link, data-od-ir, data-od-voltar ou data-od-navega) só navega depois que o pressionado
     ficou visível por --atraso-navegacao, contado do pointerdown; quem segurou mais que isso navega na hora. */
  var TOCAVEIS = '.botao, .cartao-atalho, .cartao-opcao, .chip, .chip-opcao, .atalho, .linha-item-abrir, .linha-config, .fab, .nav-inferior a, .stepper button, [data-od-navega]';
  var NAVEGA = '[data-od-navega], [data-od-ir], [data-od-voltar], a[href]:not([href^="#"]):not([target]):not([download])';
  var toque = { el: null, inicio: 0, x: 0, y: 0 };
  function msAtrasoNavegacao() {
    var v = parseFloat(getComputedStyle(raiz).getPropertyValue('--atraso-navegacao'));
    return isNaN(v) ? 100 : v;
  }
  function soltar(el) { if (el && !el._odNavegando) el.classList.remove('od-pressionado'); }
  document.addEventListener('pointerdown', function (e) {
    if (e.button > 0) return;
    var el = e.target.closest && e.target.closest(TOCAVEIS);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    soltar(toque.el);
    toque = { el: el, inicio: performance.now(), x: e.clientX, y: e.clientY };
    el.classList.add('od-pressionado');
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (toque.el && Math.abs(e.clientX - toque.x) + Math.abs(e.clientY - toque.y) > 10) { soltar(toque.el); toque.el = null; }
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (tipo) {
    document.addEventListener(tipo, function () { var el = toque.el; if (el) setTimeout(function () { soltar(el); }, 0); }, true);
  });
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest(NAVEGA);
    if (!el || el._odLiberado || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (el._odNavegando) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    var agora = performance.now();
    var inicio = toque.el && el.contains(toque.el) || toque.el === el ? toque.inicio : agora;
    var falta = msAtrasoNavegacao() - (agora - inicio);
    if (falta <= 0) return;
    e.preventDefault(); e.stopImmediatePropagation();
    el._odNavegando = true; el.classList.add('od-pressionado');
    setTimeout(function () {
      el._odNavegando = false; el._odLiberado = true;
      try { el.click(); } finally { el._odLiberado = false; el.classList.remove('od-pressionado'); }
    }, falta);
  }, true);

  window.OpenDesign = { preferencias: copia, definir: definir, toast: toast, abrirDialogo: function (id) { abrirDialogo(typeof id === 'string' ? document.getElementById(id) : id); }, fecharDialogo: function (id, v) { fecharDialogo(typeof id === 'string' ? document.getElementById(id) : id, v); }, irPara: irPara, restaurar: restaurar, montarAparencia: function (refazer) { montarAparencia(refazer); marcar(); }, atualizarDeslizantes: function (raizEl) { deslizantes(raizEl); duplos(raizEl); }, textoSobre: tintaSobre, vibrar: vibrar };
  aplicar();
  document.addEventListener('DOMContentLoaded', marcar);
})();
