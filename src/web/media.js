import {clean,plain} from './article.js';

// Read only declarative article metadata, including graphs with referenced ImageObjects.
export function articleMetadata(doc) {
  const entries = [];
  for (const node of doc.querySelectorAll('script[type="application/ld+json" i]')) {
    try {
      const data = JSON.parse(node.textContent);
      for (const row of [].concat(data)) {
        if (!row || typeof row !== 'object') continue;
        entries.push(row, ...[].concat(row['@graph'] || []), ...[].concat(row.mainEntity || []));
      }
    } catch { /* Invalid publisher metadata need not break the text extraction. */ }
  }
  const schema = entries.find(row=>/article|posting|reportage/i.test(row?.['@type'])) || {};
  const breadcrumb = entries.find(row=>/BreadcrumbList/i.test(row?.['@type']))?.itemListElement;
  const refs = new Map(entries.filter(r=>r?.['@id']).map(r=>[r['@id'],r]));
  const images = [];
  for (let item of [].concat(schema.image || [])) {
    if (!item) continue;
    if (typeof item === 'string') item = refs.get(item) || {url:item};
    else if (refs.has(item['@id'])) item = {...refs.get(item['@id']),...item};
    const credit = item.creditText || item.creator?.name || item.copyrightHolder?.name;
    for (const url of [item.contentUrl,item.url,item['@id']]) {
      if (typeof url === 'string' && !url.startsWith('#')) {
        images.push({url,caption:clean(item.caption),credit:clean(credit),priority:item.representativeOfPage ? 2 : 1});
        break;
      }
    }
  }
  for (const meta of doc.querySelectorAll('meta[content]')) {
    const key = (meta.getAttribute('property') || meta.name).toLowerCase();
    if (/^(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?|image)$/.test(key))
      images.push({url:meta.content,priority:key.startsWith('og:')?1:0});
  }
  return {schema,refs,breadcrumb,images:images.sort((a,b)=>b.priority-a.priority)};
}

export function publicUrl(raw,base) {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().startsWith('#')) return '';
  try {
    const u = new URL(raw.trim(),base);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length < 8192) {
      u.hash = '';
      return u.href;
    }
  } catch {}
  return '';
}

// Keep document or asset IDs. Ignore only common size, crop and encoding parameters.
function identity(src) {
  const url = new URL(src);
  const wrapped = url.searchParams.get('url');
  if (wrapped && /\/(?:_next\/image|imageproxy|resize)\/?$/i.test(url.pathname)) {
    const raw = publicUrl(wrapped,src);
    if (raw) return canonical(new URL(raw));
  }
  return canonical(url);
}
function canonical(url) {
  for (const k of [...url.searchParams.keys()]) {
    if (/^(?:w|h|width|height|size|resize|fit|crop|auto|quality|q|dpr|fm|format|ixlib|ixid|s|utm_.*)$/i.test(k))
      url.searchParams.delete(k);
  }
  url.searchParams.sort();
  const path = url.pathname.replace(/[-_]\d{2,5}x\d{2,5}(?=\.\w+$)/i,'')
    .replace(/\/(?:w|width)[_-]\d+\//i,'/');
  return url.host + path + url.search;
}

const noise = /(?:^|[/_.\s-])(?:ads?|adverts?|advertisements?|adslot|adunit|doubleclick|adservice|sponsored|sponsorship|promo|recommend(?:ed|ation|ations)?|related(?:stories|articles)?|more-stories|outbrain|taboola|newsletter|share-buttons?|profile-pic|avatars?|headshot|author-photo|author-bio|byline|staff-portraits?|gravatar|logos?|wordmark|brandmark|masthead-logo|favicon|pixel|spacer|tracking|beacon|placeholder|transparent|blank|spinner|1x1)(?=$|[/_.\s?-])/i;
const leadMarker = /(?:^|[\s_/-])(?:hero|lead|lede|featured?|cover|primary|main-image|main-media|headliner|opener|article-image-header|image-header|article__header)(?:image|media|photo|picture)?(?:$|[\s_/-])/i;
function labels(node) {
  return ['class','id','role','data-component','data-testid','itemprop','aria-label'].map(a=>node.getAttribute(a)||'').join(' ');
}
function usableURL(raw,base) {
  const src = publicUrl(raw,base);
  if (!src) return '';
  const u = new URL(src);
  if (noise.test(u.host + u.pathname) || /\/(?:author|authors|avatars|staff-photos)\//i.test(u.pathname) ||
      /\.(?:svg|ico|html?)(?:$|[?#])/i.test(u.pathname)) return '';
  return src;
}

function variants(img,base) {
  const picture = img.closest('picture');
  const nodes = [img,...(picture ? picture.querySelectorAll('source') : [])];
  if (picture && picture!==img) nodes.push(picture);
  const options = new Map();
  function add(raw, descriptor, priority) {
    const src = usableURL(raw,base);
    if (!src) return;
    const params = new URL(src).searchParams;
    const width = parseInt(params.get('w')||params.get('width')) || 0;
    const size = descriptor?.endsWith('w') ? parseInt(descriptor) : width ||
      (descriptor?.endsWith('x') ? parseFloat(descriptor)*700 : 0);
    // A 1200 px image covers the default A4 text width at roughly 190 dpi.
    const quality = size ? (size>=1200 ? 100 - Math.min(44,(size-1200)/100) : Math.min(96,size/12)) : 72;
    const score = quality+priority;
    if (score > (options.get(src) ?? -Infinity)) options.set(src,score);
  }
  for (const node of nodes) {
    for (const key of ['data-srcset','data-lazy-srcset','data-original-set','srcset']) {
      const set = node.getAttribute(key);
      if (!set) continue;
      // Commas inside an image transformation URL are part of the URL.
      for (const choice of set.split(/(?<=\d[wx])\s*,|,\s+(?=\S)/i)) {
        const match = choice.trim().match(/^(\S+?)(?:\s+(\d+(?:\.\d+)?[wx]))?$/i);
        if (match) add(match[1],match[2],key==='srcset'?0:6);
      }
    }
    for (const key of ['data-src','data-lazy-src','data-original','data-original-src','data-image-url','data-full-src','data-hi-res-src','data-url','src']) {
      add(node.getAttribute(key),null,key==='src'?0:9);
    }
  }
  const urls = [...options.keys()].sort((a,b)=>options.get(b)-options.get(a));
  // Reserve one attempt for a publisher's original fallback when a CDN format fails.
  const direct = usableURL(img.getAttribute('src'),base);
  return [...new Set([...urls.slice(0,3),direct,...urls.slice(3,5)].filter(Boolean))];
}

const captionSelector = 'figcaption,[itemprop="caption"],[data-testid*="caption" i],[class*="caption" i],.image-description';
const creditSelector = 'cite,[itemprop="creditText"],[itemprop="copyrightHolder"],[itemprop="creator"],[class*="credit" i],[class*="copyright" i],[class*="photographer" i],[data-testid*="credit" i]';
const creditStart = /^(?:©|(?:photograph(?:y|s)?|photo|image|picture|illustration|graphic|video)(?:\s+credit)?(?:s)?\s*(?:by\b|:)|credits?[:\s]|courtesy\b|source:|getty images\b|reuters\b|associated press\b)/i;
const trailingCredit = /(?:^|\s+|\s*[|(]\s*)((?:©\s*|(?:photograph(?:y|s)?|photo|image|picture|illustration|graphic)(?:\s+credit)?s?\s*(?:by\s+|:\s*)|credits?:\s*|courtesy(?: of)?\s+|source:\s*).{2,230})\)?$/i;

function description(img,figure) {
  const attr = key=>clean(img.getAttribute(key)||figure?.getAttribute(key));
  const ref = img.ownerDocument.getElementById(img.getAttribute('aria-describedby')?.split(' ')[0] || '');
  let cap = figure?.querySelector('figcaption') || figure?.querySelector(captionSelector) || ref;
  const neighbor = (figure || img.closest('picture') || img).nextElementSibling;
  if (!cap && neighbor?.matches(captionSelector)) cap = neighbor;
  const creditNode = figure?.querySelector(creditSelector) || (neighbor?.matches(creditSelector)?neighbor:null) ||
    (cap?.nextElementSibling?.matches(creditSelector)?cap.nextElementSibling:null);
  let caption = attr('data-caption');
  let credit = clean(creditNode?.textContent) || attr('data-credit') || attr('data-photo-credit') || attr('data-copyright');
  if (cap && !cap.contains(img) && cap!==creditNode) {
    const clone = cap.cloneNode(true);
    for (const n of clone.querySelectorAll(creditSelector+',button,svg')) n.remove();
    // In editorial layouts the final italic span is often an unlabelled byline.
    const tail = [...clone.querySelectorAll('span.italic,em,i,small')].at(-1);
    if (tail) {
      const text = clean(tail.textContent);
      const full = clean(clone.textContent);
      if (text && full.endsWith(text) && text.length<=230 &&
          (creditStart.test(text) || /\sfor\s+[A-Z]|—|Getty|Reuters|Associated Press/.test(text) ||
           (text !== full && !/[.?!]$/.test(text) && text.split(/\s+/).length<14))) {
        credit ||= text;
        tail.remove();
      }
    }
    for (const br of clone.querySelectorAll('br')) br.replaceWith(' ');
    caption = clean(clone.textContent) || caption;
  }
  if (!credit && caption) {
    const split = caption.match(trailingCredit);
    if (split) {
      credit = clean(split[1]).replace(/\)$/,'');
      caption = clean(caption.slice(0,split.index)).replace(/\s*[\u2014|–-]$/,'');
    } else if (creditStart.test(caption)) {
      credit=caption; caption='';
    }
  }
  if (credit && caption.endsWith(credit)) caption = clean(caption.slice(0,-credit.length));
  for (const n of [cap,creditNode]) {
    if (n && !n.contains(img) && n.matches('figcaption,span,p,div,small,cite,em')) n.dataset.rcNote='1';
  }
  return {caption:caption.slice(0,2200),credit:credit.slice(0,600),alt:attr('alt').slice(0,600)};
}

function collectImage(img,base,author) {
  const figure = img.closest('figure') || img.closest('.wp-caption,[itemtype$="ImageObject"],[data-component="image-block"],.image-container,.article-image,.photo,.image-wrapper');
  const context = [];
  for (let n=img;n && !n.matches('main,article,body');n=n.parentElement) context.push(labels(n));
  const tags = context.join(' ');
  const alt = clean(img.getAttribute('alt'));
  const lazy = img.matches('[data-src],[data-lazy-src],[data-original],[data-srcset]') || img.closest('picture')?.querySelector('source');
  const size = parseFloat(img.getAttribute('width'));
  const small = /^\s*(?:[1-9]\d?|1[01]\d)px\s*$/.test(img.getAttribute('sizes')||'');
  if (noise.test(tags) || /banner promot|subscribe to|newsletter|advertisement|sign up to|\b(?:logo|avatar)\b/i.test(alt) ||
      (alt && author && alt.toLowerCase()===author.toLowerCase() && !figure) ||
      (small && !figure) || (size>0 && size<85 && !lazy) ||
      (!figure && /(?:^|\s)(?:rounded-full|profile-image|author-image|bio-photo|social-icon)(?:$|\s)/i.test(tags)) ||
      img.closest('a[rel~="author"],[itemprop="author"],[itemprop="publisher"],[role="navigation"],nav,aside,footer')) return null;
  const urls = variants(img,base);
  if (!urls.length) return null;
  return {urls,...description(img,figure), explicit:leadMarker.test(tags),
    priority:img.getAttribute('fetchpriority')==='high' || img.getAttribute('loading')==='eager',
    figure:!!figure,large:size>=500 || img.hasAttribute('srcset') || !!img.closest('picture')};
}

function combine(target,extra) {
  target.urls = [...new Set([...target.urls,...extra.urls])];
  for (const key of ['caption','credit','alt']) if (!target[key] && extra[key]) target[key] = extra[key];
}

function asBlock(record,role) {
  const {urls,caption='',credit='',alt=''} = record;
  return {kind:'image',role,remote:urls[0],alternatives:urls.slice(1),alt,caption,credit};
}

// The inventory is built on the original detached DOM, before Readability can
// discard or move figures. Only numeric positions are carried through its clone.
export function mediaInventory(doc,container,metadata,base,author) {
  const heading = doc.querySelector('article h1,main h1') || doc.querySelector('h1');
  const main = container?.closest('main') || heading?.closest('main') || doc.body;
  const area = container?.closest('article') || container;
  const meta = new Map();
  for (const item of metadata) {
    const src = usableURL(item.url,base);
    if (!src) continue;
    const id = identity(src);
    const record = {...item,urls:[src]};
    if (meta.has(id)) combine(meta.get(id),record);
    else meta.set(id,record);
  }
  const records = [];
  const textPositions = new Map();
  let seq = 0;
  for (const n of doc.querySelectorAll('[data-rc-order],[data-rc-note]')) {
    n.removeAttribute('data-rc-order');n.removeAttribute('data-rc-note');
  }
  for (const n of doc.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,picture,img,figure[data-src]')) {
    n.dataset.rcOrder = String(++seq);
    if (!n.matches('img,picture,figure')) {
      const text = clean(n.textContent);
      if (text && !textPositions.has(text)) textPositions.set(text,seq);
      continue;
    }
    if (n.matches('picture,figure') && n.querySelector('img')) continue;
    const rec = collectImage(n,base,author);
    if (!rec) continue;
    const inBody = !!area?.contains(n);
    const nearTitle = !!heading && (heading.closest('header,section')?.contains(n) ||
      n.closest('header,section')?.contains(heading) || n.parentElement?.contains(heading));
    const article = n.closest('article');
    if (article && area && !article.contains(area) && area.tagName!=='MAIN') continue;
    const keys = new Set(rec.urls.map(identity));
    const match = [...keys].find(k=>meta.has(k));
    if (match) combine(rec,meta.get(match));
    records.push({...rec,keys,seq,inBody,nearTitle,match,inMain:main.contains(n),
      insideContainer:!!container?.contains(n)});
  }

  return function insert(textBlocks) {
    // Readability can create a paragraph without the position attribute.
    for (const b of textBlocks) b.pos ||= textPositions.get(clean(plain(b)));
    const first = textBlocks.find(b=>b.kind!=='heading' && b.pos)?.pos ?? Infinity;
    const last = textBlocks.findLast(b=>b.pos)?.pos || 0;
    const head = Number(heading?.dataset.rcOrder);
    let hero = null, best = 0;
    const inline = [];
    for (const rec of records) {
      const between = rec.seq>first && rec.seq<last;
      const before = rec.seq<first;
      const inArticle = rec.inBody && (area.tagName!=='MAIN' || between || rec.figure);
      const close = head && Math.abs(rec.seq-head)<12;
      const plausible = rec.explicit || rec.match || rec.nearTitle || (rec.inMain && (inArticle || close)) ||
        (close && (rec.figure || rec.priority));
      if ((before || rec.explicit && !between) && plausible && first!==Infinity) {
        const score = 12*Number(rec.explicit)+9*Number(!!rec.match)+6*Number(rec.nearTitle)+
          6*Number(rec.priority)+4*Number(rec.figure)+2*Number(rec.large)+
          2*Number(!!rec.caption || !!rec.credit)+Number(!!close);
        if (score > best && (score>=4 || (!meta.size && (rec.insideContainer || close) && rec.large))) {
          hero=rec;best=score;
        }
      }
      if (inArticle || (!area && between) || (between && rec.inMain && rec.figure)) inline.push(rec);
    }

    const inlineKeys = new Set(inline.flatMap(r=>[...r.keys]));
    const alternatives = [...meta].filter(([id])=>!inlineKeys.has(id)).map(([,m])=>m);
    if (!hero && alternatives.length) {
      hero = {...alternatives[0],keys:new Set(alternatives[0].urls.map(identity))};
    }
    const output = [];
    const seen = new Map();
    function add(rec,role) {
      const duplicate = [...rec.keys].map(key=>seen.get(key)).find(Boolean);
      if (duplicate) {
        combine(duplicate,rec);
        for (const key of rec.keys) seen.set(key,duplicate);
        return;
      }
      for (const key of rec.keys) seen.set(key,rec);
      output.push({rec,role});
    }
    if (hero) {
      // An on-page photograph has precedence over a cropped social card.
      hero.urls = [...new Set([...hero.urls.slice(0,4),...alternatives.flatMap(m=>m.urls),...hero.urls.slice(4)])];
      add(hero,'hero');
    }
    let cursor = 0;
    for (const b of textBlocks) {
      while (cursor<inline.length && inline[cursor].seq < b.pos) add(inline[cursor++],'inline');
      delete b.pos;
      output.push({text:b});
    }
    while (cursor<inline.length) add(inline[cursor++],'inline');
    return output.map(item=>item.text || asBlock(item.rec,item.role));
  };
}
