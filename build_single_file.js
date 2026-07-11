const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
const cssPath = path.join(__dirname, 'index.css');
const studentsPath = path.join(__dirname, 'students.js');
const appPath = path.join(__dirname, 'app.js');

let html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
const studentsJs = fs.readFileSync(studentsPath, 'utf8');
const appJs = fs.readFileSync(appPath, 'utf8');

// Embed CSS
html = html.replace(
  '<link rel="stylesheet" href="index.css">',
  `<style>\n/* --- Embedded index.css --- */\n${css}\n</style>`
);

// Embed JS
const combinedJs = `
// --- Embedded students.js ---
${studentsJs}

// --- Embedded app.js ---
${appJs}
`;

html = html.replace(
  '<script src="students.js"></script>\n  <script src="app.js"></script>',
  `<script>\n${combinedJs}\n</script>`
);

// Fallback replace if newline format differs
html = html.replace(
  /<script src="students\.js"><\/script>[\r\n\s]*<script src="app\.js"><\/script>/,
  `<script>\n${combinedJs}\n</script>`
);

const outName = '智慧点名大师Pro-单文件独立便携版.html';
const outPath = path.join(__dirname, outName);
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Successfully generated standalone HTML file: ${outName} (${(html.length / 1024).toFixed(1)} KB)`);
