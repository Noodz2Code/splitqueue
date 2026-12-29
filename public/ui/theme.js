// Dark or light. It starts dark, and this browser remembers the choice. The pages set it before they draw, see index.html.
import { $, moonIcon, sunIcon } from './dom.js';

const root = document.documentElement;
function show() {
  const dark = root.dataset.theme !== 'light';
  $('theme').replaceChildren(dark ? sunIcon() : moonIcon());
  $('theme').title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  $('theme').setAttribute('aria-label', $('theme').title);
}
$('theme').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  localStorage.setItem('theme', root.dataset.theme);
  show();
});
window.addEventListener('storage', (e) => { if (e.key === 'theme') { root.dataset.theme = e.newValue === 'light' ? 'light' : 'dark'; show(); } }); // changed in another tab
show();
