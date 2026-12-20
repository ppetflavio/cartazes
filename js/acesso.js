// Tela de acesso: compara o SHA-256 da senha digitada; a senha não fica no código.
// Obs.: proteção de uso interno (site estático), não substitui autenticação de servidor.
(() => {
  'use strict';
  const HASH = '16a38b0aa8a24d3f9a4878d0b0b56745460f5db211fc21268365e102448e0f28';
  const CHAVE = 'ppet.cartazes.acesso.v1';
  const DIAS = 30;
  const root = document.documentElement;

  try {
    const s = JSON.parse(localStorage.getItem(CHAVE));
    if (s && s.h === HASH && Date.now() - s.t < DIAS * 864e5) { root.classList.remove('bloqueado'); return; }
  } catch { /* sem localStorage: pede a senha */ }

  async function sha256(txt) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('formAcesso');
    const campo = document.getElementById('senhaAcesso');
    const erro = document.getElementById('erroAcesso');
    campo.focus();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (await sha256(campo.value) === HASH) {
        try { localStorage.setItem(CHAVE, JSON.stringify({ h: HASH, t: Date.now() })); } catch { /* ignora */ }
        root.classList.remove('bloqueado');
        dispatchEvent(new Event('cartazes:liberado'));
      } else {
        erro.hidden = false; campo.select();
      }
    });
  });
})();
