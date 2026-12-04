# Откуда файлы в shared/

Копии из репозитория `zoomag-landing`. Руками не править: правка идёт в лендинге,
потом `node tools/sync-from-landing.mjs` и `node tools/build.mjs`.

Коммит лендинга: `b16e999`

| Файл | Откуда |
|---|---|
| `norms.json` | `data/norms.json` |
| `calculator.js` | `src/calculator.js` |
| `xlsx.mjs` | `tools/xlsx.mjs` |
| `theme.css` | переменные тем и кнопка темы из `<style>` в `index.html` |
