import { TouchControls } from './controls.js';
import { FootballGame } from './game.js';

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('renderCanvas');
  const controls = new TouchControls();
  const game = new FootballGame(canvas, controls);

  game.start();

  // Quita la pantalla de carga de inmediato y descarga los .glb en segundo plano
  const loading = document.getElementById('loading');
  if (loading) {
    setTimeout(() => {
      loading.style.opacity = '0';
      setTimeout(() => loading.remove(), 450);
    }, 450);
  }

  game.loadTeamModels();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
