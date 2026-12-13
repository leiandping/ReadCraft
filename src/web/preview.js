import {width,height,paginate} from './layout.js';

const $ = id=>document.getElementById(id);
export function createPreview(onError,onWarning) {
  const viewport = $('viewport'), sheets = $('sheets'), input = $('pageInput');
  let ratio = 1, mode = 'auto', page = 1, count = 0, frames = [];
  let renderId = 0;
  const clamp = n=>Math.min(count,Math.max(1,n));
  function reportPage() {
    if (!count) return;
    page = clamp(1 + Math.floor((viewport.scrollTop + viewport.clientHeight*.32)/(height*ratio+23)));
    if (document.activeElement !== input) input.value = page;
    $('totalPages').textContent = '/ '+count;
    $('prevPage').disabled = page <= 1;
    $('nextPage').disabled = page >= count;
  }
  function go(n) {
    const number = clamp(n || 1);
    input.value = number;
    viewport.scrollTop = (number-1)*(height*ratio+23);
    reportPage();
  }
  function scale(next=mode, preserve=true) {
    const fraction = viewport.scrollTop/(height*ratio+23);
    mode = next;
    const fit = (viewport.clientWidth - 49)/width;
    const view = (viewport.clientHeight - 14)/height;
    ratio = mode === 'auto' ? Math.min(fit,1) : mode === 'page' ? Math.min(fit,view) : mode === 'fit' ? fit : mode;
    ratio = Math.max(.25,Math.min(2,ratio));
    for (const frame of frames) {
      frame.style.width = width*ratio+'px';
      frame.style.height = height*ratio+'px';
      frame.firstChild.style.transform = 'scale('+ratio+')';
    }
    $('scale').textContent = Math.round(ratio*100)+'%';
    $('fit').classList.toggle('active',mode==='fit');
    $('whole').classList.toggle('active',mode==='page');
    $('zoomIn').disabled = ratio>=2;
    $('zoomOut').disabled = ratio<=.25;
    viewport.scrollLeft = (viewport.scrollWidth-viewport.clientWidth)/2;
    viewport.scrollTop = preserve ? fraction*(height*ratio+23) : 0;
    reportPage();
  }
  new ResizeObserver(()=>scale()).observe(viewport);
  $('zoomOut').onclick = () => scale(Math.round((ratio-.1)*100)/100);
  $('zoomIn').onclick = () => scale(Math.round((ratio+.1)*100)/100);
  $('scale').onclick = () => scale(1);
  $('fit').onclick = () => scale('fit');
  $('whole').onclick = () => scale('page');
  $('prevPage').onclick = () => go(page-1);
  $('nextPage').onclick = () => go(page+1);
  input.onfocus = () => input.select();
  input.onblur = () => go(parseInt(input.value) || page);
  input.onkeydown = e=>{ if(e.key==='Enter') input.blur(); };
  viewport.addEventListener('scroll',reportPage,{passive:true});
  viewport.addEventListener('wheel',e=>{
    if (!e.ctrlKey) return;
    e.preventDefault();
    scale(ratio + (e.deltaY<0 ? .05 : -.05));
  },{passive:false});
  return async function refresh(article,settings,reset=false) {
    const version = ++renderId;
    const before = viewport.scrollTop / Math.max(1,viewport.scrollHeight);
    const obsolete = ()=>version!==renderId;
    try {
      const pages = article ? await paginate([article],{...settings},obsolete,message=>{
        if (!obsolete()) onWarning?.(message);
      }) : [];
      if (obsolete()) return;
      frames = pages.map(p=>{
        const frame = document.createElement('div');
        frame.className = 'frame';
        frame.append(p);
        return frame;
      });
      count = frames.length;
      sheets.replaceChildren(...frames);
      $('zoom').hidden = !count;
      $('empty').hidden = !!count;
      $('stats').textContent = article ? 'A4　·　'+article.words.toLocaleString('en-US')+' 词' : '';
      scale(mode,false);
      if (!reset) viewport.scrollTop = before * viewport.scrollHeight;
      reportPage();
    } catch(e) {
      if (!obsolete()) onError(e);
    }
  };
}
