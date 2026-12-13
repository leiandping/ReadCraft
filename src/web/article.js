// Article data has no HTML. Inline text runs allow only two styles.
// A paragraph, subheading, quotation or list item is represented by {kind, runs}.
// Images contain a local raster reference and plain text, never a remote URL after import.
export const plain = block => block.runs?.map(r => r.text).join('') ?? block.caption ?? '';
export const textOf = article => article.blocks.map(plain).join('\n');
export const words = article => (textOf(article).match(/[A-Za-z0-9]+(?:[’'-][A-Za-z]+)*/g) || []).length;
export const uniqueId = () => crypto.randomUUID();
export const clean = value => String(value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
export const validImage = src => src === 'forest.jpg' || /^data:image\/(jpeg|png|gif|webp|avif);base64,/.test(src || '');
export function fullDate(value, month='long') {
  if (!value) return '';
  const date = new Date(value.slice(0,10) + 'T12:00:00');
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-US', {month,day:'numeric',year:'numeric'});
}

// Older, locally saved practice articles only have a category.
export const sectionOf = article => article.section ?? (article.example ? article.category : '') ?? '';

export function pushRun(runs, text, bold = false, italic = false) {
  if (!text) return;
  const last = runs.at(-1);
  if (last && last.bold === bold && last.italic === italic) last.text += text;
  else runs.push({text, bold, italic});
}

function styled(line) {
  const runs = [];
  let bold = false, italic = false;
  for (const token of line.split(/(\\[\\*]|\*{1,3})/g)) {
    if (token === '*' || token === '***') italic = !italic;
    if (token === '**' || token === '***') bold = !bold;
    if (!/^\*{1,3}$/.test(token)) pushRun(runs, token.replace(/^\\([\\*])$/, '$1'), bold, italic);
  }
  // Plain pasted articles often use unmatched stars as footnotes.
  return bold || italic ? [{text:line}] : runs;
}

export function fromEditor(value, previous = []) {
  const images = new Map(previous.filter(b => b.kind === 'image').map(b => [b.key,b]));
  const blocks = [];
  for (let line of value.split(/\r\n?|\n/)) {
    line = line.trim();
    if (!line) continue;
    const ref = line.match(/^!\[(.*)\]\(image:([\w-]+)\)$/);
    if (ref && images.has(ref[2])) {
      blocks.push({...images.get(ref[2]), caption:ref[1]});
      continue;
    }
    const prefix = line.match(/^(#{1,5}|>|-)\s+/);
    const kind = !prefix ? 'p' : prefix[1] === '>' ? 'quote' : prefix[1] === '-' ? 'item' : 'heading';
    const runs = styled(line.slice(prefix?.[0].length || 0));
    if (runs.length) blocks.push({kind,runs});
  }
  return blocks;
}

export function toEditor(blocks) {
  return blocks.map(b => {
    if (b.kind === 'image') return '![' + (b.caption || '') + '](image:' + b.key + ')';
    const prefix = ({heading:'## ', quote:'> ', item:'- '})[b.kind] || '';
    return prefix + b.runs.map(({text,bold,italic}) => {
      const mark = (bold ? '**' : '') + (italic ? '*' : '');
      return mark + text.replace(/[\\*]/g,'\\$&') + mark;
    }).join('');
  }).join('\n\n');
}

export function summarize(article) {
  const {blocks, ...summary} = article;
  return {...summary, words:words(article), search:[article.title,article.author,article.source,
    sectionOf(article),article.issue,textOf(article)].join('\n').toLocaleLowerCase()};
}
