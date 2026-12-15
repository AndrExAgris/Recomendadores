(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var num = new Intl.NumberFormat("pt-BR");
  var dec = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var POR_PAGINA = 24;

  /* Ícones Tabler 3.50.0 (MIT), traço, embutidos: só os que a página usa */
  var ICO = {"check":"<path d=\"M5 12l5 5l10 -10\"/>",
    "list-search":"<path d=\"M11 15a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\"/><path d=\"M18.5 18.5l2.5 2.5\"/><path d=\"M4 6h16\"/><path d=\"M4 12h4\"/><path d=\"M4 18h4\"/>",
    "alert-triangle":"<path d=\"M12 9v4\"/><path d=\"M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0\"/><path d=\"M12 16h.01\"/>",
    "ban":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M5.7 5.7l12.6 12.6\"/>",
    "book":"<path d=\"M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0\"/><path d=\"M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0\"/><path d=\"M3 6l0 13\"/><path d=\"M12 6l0 13\"/><path d=\"M21 6l0 13\"/>",
    "bookmark":"<path d=\"M18 7v14l-6 -4l-6 4v-14a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4\"/>",
    "books":"<path d=\"M5 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -14\"/><path d=\"M9 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -14\"/><path d=\"M5 8h4\"/><path d=\"M9 16h4\"/><path d=\"M13.803 4.56l2.184 -.53c.562 -.135 1.133 .19 1.282 .732l3.695 13.418a1.02 1.02 0 0 1 -.634 1.219l-.133 .041l-2.184 .53c-.562 .135 -1.133 -.19 -1.282 -.732l-3.695 -13.418a1.02 1.02 0 0 1 .634 -1.219l.133 -.041\"/><path d=\"M14 9l4 -1\"/><path d=\"M16 16l3.923 -.98\"/>",
    "circle-check":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M9 12l2 2l4 -4\"/>",
    "circle-x":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M10 10l4 4m0 -4l-4 4\"/>",
    "device-floppy":"<path d=\"M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2\"/><path d=\"M10 14a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M14 4l0 4l-6 0l0 -4\"/>",
    "file-text":"<path d=\"M14 3v4a1 1 0 0 0 1 1h4\"/><path d=\"M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2\"/><path d=\"M9 9l1 0\"/><path d=\"M9 13l6 0\"/><path d=\"M9 17l6 0\"/>",
    "list-check":"<path d=\"M3.5 5.5l1.5 1.5l2.5 -2.5\"/><path d=\"M3.5 11.5l1.5 1.5l2.5 -2.5\"/><path d=\"M3.5 17.5l1.5 1.5l2.5 -2.5\"/><path d=\"M11 6l9 0\"/><path d=\"M11 12l9 0\"/><path d=\"M11 18l9 0\"/>",
    "loader-2":"<path d=\"M12 3a9 9 0 1 0 9 9\"/>",
    "star":"<path d=\"M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873l-6.158 -3.245\"/>"};
  var ico = function (n, extra) { return '<svg class="icone' + (extra ? " " + extra : "") + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICO[n] || "") + "</svg>"; };


  var estado = { estante: null, recs: null, recsIdioma: null, mostrando: POR_PAGINA, carregandoRecs: false };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function api(caminho, dados) {
    var op = dados === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados)
    };
    return fetch(caminho.replace(/^\/api\//, "../api/livros/"), op).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.erro || "O servidor respondeu " + r.status + ".");
        return j;
      });
    }, function () { throw new Error("Não consegui falar com o servidor. Confira se o container está de pé."); });
  }

  function acompanhar(tarefa, prefixo) {
    var grupo = $(prefixo), etapa = $(prefixo + "-etapa"), conta = $(prefixo + "-conta"), barra = $(prefixo + "-barra");
    grupo.hidden = false;
    barra.removeAttribute("value");
    conta.textContent = "";
    return new Promise(function (ok, falha) {
      (function olhar() {
        fetch("../api/tarefa?id=" + encodeURIComponent(tarefa)).then(function (r) { return r.json(); }).then(function (t) {
          if (t.erro && t.estado !== "erro" && !t.estado) throw new Error(t.erro);
          var p = t.progresso;
          etapa.textContent = t.mensagem || "";
          if (p && p.total) {
            barra.max = p.total; barra.value = p.atual;
            conta.textContent = num.format(p.atual) + " de " + num.format(p.total);
          } else {
            barra.removeAttribute("value"); conta.textContent = "";
          }
          if (t.estado === "rodando") return setTimeout(olhar, 500);
          grupo.hidden = true;
          if (t.estado === "erro") falha(new Error(t.erro)); else ok(t.resultado);
        }).catch(function (e) { grupo.hidden = true; falha(e); });
      })();
    });
  }

  // ------------------------------------------------------------------ vistas
  function mostrarVista() {
    var nome = (location.hash || "#perfil").slice(1);
    if (!document.querySelector('[data-vista-painel="' + nome + '"]')) nome = "perfil";
    document.querySelectorAll("[data-vista-painel]").forEach(function (p) {
      p.hidden = p.getAttribute("data-vista-painel") !== nome;
    });
    document.querySelectorAll(".topo-site .aba[data-vista]").forEach(function (a) {
      if (a.getAttribute("data-vista") === nome) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (nome === "recomendacoes") abrirRecomendacoes();
  }
  window.addEventListener("hashchange", function () { mostrarVista(); window.scrollTo(0, 0); });
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("[data-fecha-config]")) return;
    $("config").hidden = true;
    document.querySelector('[data-od-alternar="config"]').setAttribute("aria-expanded", "false");
  });

  // ------------------------------------------------------------------ cartões
  function autoresTexto(a) { return (a || []).slice(0, 2).join(", "); }

  function cartaoLivro(l, extra) {
    var capa = l.capa
      ? '<img src="' + esc(l.capa) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : '<span class="rl-sem-capa">' + esc(l.titulo) + "</span>";
    var nota = l.nota
      ? '<span class="cartao-midia-nota">' + ico("star") + ' ' + dec.format(l.nota) + "</span>"
      : "";
    var meta = [autoresTexto(l.autores), l.ano].filter(Boolean).join(", ");
    var miolo = '<div class="cartao-midia-capa">' + capa + (extra && extra.selo || "") + nota + "</div>" +
      '<span class="cartao-midia-titulo">' + esc(l.titulo) + "</span>" +
      '<span class="cartao-midia-meta">' + esc(meta) + "</span>" + (extra && extra.depois || "");
    if (l.link) {
      return '<a class="cartao-midia" href="' + esc(l.link) + '" target="_blank" rel="noopener noreferrer" title="' +
        esc(l.titulo + (l.titulo_original ? " (" + l.titulo_original + ")" : "")) + '">' + miolo + "</a>";
    }
    return '<div class="cartao-midia" title="' + esc(l.titulo) + '">' + miolo + "</div>";
  }

  // ------------------------------------------------------------------ perfil
  function metrica(icone, rotulo, valor, unidade) {
    return '<div class="metrica"><div class="metrica-rotulo">' + ico(icone) + " " + rotulo + '</div><div class="metrica-valor">' + valor +
      (unidade ? " <small>" + unidade + "</small>" : "") + "</div></div>";
  }

  function desenharPerfil() {
    var e = estado.estante;
    var temEstante = !!(e && !e.vazio);
    $("perfil-conteudo").hidden = !temEstante;
    if (!temEstante) $("avisos-perfil").hidden = true;
    $("situacao").hidden = !temEstante;
    $("form-importar").hidden = temEstante;
    $("recs-sem-estante").hidden = temEstante;
    $("recs-com-estante").hidden = !temEstante;
    if (!temEstante) return;

    var quando = new Date(e.importado_em);
    $("situacao-texto").textContent = "Estante importada em " + quando.toLocaleDateString("pt-BR") + " às " +
      quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + ", com " +
      num.format(e.perfil.metricas.total) + " livros.";

    if (e.duracao != null) {
      $("situacao-texto").textContent = $("situacao-texto").textContent.replace(/\.$/, "") +
        ", em " + (e.duracao < 90 ? num.format(e.duracao) + " segundos." : num.format(Math.round(e.duracao / 60)) + " minutos.");
    }
    $("avisos-perfil").hidden = !(e.avisos && e.avisos.length);
    $("avisos-perfil-texto").textContent = (e.avisos || []).join(" ");

    var m = e.perfil.metricas;
    $("metricas").innerHTML =
      metrica("book", "Livros lidos", num.format(m.lidos)) +
      metrica("file-text", "Páginas lidas", num.format(m.paginas)) +
      metrica("star", "Nota média", m.nota_media ? dec.format(m.nota_media) : "Sem notas", m.nota_media ? "de 5" : "") +
      metrica("ban", "Abandonados", num.format(m.abandonados)) +
      metrica("list-check", "Achados na base", num.format(m.casados), "de " + num.format(m.total));

    $("tabela-autores").innerHTML = e.perfil.autores.length ? e.perfil.autores.map(function (a) {
      return "<tr><td>" + esc(a.nome) + '</td><td class="numero">' + num.format(a.livros) + '</td><td class="numero">' +
        (a.nota_media ? (a.nota_media > (m.nota_media || 5) + 0.05 ? '<span class="rl-acima">' + dec.format(a.nota_media) + "</span>" : dec.format(a.nota_media)) : "Sem nota") + "</td></tr>";
    }).join("") : '<tr><td colspan="3" class="texto-2">Nenhum livro lido com autor identificado.</td></tr>';

    barras("generos-favoritos", e.perfil.generos_favoritos, "Ainda não há gêneros suficientes. Mais livros achados na base ajudam.");
    barras("assuntos-favoritos", e.perfil.assuntos_favoritos, "Ainda não há assuntos suficientes. Avaliar mais livros ajuda.");
    var evit = e.perfil.evitados;
    $("bloco-evitados").hidden = !evit.length;
    $("assuntos-evitados").innerHTML = evit.map(function (s) {
      return '<span class="etiqueta">' + esc(s.nome) + "</span>";
    }).join("");

    var lendo = e.livros.filter(function (l) { return l.status === "lendo"; });
    $("conta-lendo").textContent = lendo.length;
    $("grade-lendo").innerHTML = lendo.length ? lendo.map(function (l) {
      var p = l.progresso != null ? Math.max(0, Math.min(100, l.progresso)) : null;
      var barra = p == null ? "" :
        '<div class="progresso-grupo rl-cartao-progresso"><div class="progresso-legenda"><span>Lido</span><span>' +
        num.format(Math.round(p)) + '%</span></div><progress class="progresso" max="100" value="' + p + '"></progress></div>';
      return cartaoLivro(livroDaEstante(l), { depois: barra });
    }).join("") : vazio("bookmark", "Nada sendo lido agora", "Marque um livro como Lendo no Skoob e importe de novo.");

    $("conta-series").textContent = e.series.length;
    $("grade-series").innerHTML = e.series.length ? e.series.map(function (s) {
      return cartaoLivro(s, {
        selo: '<span class="etiqueta" data-cor="secundaria">Próximo</span>',
        depois: '<span class="rl-porque">' + esc((s.serie ? s.serie + ": " : "") + "vem depois de " + s.depois_de) + ".</span>"
      });
    }).join("") : vazio("books", "Nenhuma série pela metade", "Ou o Wikidata não conhece a ordem das suas séries.");

    var falta = e.livros.filter(function (l) { return !l.obra; });
    $("conta-faltando").textContent = falta.length;
    desenharConferencia();
  }

  function livroDaEstante(l) {
    return { titulo: l.titulo, autores: l.autores, ano: l.ano, capa: l.capa, link: l.obra && l.obra.link };
  }

  function barras(id, lista, textoVazio) {
    var maior = lista.length ? lista[0].afinidade : 1;
    $(id).innerHTML = lista.length ? lista.map(function (s) {
      return '<div class="progresso-grupo"><div class="progresso-legenda"><span>' + esc(s.nome) + "</span><span>" +
        num.format(s.livros) + ' livros</span></div><progress class="progresso" max="1" value="' +
        (s.afinidade / maior).toFixed(3) + '">' + esc(s.nome) + "</progress></div>";
    }).join("") : '<p class="pequeno texto-2">' + esc(textoVazio) + "</p>";
  }

  var NOME_METODO = { "ISBN": "ISBN", "título original": "Título original", "título": "Título",
    "Wikidata": "Wikidata", "Wikidata (sem Open Library)": "Só Wikidata", "manual": "Correção sua" };

  function desenharConferencia() {
    var e = estado.estante;
    if (!e || e.vazio) return;
    var todos = document.querySelector('input[name="conferencia"]:checked').value === "todos";
    var lista = e.livros.filter(function (l) { return todos || !l.obra; });
    $("tabela-conferencia").innerHTML = lista.length ? lista.map(function (l) {
      var obra = l.obra
        ? '<a href="' + esc(l.obra.link) + '" target="_blank" rel="noopener noreferrer">' + esc(l.obra.titulo || l.obra.titulo_exibir) + "</a>" +
          (l.obra.autores && l.obra.autores.length ? '<span class="rl-porque">' + esc(autoresTexto(l.obra.autores)) + "</span>" : "")
        : '<span class="etiqueta" data-cor="aviso">' + ico("alert-triangle") + ' Não encontrado</span>';
      var metodo = l.metodo ? '<span class="etiqueta">' + esc(NOME_METODO[l.metodo] || l.metodo) + "</span>" : "";
      return "<tr><td>" + esc(l.titulo) + '<span class="rl-porque">' + esc(autoresTexto(l.autores)) +
        (l.titulo_original ? ", original: " + esc(l.titulo_original) : "") + "</span></td><td>" + obra + "</td><td>" + metodo +
        '</td><td><div class="linha rl-corrigir"><label class="sr-only" for="c-' + esc(l.id_correcao) + '">Link da obra certa para ' + esc(l.titulo) +
        '</label><input class="entrada" id="c-' + esc(l.id_correcao) + '" placeholder="openlibrary.org/works/OL...W" data-corrigir="' + esc(l.id_correcao) + '">' +
        '<button class="botao" type="button" data-salvar="' + esc(l.id_correcao) + '">' + ico("device-floppy") + ' Salvar</button>' +
        '<button class="botao botao-terciario" type="button" data-opcoes="' + esc(l.id_correcao) + '">' + ico("list-search") + ' Ver opções</button>' +
        (l.metodo === "manual" ? '<button class="botao botao-terciario" type="button" data-desfazer="' + esc(l.id_correcao) + '">Desfazer</button>' : "") +
        '</div></td></tr><tr class="rl-opcoes-linha" id="op-' + esc(l.id_correcao) + '" hidden><td colspan="4"></td></tr>';
    }).join("") : '<tr><td colspan="4" class="texto-2">Todos os livros foram achados na base.</td></tr>';
  }

  document.querySelectorAll('input[name="conferencia"]').forEach(function (r) {
    r.addEventListener("change", desenharConferencia);
  });

  /* Escolha manual: mostra os resultados da busca na Open Library para escolher a obra certa. */
  $("tabela-conferencia").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-opcoes], [data-usar]");
    if (!b) return;
    var id = b.getAttribute("data-opcoes") || b.getAttribute("data-usar");
    if (b.hasAttribute("data-usar")) {
      ocupado(b, true, "Salvando...");
      api("/api/corrigir", { id: id, link: b.getAttribute("data-chave") })
        .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
        .then(function () { estado.recs = null; return carregarEstante(); })
        .catch(function (e) { mostrarErro("erro-corrigir", e.message); });
      return;
    }
    var linha = document.getElementById("op-" + id), celula = linha.firstElementChild;
    if (!linha.hidden) { linha.hidden = true; return; }
    linha.hidden = false;
    celula.innerHTML = '<p class="pequeno texto-2">' + ico("loader-2", "girando") + " Buscando na Open Library…</p>";
    api("/api/opcoes", { id: id }).then(function (r) {
      celula.innerHTML = r.opcoes.length ? '<div class="rl-opcoes">' + r.opcoes.map(function (o) {
        return '<div class="rl-opcao">' + (o.capa ? '<img src="' + esc(o.capa) + '" alt="" loading="lazy">' : '<span class="rl-opcao-sem-capa"></span>') +
          '<div><a href="' + esc(o.link) + '" target="_blank" rel="noopener noreferrer">' + esc(o.titulo) + "</a>" +
          '<span class="rl-porque">' + esc(autoresTexto(o.autores)) + (o.ano ? ", " + o.ano : "") + (o.edicoes ? ", " + num.format(o.edicoes) + " edições" : "") + "</span>" +
          '<button class="botao" type="button" data-usar="' + esc(id) + '" data-chave="' + esc(o.chave) + '">' + ico("check") + " Usar esta</button></div></div>";
      }).join("") + "</div>" : '<p class="pequeno texto-2">A Open Library não trouxe nada para esse título. Procure à mão em openlibrary.org e cole o endereço ao lado.</p>';
    }).catch(function (e) { celula.innerHTML = '<p class="pequeno texto-2">' + esc(e.message) + "</p>"; });
  });

  $("tabela-conferencia").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-salvar], [data-desfazer]");
    if (!b || b.getAttribute("aria-disabled")) return;
    var id = b.getAttribute("data-salvar") || b.getAttribute("data-desfazer");
    var link = b.hasAttribute("data-salvar") ? document.querySelector('[data-corrigir="' + CSS.escape(id) + '"]').value.trim() : "";
    $("erro-corrigir").hidden = true;
    if (b.hasAttribute("data-salvar") && !link) return mostrarErro("erro-corrigir", "Cole o endereço da obra certa antes de salvar.");
    ocupado(b, true, "Salvando...");
    api("/api/corrigir", { id: id, link: link })
      .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
      .then(function () { estado.recs = null; return carregarEstante(); })
      .catch(function (e) { mostrarErro("erro-corrigir", e.message); })
      .finally(function () { ocupado(b, false); });
  });

  function vazio(icone, titulo, texto) {
    return '<div class="vazio rl-vazio-grade">' + ico(icone) + "<strong>" + esc(titulo) + '</strong><span class="pequeno">' + esc(texto) + "</span></div>";
  }

  function carregarEstante() {
    return api("/api/estante").then(function (e) {
      estado.estante = e;
      desenharPerfil();
    }).catch(function (err) { mostrarErro("erro-importar", err.message); });
  }

  // ------------------------------------------------------------------ importar
  document.querySelectorAll('input[name="modo"]').forEach(function (r) {
    r.addEventListener("change", function () {
      document.querySelectorAll("[data-modo]").forEach(function (b) {
        b.hidden = b.getAttribute("data-modo") !== r.value;
      });
    });
  });

  $("mostrar-importacao").addEventListener("click", function () {
    var b = this;
    if (!(estado.estante && estado.estante.sessao)) {
      $("form-importar").hidden = false;
      $("email").focus();
      return;
    }
    if (b.getAttribute("aria-disabled")) return;
    ocupado(b, true, "Importando...");
    api("/api/importar", {})
      .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
      .then(function () { estado.recs = null; return carregarEstante(); })
      .catch(function (e) { $("form-importar").hidden = false; mostrarErro("erro-importar", e.message); })
      .finally(function () { ocupado(b, false); });
  });

  function mostrarErro(id, texto) {
    $(id + "-texto").textContent = texto;
    $(id).hidden = false;
  }

  function ocupado(botao, sim, textoOcupado) {
    if (sim) {
      botao.dataset.original = botao.innerHTML;
      botao.innerHTML = '' + ico("loader-2", "girando") + ' ' + textoOcupado;
      botao.setAttribute("aria-disabled", "true");
    } else if (botao.dataset.original) {
      botao.innerHTML = botao.dataset.original;
      botao.removeAttribute("aria-disabled");
    }
  }

  $("form-importar").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var botao = $("botao-importar");
    if (botao.getAttribute("aria-disabled")) return;
    $("erro-importar").hidden = true;
    var modo = document.querySelector('input[name="modo"]:checked').value;
    var pedido = modo === "token"
      ? { token: $("token").value.trim() }
      : { email: $("email").value.trim(), senha: $("senha").value };
    if (modo === "token" && !pedido.token) return mostrarErro("erro-importar", "Cole o token do Skoob no campo acima.");
    if (modo === "senha" && (!pedido.email || !pedido.senha)) return mostrarErro("erro-importar", "Preencha email e senha do Skoob.");
    ocupado(botao, true, "Importando...");
    api("/api/importar", pedido)
      .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
      .then(function () {
        $("senha").value = ""; $("token").value = "";
        estado.recs = null;
        return carregarEstante();
      })
      .catch(function (e) { mostrarErro("erro-importar", e.message); })
      .finally(function () { ocupado(botao, false); });
  });

  // ------------------------------------------------------------------ recomendações
  var BASE = [
    { id: "genero", nome: "Gênero", padrao: 2 },
    { id: "assuntos", nome: "Assuntos", padrao: 1 },
    { id: "autor", nome: "Autor", padrao: 0.5 },
    { id: "ambientacao", nome: "Lugar e época da história", padrao: 0.5 },
    { id: "epoca", nome: "Época de publicação", padrao: 0.5 },
    { id: "tamanho", nome: "Tamanho", padrao: 0 },
    { id: "popularidade", nome: "Popularidade", padrao: 1 }
  ];
  /* Pesos fixos (decisão de 15/12/2026: a página não os ajusta mais); são os padrões do antigo. */
  var pesos = {};
  BASE.forEach(function (b) { pesos[b.id] = b.padrao; });

  /* Popularidade comum a todas as mídias (mesma conta de src/motor/popularidade.js): mede, entre os candidatos,
     quanto a pontuação cresce com o log da popularidade e tira parte dessa vantagem.
     Mais conhecidos: nada; Equilibrado: metade; Menos conhecidos: tudo. */
  var NIVEIS_POP = { conhecidos: 1, equilibrado: 0.5, menos: 0 };
  var nivelPop = "equilibrado";
  try { nivelPop = localStorage.getItem("rl-pop") || "equilibrado"; } catch (e) { /* sem armazenamento */ }
  document.querySelectorAll('input[name="pop"]').forEach(function (r) {
    r.checked = r.value === nivelPop;
    r.addEventListener("change", function () {
      nivelPop = r.value;
      try { localStorage.setItem("rl-pop", nivelPop); } catch (e) { /* sem armazenamento */ }
      estado.mostrando = POR_PAGINA;
      desenharRecs();
    });
  });
  function ajustarPopularidade(lista) {
    var k = NIVEIS_POP[nivelPop]; if (k == null) k = 0.5;
    if (lista.length < 10 || k >= 1) return;
    var xs = lista.map(function (l) { return Math.log10(1 + (l.popularidade || 0)); });
    var mx = xs.reduce(function (s, x) { return s + x; }, 0) / xs.length;
    var my = lista.reduce(function (s, l) { return s + l.pontos; }, 0) / lista.length;
    var sxy = 0, sxx = 0;
    lista.forEach(function (l, i) { sxy += (xs[i] - mx) * (l.pontos - my); sxx += (xs[i] - mx) * (xs[i] - mx); });
    var inc = sxx > 1e-9 ? sxy / sxx : 0;
    if (inc <= 0) return;
    lista.forEach(function (l, i) { l.pontos -= (1 - k) * inc * (xs[i] - mx); });
  }

  function abrirRecomendacoes() {
    if (!estado.estante || estado.estante.vazio) return;
    if (!estado.recs) buscarRecs(); else desenharRecs();
  }

  function buscarRecs() {
    if (estado.carregandoRecs) return;
    estado.carregandoRecs = true;
    $("erro-recs").hidden = true;
    $("recs-contagem").textContent = "";
    $("botao-mais").hidden = true;
    $("recs-vazio").hidden = true;
    var grade = $("grade-recs");
    grade.setAttribute("aria-busy", "true");
    grade.innerHTML = Array(9).join('<div class="cartao-midia" aria-hidden="true"><span class="esqueleto esqueleto-capa"></span><span class="esqueleto esqueleto-texto" style="width: 70%"></span></div>');
    api("/api/recomendacoes", {})
      .then(function (r) { return acompanhar(r.tarefa, "progresso-recs"); })
      .then(function (res) { estado.recs = res; estado.mostrando = POR_PAGINA; desenharRecs(); })
      .catch(function (e) { grade.innerHTML = ""; mostrarErro("erro-recs", e.message); })
      .finally(function () { estado.carregandoRecs = false; grade.removeAttribute("aria-busy"); });
  }

  function pontuar(l) {
    var soma = 0, total = 0;
    BASE.forEach(function (b) {
      var w = pesos[b.id] || 0;
      total += w;
      soma += w * (l.comp[b.id] || 0);
    });
    return total ? soma / total : 0;
  }

  var TEXTO_MOTIVO = {
    genero: function (x) { return "Gênero: " + x; },
    assuntos: function (x) { return "Assuntos: " + x; },
    autor: function (x) { return "De " + x + ", que você já leu"; },
    ambientacao: function (x) { return "Ambientação: " + x; },
    epoca: function (x) { return "Publicado nos " + x; },
    tamanho: function (x) { return "Entre os " + x + " que você costuma ler"; }
  };

  function motivos(l) {
    return BASE.filter(function (b) { return l.motivo[b.id] && (pesos[b.id] || 0) > 0 && l.comp[b.id] > 0; })
      .sort(function (a, b) { return pesos[b.id] * l.comp[b.id] - pesos[a.id] * l.comp[a.id]; })
      .slice(0, 2).map(function (b) { return TEXTO_MOTIVO[b.id](l.motivo[b.id]); });
  }

  function filtrados() {
    var autores = document.querySelector('input[name="autores"]:checked').value;
    var ano = +$("filtro-ano").value, pags = +$("filtro-paginas").value, limite = +$("filtro-por-autor").value;
    var lista = (estado.recs.livros || []).filter(function (l) {
      if (autores === "novos" && l.autor_conhecido) return false;
      if (autores === "conhecidos" && !l.autor_conhecido) return false;
      if (ano && (!l.ano || l.ano < ano)) return false;
      if (pags && (!l.paginas || l.paginas > pags)) return false;
      return true;
    });
    if (limite) {
      var porAutor = {};
      lista.slice().sort(function (a, b) { return b.popularidade - a.popularidade; }).forEach(function (l) {
        var k = l.autor_chave || l.autores[0];
        (porAutor[k] = porAutor[k] || []).push(l);
      });
      var fica = new Set();
      Object.keys(porAutor).forEach(function (k) { porAutor[k].slice(0, limite).forEach(function (l) { fica.add(l); }); });
      lista = lista.filter(function (l) { return fica.has(l); });
    }
    lista.forEach(function (l) { l.pontos = pontuar(l); });
    ajustarPopularidade(lista);
    return lista.sort(function (a, b) { return b.pontos - a.pontos; });
  }

  function desenharRecs() {
    var grade = $("grade-recs");
    if (!estado.recs) return;
    if (estado.recs.aviso && !(estado.recs.livros || []).length) {
      grade.innerHTML = "";
      $("recs-contagem").textContent = "";
      return mostrarErro("erro-recs", estado.recs.aviso);
    }
    var lista = filtrados();
    var parte = lista.slice(0, estado.mostrando);
    $("recs-vazio").hidden = lista.length > 0;
    $("recs-contagem").textContent = lista.length
      ? "Mostrando " + num.format(parte.length) + " de " + num.format(lista.length) + " sugestões, das que mais combinam com você para as que menos combinam."
      : "";
    grade.innerHTML = parte.map(function (l) {
      return cartaoLivro(l, {
        depois: motivos(l).map(function (t) { return '<span class="rl-porque">' + esc(t) + "</span>"; }).join("")
      });
    }).join("");
    $("botao-mais").hidden = lista.length <= estado.mostrando;
  }

  document.querySelectorAll('input[name="autores"]').forEach(function (r) {
    r.addEventListener("change", function () { estado.mostrando = POR_PAGINA; desenharRecs(); });
  });
  ["filtro-ano", "filtro-paginas", "filtro-por-autor"].forEach(function (id) {
    $(id).addEventListener("change", function () { estado.mostrando = POR_PAGINA; desenharRecs(); });
  });
  $("botao-mais").addEventListener("click", function () { estado.mostrando += POR_PAGINA; desenharRecs(); });
  $("botao-recalcular").addEventListener("click", function () { estado.recs = null; buscarRecs(); });

  // ------------------------------------------------------------------ configurações
  function avisoConfig(titulo, texto, tipo) {
    var a = $("aviso-config");
    a.setAttribute("data-tipo", tipo || "sucesso");
    a.setAttribute("role", tipo === "erro" ? "alert" : "status");
    a.querySelector(".icone").outerHTML = ico(tipo === "erro" ? "circle-x" : "circle-check");
    $("aviso-config-titulo").textContent = titulo;
    $("aviso-config-texto").textContent = texto;
    a.hidden = false;
  }

  $("botao-diagnostico").addEventListener("click", function () {
    api("/api/diagnostico").then(function (d) {
      if (d.vazio) return avisoConfig("Nada para mostrar", "Importe a estante pela tela Perfil primeiro.", "erro");
      var nomes = { titulo: "Título", autor: "Autor", nota: "Sua nota", status: "Estante (lido, lendo...)",
        progresso: "% lido", paginas: "Páginas", ano: "Ano", editora: "Editora", capa: "Capa",
        edicao: "ID da edição", id: "ID do livro" };
      $("tabela-campos").innerHTML = Object.keys(nomes).map(function (k) {
        var c = d.mapa[k];
        return "<tr><td>" + nomes[k] + "</td><td>" + (c ? '<code class="mono">' + esc(c) + "</code>"
          : '<span class="etiqueta" data-cor="aviso">' + ico("alert-triangle") + ' Não achado</span>') + "</td></tr>";
      }).join("");
      var metodos = Object.keys(d.metodos || {}).map(function (k) {
        return (NOME_METODO[k] || k) + ": " + num.format(d.metodos[k]);
      }).join("; ");
      $("diagnostico-resumo").innerHTML = '<p class="pequeno texto-2">' + num.format(d.total) + " itens na estante. " +
        num.format(d.com_isbn) + " com ISBN e " + num.format(d.com_original) + " com título original na página do Skoob. " +
        "Como foram achados: " + esc(metodos) + ".</p>";
      $("diagnostico-bruto").textContent = JSON.stringify(d.exemplo[0], null, 2);
      $("diagnostico").hidden = false;
      $("diagnostico").scrollIntoView({ behavior: "smooth", block: "start" });
    }).catch(function (e) { avisoConfig("Não deu para ler o diagnóstico", e.message, "erro"); });
  });

  $("botao-reprocessar").addEventListener("click", function () {
    var b = this;
    if (b.getAttribute("aria-disabled")) return;
    location.hash = "#perfil";
    ocupado(b, true, "Reprocessando...");
    api("/api/reprocessar", {})
      .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
      .then(function () { estado.recs = null; return carregarEstante(); })
      .catch(function (e) { mostrarErro("erro-importar", e.message); $("form-importar").hidden = false; })
      .finally(function () { ocupado(b, false); });
  });

  $("botao-cache").addEventListener("click", function () {
    api("/api/limpar-cache", {}).then(function () {
      avisoConfig("Cache limpo", "As próximas buscas vão direto às fontes, então demoram mais na primeira vez.");
    }).catch(function (e) { avisoConfig("Não deu para limpar o cache", e.message, "erro"); });
  });

  var dialogo = $("dialogo-apagar");
  $("botao-apagar").addEventListener("click", function () { dialogo.showModal(); });
  dialogo.querySelectorAll("button").forEach(function (b) {
    b.addEventListener("click", function () { dialogo.close(b.value); });
  });
  dialogo.addEventListener("close", function () {
    if (dialogo.returnValue !== "apagar") return;
    api("/api/apagar-estante", {}).then(function () {
      estado.estante = { vazio: true }; estado.recs = null;
      desenharPerfil();
      $("diagnostico").hidden = true;
      avisoConfig("Estante apagada", "Importe de novo pela tela Perfil quando quiser.");
    }).catch(function (e) { avisoConfig("Não deu para apagar", e.message, "erro"); });
  });

  // Capa que não carrega vira o título escrito, como nos livros sem capa.
  document.addEventListener("error", function (ev) {
    var img = ev.target;
    if (img.tagName !== "IMG" || !img.closest(".cartao-midia-capa")) return;
    var titulo = (img.closest(".cartao-midia") || {}).title || "";
    var aviso = document.createElement("span");
    aviso.className = "rl-sem-capa";
    aviso.textContent = titulo;
    img.replaceWith(aviso);
  }, true);

  // ------------------------------------------------------------------ início
  carregarEstante().then(mostrarVista);
})();
