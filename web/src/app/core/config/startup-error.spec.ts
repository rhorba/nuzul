import { showStartupError } from './startup-error';

describe('showStartupError', () => {
  it('replaces the page with a bilingual alert and no technical detail', () => {
    document.body.innerHTML = '<app-root></app-root>';
    showStartupError(document);
    const alert = document.querySelector('main[role="alert"]');
    expect(alert).not.toBeNull();
    expect(document.querySelector('app-root')).toBeNull();
    expect(alert?.querySelector('p[lang="fr"]')?.textContent).toContain('ne peut pas démarrer');
    expect(alert?.querySelector('p[lang="en"]')?.textContent).toContain('cannot start');
  });
});
