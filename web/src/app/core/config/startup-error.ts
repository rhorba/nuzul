/**
 * Shown when the app cannot start (config.json missing or invalid, bootstrap failure). Plain DOM, both languages,
 * no details: the cause goes to the console only.
 */
export function showStartupError(doc: Document): void {
  const main = doc.createElement('main');
  main.setAttribute('role', 'alert');
  main.className = 'startup-error';
  const fr = doc.createElement('p');
  fr.lang = 'fr';
  fr.textContent = 'Nuzul ne peut pas démarrer pour le moment. Réessayez dans quelques minutes.';
  const en = doc.createElement('p');
  en.lang = 'en';
  en.textContent = 'Nuzul cannot start right now. Please try again in a few minutes.';
  main.append(fr, en);
  doc.body.replaceChildren(main);
}
