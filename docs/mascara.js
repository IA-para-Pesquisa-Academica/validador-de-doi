/* mascara.js — a máscara causal do logo, animada, no fundo das páginas.
 *
 * O logo do projeto é a máscara causal da atenção: uma grade 5×5 em que a
 * célula (linha L, coluna C) só existe quando C ≤ L. O triângulo inferior
 * tem quadrados preenchidos, em azul que clareia na direção da diagonal; o
 * triângulo superior é só o fio do contorno, porque é o que o modelo não
 * pode ver. Aqui esse mesmo motivo é ladrilhado atrás do hero — a faixa
 * escura do alto da página inicial — e cada quadrado respira: a intensidade
 * sobe e desce sozinha, em ritmo próprio.
 *
 * Três decisões que não são gosto:
 *
 * 1. CANVAS, e não CSS. Em CSS, "cada quadrado com a sua variação" exige um
 *    elemento e uma animação por quadrado — centenas de nós no DOM e outras
 *    tantas animações compostas, para desenhar o que aqui é um laço de
 *    desenho em algumas centenas de retângulos.
 *
 * 2. SORTEIO COM TRAVESSIA, não senoide. Cada quadrado sorteia um alvo de
 *    intensidade e um tempo para chegar lá; ao chegar, sorteia outro. É
 *    aleatório de verdade, que é o que se quer, e mesmo assim não pisca:
 *    o que é sorteado é o destino, não o valor do quadro. Senoide — mesmo
 *    somando duas — faz a página pulsar em coro, porque o olho acha o
 *    período; sorteio a cada quadro vira chuvisco de televisão.
 *
 * 3. TRINTA QUADROS POR SEGUNDO, não sessenta. A travessia mais rápida leva
 *    dois décimos de segundo: a trinta quadros ela acontece em sete degraus
 *    suavizados, que o olho lê como contínuo, e gastamos metade do desenho.
 *    Esta página roda em notebook de pós-graduando.
 *
 * Sem rede, sem armazenamento, sem leitura de nada do documento. Só desenho.
 */
(function () {
  "use strict";

  var LADO = 5;         /* o motivo do logo é 5×5 */
  var CELULA = 30;      /* px de lado da célula, vão incluído */
  var VAO = 5;          /* px de respiro entre um quadrado e o vizinho */
  var RAIO = 2;         /* canto arredondado, como no logo */
  var PASSO = 33;       /* ms entre quadros (30 por segundo) */
  var TRAVESSIA_MIN = 220;   /* ms do trajeto mais curto entre dois valores */
  var TRAVESSIA_MAX = 900;   /* ms do mais longo */
  var PISO = 0.10;           /* fração da base no vale: nunca apaga de todo */
  var DPR_MAX = 2;      /* acima disso é pixel que ninguém enxerga */

  /* Intensidade de base de cada célula do motivo, copiada do logo: cresce
   * com a coluna e é máxima na diagonal, que é a célula que "se vê". */
  function base(c, l) {
    var v = 0.33 + 0.62 * ((c + 1) / (l + 1));
    return v > 1 ? 1 : v;
  }

  /* O valor que cada quadrado persegue: de quase apagado a cheio. */
  function sorteio() {
    return PISO + Math.random() * (1 - PISO);
  }

  function retangulo(ctx, x, y, lado) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, lado, lado, RAIO);
      return;
    }
    ctx.beginPath();
    ctx.rect(x, y, lado, lado);
  }

  function montar(tela) {
    var ctx = tela.getContext("2d");
    if (!ctx) return null;

    var larg = 0, alt = 0, cols = 0, linhas = 0;
    /* Quatro números por célula: de onde parte, para onde vai, quando
     * começou e quanto dura a travessia. Em arrays planos e tipados, porque
     * são milhares e um objeto por célula seria lixo para o coletor a cada
     * redimensionamento. */
    var de = null, para = null, desde = null, dura = null;
    /* O instante do último quadro, na mesma contagem de `desde`: é dele que
     * partem as células criadas numa remedição. */
    var relogio = 0;
    var rgb = "78, 134, 190", forca = 0.12, vazio = 0.05;

    /* As cores vêm do CSS, não daqui: o tema diurno precisa de menos tinta
     * sobre o branco do que o noturno sobre o azul quase preto, e quem sabe
     * disso é a folha de estilo. */
    function lerCores() {
      var cs = getComputedStyle(tela);
      var c = cs.getPropertyValue("--mascara-rgb").trim();
      var f = parseFloat(cs.getPropertyValue("--mascara-forca"));
      var v = parseFloat(cs.getPropertyValue("--mascara-vazio"));
      if (c) rgb = c;
      if (f === f) forca = f;
      if (v === v) vazio = v;
    }

    function medir() {
      var r = tela.getBoundingClientRect();
      larg = Math.max(1, r.width);
      alt = Math.max(1, r.height);
      var dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
      tela.width = Math.round(larg * dpr);
      tela.height = Math.round(alt * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var colsV = cols, linhasV = linhas;
      cols = Math.ceil(larg / CELULA) + 1;
      linhas = Math.ceil(alt / CELULA) + 1;
      var n = cols * linhas;
      var deV = de, paraV = para, desdeV = desde, duraV = dura;
      de = new Float32Array(n);
      para = new Float32Array(n);
      desde = new Float32Array(n);
      dura = new Float32Array(n);
      for (var j = 0; j < linhas; j++) {
        for (var i = 0; i < cols; i++) {
          var k = j * cols + i;
          if (deV && i < colsV && j < linhasV) {
            /* A célula já existia: herda o sorteio em curso. Resortear tudo
             * a cada remedição é o que fazia a grade inteira piscar quando o
             * hero mudava de altura — e ele muda sempre que o demo começa. */
            var kv = j * colsV + i;
            de[k] = deV[kv];
            para[k] = paraV[kv];
            desde[k] = desdeV[kv];
            dura[k] = duraV[kv];
            continue;
          }
          de[k] = sorteio();
          para[k] = sorteio();
          /* Começos espalhados no passado: sem isto as células novas
           * partiriam todas do mesmo instante e andariam em bloco. */
          desde[k] = relogio - Math.random() * TRAVESSIA_MAX;
          dura[k] = TRAVESSIA_MIN + Math.random() * (TRAVESSIA_MAX - TRAVESSIA_MIN);
        }
      }
    }

    function desenhar(ms) {
      relogio = ms;
      ctx.clearRect(0, 0, larg, alt);
      var lado = CELULA - VAO;
      var corVazio = "rgba(" + rgb + ", " + vazio.toFixed(3) + ")";

      for (var j = 0; j < linhas; j++) {
        var l = j % LADO;
        var y = j * CELULA;
        for (var i = 0; i < cols; i++) {
          var c = i % LADO;
          var x = i * CELULA;
          if (c > l) {
            /* O que o modelo não pode ver: contorno, sem miolo e sem
             * oscilação. Piscar aqui diria o contrário do que o desenho diz. */
            ctx.strokeStyle = corVazio;
            ctx.lineWidth = 1;
            retangulo(ctx, x + 0.5, y + 0.5, lado - 1);
            ctx.stroke();
            continue;
          }
          var k = j * cols + i;
          var p = (ms - desde[k]) / dura[k];
          if (p >= 1) {
            /* Chegou: o destino de agora é a partida da próxima travessia. */
            de[k] = para[k];
            para[k] = sorteio();
            desde[k] = ms;
            dura[k] = TRAVESSIA_MIN + Math.random() * (TRAVESSIA_MAX - TRAVESSIA_MIN);
            p = 0;
          } else if (p < 0) {
            p = 0;
          }
          /* Suavização nas pontas: a travessia sai e chega devagar, senão o
           * quadrado "bate" no valor novo e a mudança de rumo aparece. */
          var s = p * p * (3 - 2 * p);
          var a = base(c, l) * forca * (de[k] + (para[k] - de[k]) * s);
          if (a <= 0.001) continue;
          ctx.fillStyle = "rgba(" + rgb + ", " + a.toFixed(4) + ")";
          retangulo(ctx, x, y, lado);
          ctx.fill();
          if (c === l) {
            /* A diagonal é a célula que o logo contorna em azul vivo. */
            ctx.strokeStyle = "rgba(" + rgb + ", " + Math.min(1, a * 1.9).toFixed(4) + ")";
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    }

    return {
      tela: tela,
      lerCores: lerCores,
      medir: medir,
      desenhar: desenhar,
    };
  }

  function iniciar() {
    var telas = document.querySelectorAll("canvas[data-mascara]");
    if (!telas.length) return;

    var campos = [];
    for (var i = 0; i < telas.length; i++) {
      var m = montar(telas[i]);
      if (m) campos.push(m);
    }
    if (!campos.length) return;

    function cores() { for (var i = 0; i < campos.length; i++) campos[i].lerCores(); }
    function medir() { for (var i = 0; i < campos.length; i++) campos[i].medir(); }
    function quadro(t) { for (var i = 0; i < campos.length; i++) campos[i].desenhar(t); }

    cores();
    medir();

    var paradoQ = window.matchMedia("(prefers-reduced-motion: reduce)");
    var inicio = 0, ultimo = -1e9, pedido = 0;

    function laco(agora) {
      pedido = requestAnimationFrame(laco);
      if (agora - ultimo < PASSO) return;
      ultimo = agora;
      if (!inicio) inicio = agora;
      quadro(agora - inicio);
    }

    function tocar() {
      if (pedido || paradoQ.matches || document.hidden) return;
      pedido = requestAnimationFrame(laco);
    }
    function parar() {
      if (!pedido) return;
      cancelAnimationFrame(pedido);
      pedido = 0;
    }

    /* Quem pediu menos movimento recebe o desenho parado, não a ausência
     * dele: o motivo do logo continua lá, só não respira. */
    if (paradoQ.matches) quadro(0);
    else tocar();

    if (paradoQ.addEventListener) {
      paradoQ.addEventListener("change", function () {
        parar();
        if (paradoQ.matches) quadro(0);
        else tocar();
      });
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) parar();
      else tocar();
    });

    /* O hero não tem altura fixa: ele cresce quando o demo reserva a altura
     * da lista e quando a troca de idioma muda a quebra das linhas. Ouvir só
     * o `resize` da janela deixaria o buffer com a medida antiga e o desenho
     * esticado; o ResizeObserver vê a caixa do próprio <canvas>. */
    var espera;
    function remedir() {
      clearTimeout(espera);
      espera = setTimeout(function () {
        medir();
        if (paradoQ.matches) quadro(0);
      }, 120);
    }
    window.addEventListener("resize", remedir);
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(remedir);
      for (var k = 0; k < campos.length; k++) ro.observe(campos[k].tela);
    }

    /* O tema muda as cores sem mudar o tamanho: relê e, se está parado,
     * repinta — senão a grade ficaria com a tinta do tema anterior. */
    function trocouTema() {
      cores();
      if (paradoQ.matches || document.hidden) quadro(0);
    }
    new MutationObserver(trocouTema).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-tema"],
    });
    var escuroQ = window.matchMedia("(prefers-color-scheme: dark)");
    if (escuroQ.addEventListener) escuroQ.addEventListener("change", trocouTema);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
