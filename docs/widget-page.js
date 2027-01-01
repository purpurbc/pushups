import { API_URL } from './config.js';

/** Allt i ett stycke: länken, adressen, samma regler som sidan och själva widgeten. */
export const compose = (link, api, rules, widget) =>
  `// Pushups 2027. Innehåller din personliga länk, dela inte koden.\nconst LINK = ${JSON.stringify(link)};\nconst API_URL = ${JSON.stringify(api)};\n\n${rules.replace(/^export /gm, '')}\n${widget}`;

async function start() {
  const $ = id => document.getElementById(id);
  let key = location.hash.slice(1);
  try { if (!/^[0-9a-f]{64}$/.test(key)) key = JSON.parse(localStorage.getItem('pushups.key')); } catch { key = null; }
  if (!key) { $('copied').textContent = 'Öppna först sidan med din personliga länk och gå hit därifrån.'; return; }
  const link = new URL('./#' + key, location.href).href;
  $('back').href = link;
  try {
    // Hämtas i förväg, för iPhone tillåter bara kopiering direkt när man trycker.
    const [rules, widget] = await Promise.all(['rules.js', 'widget.js'].map(async f => {
      const res = await fetch(f);
      if (!res.ok) throw new Error(f);
      return res.text();
    }));
    const code = compose(link, API_URL, rules, widget);
    $('copy').disabled = false;
    $('copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code); $('copied').textContent = 'Koden är kopierad.'; }
      catch { $('copied').textContent = 'Det gick inte att kopiera. Försök i Safari.'; }
    });
  } catch { $('copied').textContent = 'Koden kunde inte hämtas. Ladda om sidan när du har nät.'; }
}
if (typeof document !== 'undefined') start();
