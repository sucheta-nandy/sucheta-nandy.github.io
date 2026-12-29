import { createDepthEffect } from './photography-depth.js?v=fitted-viewer';

const viewer = document.querySelector('.lightbox');
const frame = viewer.querySelector('figure');
const stage = frame.querySelector('.lightbox-stage');
const viewerImage = viewer.querySelector('.lightbox-photo');
const viewerTitle = viewer.querySelector('figcaption');
const depthButton = viewer.querySelector('.lightbox-depth-toggle');
const gallery = document.querySelector('.photo-grid');
const frameLinks = [...gallery.querySelectorAll('.image-link')];
const mobileLayout = matchMedia('(max-width: 620px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let currentFrame = 0;
let opener;
let useDepth = true;
let depthAvailable = true;

const effect = createDepthEffect(viewer.querySelector('.lightbox-depth'), () => {
  depthAvailable = false;
  updateDepthControl();
});

function updateDepthControl() {
  depthButton.hidden = reducedMotion.matches;
  depthButton.disabled = !depthAvailable;
  const active = depthAvailable && useDepth && !reducedMotion.matches;
  depthButton.setAttribute('aria-pressed', String(active));
  depthButton.textContent = depthAvailable ? (active ? 'Depth on' : 'Depth off') : 'Depth unavailable';
  effect.setEnabled(active && viewer.open);
}

function scrollToPhoto(index, smooth = true) {
  const target = Math.min(frameLinks.length - 1, Math.max(0, index));
  gallery.scrollTo({
    left: gallery.clientWidth * target,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto',
  });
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

gallery.addEventListener('keydown', (event) => {
  if (!mobileLayout.matches || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const index = frameLinks.indexOf(event.target);
  if (index === -1) return;
  event.preventDefault();
  const next = Math.max(0, Math.min(frameLinks.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)));
  frameLinks[next].focus({ preventScroll: true });
  scrollToPhoto(next);
});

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
  reducedMotion.addEventListener('change', updateDepthControl);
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

  stage.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const rect = stage.getBoundingClientRect();
    effect.move(2 * (event.clientX - rect.left) / rect.width - 1, 2 * (event.clientY - rect.top) / rect.height - 1);
  });
  stage.addEventListener('pointerleave', () => effect.move(0, 0));

  let swipeStart = null;
  frame.addEventListener('touchstart', (event) => {
    swipeStart = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  frame.addEventListener('touchmove', (event) => {
    if (!swipeStart || event.touches.length !== 1) return;
    const touch = event.touches[0];
    effect.move((touch.clientX - swipeStart.clientX) / 100, (touch.clientY - swipeStart.clientY) / 100);
  }, { passive: true });
  frame.addEventListener('touchend', (event) => {
    if (!swipeStart || event.touches.length) return;
    const end = event.changedTouches[0];
    const x = end.clientX - swipeStart.clientX;
    const y = end.clientY - swipeStart.clientY;
    swipeStart = null;
    effect.move(0, 0);
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.3) {
      showFrame(currentFrame + (x < 0 ? 1 : -1));
    }
  }, { passive: true });
  frame.addEventListener('touchcancel', () => {
    swipeStart = null;
    effect.move(0, 0);
  }, { passive: true });

  viewer.addEventListener('close', () => {
    effect.setEnabled(false);
    if (mobileLayout.matches) {
      scrollToPhoto(currentFrame, false);
      frameLinks[currentFrame].focus({ preventScroll: true });
    } else {
      opener?.focus();
    }
  });
}
