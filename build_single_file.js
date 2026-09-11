const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
const cssPath = path.join(__dirname, 'index.css');
const studentsPath = path.join(__dirname, 'students.js');
const appPath = path.join(__dirname, 'app.js');

let rawHtml = fs.readFileSync(htmlPath, 'utf8');
const rawCss = fs.readFileSync(cssPath, 'utf8');
const studentsJs = fs.readFileSync(studentsPath, 'utf8');
const appJs = fs.readFileSync(appPath, 'utf8');

// Strip comments function
function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const cleanCss = stripComments(rawCss);
const cleanJs = `${stripComments(studentsJs)}\n${stripComments(appJs)}`;

// Strip all HTML comments from index.html
let cleanHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');

// Embed CSS safely using replacer function
cleanHtml = cleanHtml.replace(
  '<link rel="stylesheet" href="index.css">',
  () => `<style>\n${cleanCss}\n</style>`
);

// Embed local XLSX library for 100% offline Excel parsing
const localXlsxPath = path.join('D:', 'web_client', 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js');
if (fs.existsSync(localXlsxPath)) {
  const xlsxCode = fs.readFileSync(localXlsxPath, 'utf8');
  cleanHtml = cleanHtml.replace(
    '<script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>',
    () => `<script id="engine-xlsx-lib">\n${xlsxCode}\n</script>`
  );
  console.log('Inlined local xlsx.full.min.js successfully');
}

// Embed JS safely using replacer function
cleanHtml = cleanHtml.replace(
  /<script src="students\.js"><\/script>[\r\n\s]*<script src="app\.js"><\/script>/,
  () => `<script>\n${cleanJs}\n</script>`
);

const outNameCn = '点名.html';
const outPathCn = path.join(__dirname, outNameCn);
fs.writeFileSync(outPathCn, cleanHtml, 'utf8');
console.log(`Successfully generated standalone HTML file: ${outNameCn} (${(cleanHtml.length / 1024).toFixed(1)} KB)`);


