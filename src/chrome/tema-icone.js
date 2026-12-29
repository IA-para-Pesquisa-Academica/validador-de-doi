/* tema-icone.js — roda em documento offscreen (ou no painel) para
 * observar prefers-color-scheme do navegador e avisar o service worker. */
"use strict";
(function () {
  if (typeof window === "undefined" || !window.matchMedia) return;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const avisar = (escuro) => {
    chrome.runtime.sendMessage({ tipo: "tema-navegador", escuro: !!escuro }).catch(() => {});
  };
  avisar(mq.matches);
  if (mq.addEventListener) {
    mq.addEventListener("change", (e) => avisar(e.matches));
  } else if (mq.addListener) {
    mq.addListener((e) => avisar(e.matches));
  }
})();
