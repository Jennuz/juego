import { TouchControls } from './controls.js';
import { FootballGame } from './game.js';

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('renderCanvas');
  const controls = new TouchControls();
  const game = new FootballGame(canvas, controls);

  game.start();

  // Ocultar pantalla de carga suavemente
  const loading = document.getElementById('loading');
  setTimeout(() => {
    loading.style.opacity = '0';
    setTimeout(() => loading.remove(), 450);
  }, 600);

  // Registrar Service Worker para PWA en GitHub Pages / iPhone
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
