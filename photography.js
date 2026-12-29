import { createDepthEffect } from './photography-depth.js?v=whole-frame-depth';

const viewer = document.querySelector('.lightbox');
const stage = viewer.querySelector('.lightbox-stage');
const viewerImage = viewer.querySelector('.lightbox-photo');
const viewerTitle = viewer.querySelector('figcaption');
const depthButton = viewer.querySelector('.lightbox-depth-toggle');
const frameLinks = [...document.querySelectorAll('.photo-grid .image-link')];
const desktopDepth = matchMedia('(min-width: 621px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');

let currentFrame = 0;
let opener;
let useDepth = true;
let depthAvailable = true;

const effect = createDepthEffect(viewer.querySelector('.lightbox-depth'), () => {
  depthAvailable = false;
  updateDepthControl();
});

function updateDepthControl() {
  depthButton.hidden = !desktopDepth.matches;
  depthButton.disabled = !depthAvailable;
  const active = depthAvailable && useDepth && desktopDepth.matches;
  depthButton.setAttribute('aria-pressed', String(active));
  depthButton.textContent = depthAvailable ? (active ? 'Depth on' : 'Depth off') : 'Depth unavailable';
  effect.setEnabled(active && viewer.open);
}

function showFrame(index) {
  currentFrame = (index + frameLinks.length) % frameLinks.length;
  const link = frameLinks[currentFrame];
  const thumbnail = link.querySelector('img');
  stage.style.setProperty('--photo-ratio', Number(thumbnail.getAttribute('width')) / Number(thumbnail.getAttribute('height')));
  viewerImage.alt = thumbnail.alt;
  viewerImage.src = link.href;
  viewerTitle.textContent = link.closest('figure').querySelector('figcaption').textContent;
  effect.setPhoto(link.href, Number(link.dataset.depthStrength ?? 1));
}

if (typeof viewer.showModal === 'function') {
  for (const [index, link] of frameLinks.entries()) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      showFrame(index);
      viewer.showModal();
      updateDepthControl();
    });
  }

  viewer.querySelector('.lightbox-close').addEventListener('click', () => viewer.close());
  depthButton.addEventListener('click', () => {
    useDepth = !useDepth;
    updateDepthControl();
  });
  desktopDepth.addEventListener('change', updateDepthControl);
  updateDepthControl();

  for (const button of viewer.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => showFrame(currentFrame + Number(button.dataset.step)));
  }

  viewer.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.target === depthButton) {
        effect.move(event.key === 'ArrowLeft' ? -0.85 : 0.85, 0);
      } else {
        showFrame(currentFrame + (event.key === 'ArrowLeft' ? -1 : 1));
      }
    }
  });

  window.addEventListener('pointermove', (event) => {
    if (!viewer.open || !desktopDepth.matches || event.pointerType === 'touch') return;
    effect.move(2 * event.clientX / window.innerWidth - 1, 2 * event.clientY / window.innerHeight - 1);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => effect.move(0, 0));

  let swipeStart = null;
  viewer.addEventListener('touchstart', (event) => {
    swipeStart = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  viewer.addEventListener('touchend', (event) => {
    if (!swipeStart || event.touches.length) return;
    const end = event.changedTouches[0];
    const x = end.clientX - swipeStart.clientX;
    const y = end.clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.3) {
      if (event.cancelable) event.preventDefault();
      showFrame(currentFrame + (x < 0 ? 1 : -1));
    }
  }, { passive: false });
  viewer.addEventListener('touchcancel', () => {
    swipeStart = null;
  }, { passive: true });

  viewer.addEventListener('close', () => {
    effect.setEnabled(false);
    opener?.focus({ preventScroll: true });
  });
}
