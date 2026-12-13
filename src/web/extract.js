import {clean, plain, pushRun} from './article.js';
import {articleMetadata, mediaInventory, publicUrl} from './media.js';
import {publicationInfo, publicationDate} from './publication.js';
export {cacheImages} from './image-cache.js';

const skip = [
  'nav','footer','aside','form','iframe','embed','object','canvas','script','style','link','base','noscript','template',
  'button','input','svg','audio','video','dialog','details','[role=navigation]','[role=complementary]',
  '[hidden]','[inert]','[aria-hidden=true]','.related','.comments','#comments','.sidebar','.advertisement',
  '[data-component="ad-block"]','[data-component="related-links-block"]','[data-component="links-block"]',
  '[data-testid*="recommend" i]','[data-testid*="promo" i]','[data-testid*="share" i]',
  '[class*="newsletter" i]','[class*="related-articles" i]','[class*="more-stories" i]',
  '[class*="recommendations" i]','[class*="share-tools" i]','[class*="social-share" i]',
  '[class*="ad-slot" i]','[class*="ad-container" i]','[class*="paywall" i]',
  '[data-component*="most-read"]','[data-component*="subheadline"]','.article-tags','.byline','time',
  'gu-island[name*="Newsletter" i]','gu-island[name*="Expandable" i]','[data-component="topic-list"]',
  '[aria-label="Advertisement" i]','[data-ad-slot]','[data-ad-unit]','[data-testid*="related" i]',
  '[class*="related-content" i]','[class*="related-post" i]','[class*="recommended" i]',
  '[class*="ad-wrapper" i]','[class*="sponsored-content" i]','[class*="more-articles" i]',
  '[class*="author-bio" i]','[class*="author-card" i]','[class*="read-next" i]',
  '.ad','.ads','.ad-unit','.ad-banner','.promo','.sponsored','.outbrain','.taboola','.social-sharing',
  '.related-stories','.recommendation','.recommendation-list','.read-more-links','[aria-label="Related articles" i]'
].join(',');

const restricted = '此文需要登录、订阅或验证才能阅读。ReadCraft 不会绕过访问限制。';
const unavailable = '未找到可阅读的文章正文。请检查是否为文章详情页，或使用“粘贴正文”。';
const junkLine = /^(?:advertisement|skip (?:to|past) .{1,80}|continue reading below|related (?:content|stories|topics)|read (?:more|next)|also (?:read|in)|share (?:this|article)|sign up (?:for|to) .{0,100}|more on this story|sponsored content|follow us on .{0,80}|image source,.*|picture credit:.*|listen to (?:this )?article.*|show (?:more|less)|save|share|copy link|back to top|support us|view image in fullscreen|explore more on these topics)$/i;

function infoFrom(doc) {
  const meta = (...keys) => {
    for (const key of keys) {
      const content = doc.querySelector('meta[property="'+key+'" i],meta[name="'+key+'" i]')?.content;
      if (content) return clean(content);
    }
    return '';
  };
  const metadata = articleMetadata(doc);
  const {schema,images} = metadata;
  const author = [].concat(schema.author || []).map(a => typeof a === 'string' ? a : a?.name).filter(Boolean).join(', ');
  const wall = doc.querySelector('[id*="paywall" i], [class*="paywall" i], [data-testid*="paywall" i], [class*="regwall" i]');
  if (String(schema.isAccessibleForFree) === 'false' ||
      /(?:subscribe|register|log in|sign in|unlock) (?:now |here )?(?:to |and )(?:continue reading|read (?:the |this |more|full)|access (?:the |this )?full)/i.test(clean(doc.body?.textContent).slice(0,160000)) ||
      (wall && /to (?:continue|read|unlock)|subscribers? only|sign in to/i.test(wall.textContent)) ||
      /^(?:just a moment|access denied|are you a human|verify you are|attention required|checking your browser|robot or human)/i.test(doc.title))
    throw new Error(restricted);

  return {
    title: clean((doc.querySelector('article h1,main h1') || doc.querySelector('h1'))?.textContent) || clean(schema.headline) || meta('og:title','twitter:title'),
    author: clean(author) || meta('author','byl','article:author','parsely-author') ||
      clean(doc.querySelector('[rel=author],[itemprop=author],[data-testid=byline],.byline')?.textContent),
    ...publicationInfo(doc,metadata,meta),
    images
  };
}

function inline(element) {
  const runs = [];
  function visit(node, b, i) {
    if (node.nodeType === 3) {
      let text = node.data.replace(/\s+/g, ' ');
      if (!runs.length || runs.at(-1).text.endsWith(' ')) text = text.trimStart();
      pushRun(runs,text,b,i);
    } else if (node.nodeType === 1) {
      if (node.tagName === 'BR') { pushRun(runs,' ',b,i); return; }
      for (const child of node.childNodes) visit(child, b || ['B','STRONG'].includes(node.tagName), i || ['EM','I'].includes(node.tagName));
    }
  }
  visit(element,false,false);
  if (runs.length) runs.at(-1).text = runs.at(-1).text.trimEnd();
  return runs;
}

function blocksFrom(root, title, author) {
  const output = [];
  const selector = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,pre';
  for (const node of root.querySelectorAll(selector)) {
    const tag = node.tagName;
    if (node.closest('figcaption,figure,[data-rc-note],header nav,aside,footer,[role=banner]')) continue;
    if ((tag === 'BLOCKQUOTE' || tag === 'LI') && node.querySelector('p,blockquote')) continue;
    if (node.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,pre')) continue;
    const kind = tag.startsWith('H') ? 'heading' : node.closest('li') ? 'item' : node.closest('blockquote') ? 'quote' : 'p';
    const runs = inline(node);
    const text = clean(plain({runs}));
    if (!text || text === title || text.replace(/^by\s+/i,'') === author || junkLine.test(text) || /^(?:after newsletter promotion|[-—])$/i.test(text) ||
        /^(?:read (?:more|next|also)|also read|related|you may also like|see also)[:： ]|^(?:buy|order|get) (?:your|a) copy\b|^more from |^published (on|at) |^reporting by /i.test(text) ||
        (node.children.length === 1 && node.firstElementChild.tagName === 'A' && text.length < 85 && !/[.!?]$/.test(text))) continue;
    if (kind === 'heading' && /^(more like this|most viewed|popular stories|related articles|further reading)$/i.test(text)) break;
    if (text !== (output.length && plain(output.at(-1)))) output.push({kind,runs,pos:Number(node.dataset.rcOrder)});
  }
  while (output.at(-1)?.kind === 'heading') output.pop();
  return output;
}

function readDocument(html) {
  // The document stays detached. Script text is only read as JSON metadata.
  // The host and CSP also deny subresource requests to arbitrary origins.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.getElementsByTagName('*').length > 65000) throw new Error('页面结构过于复杂，请粘贴正文。');
  return {doc,info:infoFrom(doc)};
}

export function parsePublication(html) {
  const {source,section,issue,date} = readDocument(html).info;
  return {source,section,issue,date};
}

export function parseArticle(html, url) {
  const {doc,info} = readDocument(html);
  const site = new URL(url).hostname;
  if ((/(^|\.)bbc\.(com|co\.uk)$/.test(site) && !doc.querySelector('article,[data-component="text-block"]')) ||
      (!info.date && !doc.querySelector('[itemprop=articleBody]') && doc.querySelectorAll('article').length > 4))
    throw new Error('这是栏目或文章列表页，请打开一篇具体文章后复制链接。');
  const base = publicUrl(doc.querySelector('base[href]')?.getAttribute('href'),url) || url;
  // Preserve a static lazy-load fallback, but never import any noscript markup
  // into the live page. DOMParser exposes its contents in the inert document.
  for (const n of doc.querySelectorAll('noscript')) {
    const fallback = n.querySelector('picture,img');
    if (!fallback || !n.closest('article,main,figure,header')) continue;
    const prev = n.previousElementSibling;
    if (prev?.matches('img')) {
      const source = (fallback.matches('img') ? fallback : fallback.querySelector('img'))?.getAttribute('src');
      if (source && !prev.hasAttribute('data-original-src')) prev.setAttribute('data-original-src',source);
    } else if (!prev?.matches('picture')) n.replaceWith(fallback);
  }
  for (const n of doc.querySelectorAll(skip)) n.remove();
  for (const n of doc.querySelectorAll('[style]')) {
    // Lazy images commonly start transparent, before any publisher JS runs.
    const lazyImage = n.matches('img,picture,source') && n.matches('[loading=lazy],[data-src],[data-srcset],[data-original],[data-lazy-src]');
    if (!lazyImage && /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:;|$))/i.test(n.getAttribute('style'))) n.remove();
    else n.removeAttribute('style');
  }
  const body = doc.querySelector('[itemprop=articleBody],#article-body,.article-body,[data-testid=article-body],.article__body,.article__content,.mrf-article-body,.article-body-viewer-selector');
  const container = body || doc.querySelector('article') || doc.querySelector('main');
  const addImages = mediaInventory(doc,container,info.images,base,info.author);
  let readable;
  try {
    readable = new Readability(doc.cloneNode(true), {
      charThreshold: 140, keepClasses: false, disableJSONLD: true, serializer: node => node
    }).parse();
  } catch { /* A semantic article can still be usable. */ }
  const title = clean(info.title || readable?.title || doc.title).slice(0,500);
  const author = clean(info.author || readable?.byline).replace(/^by\s+/i,'').replace(/^https?:\/\/.+$/,'').slice(0,240);
  const source = clean(info.source || readable?.siteName || new URL(url).hostname.replace(/^www\./,'')).slice(0,150);
  const date = info.date || publicationDate(readable?.publishedTime);
  let blocks = readable?.content ? blocksFrom(readable.content,title,author) : [];
  const length = list => list.reduce((sum,b) => sum + (b.kind === 'p' || b.kind === 'quote' ? plain(b).length : 0),0);
  if (container) {
    const semantic = blocksFrom(container,title,author);
    if ((body && length(semantic) >= length(blocks)*0.8) || length(blocks) < 140 || (length(semantic) > length(blocks) * 1.35 && container.tagName !== 'MAIN')) blocks = semantic;
  }
  if (length(blocks) < 100 || !title || blocks.length > 4000 || length(blocks) > 350000)
    throw new Error(unavailable);
  return {title,author,date,source,section:info.section,issue:info.issue,url,blocks:addImages(blocks)};
}
