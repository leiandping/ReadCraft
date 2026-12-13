import {native} from './bridge.js';
import {decorate,icon} from './icons.js';
import {initControls} from './controls.js';
import {createPreview} from './preview.js';
import {parseArticle,parsePublication,cacheImages} from './extract.js';
import {preparePrint} from './layout.js';
import {fromEditor,toEditor,clean,words,uniqueId,summarize,plain,sectionOf} from './article.js';
import * as library from './storage.js';

const $ = id => document.getElementById(id);
const app = $('app');
let items = [], current = null, editing = null, sort = 'created', theme = 'light', layout;
let favoritesOnly = false, loading = null, printing = false, openId = 0;
let toastTimer, refreshTimer;
const refresh = createPreview(error,message=>notice('部分图片无法显示',message));
const run = f => (...args)=>Promise.resolve().then(()=>f(...args)).catch(error);
function el(tag,cls='',text='') {
  const b = document.createElement(tag);
  b.className = cls;
  b.textContent = text;
  return b;
}
function toast(message,over=2700) {
  const box = $('toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>box.hidden = true,over);
}
function notice(title,message,button='知道了',action=null,danger=false) {
  $('noticeTitle').textContent = title;
  $('noticeText').textContent = message;
  $('accept').textContent = button;
  $('accept').className = 'btn '+(danger?'danger':'primary');
  $('dismissNotice').hidden = !action;
  $('accept').onclick = run(async ()=>{
    $('notice').close();
    if (action) await action();
  });
  if (!$('notice').open) $('notice').showModal();
  if (danger) $('dismissNotice').focus();
  else $('accept').focus();
}
function error(e) {
  console.error(e);
  notice('操作未完成',e.message || String(e));
}
function progress(text,canCancel=false) {
  $('progressText').textContent = text;
  $('cancel').hidden = !canCancel;
  $('progress').hidden = !text;
}
function closeMenu() {
  $('menu').hidden = true;
  document.querySelectorAll('[aria-expanded=true]').forEach(b=>b.setAttribute('aria-expanded','false'));
}
function menu(trigger,choices,coords) {
  if (trigger.getAttribute('aria-expanded') === 'true') return closeMenu();
  closeMenu();
  const panel = $('menu');
  panel.replaceChildren();
  for (const [name,label,action,style] of choices) {
    const button = el('button',style);
    button.append(icon(name,16),document.createTextNode(label));
    if (style === 'selected') button.append(icon('check',15));
    button.onclick = run(()=>{ closeMenu(); return action(); });
    panel.append(button);
  }
  panel.hidden = false;
  trigger.setAttribute('aria-expanded','true');
  const bounds = trigger.getBoundingClientRect();
  panel.style.top = Math.max(8,Math.min(coords?.y ?? (bounds.bottom+6),innerHeight-panel.offsetHeight-8))+'px';
  panel.style.left = Math.max(8,Math.min(coords?.x ?? (bounds.right-panel.offsetWidth),innerWidth-panel.offsetWidth-8))+'px';
}
function saveOptions() {
  return library.setSettings({theme,layout,sort,selected:current?.id}).catch(e=>{
    $('localStatus').textContent = '本地保存失败';
    error(e);
  });
}
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  $('theme').replaceChildren(icon(theme==='light'?'moon':'sun',20));
  $('theme').title = theme==='light'?'切换到深色模式':'切换到浅色模式';
  native('theme',theme).catch(()=>{});
}
function updateActions() {
  const disabled = !current || printing;
  for (const id of ['edit','star','more','export']) $(id).disabled = disabled;
  $('paste').disabled = printing;
  $('export').disabled = disabled || !!loading;
  $('fetch').disabled = !!loading || printing;
  $('moreExport').disabled = !items.length || printing || !!loading;
  $('star').classList.toggle('marked',!!current?.favorite);
  $('star').title = current?.favorite ? '取消收藏' : '收藏本文';
}
function rowDate(a) {
  const date = a.date || new Date(a.created).toLocaleDateString('sv-SE');
  return date.slice(5,7).replace(/^0/,'') + ' 月 ' + date.slice(8,10).replace(/^0/,'') + ' 日';
}
function sorted() {
  return [...items].sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,'en'):
    sort==='oldest'?a.created-b.created:sort==='opened'?b.opened-a.opened:b.created-a.created);
}
function list() {
  $('allCount').textContent = items.length;
  $('favCount').textContent = items.filter(a=>a.favorite).length;
  $('all').classList.toggle('active',!favoritesOnly);
  $('favorites').classList.toggle('active',favoritesOnly);
  $('listTitle').textContent = favoritesOnly ? '收藏列表' : '历史记录';
  const query = $('search').value.trim().toLocaleLowerCase();
  const matches = sorted().filter(a=>(!favoritesOnly || a.favorite) && (!query || a.search.includes(query) ||
    a.category?.toLowerCase().includes(query)));
  const panel = $('list');
  panel.replaceChildren();
  for (const a of matches) {
    const row = el('div','row');
    const entry = el('button','article'+(current?.id===a.id?' current':''));
    entry.title = a.title + '\n' + [a.author,a.source,a.date].filter(Boolean).join(' · ');
    const caption = el('span','meta');
    const mark = el('span','mark '+(a.icon || ''));
    mark.append(icon(a.icon || (a.url?'web':'files'),14));
    caption.append(mark,el('span','source',a.category || a.source || (a.url?'网页文章':'手动录入')),el('span','dot'),el('span','date',rowDate(a)));
    entry.append(el('span','title',a.title),caption);
    entry.onclick = run(()=>openItem(a));
    const star = el('button','rowStar square'+(a.favorite?' marked':''));
    star.title = a.favorite?'取消收藏':'收藏文章';
    star.append(icon('star',15));
    star.onclick = run(()=>toggle(a));
    row.oncontextmenu = event=>{
      event.preventDefault();
      menu(entry,articleActions(a),{x:event.clientX,y:event.clientY});
    };
    row.append(entry,star);
    panel.append(row);
  }
  if (!matches.length) {
    const message = el('div','',query?'未找到匹配的文章':favoritesOnly?'还没有收藏的文章':'还没有历史记录');
    message.id = 'noResults';
    panel.append(message);
  }
  updateActions();
}
function filterFavorites(only=false) {
  favoritesOnly = only;
  $('search').value = '';
  list();
  $('list').scrollTop = 0;
}
async function openItem(summary,touch=true) {
  const id = ++openId;
  const a = summary ? await library.articleFor(summary) : null;
  if (id !== openId) return;
  if (touch && a) {
    summary.opened = a.opened = Date.now();
    await library.updateSummary(summary);
  }
  if (id !== openId) return;
  current = a;
  list();
  if (innerWidth<=875) app.classList.add('compact');
  await Promise.all([saveOptions(),refresh(current,layout,true)]);
}
async function toggle(a) {
  const entry = items.find(b=>b.id===a.id);
  if (!entry) return;
  const next = {...entry,favorite:!entry.favorite};
  await library.updateSummary(next);
  Object.assign(entry,next);
  if (current?.id === entry.id) current.favorite = next.favorite;
  list();
}
async function persist(a) {
  await library.save(a);
  const summary = summarize(a);
  items = [summary,...items.filter(b=>b.id!==summary.id)];
  favoritesOnly = false;
  $('search').value = '';
  await openItem(summary,false);
  $('list').querySelector('.current')?.scrollIntoView({block:'nearest'});
}
function removeItem(summary) {
  notice('删除文章','确定从本机删除《'+summary.title+'》及其保存的图片吗？此操作无法撤销。','删除',async()=>{
    await library.remove(summary.id);
    items = items.filter(b=>b.id!==summary.id);
    if (summary.id === current?.id) await openItem(sorted()[0] || null,false);
    else list();
    toast('已删除文章');
  },true);
}
function articleActions(a) {
  return [
    ['pen','编辑正文',async ()=>openEditor(await library.articleFor(a))],
    ['star',a.favorite?'取消收藏':'收藏文章',()=>toggle(a)],
    ['info','文章信息',()=>notice('文章信息',[a.title,
      [a.author,a.source,sectionOf(a),a.issue,a.date].filter(Boolean).join(' · '),a.words+' 词',a.url,
      a.imageErrors?.length?'未保存的图片\n'+a.imageErrors.join('\n'):''].filter(Boolean).join('\n\n'))],
    ['export','导出 PDF',()=>exportPDF([a])],
    ['trash','删除文章',()=>removeItem(a),'warn']
  ];
}

async function extract() {
  if (loading || printing) return;
  let url = $('url').value.trim();
  const originalInput = url;
  if (!url) { $('url').focus(); toast('请先输入英文文章链接'); return; }
  if (!/^[a-z][a-z\d+.-]*:/i.test(url)) url = 'https://'+url;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error();
  } catch {
    notice('链接无效','请输入完整的 HTTP 或 HTTPS 文章链接。','粘贴正文',()=>openEditor());
    return;
  }
  const controller = new AbortController();
  const signal = controller.signal;
  loading = controller;
  updateActions();
  progress('正在获取网页…',true);
  try {
    const response = await native('fetch',url);
    if (signal.aborted) return;
    const a = parseArticle(response.html,response.url);
    progress('正在保存封面和插图…',true);
    const missing = await cacheImages(a,signal,(done,total)=>progress('正在保存封面和插图　'+done+' / '+total,true));
    if (signal.aborted) return;
    const now = Date.now();
    await persist({...a,id:uniqueId(),created:now,opened:now,favorite:false});
    if ($('url').value.trim() === originalInput) $('url').value = '';
    $('clearUrl').hidden = !$('url').value;
    if (missing) notice('正文已保存，部分图片加载失败',a.imageErrors.join('\n')+
      '\n\n预览与 PDF 仅包含已缓存的图片。可检查网络后重新提取，或在“文章信息”中查看失败详情。');
    else toast('文章已保存到本机',3800);
  } catch(e) {
    if (!signal.aborted) notice('未能提取文章',e.message+'\n\n可将你有权使用的文章内容粘贴到编辑器。','粘贴正文',()=>openEditor());
  } finally {
    loading = null;
    progress('');
    updateActions();
  }
}

function countInput() {
  $('editCount').textContent = words({blocks:fromEditor($('body').value,editing?.blocks)})+' 词';
}
const metadataFields = ['author','source','date','section','issue'];
const field = name => $('editForm').elements.namedItem(name);
let editSession = 0;
function openEditor(a=null) {
  editSession++;
  editing = a;
  $('editorTitle').textContent = a ? '编辑正文' : '粘贴正文';
  $('articleTitle').value = a?.title || '';
  for (const name of metadataFields) field(name).value = a?.[name] || '';
  if (a) field('section').value = sectionOf(a);
  $('fillPublication').hidden = !a?.url;
  $('fillPublication').disabled = false;
  $('fillPublication').textContent = '从原文补全';
  $('body').value = a ? toEditor(a.blocks) : '';
  $('body').setSelectionRange(0,0);
  $('body').setCustomValidity('');
  $('editHint').textContent = a?.blocks.some(b=>b.kind==='image') ?
    '用 ![说明](image:编号) 标记图片。封面固定在标题下方，插图可整行移动，删除标记将移除图片。' :
    '换行分段。使用 ## 标记小标题、**加粗** 或 *斜体*。';
  countInput();
  $('editor').showModal();
  $('editor').scrollTop = 0;
  $(a?'body':'articleTitle').focus();
}

// Fetch only on request. Never replace a saved article or an in-progress edit.
async function fillPublication() {
  const session = editSession;
  const active = () => session === editSession && $('editor').open;
  const button = $('fillPublication');
  if (!editing?.url || button.disabled) return;
  button.disabled = true;
  button.textContent = '正在读取…';
  try {
    const page = await native('fetch',editing.url);
    if (!active()) return;
    let count = 0;
    for (const [name,value] of Object.entries(parsePublication(page.html))) {
      if (value && !field(name).value.trim()) {
        field(name).value = value;
        count++;
      }
    }
    if (!count) notice('没有可补全的信息','原文没有提供更多期刊信息。可手动填写栏目和刊期，已有内容已保留。');
  } catch(e) {
    if (active()) notice('未能补全期刊信息',e.message+'\n可手动填写栏目和刊期。');
  } finally {
    if (active()) {
      button.disabled = false;
      button.textContent = '从原文补全';
    }
  }
}

async function saveEditor() {
  const text = $('body').value;
  const blocks = editing && text===toEditor(editing.blocks) ? editing.blocks : fromEditor(text,editing?.blocks);
  if (!blocks.some(b=>b.kind!=='image' && plain(b).trim())) {
    $('body').setCustomValidity('请输入正文内容。');$('body').reportValidity();return;
  }
  const first = plain(blocks.find(b=>b.kind!=='image'));
  const title = clean($('articleTitle').value) || (first.length>80?first.slice(0,77)+'…':first);
  if (!$('articleTitle').value.trim() && first === title && !/[.!?。？！]$/.test(first) &&
      blocks.filter(b=>b.kind!=='image').length>1)
    blocks.splice(blocks.findIndex(b=>b.kind!=='image'),1);
  const now = Date.now();
  const metadata = Object.fromEntries(metadataFields.map(name=>[name,clean(field(name).value)]));
  const article = {...(editing || {id:uniqueId(),created:now,url:'',favorite:false}),opened:now,title,...metadata,blocks};
  $('saveEdit').disabled = true;
  try {
    await persist(article);
    $('editor').close(); toast('已保存文章');
  } finally { $('saveEdit').disabled = false; }
}
function markup(mark) {
  const area = $('body');
  let start = area.selectionStart,end = area.selectionEnd;
  if (mark==='## ') {
    start = area.value.lastIndexOf('\n',start-1)+1;
    area.setRangeText(mark,start,start,'end');
  } else {
    area.setRangeText(mark+area.value.slice(start,end)+mark,start,end,'select');
    area.setSelectionRange(start+mark.length,end+mark.length);
  }
  area.focus();
  countInput();
}

async function exportPDF(summaries) {
  if (loading) {toast('请等待文章提取完成再导出');return;}
  if (!summaries.length || printing) return;
  printing = true;
  updateActions();
  progress('正在排版并生成 PDF…');
  app.inert = true;
  try {
    const articles = await Promise.all(summaries.map(a=>library.articleFor(a)));
    const pages = await preparePrint(articles,{...layout});
    const title = articles.length===1 ? articles[0].title : 'ReadCraft 合集 - '+articles[0].title;
    const result = await native('export',title);
    if (!result.cancelled) toast('已导出 '+pages+' 页　'+result.file,4200);
  } catch(e) { error(e); }
  finally {
    app.inert = false;
    $('print').replaceChildren();
    progress('');
    printing = false;
    updateActions();
  }
}

function openMerge() {
  if (items.length<2) {toast('请先添加至少两篇文章');return;}
  const order = sorted();
  const selection = new Set(current?[current.id]:[]);
  function redraw() {
    const parent = $('mergeList');
    const scroll = parent.scrollTop;
    parent.replaceChildren();
    $('selectedCount').textContent = '已选 '+selection.size+' 篇';
    $('selectAll').checked = selection.size===items.length;
    $('selectAll').indeterminate = selection.size>0 && selection.size<items.length;
    $('confirmMerge').disabled = selection.size<2;
    order.forEach((a,i)=>{
      const row = el('div');
      const label = el('label');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selection.has(a.id);
      checkbox.onchange = ()=>{
        if (checkbox.checked) selection.add(a.id); else selection.delete(a.id);
        redraw();
      };
      label.append(checkbox,document.createTextNode(a.title));
      row.append(label);
      for (const delta of [-1,1]) {
        const button = el('button','square');
        button.append(icon(delta<0?'up':'down',16));
        button.title = delta<0?'上移':'下移';
        button.disabled = !order[i+delta];
        button.onclick = ()=>{
          [order[i+delta],order[i]] = [a,order[i+delta]];
          redraw();
        };
        row.append(button);
      }
      parent.append(row);
    });
    parent.scrollTop = scroll;
  }
  $('selectAll').onchange = ()=>{
    selection.clear();
    if ($('selectAll').checked) order.forEach(a=>selection.add(a.id));
    redraw();
  };
  $('confirmMerge').onclick = run(async ()=>{
    $('merge').close();
    await exportPDF(order.filter(a=>selection.has(a.id)));
  });
  redraw();
  $('merge').showModal();
}

function register() {
  $('theme').onclick = ()=>{theme = theme==='light'?'dark':'light';applyTheme();saveOptions();};
  $('url').oninput = ()=>$('clearUrl').hidden = !$('url').value;
  $('clearUrl').onclick = ()=>{$('url').value='';$('url').focus();$('clearUrl').hidden=true;};
  $('urlForm').onsubmit = e=>{ e.preventDefault();run(extract)(); };
  $('cancel').onclick = run(async ()=>{loading?.abort();await native('cancel');});
  $('all').onclick = ()=>filterFavorites();
  $('favorites').onclick = ()=>filterFavorites(true);
  $('search').oninput = list;
  $('panel').onclick = ()=>app.classList.toggle('compact');
  $('mobileStyle').onclick = ()=>$('typeset').classList.toggle('visible');
  $('hideStyle').onclick = ()=>$('typeset').classList.remove('visible');
  $('sort').onclick = ()=>menu($('sort'),[
    ['created','最近添加'],['opened','最近阅读'],['oldest','最早添加'],['title','按标题排序']
  ].map(([key,label])=>[key==='oldest'?'sortUp':'sort',label,()=>{sort=key;saveOptions();list();},key===sort?'selected':'']));
  $('star').onclick = run(()=>toggle(current));
  $('more').onclick = ()=>menu($('more'),articleActions(current));
  $('edit').onclick = ()=>openEditor(current);
  $('paste').onclick = $('addFirst').onclick = ()=>openEditor();
  $('fillPublication').onclick = run(fillPublication);
  $('body').oninput = ()=>{$('body').setCustomValidity('');countInput();};
  document.querySelectorAll('[data-mark]').forEach(b=>b.onclick=()=>markup(b.dataset.mark));
  $('editForm').onsubmit = e=>{e.preventDefault();run(saveEditor)();};
  document.querySelectorAll('.dismiss').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  $('export').onclick = run(()=>exportPDF([current]));
  $('moreExport').onclick = ()=>menu($('moreExport'),[
    ['export','导出当前文章',()=>exportPDF([current])],['merge','合并导出 PDF…',openMerge]
  ]);
  $('help').onclick = run(async ()=>notice('ReadCraft V1.0.0',
    '在顶部粘贴文章链接，按 Enter 开始提取。遇到需要登录、订阅或动态加载的页面，请粘贴你有权使用的正文。\n\n'+
    'Ctrl + L　输入网址\nCtrl + K　搜索文章、作者或正文\nCtrl + N　粘贴正文\nCtrl + E　编辑当前文章\nCtrl + P　导出 PDF\nCtrl + 滚轮　缩放预览\n\n'+
    '期刊页眉显示刊名、栏目及刊期，未填写刊期时使用发布日期。可在“编辑正文”中手动填写，或点击“从原文补全”。\n\n'+
    '右键单击文章可查看信息或删除。点击导出按钮右侧的箭头可合并多篇文章。缩放不改变 A4 打印尺寸。\n\n'+
    '当前文章库目录（含图片和设置）\n'+await native('profilePath')+'\n\n'+
    '分享时只发送 ReadCraft.exe。备份前请退出程序，复制整个文章库目录。\n\n'+
    '内含 Mozilla Readability 0.6.0 和 Microsoft WebView2 SDK 1.0.3537.50。',
    '第三方许可',async()=>notice('第三方许可',await native('licenses'))));
  document.addEventListener('pointerdown',e=>{
    if (!e.target.closest('#menu,[aria-expanded=true]')) closeMenu();
    if (!e.target.closest('#typeset,#mobileStyle')) $('typeset').classList.remove('visible');
  });
  window.addEventListener('resize',closeMenu);
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape') { closeMenu();$('typeset').classList.remove('visible'); }
    if (document.querySelector('dialog[open]') || printing) return;
    if (!e.ctrlKey) return;
    const key = e.key.toLowerCase();
    if (!['k','l','e','p','n'].includes(key)) return;
    e.preventDefault();
    if (key==='k') {app.classList.remove('compact');$('search').select();$('search').focus();}
    if (key==='l') {$('url').select();$('url').focus();}
    if (key==='n') openEditor();
    if (key==='e' && current) openEditor(current);
    if (key==='p' && current) run(()=>exportPDF([current]))();
  });
  if (innerWidth<=875) app.classList.add('compact');
}

async function init() {
  decorate();
  await library.initLibrary();
  const settings = await library.getSettings() || {};
  theme = settings.theme || theme;
  sort = settings.sort || sort;
  applyTheme();
  layout = initControls(settings.layout,(s,reset)=>{
    saveOptions();
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(()=>refresh(current,s),55);
    if (reset) toast('已恢复默认排版');
  });
  register();
  items = await library.catalog();
  await openItem(items.find(a=>a.id===settings.selected) || sorted()[0] || null,false);
  document.documentElement.dataset.ready = 'true';
}

export const ready = init();
ready.catch(error);
