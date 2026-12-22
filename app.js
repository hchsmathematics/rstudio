import { WebR, ChannelType } from './webr/webr.js';
import HELP from './help.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }
};
const HOME = '/home/web_user';
const MAX_FILE = 25 * 1024 * 1024;

const webR = new WebR({ baseUrl: new URL('./webr/', location.href).href, channelType: ChannelType.PostMessage });

/* ---------------- console ---------------- */
let ready = false, atPrompt = false, promptText = '> ';
let queue = [];
let preparing = false;
const history = [];
let historyPos = 0;
const input = $('#input'), output = $('#output'), consoleBox = $('#console');

function print(text, cls) {
  output.append(el('div', { className: cls || '', textContent: text }));
  while (output.childNodes.length > 3000) output.firstChild.remove();
  consoleBox.scrollTop = consoleBox.scrollHeight;
}
function setBusy(busy) {
  $('#status').className = busy ? 'busy' : '';
  $('#status').textContent = busy ? (ready ? 'R is running…' : 'Starting R…') : 'R is ready';
  $('#inputLine').hidden = busy;
}
function run(code) {
  if (!ready) return;
  const lines = code.replace(/\r/g, '').replace(/\n+$/, '').split('\n');
  queue.push(...lines);
  lines.filter((l) => l.trim()).forEach(addHistory);
  pump();
}
async function pump() {
  if (!atPrompt || preparing || !queue.length) return;
  preparing = true;
  try { await syncDirectory(); await setDevice(); }
  catch (e) { print('Could not re-read the folder: ' + e.message, 'err'); }
  preparing = false;
  const line = queue.shift();
  atPrompt = false;
  setBusy(true);
  print(promptText + line, 'in');
  webR.writeConsole(line);
}
async function readLoop() {
  for (;;) {
    const msg = await webR.read();
    try {
      if (msg.type === 'stdout') print(msg.data);
      else if (msg.type === 'stderr') {
        print(msg.data, 'err');
        if (/No such file or directory/.test(msg.data)) print('Tip: check Session > Set Working Directory > Choose Directory, and the spelling of the file name.', 'tip');
      }
      else if (msg.type === 'prompt') onPrompt(msg.data);
      else if (msg.type === 'canvas') onCanvas(msg.data);
      else if (msg.type === 'view') showData(msg.data.title, fromViewer(msg.data.data));
      else if (msg.type === 'closed') break;
    } catch (e) { console.error(e); }
  }
}
function onPrompt(p) {
  atPrompt = true;
  promptText = p;
  $('#prompt').textContent = p;
  if (queue.length) { pump(); return; }
  setBusy(false);
  refresh();
}
let refreshing = false, again = false;
async function refresh() {
  if (refreshing) { again = true; return; }
  refreshing = true;
  do { again = false; try { await refreshEnv(); await refreshFiles(); } catch (e) { console.error(e); } } while (again);
  refreshing = false;
}

function addHistory(line) {
  history.push(line);
  historyPos = history.length;
  const row = el('div', { textContent: line, title: 'Click to put in the console' });
  row.onclick = () => { input.value = line; input.focus(); };
  $('#historyList').append(row);
}
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const code = input.value;
    input.value = ''; input.rows = 1;
    if (code) run(code); else { queue.push(''); pump(); }
  } else if (e.key === 'ArrowUp' && history.length && !input.value.includes('\n')) {
    e.preventDefault();
    historyPos = Math.max(0, historyPos - 1);
    input.value = history[historyPos];
  } else if (e.key === 'ArrowDown' && history.length && !input.value.includes('\n')) {
    e.preventDefault();
    historyPos = Math.min(history.length, historyPos + 1);
    input.value = history[historyPos] || '';
  } else if (e.key === 'Escape') {
    input.value = '';
    if (promptText.startsWith('+')) {
      // a stray unfinished command: a syntax error cancels it
      queue = []; atPrompt = false; webR.writeConsole(')]}"\')]}');
    }
  }
});
input.addEventListener('input', () => { input.rows = input.value.split('\n').length; });
consoleBox.addEventListener('click', () => { if (!String(getSelection())) input.focus(); });

/* ---------------- R helpers ---------------- */
const rstr = (s) => JSON.stringify(s);
const strings = (code) => webR.evalRRaw(code, 'string[]');
const getwd = async () => (await strings('getwd()'))[0];
const tilde = (p) => p.startsWith(HOME) ? '~' + p.slice(HOME.length) : p;

/* ---------------- environment & data viewer ---------------- */
const ENV_CODE = `local({
  g <- globalenv()
  as.character(unlist(lapply(ls(g), function(n) {
    x <- get(n, g)
    one <- function(v) paste(v, collapse = " ")
    if (is.data.frame(x)) c(n, "Data", paste(nrow(x), "obs. of", ncol(x), "variables"))
    else if (is.function(x)) c(n, "Functions", "function")
    else if (inherits(x, c("lm", "htest"))) c(n, "Values", paste("Result:", class(x)[1]))
    else if (is.atomic(x)) c(n, "Values", substr(paste(
      if (length(x) > 1) paste0(class(x)[1], " [1:", length(x), "]") else "",
      one(format(utils::head(x, 12)))), 1, 120))
    else c(n, "Values", paste(class(x)[1], "of length", length(x)))
  })))
})`;
async function refreshEnv() {
  const a = await strings(ENV_CODE);
  const groups = { Data: [], Values: [], Functions: [] };
  for (let i = 0; i < a.length; i += 3) groups[a[i + 1]].push([a[i], a[i + 2]]);
  const box = $('#envList');
  box.replaceChildren();
  for (const [name, rows] of Object.entries(groups)) {
    if (!rows.length) continue;
    const table = el('table');
    for (const [n, d] of rows) {
      const tr = el('tr', {}, el('td', { textContent: n }), el('td', { className: 'v', textContent: d, title: d }));
      if (name === 'Data') { tr.className = 'click'; tr.title = 'View data'; tr.onclick = () => viewObject(n); }
      table.append(tr);
    }
    box.append(el('div', { className: 'group', textContent: name }), table);
  }
  if (!box.children.length) box.append(el('div', { className: 'empty', textContent: 'Environment is empty' }));
}
async function viewObject(name) {
  const a = await strings(`local({
    d <- utils::head(get(${rstr(name)}, globalenv()), 1000)
    c(as.character(ncol(d)), as.character(nrow(d)), names(d), unlist(lapply(d, function(v) { s <- format(v, trim = TRUE); s[is.na(v)] <- "NA"; s }), use.names = FALSE))
  })`);
  const nc = +a[0], nr = +a[1];
  const cols = a.slice(2, 2 + nc);
  const values = cols.map((_, j) => a.slice(2 + nc + j * nr, 2 + nc + (j + 1) * nr));
  showData(name, { cols, values });
}
// shape the object that View() sends into { cols, values }
function fromViewer(obj) {
  const cols = Object.keys(obj);
  const values = cols.map((c) => {
    const v = obj[c];
    const arr = Array.isArray(v) ? v : (v && v.values) || [v];
    return arr.map((x) => x === null ? 'NA' : String(x));
  });
  return { cols, values };
}

/* ---------------- files & working directory ---------------- */
let filesDir = HOME;
let linked = null; // { handle, path, seen: Map } for the folder chosen on this computer

async function mkdirp(path) {
  await webR.evalRVoid(`dir.create(${rstr(path)}, recursive = TRUE, showWarnings = FALSE)`);
}
async function putFile(file, path) {
  await webR.FS.writeFile(path, new Uint8Array(await file.arrayBuffer()));
}
async function copyFolder(handle, path, seen, depth, skipped) {
  await mkdirp(path);
  for await (const [name, child] of handle.entries()) {
    if (name.startsWith('.') || name.startsWith('~$')) continue;
    const target = `${path}/${name}`;
    if (child.kind === 'directory') {
      if (depth < 2) await copyFolder(child, target, seen, depth + 1, skipped);
      continue;
    }
    try {
      const file = await child.getFile();
      if (file.size > MAX_FILE || seen.size >= 500) { skipped.push(name); continue; }
      const stamp = `${file.lastModified}:${file.size}`;
      if (seen.get(target) !== stamp) { await putFile(file, target); seen.set(target, stamp); }
    } catch { skipped.push(name); }
  }
}
async function syncDirectory() {
  if (linked) await copyFolder(linked.handle, linked.path, linked.seen, 0, []);
}
const folderPath = (name) => `${HOME}/${name.replace(/[\\/:]/g, '') || 'folder'}`;

async function setWorkingDirectory(path) {
  await webR.evalRVoid(`setwd(${rstr(path)})`);
  print(`> setwd(${rstr(tilde(path))})`, 'in');
  filesDir = path;
  showTab('out', 'files');
  await refreshFiles();
}
function needIdle() {
  if (ready && atPrompt && !queue.length) return false;
  alert('Please wait until R has finished.');
  return true;
}
async function chooseDirectory() {
  if (needIdle()) return;
  if (!window.showDirectoryPicker) { $('#dirInput').click(); return; }
  let handle;
  try { handle = await window.showDirectoryPicker({ id: 'hchs-wd' }); }
  catch (e) {
    if (e.name !== 'AbortError') $('#dirInput').click();
    return;
  }
  const next = { handle, path: folderPath(handle.name), seen: new Map() };
  const skipped = [];
  $('#status').textContent = 'Reading folder…';
  try {
    await webR.evalRVoid(`unlink(${rstr(next.path)}, recursive = TRUE)`);
    await copyFolder(handle, next.path, next.seen, 0, skipped);
    linked = next;
    await setWorkingDirectory(next.path);
    if (skipped.length) print(`Skipped (too large or unreadable): ${skipped.slice(0, 5).join(', ')}`, 'tip');
  } catch (e) { print('Could not open that folder: ' + e.message, 'err'); }
  setBusy(false);
}
// browsers without showDirectoryPicker (Firefox, Safari)
$('#dirInput').onchange = async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  const top = folderPath(files[0].webkitRelativePath.split('/')[0]);
  linked = null;
  await webR.evalRVoid(`unlink(${rstr(top)}, recursive = TRUE)`);
  await mkdirp(top);
  for (const f of files.slice(0, 500)) {
    const parts = f.webkitRelativePath.split('/').slice(1);
    if (!parts.length || parts.length > 3 || f.size > MAX_FILE || parts.some((p) => p.startsWith('.'))) continue;
    if (parts.length > 1) await mkdirp(`${top}/${parts.slice(0, -1).join('/')}`);
    await putFile(f, `${top}/${parts.join('/')}`);
  }
  e.target.value = '';
  await setWorkingDirectory(top);
};
async function refreshFiles() {
  const a = await strings(`local({
    d <- ${rstr(filesDir)}
    f <- setdiff(list.files(d), "default.profraw")
    i <- file.info(file.path(d, f))
    c(getwd(), as.character(rbind(f, as.character(i$isdir), as.character(i$size))))
  })`);
  const wd = a[0];
  $('#wdLabel').textContent = tilde(wd);
  const crumbs = $('#crumbs');
  crumbs.replaceChildren();
  let acc = HOME;
  const addCrumb = (label, path) => crumbs.append(el('button', { textContent: label, onclick: () => { filesDir = path; refreshFiles(); } }), '›');
  addCrumb('🏠 Home', HOME);
  for (const part of filesDir.slice(HOME.length).split('/').filter(Boolean)) { acc += '/' + part; addCrumb(part, acc); }

  const table = el('table', {}, el('tr', {}, el('th', { textContent: 'Name' }), el('th', { textContent: 'Size' })));
  const rows = [];
  for (let i = 1; i < a.length; i += 3) rows.push({ name: a[i], dir: a[i + 1] === 'TRUE', size: +a[i + 2] });
  rows.sort((x, y) => y.dir - x.dir || x.name.localeCompare(y.name));
  for (const r of rows) {
    const path = `${filesDir}/${r.name}`;
    const size = r.dir ? '' : r.size < 1024 ? `${r.size} B` : `${(r.size / 1024).toFixed(1)} KB`;
    const tr = el('tr', { className: 'click' }, el('td', { textContent: `${r.dir ? '📁' : '📄'} ${r.name}` }), el('td', { textContent: size }));
    tr.onclick = () => { if (r.dir) { filesDir = path; refreshFiles(); } else openVirtual(path, r.name); };
    table.append(tr);
  }
  const box = $('#fileList');
  box.replaceChildren(table);
  if (!rows.length) box.append(el('div', { className: 'empty', textContent: 'No files here. Use Session > Set Working Directory > Choose Directory to open a folder from your computer.' }));
}
async function openVirtual(path, name) {
  const bytes = await webR.FS.readFile(path);
  if (/\.(r|csv|txt|md|tsv)$/i.test(name)) openDoc(name, new TextDecoder().decode(bytes));
  else download(name, new Blob([bytes]));
}
function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------------- script editor ---------------- */
const code = $('#code'), highlight = $('#highlight'), gutter = $('#gutter');
let docs = [], current = 0, untitled = 0;
try { docs = JSON.parse(store.get('hchs-rstudio-docs')) || []; } catch { docs = []; }

function openDoc(name, text) {
  let i = name ? docs.findIndex((d) => d.name === name && !d.data) : -1;
  if (i < 0) {
    while (!name || (name.startsWith('Untitled') && docs.some((d) => d.name === name))) name = `Untitled${++untitled}.R`;
    docs.push({ name, text: text || '' });
    i = docs.length - 1;
  } else if (text !== undefined) docs[i].text = text;
  select(i);
}
function showData(name, table) {
  let i = docs.findIndex((d) => d.name === name && d.data);
  if (i < 0) i = docs.push({ name, data: table }) - 1; else docs[i].data = table;
  select(i);
}
function persist() {
  store.set('hchs-rstudio-docs', JSON.stringify(docs.filter((d) => !d.data)));
}
// the Source pane starts hidden, so the Console fills the left side until it is needed
const sourceOpen = () => !$('#sourcePane').hidden;
function showSource(on) {
  $('#sourcePane').hidden = $('#leftSplit').hidden = !on;
  $('#left').classList.toggle('nosource', !on);
  $('#console').scrollTop = $('#console').scrollHeight;
}
function focusSource() {
  if (!docs.length) openDoc();
  else select(Math.min(current, docs.length - 1));
  if (!docs[current].data) code.focus();
}
function select(i) {
  current = i;
  showSource(true);
  const d = docs[i];
  $('#editor').hidden = !!d.data;
  $('#srcBar').hidden = !!d.data;
  $('#dataView').hidden = !d.data;
  if (d.data) {
    const { cols, values } = d.data;
    const table = el('table', {}, el('tr', {}, el('th'), ...cols.map((c) => el('th', { textContent: c }))));
    const n = Math.min(1000, values[0]?.length || 0);
    for (let r = 0; r < n; r++) table.append(el('tr', {}, el('td', { textContent: r + 1 }), ...values.map((v) => el('td', { textContent: v[r] }))));
    $('#dataView').replaceChildren(table);
  } else {
    code.value = d.text;
    paint();
  }
  const tabs = $('#srcTabs');
  tabs.replaceChildren(...docs.map((doc, k) => {
    const x = el('i', { textContent: '×', title: 'Close' });
    x.onclick = (e) => {
      e.stopPropagation();
      if (!doc.data && doc.text.trim() && !confirm(`Close ${doc.name}? Unsaved work will be lost.`)) return;
      docs.splice(k, 1);
      if (current > k) current--;
      current = Math.max(0, Math.min(current, docs.length - 1));
      if (docs.length) select(current);
      else showSource(false);
      persist();
    };
    return el('span', { className: 'tab' + (k === i ? ' on' : ''), onclick: () => select(k) }, (doc.data ? '▦ ' : '') + doc.name, x);
  }));
  persist();
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TOKEN = /(#.*$)|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|\b(TRUE|FALSE|NULL|NA|if|else|for|while|function|in)\b|(\b\d+(?:\.\d+)?\b)|([A-Za-z_.][\w.]*(?=\())/gm;
function paint() {
  const text = code.value;
  let out = '', last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : m[4] ? 'n' : 'f';
    out += esc(text.slice(last, m.index)) + `<span class="${cls}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  highlight.innerHTML = out + esc(text.slice(last)) + '\n\n';
  gutter.textContent = text.split('\n').map((_, i) => i + 1).join('\n');
  scrollSync();
}
function scrollSync() {
  highlight.scrollTop = gutter.scrollTop = code.scrollTop;
  highlight.scrollLeft = code.scrollLeft;
}
code.addEventListener('input', () => { docs[current].text = code.value; paint(); persist(); });
code.addEventListener('scroll', scrollSync);
code.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
});
function runSelection() {
  if (!sourceOpen() || docs[current].data) return;
  const { selectionStart: a, selectionEnd: b, value } = code;
  if (a !== b) return run(value.slice(a, b));
  // run the whole statement that starts on this line, then move to the next line
  const lines = value.split('\n');
  const first = value.slice(0, a).split('\n').length - 1;
  let last = first;
  while (last < lines.length - 1 && unfinished(lines.slice(first, last + 1).join('\n'))) last++;
  const chunk = lines.slice(first, last + 1).join('\n');
  if (chunk.trim()) run(chunk);
  const next = lines.slice(0, last + 1).join('\n').length + 1;
  code.focus();
  code.setSelectionRange(next, next);
  code.scrollTop = Math.max(code.scrollTop, (last + 3) * 19 - code.clientHeight);
}
function unfinished(src) {
  const bare = src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '0').replace(/#.*$/gm, '').trimEnd();
  const count = (re) => (bare.match(re) || []).length;
  return count(/[([{]/g) > count(/[)\]}]/g) || /["']/.test(bare) || /([+\-*/,~=&|]|<-|%>%)$/.test(bare);
}
async function save(as) {
  const d = docs[current];
  if (!sourceOpen() || d.data) return;
  if (window.showSaveFilePicker) {
    try {
      if (!d.handle || !d.handle.createWritable || as) {
        d.handle = await window.showSaveFilePicker({ suggestedName: d.name, ...(linked ? { startIn: linked.handle } : {}) });
      }
      const w = await d.handle.createWritable();
      await w.write(d.text);
      await w.close();
      d.name = d.handle.name;
      select(current);
      return;
    } catch (e) { if (e.name === 'AbortError') return; d.handle = null; }
  }
  download(d.name, new Blob([d.text], { type: 'text/plain' }));
}
$('#openInput').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) openDoc(f.name, await f.text());
  e.target.value = '';
};

/* ---------------- plots ---------------- */
let plots = [], plotIndex = -1, drawing = null, deviceSize = '';
async function setDevice() {
  const area = $('#plotArea');
  // keep labels readable even when the pane is small
  const w = Math.round(Math.min(900, Math.max(480, area.clientWidth || 504)));
  const h = Math.round(Math.min(700, Math.max(320, area.clientHeight || 432)));
  if (`${w}x${h}` === deviceSize) return;
  deviceSize = `${w}x${h}`;
  await webR.evalRVoid(`options(device = function(...) webr::canvas(width = ${w}, height = ${h}))`, { captureGraphics: false });
}
function onCanvas(data) {
  if (data.event === 'canvasNewPage') {
    drawing = el('canvas');
    drawing.fresh = true;
    plots.push(drawing);
    if (plots.length > 40) plots.shift();
    plotIndex = plots.length - 1;
  } else if (data.event === 'canvasImage' && drawing) {
    const img = data.image;
    if (drawing.fresh) { drawing.width = img.width; drawing.height = img.height; drawing.fresh = false; }
    drawing.getContext('2d').drawImage(img, 0, 0);
    const i = plots.indexOf(drawing);
    if (i >= 0) plotIndex = i;
    showTab('out', 'plots');
    showPlot();
  }
}
function showPlot() {
  const area = $('#plotArea');
  if (plots[plotIndex]) area.replaceChildren(plots[plotIndex]);
  else area.replaceChildren(el('div', { className: 'empty', textContent: 'No plots yet' }));
  $('#plotCount').textContent = plots.length ? `${plotIndex + 1} of ${plots.length}` : '';
}
function zoomPlot() {
  const p = plots[plotIndex];
  if (!p) return;
  const copy = el('canvas', { width: p.width, height: p.height });
  copy.getContext('2d').drawImage(p, 0, 0);
  openDialog(copy);
}
function exportPlot() {
  const p = plots[plotIndex];
  if (!p) return;
  const c = el('canvas', { width: p.width, height: p.height });
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(p, 0, 0);
  c.toBlob((b) => download(`Rplot${plotIndex + 1}.png`, b));
}

/* ---------------- help ---------------- */
// the course commands, used by both the Help tab and the Code Sheet popup
function courseCommands(box, picked) {
  box.replaceChildren(el('p', { textContent: 'Higher Applications of Mathematics – R commands. Click one to put it in the console.' }));
  for (const [title, items] of HELP) {
    box.append(el('h3', { textContent: title }));
    for (const [cmd, what] of items) {
      box.append(el('code', { textContent: cmd, onclick: () => { picked?.(); input.value = cmd; input.focus(); } }), el('p', { textContent: what }));
    }
  }
  return box;
}
const showHelp = () => courseCommands($('#helpArea'));
function codeSheet() {
  openDialog(courseCommands(el('div', { className: 'help sheet' }), () => $('#dialog').close()));
  $('.sheet').scrollTop = 0;
}

/* ---------------- menus, tabs, splitters ---------------- */
function openDialog(node) {
  $('#dialogBody').replaceChildren(node);
  $('#dialog').showModal();
}
function showTab(group, name) {
  const bar = $(`.tabs[data-group="${group}"]`);
  bar.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
  bar.parentElement.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
}
$$('.tabs[data-group] .tab').forEach((t) => { t.onclick = () => showTab(t.closest('.tabs').dataset.group, t.dataset.tab); });

async function clearEnv(ask) {
  if (needIdle() || (ask && !confirm('Remove all objects from the environment?'))) return;
  await webR.evalRVoid('rm(list = ls(globalenv(), all.names = TRUE), envir = globalenv())');
  refresh();
}
async function restart() {
  if (needIdle() || !confirm('Restart R? Your variables and plots will be cleared. Scripts and files are kept.')) return;
  await webR.evalRVoid(`local({
    keep <- c(".GlobalEnv", "Autoloads", "tools:webr", paste0("package:", c("base", "stats", "graphics", "grDevices", "utils", "datasets", "methods")))
    for (s in setdiff(search(), keep)) try(detach(s, character.only = TRUE), silent = TRUE)
    rm(list = ls(globalenv(), all.names = TRUE), envir = globalenv())
    graphics.off()
  })`, { captureGraphics: false });
  plots = []; plotIndex = -1; drawing = null; showPlot();
  output.replaceChildren();
  print('Restarting R session...', 'tip');
  refresh();
}

// a new project is a completely fresh start: forget open scripts, then reload R and the page
function newProject() {
  if (!confirm('Start a new project? Variables, plots, history and open scripts will be cleared. Save any script you want to keep first.')) return;
  store.set('hchs-rstudio-docs', '[]');
  location.reload();
}

const commands = {
  newProject,
  codeSheet,
  new: () => { openDoc(); code.focus(); },
  open: () => $('#openInput').click(),
  save: () => save(false),
  saveAs: () => save(true),
  run: runSelection,
  source: () => { if (sourceOpen() && !docs[current].data) run(code.value); },
  focusSource,
  focusHelp: () => { showTab('out', 'help'); $('#helpArea').focus(); },
  clearConsole: () => output.replaceChildren(),
  chooseDir: chooseDirectory,
  setWdFiles: () => { if (!needIdle()) setWorkingDirectory(filesDir); },
  restart,
  clearEnv: () => clearEnv(true),
  zoomPlot,
  exportPlot,
  prevPlot: () => { if (plotIndex > 0) { plotIndex--; showPlot(); } showTab('out', 'plots'); },
  nextPlot: () => { if (plotIndex < plots.length - 1) { plotIndex++; showPlot(); } showTab('out', 'plots'); },
  removePlot: () => { plots.splice(plotIndex, 1); plotIndex = Math.min(plotIndex, plots.length - 1); showPlot(); },
  clearPlots: () => { plots = []; plotIndex = -1; showPlot(); },
  help: () => { showHelp(); showTab('out', 'help'); },
  about: () => openDialog(el('div', {}, el('h3', { textContent: 'HCHS RStudio' }),
    el('p', { textContent: 'R running entirely in your browser (webR). Your files are never uploaded anywhere.' }),
    el('p', { textContent: 'Choosing a directory gives R a copy of the files. Files that R writes are not saved back to your computer: click them in the Files pane to open or download them.' }),
    el('p', { textContent: 'If R gets stuck in an endless loop, reload the page. A school project, not affiliated with Posit, the makers of RStudio.' })))
};

const MENUS = {
  File: [['New R Script', 'new'], ['New Project…', 'newProject'], ['Open File…', 'open'], null, ['Save', 'save', 'Ctrl+S'], ['Save As…', 'saveAs']],
  Edit: [['Clear Console', 'clearConsole', 'Ctrl+L']],
  Code: [['Run Selected Line(s)', 'run', 'Ctrl/Alt+Enter'], ['Source', 'source', 'Ctrl+Shift+S']],
  View: [['Move Focus to Source', 'focusSource'], ['Move Focus to Help', 'focusHelp']],
  Plots: [['Previous Plot', 'prevPlot'], ['Next Plot', 'nextPlot'], ['Zoom', 'zoomPlot'], ['Export as PNG', 'exportPlot'], null, ['Clear All', 'clearPlots']],
  Session: [['Restart R', 'restart'], null, ['Set Working Directory', [['To Files Pane Location', 'setWdFiles'], ['Choose Directory…', 'chooseDir', 'Ctrl+Shift+H']]], null, ['Clear Workspace…', 'clearEnv']],
  Help: [['Course R Commands', 'help'], ['About', 'about']]
};
const closeMenus = () => $$('.menu.open').forEach((m) => m.classList.remove('open'));
function items(list) {
  return el('div', { className: 'drop' }, ...list.map((it) => {
    if (!it) return el('hr');
    const [label, action, key] = it;
    if (Array.isArray(action)) {
      return el('div', { className: 'sm' }, el('button', {}, el('span', { textContent: label }), el('span', { textContent: '▸' })), items(action));
    }
    return el('button', { onclick: () => { closeMenus(); document.activeElement.blur(); commands[action](); } }, el('span', { textContent: label }), el('kbd', { textContent: key || '' }));
  }));
}
for (const [name, list] of Object.entries(MENUS)) {
  const top = el('button', { textContent: name });
  const menu = el('div', { className: 'menu' }, top, items(list));
  top.onclick = () => { const open = menu.classList.contains('open'); closeMenus(); menu.classList.toggle('open', !open); };
  top.onmouseenter = () => { if ($('.menu.open')) { closeMenus(); menu.classList.add('open'); } };
  $('#menus').append(menu);
}
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) closeMenus(); });
$$('[data-cmd]').forEach((b) => { b.onclick = () => commands[b.dataset.cmd](); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenus();
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'Enter' && document.activeElement === code) {
    e.preventDefault();
    commands.run();
    return;
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  let cmd;
  if (k === 's') cmd = e.shiftKey ? 'source' : 'save';
  else if (k === 'h' && e.shiftKey) cmd = 'chooseDir';
  else if (k === 'l' && !e.shiftKey) cmd = 'clearConsole';
  else if (k === 'enter' && document.activeElement === code) cmd = 'run';
  if (cmd) { e.preventDefault(); commands[cmd](); }
});

$$('.split').forEach((s) => {
  s.onpointerdown = (e) => {
    s.setPointerCapture(e.pointerId);
    const parent = s.parentElement, box = parent.getBoundingClientRect(), vertical = s.classList.contains('v');
    s.onpointermove = (m) => {
      const pct = vertical ? (m.clientX - box.left) / box.width : (m.clientY - box.top) / box.height;
      parent.style.setProperty(vertical ? '--colw' : '--rowh', `${Math.min(80, Math.max(20, pct * 100))}%`);
    };
    s.onpointerup = () => { s.onpointermove = null; };
  };
});

/* ---------------- start ---------------- */
if (docs.length) select(0);
showSource(false);
showHelp();
showPlot();
setBusy(true);
print('Loading R… the first visit downloads about 30 MB, so give it a moment.', 'tip');
try {
  await webR.init();
  // show ?help pages as plain text in the console (there is no external pager in a browser)
  await webR.evalRVoid(`local({
    tools::Rd2txt_options(underline_titles = FALSE)
    options(width = 80, help_type = "text", pager = function(files, ...) for (f in files) cat(readLines(f, warn = FALSE), sep = "\\n"))
  })`, { captureGraphics: false });
  await setDevice();
  ready = true;
  input.disabled = false;
  print(`R ${webR.versionR} is running in your browser. Type a command below, or use View > Move Focus to Source to write a script.`);
  readLoop();
} catch (e) {
  print('R could not start: ' + e.message + '\nTry reloading the page in an up-to-date Chrome or Edge.', 'err');
}
