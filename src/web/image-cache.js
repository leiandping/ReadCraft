import {native} from './bridge.js';
import {validImage} from './article.js';

const MAX_IMAGES = 48;
const LIMIT = 40*1024*1024;
const fetchImage = async url=>(await native('image',url)).image;

export async function decodeImage(src,alt='') {
  if (!validImage(src)) throw new Error('图片数据缺失或格式不支持');
  const image = new Image();
  image.draggable=false;
  image.alt=alt;
  image.src=src;
  try { await image.decode(); } catch { throw new Error('图片无法解码'); }
  if (image.naturalWidth<120 || image.naturalHeight<60) throw new Error('图片尺寸过小，可能是占位图');
  if (image.naturalWidth*image.naturalHeight>35000000) throw new Error('图片分辨率过大');
  return image;
}

// Downloads may finish out of order. Commit results and deduplicate bytes in
// document order, so the cover and the first occurrence always take precedence.
export async function cacheImages(article, signal, progress=()=>{}, download=fetchImage) {
  const images = article.blocks.filter(b=>b.kind==='image');
  let done=0, bytes=0, number=0;
  const seen = new Map();
  const failures = [];
  async function load(b) {
    let reason = '找不到可用的图片地址';
    for (const url of [b.remote,...(b.alternatives||[])].filter(Boolean).slice(0,6)) {
      if (signal.aborted) break;
      try {
        const src = await download(url);
        await decodeImage(src);
        if (bytes+src.length<=LIMIT) return {src};
        reason='达到本篇图片缓存上限';
      } catch (e) {
        reason=e.message || '下载失败';
        if (/限制了访问|限制请求频率|非公开网络|安全连接/.test(reason)) break;
      }
    }
    return {reason};
  }

  for (let start=0;start<images.length && !signal.aborted;start+=3) {
    const batch = images.slice(start,start+3);
    const results = await Promise.all(batch.map(async (b,i)=>{
      const result = start+i>=MAX_IMAGES ? {reason:'超过单篇 48 张上限'} :
        b.src ? {src:b.src} : await load(b);
      progress(++done,images.length);
      return result;
    }));
    if (signal.aborted) return 0;
    batch.forEach((block,i)=>{
      const {src,reason}=results[i];
      const label = block.role==='hero' ? '文章封面' : '正文插图 '+(++number);
      delete block.remote;
      delete block.alternatives;
      if (!src || (!seen.has(src) && bytes+src.length>LIMIT)) {
        failures.push(label+'：'+(reason || '达到本篇图片缓存上限'));
        return;
      }
      if (seen.has(src)) {
        const prior=seen.get(src);
        prior.caption ||= block.caption;
        prior.credit ||= block.credit;
        delete block.src;
        return;
      }
      seen.set(src,block);
      block.src=src;
      block.key ||= block.role==='hero' ? 'cover' : 'img'+number;
      bytes+=src.length;
    });
  }
  article.blocks = article.blocks.filter(b=>b.kind!=='image' || b.src);
  article.imageErrors = failures;
  return failures.length;
}
