import {ready} from './app.js';
import {native} from './bridge.js';
import {parseArticle,parsePublication,cacheImages} from './extract.js';
import {fromEditor,toEditor,plain,textOf,words,clean} from './article.js';
import {defaults,fonts,paginate,preparePrint,normalizeLayout} from './layout.js';
import * as db from './storage.js';

const $ = id=>document.getElementById(id);
const report = {checks:[],documents:[],cases:[]};
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const assert = (ok,why) => { if(!ok) throw Error(why); };
async function waitUntil(fn) {
  for(let i=0;i<180;i++) {
    if(await fn()) return;
    await pause(75);
  }
  throw Error('Timed out: '+fn.toString()+' / '+$('noticeText').textContent);
}
function check(group) {report.checks.push(group);}
const getPages = root=>Array.from($(root).querySelectorAll('.paper'));
const pageText = page=>page.textContent;
const headerText = page=>page.querySelector('.journal-header')?.textContent || '';
const field = name=>$('editForm').elements.namedItem(name);
function validate(pages) {
  for(const p of pages) {
    const c = p.querySelector('.content');
    const header = p.querySelector('.journal-header');
    if (header) {
      const rect = header.getBoundingClientRect(), paper = p.getBoundingClientRect();
      assert(rect.top>paper.top && rect.bottom<c.getBoundingClientRect().top,'Header intersects text');
      assert(rect.left>paper.left && rect.right<paper.right && header.scrollWidth<=header.clientWidth+1,'Header overflow');
      assert(getComputedStyle(header).color==='rgb(255, 255, 255)' &&
        getComputedStyle(header).backgroundColor==='rgb(34, 34, 34)','Header contrast');
    }
    assert(c.children.length,'Empty page');
    assert(c.scrollHeight <= c.clientHeight+1,'Overflow '+c.scrollHeight+' / '+c.clientHeight);
    assert(c.scrollWidth <= c.clientWidth+2,'Width overflow '+c.scrollWidth+' / '+c.clientWidth);
    assert(!c.lastElementChild.matches('.headline,h2'),'Heading separated from text');
    assert(!c.querySelector('a,script,iframe,object,style,svg,input'),'Unsafe preview');
  }
}
async function pdf(name,articles,options,visible=false) {
  const count = await preparePrint(articles,options);
  const pages = getPages('print');
  validate(pages);
  const expected = pages.map(pageText);
  if(visible) assert(JSON.stringify(expected)===JSON.stringify(getPages('sheets').map(pageText)),'Screen does not match print');
  const result = await native('export',name);
  assert(result.file,'No file returned');
  report.documents.push({file:result.file,count,expected,headers:pages.map(headerText)});
  $('print').replaceChildren();
}

async function publicationTests() {
  const graph = {'@graph':[
    {'@type':'PublicationIssue',issueNumber:99},
    {'@type':'ScholarlyArticle',articleSection:['Finance & Economics','Markets'],isPartOf:{'@id':'#issue'}},
    {'@type':'PublicationIssue','@id':'#issue',issueNumber:7,isPartOf:{'@id':'#volume'}},
    {'@type':'PublicationVolume','@id':'#volume',volumeNumber:'12',isPartOf:{'@id':'#journal'}},
    {'@type':'Periodical','@id':'#journal',name:'Example Journal',isPartOf:{'@id':'#volume'}}
  ]};
  const info = parsePublication('<script type="application/ld+json">'+JSON.stringify(graph)+'</script>');
  assert(info.source==='Example Journal' && info.section==='Finance & Economics' &&
    info.issue==='Vol. 12, No. 7' && !info.date,'Linked journal, issue, volume, cycle and primary section');
  const tags = parsePublication('<meta name="citation_journal_title" content="Review">'+
    '<meta name="citation_publication_date" content="2025/3/22"><meta name="citation_issue" content="5">'+
    '<meta property="article:section" content="Energy">');
  assert(tags.source==='Review' && tags.issue==='No. 5' && tags.section==='Energy' && tags.date==='2025-03-22','Citation tags');
  const issue = parsePublication('<script type="application/ld+json">'+
    '{"@type":"Article","datePublished":"2025-03-20","isPartOf":{"@type":"PublicationIssue","datePublished":"2025-03-22"}}</script>');
  assert(issue.issue==='Mar 22, 2025' && issue.date==='2025-03-20','Issue and online publication on different dates');
  const collection = '<script type="application/ld+json">[{"@type":"Article","headline":"Reading","articleSection":"Collection Item"},'+
    '{"@type":"BreadcrumbList","itemListElement":[{"item":{"name":"Health"}},{"name":"Reading"}]}]</script>';
  assert(parsePublication(collection).section==='Health' &&
    !parsePublication(collection.replace('"headline":"Reading"','"headline":"Other"')).section,'Article-specific breadcrumb');
  const short = {title:'Header layout test',blocks:fromEditor('This is a line of sample text.')};
  const old = {...short,source:'TIME',date:'2026-12-10'};
  const articles = [old,{...short,...info},short,{...old,section:'<img src=x>'}];
  for (const margin of [.8,2.54,5]) {
    const long = {...old,source:'X'.repeat(150),section:'Y'.repeat(100),issue:'Z'.repeat(80)};
    const pages = await paginate([...articles,long],{...defaults,margin,tracking:3});
    $('print').replaceChildren(...pages);
    validate(pages);
    const dateSpan = pages[0].querySelector('.journal-header span:last-child');
    assert(headerText(pages[0])==='TIME · Dec 10, 2026' && dateSpan.scrollWidth<=dateSpan.clientWidth+1,'Legacy metadata');
    assert(headerText(pages[1])==='Example Journal · Finance & Economics · Vol. 12, No. 7','Issue header');
    assert(!pages[2].querySelector('.journal-header'),'Empty strip or merged article leakage');
    assert(headerText(pages[3]).includes('<img src=x>') && !pages[3].querySelector('img'),'Unsafe publisher markup');
    $('print').replaceChildren();
  }
  const [undated] = await paginate([old],{date:false});
  assert(headerText(undated)==='TIME','Hidden publication date');
  const [anonymous] = await paginate([old],{source:false});
  assert(!headerText(anonymous),'Hidden publisher');
  const [onlyDate] = await paginate([{...short,date:'2025-03-22'}],defaults);
  assert(!headerText(onlyDate),'No standalone date strip');
  check('journal metadata, issue graph, legacy records, merged headers, margin extremes and untrusted text');
}
async function mediaTests() {
  const url = 'https://magazine.example.org/edition/report/index.html';
  const intro = '<p>When the small ferry came into view, the people on the bank stopped talking. A boy ran down to the water and waved his hat.</p>';
  const end = '<p>The journey continued on the other side of the river. At last they could see the first houses on the hill.</p>';
  const fig = '<figure><img style="opacity:0" data-original="../ferry.jpg?w=1280" src="pixel.gif"><figcaption>A small ferry. Photo by A. Person</figcaption></figure>';
  const story = (head,lead,body)=>parseArticle('<!doctype html><html><head><title>River</title>'+head+
    '</head><body><main><header><h1>River</h1>'+lead+'</header><article><div class="article-body">'+
    body+'</div></article></main></body></html>',url);
  const pics = a=>a.blocks.filter(b=>b.kind==='image');
  const a = story('<base href="/edition/photos/"><meta property="og:image" content="card.jpg">',
    '<img src="/logo.png"><img class="rounded-full" src="person.jpg"><figure class="featured-image">'+
    '<picture><source data-srcset="../portrait.jpg?w=360 360w,../portrait.jpg?w=1200 1200w">'+
    '<img src="data:image/gif;base64,AA==" data-src="../portrait.jpg?w=720" loading="lazy"></picture>'+
    '<figcaption>At the crossing <span class="photo-credit">A. Photographer</span></figcaption></figure>',
    '<img src="../portrait.jpg?w=420">'+intro+fig+'<figure><img src="../ferry.jpg?w=600"></figure>'+
    '<div class="related-stories"><img src="related.jpg"><p>OTHER STORY</p></div>'+
    '<div class="ad-unit"><img src="event.jpg"><p>SALES</p></div>'+
    '<p>Buy your copy of our latest issue</p><p>Read more: Other stories</p>'+
    '<p>They had come to the river in the early hours of the morning.</p>'+
    '<picture><source srcset="//cdn.example.org/lake.jpg 1x, //cdn.example.org/lake-big.jpg 2x"></picture>'+
    '<img src="avatar.jpg">'+end);
  const [hero,first,second] = pics(a);
  assert(pics(a).length===3 && hero.role==='hero' && first.role==='inline','Deduplication or media filtering');
  assert(hero.remote==='https://magazine.example.org/edition/portrait.jpg?w=1200' &&
    first.remote==='https://magazine.example.org/edition/ferry.jpg?w=1280' &&
    second.remote==='https://cdn.example.org/lake-big.jpg','Relative and responsive sources');
  assert(hero.caption==='At the crossing' && hero.credit==='A. Photographer' &&
    first.caption==='A small ferry.' && first.credit==='Photo by A. Person','Credit and caption separation');
  assert(a.blocks.map(b=>b.role||b.kind).join(',')==='hero,p,inline,p,inline,p','Article image order');
  assert(!/SALES|OTHER STORY|Read more|Buy your copy/.test(textOf(a)),'Promotion filtering');
  const ld = {'@graph':[{'@type':'ImageObject','@id':'#img',contentUrl:'cover.jpg',caption:'Bridge',creditText:'Local Press'},
    {'@type':'NewsArticle',image:[{'@id':'#img'}]}]};
  const graph = story('<script type="application/ld+json">'+JSON.stringify(ld)+'</script>','',intro+fig+end);
  assert(pics(graph).length===2 && graph.blocks[0].remote.endsWith('/report/cover.jpg') &&
    graph.blocks[0].credit==='Local Press' && graph.blocks[0].caption==='Bridge','JSON-LD graph');
  for(const meta of ['<meta name="twitter:image" content="/main.jpg">','<meta property="og:image" content="/main.jpg">',
      '<script type="application/ld+json">{"@type":"Article","image":"/main.jpg"}</script>']) {
    const only=story(meta,'',intro+fig+end);
    assert(pics(only).length===2 && only.blocks[0].remote.endsWith('/main.jpg') && only.blocks[0].role==='hero','Metadata without hero element');
  }
  const fallback = story('','',intro+'<img src="/blank.gif"><noscript><img src="/bridge.jpg"></noscript>'+end);
  assert(pics(fallback)[0]?.remote.endsWith('/bridge.jpg'),'Static lazy-load fallback');
  const old=normalizeLayout({images:false,size:15});
  assert(!old.cover && !old.illustrations && old.size===15 && old.credits,'Legacy image preference');
  check('generic hero selection, JSON-LD, OG, Twitter, lazy-load, srcset, URL variants, captions, ads');
  const skipped=await cacheImages(a,new AbortController().signal,()=>{},async src=>{
    if(src.includes('portrait.jpg?w=1200')||src.includes('lake')) throw Error('network test');
    return 'forest.jpg';
  });
  assert(skipped===1 && a.imageErrors[0].includes('正文插图 2') && pics(a).length===1 && a.blocks[0].role==='hero' &&
    !a.blocks[0].remote && !a.blocks[0].alternatives,'Fallback, byte deduplication and error reporting');
  const broken={title:'Cache',blocks:[{kind:'image',role:'hero',src:'data:image/jpeg;base64,AAAA'},...fromEditor('Remaining text.')]};
  let warning='';
  const pages=await paginate([broken],defaults,()=>false,msg=>warning=msg);
  assert(warning.includes('文章封面') && pages[0].querySelector('p') && !pages[0].querySelector('img'),'Unreadable cache notice');
  let refused=false;
  try {await preparePrint([broken],defaults);} catch(e) {refused=e.message.includes('缓存');}
  assert(refused,'Do not silently drop a corrupt local image during export');
  check('offline settings migration, fallback, identical bytes and missing cache behavior');
}

// Only the test executable embeds this module. Start with a genuinely empty
// library and reload it before adding two records for the PDF regression tests.
async function prepareLibrary() {
  const stage = sessionStorage.getItem('fixture-stage');
  if (stage==='saved') return true;
  assert(!(await db.catalog()).length && $('allCount').textContent==='0' &&
    !$('empty').hidden && $('export').disabled && !$('sheets').children.length,'Expected an empty library');
  if (!stage) {
    sessionStorage.setItem('fixture-stage','empty');
    location.reload();
    return false;
  }
  const paragraph = 'A walk through the forest can start with a simple question. '+
    'What changes between the open path and the shade beneath the trees? '+
    'Record the temperature and the time of day, then return to the same spot after sunset.';
  for (const [id,section,date,count] of [['test-a','Nature','2026-12-08',15],['test-b','Science','2026-12-03',9]]) {
    const blocks = fromEditor(Array.from({length:count},(_,i)=>'Observation '+(i+1)+'. '+paragraph).join('\n'));
    if (id==='test-a') blocks.unshift({kind:'image',role:'hero',src:'forest.jpg',key:'forest',alt:'Forest path'});
    await db.save({id,section,title:section+' Field Notes',author:'Test Editor',source:'ReadCraft',date,
      favorite:true,url:'',created:Date.parse(date),opened:Date.parse(date),blocks});
  }
  await db.setSettings({selected:'test-a',layout:defaults});
  sessionStorage.setItem('fixture-stage','saved');
  location.reload();
  return false;
}

async function offline() {
  await ready;
  const profile = await native('profilePath');
  $('help').click();
  await waitUntil(()=>$('notice').open);
  assert($('noticeTitle').textContent==='ReadCraft V1.0.0','Release version in Help');
  assert(profile.endsWith('\\Profile') && $('noticeText').textContent.includes(profile),'Profile location in help');
  $('notice').close();
  check('per-user profile default, local override, missing directory handling and help');
  await mediaTests();
  await publicationTests();
  const entries = await db.catalog();
  const article = await db.articleFor(entries.find(a=>a.id==='test-a'));
  const other = await db.articleFor(entries.find(a=>a.id==='test-b'));
  assert(entries.length===2 && entries.every(a=>a.favorite) && article.words>500,'Saved data after reload');
  check('empty first run and restart, saved records, favorites, local image and V1.0.0 Help');
  assert($('size').value==='14' && $('margin').value==='2.54' && $('leading').value==='1.8','Default parameters');
  validate(getPages('sheets'));
  assert($('sheets').querySelector('img').naturalWidth>500,'Local image load');
  check('local library and A4 screen');
  await pdf('ReadCraft-sample',[article],defaults,true);
  await pdf('ReadCraft-merged',[article,other],defaults);
  const [single,merged] = report.documents;
  assert(merged.headers.every((x,i)=>x===(i<single.count?'ReadCraft · Nature · Dec 8, 2026':'ReadCraft · Science · Dec 3, 2026')),'Merged header transition');
  const original = getPages('sheets').map(p=>p.querySelector('.content').textContent);
  $('journalHeader').click();
  await waitUntil(()=>!$('sheets').querySelector('.journal-header'));
  assert(!(await db.getSettings()).layout.journalHeader,'Header preference');
  assert(JSON.stringify(original)===JSON.stringify(getPages('sheets').map(p=>p.querySelector('.content').textContent)),'Header changed pagination');
  $('journalHeader').click();
  await waitUntil(()=>$('sheets').querySelector('.journal-header'));
  $('source').click();
  await waitUntil(()=>$('journalHeader').disabled && !$('sheets').querySelector('.journal-header'));
  $('source').click();
  await waitUntil(()=>$('sheets').querySelector('.journal-header'));
  check('single, merged and preview parity');
  const fixture = '<!doctype html><html><head><title>Reading &amp; Writing</title>'+
    '<meta name="author" content="Test Writer"><meta property="article:published_time" content="2026-10-01T12:35:00Z">'+
    '<meta property="og:site_name" content="Test Site"></head><body><nav>NAVIGATION</nav>'+
    '<article><h1>Reading &amp; Writing</h1><p>Once there was a <strong>bold</strong> reader who <em>looked</em> for '+
    '<a href="javascript:alert(1)">an interesting story</a> in the newspapers on the table each evening. '+
    'The papers covered the entire table.</p><aside>BUY THIS</aside><div class="advertisement">ADVERT</div>'+
    '<figure><img src="/image.jpg" alt="Example" onerror="window.unsafe=1"><figcaption>The trees</figcaption></figure>'+
    '<h2>Another day</h2><p>Nothing could persuade him to throw away a newspaper. He found that reading was a pleasure.</p>'+
    '<script>window.unsafe=1</script><div id="comments">COMMENTS</div></article></body></html>';
  const extracted=parseArticle(fixture,'https://example.org/story');
  assert(extracted.title==='Reading & Writing' && extracted.source==='Test Site' && extracted.date==='2026-10-01' &&
    extracted.author==='Test Writer','Metadata');
  assert(!/NAVIGATION|BUY THIS|COMMENTS|ADVERT|unsafe/.test(textOf(extracted)) && !window.unsafe,'HTML isolation');
  assert(extracted.blocks.some(b=>b.kind==='heading') && extracted.blocks.some(b=>b.remote==='https://example.org/image.jpg'),'Headings or relative image');
  const paragraph = extracted.blocks.find(b=>b.kind==='p');
  assert(paragraph.runs.some(r=>r.bold) && paragraph.runs.some(r=>r.italic) && plain(paragraph).includes('an interesting story'),'Text runs');
  assert(textOf({blocks:fromEditor(toEditor(extracted.blocks.filter(b=>b.runs)))})===textOf({blocks:extracted.blocks.filter(b=>b.runs)}),'Editor round-trip');
  let rejects = 0;
  try {parseArticle(fixture.replace('<body>', '<body><div class="paywall">Sign in to read the full story</div>'),'https://example.org/pay');} catch(e) {if(e.message.includes('访问限制')) rejects++;}
  for(const url of ['file:///C:/Windows/win.ini','https://127.0.0.1/','http://[::1]/','https://user:secret@example.org/','http://192.168.2.1/']) {
    try {await native('fetch',url);} catch(e) {if(e.message.includes('公开')) rejects++;}
  }
  assert(rejects===6,'URL and paywall checks '+rejects);
  check('extraction, metadata, rich text, local URL rejection and access limits');

  const custom = {...defaults,images:false,font:'Georgia',size:16,leading:1.45,tracking:.35,indent:2,
    paragraphNumbers:true,align:'justify',margin:2,author:false,pageNumbers:false,journalHeader:false};
  await pdf('ReadCraft-custom',[article],custom);
  const artificial={title:'Long paragraphs',blocks:fromEditor('The quick brown fox jumps over the lazy dog. '.repeat(120)+'\n## A second section\n'+'x'.repeat(1400))};
  for(const [i,font] of fonts.entries()) {
    const s = {...defaults,font,leading:1.1+i*.4,spacing:6+i*3,size:12+i*2,margin:1.5+i*.65,indent:i*.5,tracking:.25};
    const pages = await paginate([artificial],s);
    $('print').replaceChildren(...pages);
    validate(pages);
    assert(pages.flatMap(p=>[...p.querySelectorAll('p,h2')].map(pageText)).join('').replace(/\s/g,'')===textOf(artificial).replace(/\s/g,''),'Text loss '+font);
    $('print').replaceChildren();
  }
  check('five fonts, long tokens, headings, margins and paragraph splitting');
  $('size').parentNode.nextElementSibling.click();
  await waitUntil(()=>getComputedStyle($('sheets').querySelector('.paper')).fontSize==='20px');
  assert((await db.getSettings()).layout.size===15,'Size persistence');
  $('cover').click();$('paragraphNumbers').click();
  await waitUntil(()=>!$('sheets').querySelector('img') && $('sheets').querySelector('.index'));
  $('theme').click();
  validate(getPages('sheets'));
  assert(getComputedStyle($('sheets').querySelector('.paper')).backgroundColor==='rgb(255, 255, 255)','Dark print page');
  $('reset').click();
  await waitUntil(()=>$('sheets').querySelector('img'));
  $('theme').click();
  check('live controls, persistence and dark mode');
  $('paste').click();
  assert($('fillPublication').hidden,'No original URL for pasted articles');
  field('source').value = 'The Economist';
  field('section').value = 'Finance & Economics';
  field('date').value = '2025-03-22';
  field('author').value = 'Test author';
  $('articleTitle').value = 'Practice <b>title</b>';
  $('body').value = 'An example with **bold** and *italics*.\n## Next\nUniqueNeedle42';
  $('saveEdit').click();
  await waitUntil(()=>$('sheets').querySelector('h1')?.textContent==='Practice <b>title</b>');
  assert(headerText(getPages('sheets')[0])==='The Economist · Finance & Economics · Mar 22, 2025','Reference header');
  assert($('sheets').querySelector('p strong') && $('sheets').querySelector('p em'),'Manual formatting');
  $('star').click();
  await waitUntil(()=>$('favCount').textContent==='3');
  $('favorites').click();
  $('search').value = 'uniqueneedle';
  $('search').dispatchEvent(new Event('input'));
  assert($('list').querySelectorAll('.row').length===1,'Search favorite');
  $('edit').click();
  assert(field('author').value==='Test author' && field('section').value==='Finance & Economics' &&
    field('date').value==='2025-03-22' && field('source').value==='The Economist','Editor metadata round-trip');
  field('issue').value = 'Vol. 12, No. 7';
  $('articleTitle').value = 'Revised';
  $('saveEdit').click();
  await waitUntil(()=>$('sheets').querySelector('h1')?.textContent==='Revised');
  const example = (await db.catalog()).find(a=>a.title==='Revised');
  assert(example.issue==='Vol. 12, No. 7' && headerText(getPages('sheets')[0])==='The Economist · Finance & Economics · Vol. 12, No. 7','Manual issue override');
  await pdf('ReadCraft-header-test',[await db.articleFor(example)],{...defaults,margin:.8});
  assert(example.favorite && (await db.articleFor(example)).blocks.length===3,'Edit');
  await db.remove(example.id);
  assert((await db.catalog()).length===entries.length,'Delete');
  check('paste, edit, save, search, favorite and delete');
}

async function live() {
  const targets = [
    'https://www.bbc.com/news/articles/cmp3v6yr055no',
    'https://time.com/collections/guide-to-happiness/4405827/the-healing-power-of-nature/',
    'https://www.theguardian.com/travel/2026/may/29/readers-favourite-uk-coast-beach-walks',
    'https://www.economist.com/the-world-ahead/2025/11/12/the-rare-earth-industry-needs-more-than-trumpian-deals',
    'https://www.scientificamerican.com/article/moving-trees-north-could-save-forests-from-a-changing-climate/'
  ];
  for (const url of targets) {
    try {
      const response = await native('fetch',url);
      const a = parseArticle(response.html,response.url);
      const info = {url:response.url,title:a.title,author:a.author,date:a.date,source:a.source,section:a.section,issue:a.issue,
        words:words(a),images:a.blocks.filter(b=>b.remote).length};
      info.missing = await cacheImages(a,new AbortController().signal,()=>{});
      const pages = await paginate([a],defaults);
      $('print').replaceChildren(...pages);
      validate(pages);
      info.pages=pages.length;
      $('print').replaceChildren();
      report.cases.push(info);
    } catch(e) { report.cases.push({url,error:e.message}); }
  }
}
async function photoTest() {
  await ready;
  const url = 'https://time.com/article/2026/12/10/person-of-the-year-2026-dario-amodei/';
  const id='offline-photo-test';
  const previous = (await db.catalog()).find(a=>a.id===id);
  if (!previous) {
    const response = await native('fetch',url);
    const a = parseArticle(response.html,response.url);
    const source = new DOMParser().parseFromString(response.html,'text/html');
    const figures = [...source.querySelectorAll('main figure')];
    const facts = figures.map(fig=>{
      const img=fig.querySelector('img');
      const notes=[...fig.querySelectorAll('figcaption span')];
      return {
        asset:new URL(img.getAttribute('src'),url).pathname.split('/').at(-1),
        caption:notes.filter(n=>!n.classList.contains('italic')).map(n=>clean(n.textContent)).join(' '),
        credit:notes.filter(n=>n.classList.contains('italic')).map(n=>clean(n.textContent)).join(' ')
      };
    });
    const paras = [...source.querySelectorAll('article p')].filter(n=>!n.closest('figure') && clean(n.textContent) &&
      !/^(?:Advertisement$|Read More:|Buy your copy)/i.test(clean(n.textContent)));
    const expectedBefore=figures.map(f=>paras.filter(p=>p.compareDocumentPosition(f)&Node.DOCUMENT_POSITION_FOLLOWING).length);
    const photos = a.blocks.filter(b=>b.kind==='image');
    const expectedText=paras.map(p=>clean(p.textContent).replace(/\s/g,''));
    const actualText=a.blocks.filter(b=>b.runs).map(b=>clean(plain(b)).replace(/\s/g,''));
    const details = {url,author:a.author,section:a.section,issue:a.issue,paragraphs:actualText.length,expectedParagraphs:paras.length,
      words:words(a),expectedBefore,before:photos.map(b=>a.blocks.slice(0,a.blocks.indexOf(b)).filter(p=>p.runs).length),
      assets:photos.map(b=>new URL(b.remote).pathname.split('/').at(-1)),
      captions:photos.filter(b=>b.caption).length,credits:photos.filter(b=>b.credit).length};
    report.cases.push(details);
    assert(facts.length===10 && photos.length===10,'Unexpected inventory');
    assert(a.source==='TIME' && a.section==='Business' && a.date==='2026-12-10' && !a.issue,'TIME publication information');
    assert(photos[0].role==='hero' && photos.slice(1).every(b=>b.role==='inline'),'Role classification');
    for (const [i,fact] of facts.entries()) {
      assert(fact.asset===details.assets[i],'Unexpected photograph '+i);
      assert(fact.caption===photos[i].caption && fact.credit===photos[i].credit,'Caption or credit '+i);
    }
    assert(JSON.stringify(expectedBefore)===JSON.stringify(details.before),'Figure position');
    assert(JSON.stringify(actualText)===JSON.stringify(expectedText),'Body differs at paragraph '+expectedText.findIndex((v,i)=>v!==actualText[i]));
    assert(!/sponsored content|AWS Quick|buy your copy|read more:|advertisement/i.test(textOf(a)),'Commercial copy');
    details.missing=await cacheImages(a,new AbortController().signal);
    assert(!details.missing,'Image load: '+a.imageErrors.join(' / '));
    assert(a.blocks.filter(b=>b.src).length===10,'Byte duplicate');
    // Simulate opening an existing article with cached pictures but no section.
    delete a.section;
    delete a.issue;
    await db.save({...a,id,created:Date.now(),opened:Date.now(),favorite:false});
    await db.setSettings({selected:id,layout:defaults,theme:'dark'});
    sessionStorage.setItem('photo-test',JSON.stringify(details));
    location.reload();
    return;
  }
  const info=JSON.parse(sessionStorage.getItem('photo-test'));
  if (!sessionStorage.getItem('journal-filled')) {
    assert(headerText(getPages('sheets')[0])==='TIME · Dec 10, 2026','Older article fallback');
    $('edit').click();
    const body = $('body').value;
    assert(!$('fillPublication').hidden && !field('section').value,'Update an existing article');
    field('source').value='Custom source';
    $('fillPublication').click();
    await waitUntil(()=>field('section').value || $('notice').open);
    assert(!$('notice').open,'Unable to read publication: '+$('noticeText').textContent);
    assert(field('section').value===info.section && !field('issue').value &&
      field('source').value==='Custom source' && $('body').value===body,'Backfill changed existing data');
    field('source').value='TIME';
    await native('capturePreview','editor');
    $('saveEdit').click();
    await waitUntil(()=>!$('editor').open);
    sessionStorage.setItem('journal-filled','1');
    await native('cacheOnly');
    location.reload();
    return;
  }
  report.cases.push(info);
  const saved=await db.articleFor(previous);
  assert(saved.section==='Business' && getPages('sheets').every(p=>headerText(p)==='TIME · Business · Dec 10, 2026'),'Offline header after edit');
  check('TIME section extraction, older article backfill without overwrites, offline page headers');
  assert(saved.blocks.filter(b=>b.src?.startsWith('data:image/')).length===10 &&
    saved.blocks.every(b=>!b.remote && !b.alternatives),'Offline storage');
  const mediaSnapshot = root=>getPages(root).map(page=>[...page.querySelectorAll('figure')].map(f=>{
    const img = f.querySelector('img');
    const natural = img.naturalWidth/img.naturalHeight;
    assert(Math.abs(parseFloat(img.style.width)/parseFloat(img.style.height)-natural)<0.001,'Changed aspect ratio');
    assert(Math.abs(img.offsetLeft*2+img.offsetWidth-f.clientWidth)<3,'Not centered');
    return [f.className,img.naturalWidth,img.naturalHeight,img.style.width,img.style.height];
  }));
  await Promise.all([...$('sheets').querySelectorAll('img')].map(img=>img.decode()));
  assert($('sheets').querySelector('.headline + figure.hero') && $('sheets').querySelectorAll('.illustration').length===9,'Cover placement');
  const snapshot=mediaSnapshot('sheets');
  $('whole').click();
  await pause(250);
  await native('capturePreview');
  info.size=snapshot.flat().map(([role,w,h])=>w+'x'+h).join(', ');
  await pdf('ReadCraft-photo-test',[saved],defaults,true);
  info.pages=report.documents[0].count;
  await preparePrint([saved],defaults);
  assert(JSON.stringify(mediaSnapshot('print'))===JSON.stringify(snapshot),'Printed images differ from preview');
  report.documents[0].media=snapshot;
  for(const [key,selector] of [['cover','figure.hero'],['illustrations','figure.illustration'],['credits','.credit'],['captions','figcaption']]) {
    $(key).click();
    await waitUntil(()=>!$('sheets').querySelector(selector));
    const s=(await db.getSettings()).layout;
    assert(s[key]===false,'Setting persistence: '+key);
    const pages=await paginate([saved],s);
    $('print').replaceChildren(...pages);
    validate(pages);
    assert(!$('print').querySelector(selector),'Visibility switch '+key);
    const counts=Array.from(['figure.hero','figure.illustration','figcaption','.credit'],sel=>$('print').querySelectorAll(sel).length);
    const wanted={cover:[0,9,5,8],illustrations:[1,0,1,1],credits:[1,9,6,0],captions:[1,9,0,9]};
    assert(String(counts)===String(wanted[key]),'Independent controls: '+key+' '+counts);
    assert(JSON.stringify(getPages('sheets').map(pageText))===JSON.stringify(pages.map(pageText)),'Switch preview parity '+key);
    $(key).click();
    await waitUntil(()=>$('sheets').querySelector(selector));
  }
  assert(await native('offlineAttempts')===0,'Unexpected network use after saving');
  check('Live article: body, order, credits, media, database reload, offline PDF, switches');
  native('pass',JSON.stringify(report,null,2));
}

try {
  await ready;
  if (!sessionStorage.getItem('instances-checked')) {
    await native('instanceTest');
    sessionStorage.setItem('instances-checked','1');
  }
  check('single instance, rapid relaunch, restore normal and maximized windows');
  if (document.querySelector('script[data-photo]')) await photoTest();
  else if (await prepareLibrary()) {
    await offline();
    if (document.querySelector('script[data-live]')) await live();
    native('pass',JSON.stringify(report,null,2));
  }
} catch(e) {
  report.failure=e.message+'\n'+e.stack;
  native('fail',JSON.stringify(report,null,2));
}
