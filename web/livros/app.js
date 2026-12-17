/* Livros (Recomendadores): a página. Conversa só com o servidor (src/rotas/livros.js). */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var num = new Intl.NumberFormat("pt-BR");
  var dec = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var POR_PAGINA = 24;

  var ico = RC.ico;

  var estado = { estante: null, recs: null, recsIdioma: null, mostrando: POR_PAGINA, carregandoRecs: false };

  var esc = RC.esc;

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

  // ------------------------------------------------------------------ cartões
  function autoresTexto(a) { return (a || []).slice(0, 2).join(", "); }

  function cartaoLivro(l, extra) {
    var capa = l.capa
      ? '<img src="' + esc(l.capa) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : '<span class="rc-sem-capa">' + esc(l.titulo) + "</span>";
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
    return RC.metrica(icone, rotulo, valor + (unidade ? " <small>" + unidade + "</small>" : ""));
  }

  var NOME_STATUS = { lido: "Lidos", relendo: "Relendo", lendo: "Lendo", quero_ler: "Quero ler", abandonado: "Abandonados", desconhecido: "Outros" };

  /* Gráficos do perfil: só com os dados da estante (notas, estante, ano, páginas, autores, editoras) e o perfil de gosto. */
  function desenharGraficos(e) {
    var L = e.livros, m = e.perfil.metricas, pn = RC.painel;
    var lidos = L.filter(function (l) { return l.status === "lido" || l.status === "relendo"; });
    var comNota = L.filter(function (l) { return l.nota; });
    var H = [];
    for (var v = 0.5; v <= 5; v += 0.5) {
      var n = comNota.filter(function (l) { return Math.round(l.nota * 2) / 2 === v; }).length;
      H.push({ rotulo: (Math.floor(v) || "") + (v % 1 ? "½" : ""), valor: n, dica: dec.format(v) + " estrelas: " + n + " livros" });
    }
    if (!H.slice(0, 10).some(function (x, i) { return i % 2 === 0 && x.valor; })) H = H.filter(function (x, i) { return i % 2 === 1; });
    var estantes = ["lido", "relendo", "lendo", "quero_ler", "abandonado"].map(function (s) {
      return { rotulo: NOME_STATUS[s], valor: L.filter(function (l) { return l.status === s; }).length };
    });
    var dec_ = {};
    lidos.forEach(function (l) { var a = l.ano || (l.obra && l.obra.ano); if (a) { var d = Math.floor(a / 10) * 10; dec_[d] = (dec_[d] || 0) + 1; } });
    var decadas = Object.keys(dec_).map(Number).sort(function (a, b) { return a - b; }).map(function (d) {
      return { rotulo: d % 100 === 0 || d < 1900 ? String(d) : "'" + String(d).slice(2), valor: dec_[d], dica: "Anos " + d + ": " + dec_[d] + " livros" };
    });
    var FAIXAS = [[1, 150, "Até 150"], [151, 300, "151 a 300"], [301, 450, "301 a 450"], [451, 600, "451 a 600"], [601, 1e6, "Mais de 600"]];
    var tamanhos = FAIXAS.map(function (f) {
      return { rotulo: f[2], valor: lidos.filter(function (l) { return l.paginas >= f[0] && l.paginas <= f[1]; }).length };
    });
    var media = m.nota_media || 0;
    var autores = e.perfil.autores.slice(0, 10).map(function (a) {
      return { rotulo: a.nome, valor: a.livros, extra: a.nota_media ? "★ " + dec.format(a.nota_media) : "", extraTipo: a.nota_media && a.nota_media > media + 0.05 ? "acima" : "",
        dica: a.nome + ": " + a.livros + " livros" + (a.nota_media ? ", sua média " + dec.format(a.nota_media) : "") };
    });
    var editoras = RC.contar(lidos, function (l) { return l.editora; }).slice(0, 12).map(function (x) { return { rotulo: x[0], valor: x[1] }; });
    var afin = function (lista) {
      var maior = lista.length ? lista[0].afinidade : 1;
      return lista.map(function (s) { return { rotulo: s.nome, valor: s.afinidade / maior * 100, texto: "<b>" + num.format(s.livros) + "</b>", dica: s.nome + ": " + s.livros + " livros, afinidade " + num.format(Math.round(s.afinidade / maior * 100)) }; });
    };
    var gosto = { max: 100, escala: "gosto" };
    $("graficos").innerHTML =
      RC.linha(
        pn({ titulo: "Gêneros de que você mais gosta", icone: "masks-theater", ajuda: "Do Wikidata, pesados pela sua nota (pelo menos dois livros no gênero). A barra é a afinidade; o número, quantos livros.", corpo: RC.barras(afin(e.perfil.generos_favoritos), Object.assign({ vazio: "Ainda não há gêneros suficientes. Mais livros achados na base ajudam." }, gosto)) }),
        pn({ titulo: "Suas notas", icone: "star", ajuda: "Quantos livros com cada nota no Skoob.", corpo: RC.colunas(H, { titulo: "Distribuição das suas notas", escala: "nota", altura: 10, vazio: "Você ainda não deu notas." }),
          anexos: [{ titulo: "Estantes", icone: "books", ajuda: "Como os " + num.format(L.length) + " livros se dividem no Skoob.", corpo: RC.proporcao(estantes, { manterOrdem: true }) }] })) +
      RC.linha(
        pn({ titulo: "Assuntos de que você mais gosta", icone: "tags", ajuda: "Da Open Library, em inglês, pesados pela sua nota.", corpo: RC.barras(afin(e.perfil.assuntos_favoritos), Object.assign({ vazio: "Ainda não há assuntos suficientes. Avaliar mais livros ajuda." }, gosto)),
          nota: e.perfil.evitados.length ? "Combinam menos com você: " + e.perfil.evitados.map(function (s) { return esc(s.nome); }).join(", ") + "." : "" }),
        pn({ titulo: "Autores mais lidos", icone: "users", ajuda: "Livros lidos e, ao lado, a sua nota média. Na cor secundária, quem você avalia acima da sua média.", corpo: RC.barras(autores, { vazio: "Nenhum livro lido com autor identificado." }) })) +
      RC.linha(
        [pn({ titulo: "Décadas de publicação", icone: "calendar", ajuda: "Dos livros lidos, pelo ano da edição ou da obra.", corpo: RC.colunas(decadas, { titulo: "Livros lidos por década", altura: 9, vazio: "A estante não trouxe anos." }) }),
         pn({ titulo: "Tamanho", icone: "file-text", ajuda: "Páginas dos livros lidos.", corpo: RC.barras(tamanhos, { vazio: "A estante não trouxe páginas." }) })],
        pn({ titulo: "Editoras", icone: "building", ajuda: "Dos livros lidos.", corpo: RC.barras(editoras, { vazio: "A estante não trouxe editoras." }) }));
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
      metrica("list-check", "Achados na base", num.format(m.casados), "de " + num.format(m.total)) +
      metrica("bookmark", "Quero ler", num.format(m.quero_ler || 0));

    desenharGraficos(e);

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
        depois: '<span class="rc-porque">' + esc((s.serie ? s.serie + ": " : "") + "vem depois de " + s.depois_de) + ".</span>"
      });
    }).join("") : vazio("books", "Nenhuma série pela metade", "Ou o Wikidata não conhece a ordem das suas séries.");

    var falta = e.livros.filter(function (l) { return !l.obra; });
    $("conta-faltando").textContent = falta.length;
    desenharConferencia();
  }

  function livroDaEstante(l) {
    return { titulo: l.titulo, autores: l.autores, ano: l.ano, capa: l.capa, link: l.obra && l.obra.link };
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
          (l.obra.autores && l.obra.autores.length ? '<span class="rc-porque">' + esc(autoresTexto(l.obra.autores)) + "</span>" : "")
        : '<span class="etiqueta" data-cor="aviso">' + ico("alert-triangle") + ' Não encontrado</span>';
      var metodo = l.metodo ? '<span class="etiqueta">' + esc(NOME_METODO[l.metodo] || l.metodo) + "</span>" : "";
      return "<tr><td>" + esc(l.titulo) + '<span class="rc-porque">' + esc(autoresTexto(l.autores)) +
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
          '<span class="rc-porque">' + esc(autoresTexto(o.autores)) + (o.ano ? ", " + o.ano : "") + (o.edicoes ? ", " + num.format(o.edicoes) + " edições" : "") + "</span>" +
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
    return '<div class="vazio rc-vazio-grade">' + ico(icone) + "<strong>" + esc(titulo) + '</strong><span class="pequeno">' + esc(texto) + "</span></div>";
  }

  function carregarEstante() {
    return api("/api/estante").then(function (e) {
      estado.estante = e;
      desenharPerfil();
    }).catch(function (err) { mostrarErro("erro-importar", err.message); });
  }

  // ------------------------------------------------------------------ importar
  /* Email do Skoob que vem do .env do servidor (SKOOB_EMAIL). A senha é digitada na hora e não fica em lugar nenhum. */
  api("/api/config").then(function (c) { if (c.email && !$("email").value) $("email").value = c.email; }).catch(function () { /* sem config */ });
  /* Comando de exportação: roda no Console do Skoob, já logado. Lê a estante pela mesma API que o site usa (com o
     token do cookie tokenClient), abre a página de cada edição para trazer título original e ISBN, e baixa tudo em
     estante-skoob.json. O servidor só recebe o arquivo; senha e token não passam por aqui. */
  var COMANDO_EXPORTAR = '(async()=>{const c=document.cookie.match(/tokenClient=([^;]+)/);if(!c)return alert("Entre no Skoob antes de rodar o comando.");' +
    'const t=decodeURIComponent(c[1]).replace(/^"|"$/g,"");let u;try{u=JSON.parse(atob(t.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).id}catch(e){}' +
    'if(u==null)return alert("Não achei o seu usuário no login do Skoob. Saia, entre de novo e rode o comando.");' +
    'const A="https://prd-api.skoob.com.br/api/v1",esp=m=>new Promise(r=>setTimeout(r,m)),itens=[];' +
    'for(let p=1;;p++){const r=await fetch(A+"/bookshelf?"+new URLSearchParams({page:p,limit:30,bookshelf_type:"book",user_id:u,filter:"all",search_type:"title"}),{headers:{Authorization:t,Accept:"application/json"}});' +
    'if(!r.ok)return alert("O Skoob respondeu "+r.status+" na página "+p+" da estante. Recarregue o Skoob e rode de novo.");const d=await r.json(),l=d.items||[];itens.push(...l);' +
    'console.log("Estante: "+itens.length+" livros");if(!l.length||p>=+(d.total_pages||1))break;await esp(800)}' +
    'const ed=o=>{for(const[k,v]of Object.entries(o||{})){if(/^(edition_id|edicao_id|edition)$/.test(k)&&v!=null&&typeof v!=="object")return v;if(v&&typeof v==="object"){const x=ed(v);if(x!=null)return x}}return null};' +
    'for(const[i,it]of itens.entries()){const e=ed(it);if(e!=null)try{const h=await(await fetch("/book/"+e)).text(),doc=new DOMParser().parseFromString(h,"text/html"),h1=doc.querySelector("h1");' +
    'it.__pagina=(h1?h1.outerHTML:"")+"\\n"+((doc.body?doc.body.textContent:"").match(/ISBN-1[03]:\\s*[\\dXx]+/g)||[]).join("\\n")}catch(x){}' +
    'if(i%10===9)console.log("Edições: "+(i+1)+" de "+itens.length);await esp(300)}' +
    'const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({skoob:1,usuario:String(u),itens})],{type:"application/json"}));' +
    'a.download="estante-skoob.json";document.body.append(a);a.click();alert("Pronto: "+itens.length+" livros em estante-skoob.json, na pasta de downloads.")})()';
  $("comando-exportar").textContent = COMANDO_EXPORTAR;
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-copiar]");
    if (!b) return;
    var alvo = $(b.getAttribute("data-copiar")), cmd = alvo.textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(cmd) : Promise.reject()).then(function () {
      OpenDesign.toast({ texto: "Comando copiado. Cole no Console do Skoob." });
    }).catch(function () { window.getSelection().selectAllChildren(alvo); });
  });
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
      ($("email").value ? $("senha") : $("email")).focus();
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
    if (modo === "arquivo") {
      var arq = $("arquivo-estante").files[0];
      if (!arq) return mostrarErro("erro-importar", "Escolha o arquivo estante-skoob.json que o comando baixou.");
      ocupado(botao, true, "Importando...");
      arq.text().then(function (txt) {
        var dados;
        try { dados = JSON.parse(txt); } catch (e) { throw new Error("Esse arquivo não é a estante exportada do Skoob (não é JSON)."); }
        return api("/api/importar-arquivo", dados);
      })
        .then(function (r) { return acompanhar(r.tarefa, "progresso-importar"); })
        .then(function () { $("arquivo-estante").value = ""; estado.recs = null; return carregarEstante(); })
        .catch(function (e) { mostrarErro("erro-importar", e.message); })
        .finally(function () { ocupado(botao, false); });
      return;
    }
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
    grade.innerHTML = Array(4).join('<div class="painel rc-esqueleto" aria-hidden="true"><span class="esqueleto esqueleto-capa"></span><div class="pilha"><span class="esqueleto esqueleto-texto" style="width: 60%"></span><span class="esqueleto esqueleto-texto" style="width: 40%"></span><span class="esqueleto esqueleto-texto" style="width: 75%"></span></div></div>');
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

  var ICONE_MOTIVO = { genero: "masks-theater", assuntos: "tags", autor: "user", ambientacao: "world", epoca: "calendar", tamanho: "file-text" };
  function cartaoRec(l, i, maior) {
    var capa = l.capa ? '<img src="' + esc(l.capa) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : "<span>" + esc(l.titulo) + "</span>";
    var link = l.link ? ' href="' + esc(l.link) + '" target="_blank" rel="noopener noreferrer"' : "";
    var ms = BASE.filter(function (b) { return l.motivo[b.id] && (pesos[b.id] || 0) > 0 && l.comp[b.id] > 0; })
      .sort(function (a, b) { return pesos[b.id] * l.comp[b.id] - pesos[a.id] * l.comp[a.id]; }).slice(0, 3);
    var meta = [(l.autores || []).slice(0, 2).join(", "), l.paginas ? num.format(l.paginas) + " páginas" : ""].filter(Boolean).join("; ");
    return '<article class="painel rc-obra"><a class="rc-capa"' + link + ' tabindex="-1" aria-hidden="true">' + capa + '<span class="rc-posicao">' + (i + 1) + "</span></a>" +
      '<div class="rc-obra-corpo"><div class="rc-obra-topo"><div><h3>' + (l.link ? "<a" + link + ">" + esc(l.titulo) + "</a>" : esc(l.titulo)) + (l.ano ? '<span class="rc-ano">' + l.ano + "</span>" : "") + "</h3>" +
      (l.titulo_original && l.titulo_original !== l.titulo ? '<p class="rc-original">' + esc(l.titulo_original) + "</p>" : "") + "</div>" +
      '<div class="rc-pontos"><span title="Quanto combina com você, comparado com a primeira sugestão"><b data-acima>' + num.format(Math.round(Math.max(0, l.pontos) / (maior || 1) * 100)) + "%</b>combina</span></div></div>" +
      (meta ? '<p class="rc-obra-meta">' + esc(meta) + "</p>" : "") +
      (l.autor_conhecido ? '<div class="rc-etiquetas"><span class="etiqueta" data-cor="secundaria">' + ico("user") + " Autor que você já leu</span></div>" : "") +
      (ms.length ? '<ul class="rc-motivos">' + ms.map(function (b) { return "<li>" + ico(ICONE_MOTIVO[b.id] || "check") + "<span>" + esc(TEXTO_MOTIVO[b.id](l.motivo[b.id])) + "</span></li>"; }).join("") + "</ul>" : "") +
      (l.link ? '<div class="rc-acoes"><a class="botao" href="' + esc(l.link) + '" target="_blank" rel="noopener noreferrer">' + ico("external-link") + " Abrir na Open Library</a></div>" : "") +
      "</div></article>";
  }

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
    var maior = lista.length ? Math.max.apply(null, lista.map(function (l) { return l.pontos; })) : 1;
    grade.innerHTML = parte.map(function (l, i) { return cartaoRec(l, i, maior); }).join("");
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
    if (img.tagName !== "IMG" || !img.closest(".cartao-midia-capa, .rc-capa")) return;
    var titulo = (img.closest(".cartao-midia") || {}).title || (img.closest(".rc-obra") && img.closest(".rc-obra").querySelector("h3").textContent) || "";
    var aviso = document.createElement("span");
    aviso.className = "rc-sem-capa";
    aviso.textContent = titulo;
    img.replaceWith(aviso);
  }, true);

  // ------------------------------------------------------------------ início
  carregarEstante().then(mostrarVista);
})();
