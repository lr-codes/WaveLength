import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { applySavedPreferences } from './utils/preferences';

applySavedPreferences();

// Desactivar el menú contextual nativo ("Abrir imagen como…", guardar imagen, copiar enlace)
// y el arrastre fantasma de imágenes para un comportamiento de app nativa en móvil y PWA.
document.addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;

  // Permitir menú nativo en campos editables o cuando hay texto seleccionado activamente
  if (target.closest('input, textarea, [contenteditable="true"]')) return;
  const selection = window.getSelection()?.toString().trim();
  if (selection) return;

  const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
  const isMediaOrControl = Boolean(target.closest('img, svg, a, button, [role="button"]'));

  if (isTouchDevice || isMediaOrControl) {
    e.preventDefault();
  }
});

document.addEventListener('dragstart', (e) => {
  const target = e.target as HTMLElement | null;
  if (target && target.closest('img, a')) {
    e.preventDefault();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
