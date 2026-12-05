'use strict';

(async () => {
  try {
    installIcons();
    await Promise.all([loadRedesignArchive(), loadHanVariants()]);
    renderRedesign();
    window.addEventListener('hashchange', () => renderRedesign(true));
    document.addEventListener('click', handleRedesignClick);
    document.addEventListener('submit', handleRedesignSubmit);
    document.addEventListener('change', handleRedesignChange);
    document.addEventListener('input', handleRedesignInput);
    document.addEventListener('paste', handleRedesignPaste);
    document.addEventListener('dragover', handleRedesignDragOver);
    document.addEventListener('dragleave', handleRedesignDragLeave);
    document.addEventListener('drop', handleRedesignDrop);
    document.getElementById('globalSearch')?.addEventListener('submit', event => {
      event.preventDefault();
      const query = String(new FormData(event.currentTarget).get('q') || '').trim();
      location.hash = rdHref('search', { q: query }).slice(1);
    });
    document.addEventListener('keydown', event => {
      if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '') && !document.activeElement?.isContentEditable) {
        event.preventDefault();
        const input = document.getElementById('globalQuery');
        input?.focus();
        input?.select();
      }
    });
  } catch (error) {
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `<section class="aoty-empty-box"><h1>Failed to load archive</h1><p>${esc(error?.message || 'Unknown error')}</p><button type="button" class="btn btn-primary" onclick="location.reload()">Reload</button></section>`;
    }
  }
})();

