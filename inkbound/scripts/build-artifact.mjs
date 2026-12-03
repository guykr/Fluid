// Packs the Vite build (dist/) into one self-contained HTML file for hosting
// as a claude.ai Artifact: CSS and JS are inlined, and the document wrapper
// tags are removed because the host supplies its own <html>/<head>/<body>.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dist = 'dist';
let html = readFileSync(join(dist, 'index.html'), 'utf8');

const cssHref = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
const jsSrc = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!cssHref || !jsSrc) throw new Error('Unexpected dist/index.html layout');

const cssPath = join(dist, cssHref[1]);
// Fonts referenced from the stylesheet become data: URIs so the page has no
// external requests.
const css = readFileSync(cssPath, 'utf8').replace(/url\(\.\/([^)]+\.woff2)\)/g, (_, file) => {
  const data = readFileSync(join(dirname(cssPath), file)).toString('base64');
  return `url(data:font/woff2;base64,${data})`;
});
if (/url\(\.\//.test(css)) throw new Error('Stylesheet still references a relative asset');
const js = readFileSync(join(dist, jsSrc[1]), 'utf8');
if (js.includes('</script')) throw new Error('Bundle contains </script; cannot inline safely');

html = html.replace(cssHref[0], '').replace(jsSrc[0], '');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
// Keep the title first (hosts scan the start of the file for it); drop the
// charset/viewport metas, which the host's skeleton already provides.
const title = head.match(/<title>[\s\S]*?<\/title>/)[0];
const keep = head
  .replace(title, '')
  .replace(/<meta charset[^>]*>/, '')
  .replace(/<meta name="viewport"[^>]*>/, '')
  .replace(/<link\b[^>]*\brel="manifest"[^>]*>/, '')
  .trim();

const out = `${title}
${keep}
<style>
${css}
</style>
${body.trim()}
<script type="module">
${js}
</script>
`;
mkdirSync('dist-artifact', { recursive: true });
writeFileSync('dist-artifact/inkbound.html', out);
console.log(`dist-artifact/inkbound.html  ${(out.length / 1024).toFixed(1)} KB`);
