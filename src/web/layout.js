import {plain, fullDate, sectionOf} from './article.js';
import {decodeImage} from './image-cache.js';

export const defaults = Object.freeze({
  font:'Times New Roman', size:14, title:20, leading:1.8, tracking:0, spacing:12,
  margin:2.54, indent:0, align:'left', cover:true, illustrations:true, captions:true, credits:true,
  author:true, date:true, source:true, journalHeader:true,
  pageNumbers:true, paragraphNumbers:false
});
export function normalizeLayout(settings={}) {
  const {images,...rest} = settings;
  const result = {...defaults,...rest};
  if (typeof images === 'boolean') result.cover = result.illustrations = images;
  return result;
}
export const fonts = ['Times New Roman','Georgia','Garamond','Arial','Palatino'];
export const width = 210 * 96 / 25.4, height = 297 * 96 / 25.4;
function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function stylePage(page,s) {
  const family = fonts.includes(s.font) ? s.font : fonts[0];
  const css = {
    font: family === 'Palatino' ? '"Palatino Linotype",Palatino,serif' : '"' + family + '","Times New Roman",serif',
    'body-size':s.size+'pt','title-size':s.title+'pt',leading:s.leading, tracking:s.tracking+'pt',
    space:s.spacing+'pt', edge:s.margin+'cm',indent:s.indent+'em',alignment:s.align
  };
  for (const [key,value] of Object.entries(css)) page.style.setProperty('--'+key,value);
}

function headline(a,s) {
  const top = node('header','headline');
  top.append(node('h1','',a.title));
  const parts = [s.author && a.author, s.source && a.source, s.date && fullDate(a.date)].filter(Boolean);
  if (parts.length) {
    const meta = node('div','byline');
    for (const value of parts) meta.append(node('span','',value));
    top.append(meta);
  }
  return top;
}

function publicationHeader(a,s) {
  if (!s.journalHeader || !s.source) return null;
  const section = sectionOf(a);
  if (!a.source && !section && !a.issue) return null;
  const edition = a.issue || (s.date && fullDate(a.date,'short'));
  const line = node('div','journal-header');
  const fields = [a.source,section,edition].filter(Boolean);
  const seen = new Set();
  for (const field of fields) {
    const key = field.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (line.childElementCount) line.append(node('span','separator',' · '));
    line.append(node('span','',field));
  }
  line.title = line.textContent;
  return line;
}

function fillParagraph(el, block, start, end, number) {
  el.replaceChildren();
  el.classList.toggle('continuation', start > 0);
  if (number && !start) el.append(node('span','index','[' + number + ']'));
  let position = 0;
  for (const run of block.runs) {
    const limit = position + run.text.length;
    if (start < limit && end > position) {
      let text = document.createTextNode(run.text.slice(Math.max(0,start-position),end-position));
      for (const tag of [run.italic && 'em',run.bold && 'strong']) {
        if (tag) {
          const wrapper = document.createElement(tag);
          wrapper.append(text);
          text = wrapper;
        }
      }
      el.append(text);
    }
    position = limit;
    if (position >= end) break;
  }
}

// Use the actual renderer to find the final word that fits. Very long tokens
// use Unicode code point boundaries instead of cutting a surrogate pair.
function breakAt(text, start, fits) {
  let lo = start, hi = text.length, best = start;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (fits(mid)) { best = mid; lo = mid+1; }
    else hi = mid-1;
  }
  if (best === text.length || best <= start) return best;
  let boundary = best;
  while (boundary > start && !/\s/.test(text[boundary-1])) boundary--;
  if (boundary > start && best-boundary < 85) return boundary;
  return /[\ud800-\udbff]/.test(text[best-1]) ? best-1 : best;
}

async function loadPictures(articles,s,onWarning) {
  const pictures = new Map();
  const errors = [];
  for (const a of articles) {
    let number = 0;
    for (const b of a.blocks) {
      if (b.kind!=='image' || pictures.has(b)) continue;
      const hero = b.role==='hero';
      if (hero ? !s.cover : !s.illustrations) continue;
      const label = hero?'文章封面':'正文插图 '+(++number);
      try { pictures.set(b,await decodeImage(b.src,b.alt)); }
      catch (e) { errors.push('《'+a.title+'》'+label+'：'+e.message); }
    }
  }
  if (errors.length) {
    const msg = errors.join('\n')+'\n本地缓存不可用，请重新提取文章，或关闭对应图片开关。';
    if (onWarning) onWarning(msg);
    else throw new Error(msg);
  }
  return pictures;
}

export async function paginate(articles, settings, isStale = () => false, onWarning) {
  const s = normalizeLayout(settings);
  const pictures = await loadPictures(articles,s,onWarning);
  await document.fonts.ready;
  if (isStale()) return [];
  const stage = document.getElementById('measure');
  const result = [];
  let content, bottom, header;
  const line = s.size * 96/72 * s.leading;
  const gap = s.spacing * 96/72;
  const room = () => bottom - (content.lastElementChild || content).getBoundingClientRect()[content.lastElementChild ? 'bottom' : 'top'];

  function newPage() {
    if (result.length >= 600) throw new Error('超过 600 页，请缩小字号或分批导出。');
    const page = node('section','paper');
    stylePage(page,s);
    if (header) page.append(header.cloneNode(true));
    content = node('div','content');
    page.append(content);
    if (s.pageNumbers) page.append(node('div','folio',String(result.length+1)));
    stage.append(page);
    result.push(page);
    bottom = content.getBoundingClientRect().bottom - 1;
  }

  function addText(block,number) {
    const text = plain(block);
    const isHeading = block.kind === 'heading';
    let start = 0;
    while (start < text.length) {
      const el = node(isHeading ? 'h2' : 'p', block.kind === 'p' ? 'para' : block.kind);
      const previous = content.lastElementChild;
      content.append(el);
      const draw = end => {
        fillParagraph(el,block,start,end,number);
        return el.getBoundingClientRect();
      };
      const full = draw(text.length);
      if (full.bottom <= bottom) {
        if (isHeading && previous && bottom-full.bottom < Math.min(12,gap) + 2*line) {
          el.remove(); newPage(); continue;
        }
        break;
      }
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      if (previous && (bottom-full.top < lineHeight*1.96 || isHeading)) {
        el.remove(); newPage(); continue;
      }
      let cut = breakAt(text,start,end => draw(end).bottom <= bottom);
      // Avoid a single last line on the next page.
      if (cut > start && full.bottom-bottom <= lineHeight*1.05) {
        const before = breakAt(text,start,end => draw(end).bottom <= bottom-lineHeight);
        if (before > start && draw(before).height >= 1.95*lineHeight) cut = before;
        else if (previous && previous.tagName !== 'H2' && !previous.classList.contains('headline')) {
          el.remove(); newPage(); continue;
        }
      }
      if (cut <= start) throw new Error('当前版心过小，无法排入文字。请缩小字号或页边距。');
      draw(cut);
      el.classList.add('split');
      start = cut;
      while (start < text.length && /\s/.test(text[start])) start++;
      if (start < text.length) newPage();
    }
  }

  function addImage(block) {
    const source = pictures.get(block);
    const figure = node('figure',block.role==='hero'?'hero':'illustration');
    const img = source.cloneNode();
    img.style.height = '0px';
    img.style.width = '0px';
    figure.append(img);
    if (s.captions && block.caption) figure.append(node('figcaption','',block.caption));
    if (s.credits && block.credit) figure.append(node('div','credit',block.credit));
    const w = content.getBoundingClientRect().width;
    const natural = Math.min(w/source.naturalWidth,1) * source.naturalHeight;
    const ideal = Math.min(natural,content.clientHeight*.72);
    const previous = content.lastElementChild;
    content.append(figure);
    // Measure the exact caption and credit height before sizing the image.
    let maximum = room();
    if (maximum < ideal && previous && !previous.matches('h2,.headline')) {
      figure.remove(); newPage(); content.append(figure); maximum = room();
    }
    if (previous?.matches('.headline') && maximum > 2*line + Math.max(16,gap) + 120)
      maximum -= 2*line + Math.max(16,gap);
    if (maximum <= 0) throw new Error('图片说明过长，请缩短说明或调整页边距。');
    const h = Math.min(ideal,maximum);
    img.style.height = h+'px';
    img.style.width = (h*source.naturalWidth/source.naturalHeight)+'px';
  }

  try {
    for (const article of articles) {
      header = publicationHeader(article,s);
      newPage();
      const top = headline(article,s);
      content.append(top);
      let titleSize = s.title;
      while (room() < gap+2*line+8 && titleSize > 12) {
        top.firstChild.style.fontSize = (--titleSize)+'pt';
      }
      let number = 0;
      const cover = article.blocks.find(b=>b.kind==='image' && b.role==='hero' && pictures.has(b));
      if (cover) addImage(cover);
      const blocks = article.blocks.filter(b=>b.kind !== 'image' || (b.role!=='hero' && pictures.has(b)));
      for (let i=0; i<blocks.length; i++) {
        const block = blocks[i];
        if (block.kind === 'image') addImage(block);
        else {
          if (block.kind === 'p') number++;
          addText(block,block.kind === 'p' && s.paragraphNumbers ? number : 0);
        }
      }
    }
    return result;
  } finally {
    stage.replaceChildren();
  }
}

// Prepare an independent, unscaled print tree. The displayed zoom never enters the layout.
export async function preparePrint(articles, settings) {
  const target = document.getElementById('print');
  const pages = await paginate(articles,settings);
  target.replaceChildren(...pages);
  try { await Promise.all([...target.querySelectorAll('img')].map(img=>img.decode())); }
  catch { throw new Error('PDF 图片加载失败，请检查本地缓存后重新导出。'); }
  await document.fonts.ready;
  return pages.length;
}
