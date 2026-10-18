/**
 * 班级版点名文件构建器
 * 复刻母版 exportCurrentClassAsHtml 的导出逻辑（移除表格引擎/OCR/动画库 + 注入名单种子数据），
 * 直接从已识别的名单 txt 生成开箱即用的班级版单文件。
 * 用法：node build_class_versions.js
 */
const fs = require('fs');
const path = require('path');

const masterPath = path.join(__dirname, '点名.html');
let masterHtml = fs.readFileSync(masterPath, 'utf8');

// 从名单文件提取纯中文姓名行（自动跳过标题、说明等非名单内容）
function extractNames(file) {
  return fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => /^[\u4e00-\u9fa5·]{2,14}$/.test(s));
}

// 与 app.js 相同的状态机：定位真实文档级 </head>，跳过内嵌库脚本文本中的 "</head>" 字样
function findRealHeadCloseIndex(html) {
  let i = 0;
  const openRe = /<script\b/gi;
  const closeRe = /<\/script\s*>/gi;
  const headRe = /<\/head\s*>/gi;
  while (i < html.length) {
    openRe.lastIndex = i;
    headRe.lastIndex = i;
    const so = openRe.exec(html);
    const hc = headRe.exec(html);
    if (!hc) return -1;
    if (!so || so.index > hc.index) return hc.index;
    closeRe.lastIndex = so.index;
    const sc = closeRe.exec(html);
    if (!sc) return -1;
    i = sc.index + sc[0].length;
  }
  return -1;
}

// 结构化移除 <script>…</script> 块（与 app.js 导出逻辑一致）：
// 逐对扫描真正的文档级脚本标签，绝不误伤内嵌 app.js 源码文本里的正则字面量
function removeScriptBlocks(html, tagTest) {
  let out = '';
  let i = 0;
  const openRe = /<script\b[^>]*>/gi;
  const closeRe = /<\/script\s*>/gi;
  for (;;) {
    openRe.lastIndex = i;
    const om = openRe.exec(html);
    if (!om) { out += html.slice(i); break; }
    closeRe.lastIndex = om.index + om[0].length;
    const cm = closeRe.exec(html);
    const end = cm ? cm.index + cm[0].length : html.length;
    if (tagTest(om[0])) {
      out += html.slice(i, om.index);
    } else {
      out += html.slice(i, end);
    }
    i = end;
  }
  return out;
}

function removeButtonBlocks(html, tagTest) {
  let out = '';
  let i = 0;
  const openRe = /<button\b[^>]*>/gi;
  const closeRe = /<\/button\s*>/gi;
  for (;;) {
    openRe.lastIndex = i;
    const om = openRe.exec(html);
    if (!om) { out += html.slice(i); break; }
    closeRe.lastIndex = om.index + om[0].length;
    const cm = closeRe.exec(html);
    const end = cm ? cm.index + cm[0].length : html.length;
    if (tagTest(om[0])) {
      out += html.slice(i, om.index);
    } else {
      out += html.slice(i, end);
    }
    i = end;
  }
  return out;
}

function buildClassVersion(html, className, names) {
  const theme = 'light';
  const studentData = names.map(n => ({ name: n, pickCount: 0, isLeave: false }));

  // 与母版 exportCurrentClassAsHtml 相同的种子数据脚本
  const seedScript = `<script id="embedded-class-data">
  window.__INITIAL_CLASS_DATA__ = {
    students: ${JSON.stringify(studentData)},
    history: [],
    noRepeat: false,
    isRosterLocked: false,
    hideTopList: false,
    hideHistory: false,
    hideSidebar: false,
    className: ${JSON.stringify(className)},
    theme: ${JSON.stringify(theme)}
  };
  try {
    localStorage.setItem('CLASS_RANDOM_PICKER_DASHBOARD_V2', JSON.stringify(window.__INITIAL_CLASS_DATA__));
    localStorage.setItem('CLASS_RANDOM_PICKER_THEME', ${JSON.stringify(theme)});
  } catch(e) {}
<\/script>`;

  let doc = html;
  // 清除旧种子（结构化移除，避免误伤 app.js 源码文本中的模板字面量——该正则曾把主脚本截断导致导出文件空白）
  doc = removeScriptBlocks(doc, tag => /id=["']embedded-class-data["']/.test(tag));
  doc = doc.replace(/<html([^>]*?)(\s+data-theme="[^"]*")?([^>]*)>/i, `<html$1 data-theme="${theme}"$3>`);
  // 注入新班级种子数据（定位真实 </head>，避免误入内嵌库代码中间）
  const headIdx = findRealHeadCloseIndex(doc);
  if (headIdx >= 0) {
    doc = doc.slice(0, headIdx) + seedScript + '\n' + doc.slice(headIdx);
  } else {
    doc = seedScript + '\n' + doc;
  }
  // 清除弹窗激活状态及可能残留的临时吐司消息
  // （精确匹配消息体，保留 toast-container 容器——容器被删会导致所有提示失效）
  doc = doc.replace(/class="modal-backdrop active"/g, 'class="modal-backdrop"');
  doc = doc.replace(/<div class="toast (?:success|warning|info)"[\s\S]*?<\/div>/g, '');
  // 班级版瘦身：结构化移除表格解析引擎、OCR 脚本、动画库与 OCR 页签入口
  doc = removeScriptBlocks(doc, tag => /id=["']engine-xlsx-lib["']/.test(tag));
  doc = removeScriptBlocks(doc, tag => /tesseract/i.test(tag));
  doc = removeScriptBlocks(doc, tag => /gsap/i.test(tag));
  doc = removeButtonBlocks(doc, tag => /data-import-tab=["']ocr["']/.test(tag));
  // 班级版是最终成品，移除"生成班级版"导出入口（与母版导出逻辑一致）
  doc = removeButtonBlocks(doc, tag => /id=["']btn-export-standalone["']/.test(tag));
  doc = removeButtonBlocks(doc, tag => /id=["']btn-export-from-modal["']/.test(tag));
  return doc;
}

const jobs = [
  { file: '名单1-打印版78人.txt', className: '打印名单78人' },
  { file: '名单2-手写座位表78人.txt', className: '手写名单78人' }
];

let master = masterHtml;
for (const job of jobs) {
  const names = extractNames(path.join(__dirname, job.file));
  if (names.length === 0) {
    console.error(`错误: ${job.file} 未提取到任何姓名`);
    process.exitCode = 1;
    continue;
  }
  const doc = buildClassVersion(master, job.className, names);
  const outName = `${job.className}-点名.html`;
  fs.writeFileSync(path.join(__dirname, outName), doc, 'utf8');
  const kb = (Buffer.byteLength(doc, 'utf8') / 1024).toFixed(1);
  console.log(`已生成 ${outName}：${names.length} 名学生，${kb} KB`);
}
console.log('全部完成');
