const viewer = document.querySelector('.lightbox');
const viewerImage = viewer.querySelector('img');
const viewerTitle = viewer.querySelector('figcaption');
const frameLinks = [...document.querySelectorAll('.photo-grid .image-link')];
let currentFrame = 0;
let opener;

function showFrame(index) {
  currentFrame = (index + frameLinks.length) % frameLinks.length;
  const link = frameLinks[currentFrame];
  viewerImage.alt = link.querySelector('img').alt;
  viewerImage.src = link.href;
  viewerTitle.textContent = link.closest('figure').querySelector('figcaption').textContent;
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
    });
  }

  viewer.querySelector('.lightbox-close').addEventListener('click', () => viewer.close());

  for (const button of viewer.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => showFrame(currentFrame + Number(button.dataset.step)));
  }

  viewer.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showFrame(currentFrame + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });

  viewer.addEventListener('close', () => opener?.focus());
}
