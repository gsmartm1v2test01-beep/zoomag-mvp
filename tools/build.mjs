// Встраивает данные, скрипты и тему в index.html между маркерами. Идемпотентно.
// Запуск: node tools/build.mjs   (после sync-from-landing, build-catalog или правки src/, data/)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');

// JSON одной строкой; «<» экранируется, чтобы «</script>» в данных не ломал страницу.
const json = (id, p) => `<script type="application/json" id="${id}">${JSON.stringify(JSON.parse(read(p))).replace(/</g, '\\u003c')}</script>`;

// Собранная страница: что должно лежать в index.html при текущих исходниках.
export function render() {
  let html = read('index.html');
  function inject(start, end, body) {
    const i = html.indexOf(start), j = html.indexOf(end);
    if (i < 0 || j < i) throw new Error(`markers ${start}/${end} not found`);
    html = html.slice(0, i + start.length) + '\n' + body + '\n' + html.slice(j);
  }
  inject('/* THEME:START */', '/* THEME:END */', read('shared/theme.css').trim());
  inject('<!-- NORMS:START -->', '<!-- NORMS:END -->', json('norms-data', 'shared/norms.json'));
  inject('<!-- CATALOG:START -->', '<!-- CATALOG:END -->', json('catalog-data', 'data/catalog.json'));
  inject('<!-- RULES:START -->', '<!-- RULES:END -->', json('rules-data', 'data/rules.json'));
  inject('<!-- SCRIPTS:START -->', '<!-- SCRIPTS:END -->',
    ['shared/calculator.js', 'src/picker.js', 'src/app.js'].map((p) => `<script>\n${read(p).trim()}\n</script>`).join('\n'));
  return html;
}

export const builtNow = () => read('index.html');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(join(root, 'index.html'), render());
