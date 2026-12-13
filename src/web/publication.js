import {clean,fullDate} from './article.js';

// Keep only named or scalar values. An array of sections lists the primary one first.
function label(value) {
  for (const item of [].concat(value)) {
    const name = item && typeof item === 'object' ? item.name ?? item['@value'] : item;
    if (typeof name !== 'string' && typeof name !== 'number') continue;
    const text = clean(String(name));
    if (text && !/^https?:\/\//i.test(text)) return text;
  }
  return '';
}

export function publicationDate(value) {
  const parts = label(value).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
  if (!parts) return '';
  const date = [parts[1],parts[2].padStart(2,'0'),parts[3].padStart(2,'0')].join('-');
  const parsed = new Date(date+'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : '';
}

// Follow only this article's isPartOf chain, never an unrelated issue elsewhere
// in the page graph. Bound the walk even when references form a cycle.
function publicationParts(schema,refs) {
  const pending = [schema], seen = new Set();
  let journal='', volume='', issue='', issueName='', coverDate='';
  for (let i=0; i<pending.length && i<24; i++) {
    const item = pending[i];
    const id = typeof item === 'string' ? item : item?.['@id'];
    const part = refs.get(id) || item;
    if (!part || typeof part !== 'object' || seen.has(part)) continue;
    seen.add(part);
    const type = String(part['@type'] || '');
    if (/(?:^|[/,])(?:Periodical|Newspaper|Magazine|Journal)(?:$|,)/i.test(type)) journal ||= label(part.name);
    if (/PublicationIssue/i.test(type)) {
      coverDate ||= publicationDate(part.datePublished);
      issueName ||= label(part.name);
    }
    issue ||= label(part.issueNumber);
    volume ||= label(part.volumeNumber);
    if (part.isPartOf) pending.push(...[].concat(part.isPartOf).slice(0,24));
  }
  return {journal,volume,issue,issueName,coverDate};
}

// A breadcrumb is a fallback only if its last item identifies this article.
function parentSection(breadcrumb,schema) {
  if (!Array.isArray(breadcrumb) || breadcrumb.length<2) return '';
  const last = breadcrumb.at(-1), parent = breadcrumb.at(-2);
  const url = last?.item?.['@id'] || last?.item?.url || last?.item;
  const title = label(last?.name || last?.item?.name);
  if (!(typeof url==='string' && url && url===schema.url) && !(title && title===label(schema.headline))) return '';
  return label(parent?.name || parent?.item?.name);
}

export function publicationInfo(doc,{schema,refs,breadcrumb},meta) {
  const parts = publicationParts(schema,refs);
  const source = meta('citation_journal_title','prism.publicationName') || parts.journal ||
    meta('og:site_name') || label(schema.publisher) || meta('application-name');
  const sectionNode = doc.querySelector('[itemprop~="articleSection" i],article header [rel~="category"],main header [rel~="category"]');
  const section = [
    label(schema.articleSection), meta('article:section'), meta('parsely-section','citation_section','section'),
    clean(sectionNode?.getAttribute('content') || sectionNode?.textContent),
    meta('cXenseParse:recs:section','category'), parentSection(breadcrumb,schema), meta('page.section')
  ].find(s=>s && s.length<=100 && !/^(home|article|post|story|collection item|uncategorized|undefined|null)$/i.test(s)) || '';
  const volume = parts.volume || meta('citation_volume','prism.volume','volumeNumber');
  const number = parts.issue || meta('citation_issue','prism.number','issueNumber','article:issue');
  const coverDate = parts.coverDate || publicationDate(meta('prism.coverDate'));
  const designation = number ? (/^\d/.test(number) ? 'No. '+number : number) :
    fullDate(coverDate,'short') || parts.issueName;
  const issue = [
    volume && (/^\d/.test(volume) ? 'Vol. '+volume : volume),
    designation
  ].filter(Boolean).join(', ');
  const date = publicationDate(schema.datePublished) ||
    publicationDate(meta('article:published_time','date','datePublished','parsely-pub-date','pubdate',
      'citation_publication_date','citation_date','prism.publicationDate')) ||
    publicationDate(doc.querySelector('time[datetime]')?.dateTime);
  return {source:source.slice(0,150), section, issue:issue.slice(0,80), date};
}
