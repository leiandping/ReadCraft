import {defaults, fonts, normalizeLayout} from './layout.js';
import {icon} from './icons.js';
const $ = id => document.getElementById(id);

const fields = [
  ['size','正文字号','pt',9,26,1],
  ['title','标题字号','pt',12,38,1],
  ['leading','行间距','倍',1,3,0.1],
  ['tracking','字符间距','pt',-0.5,3,0.1],
  ['spacing','段落间距','pt',0,36,1],
  ['margin','页边距','cm',0.8,5,0.01],
  ['indent','首行缩进','字符',0,4,0.5]
];
const toggles = [
  ['journalHeader','显示期刊页眉'],
  ['cover','保留文章封面'],['illustrations','保留正文插图'],
  ['captions','保留图片说明'],['credits','保留摄影署名'],
  ['author','显示作者'],['date','显示发布日期'],['source','显示文章来源'],
  ['pageNumbers','显示页码'],['paragraphNumbers','显示段落编号']
];
const bound = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
function fraction(v,min,max) { return 100*(v-min)/(max-min)+'%'; }

export function initControls(saved,onChange) {
  const value = normalizeLayout(saved);
  const refresh = [];
  const set = (name,next) => {
    value[name] = next;
    refresh.forEach(f=>f());
    onChange(value);
  };
  const font = $('font');
  fonts.forEach(name=>{
    const option = new Option(name,name);
    option.style.fontFamily = name === 'Palatino' ? 'Palatino Linotype' : name;
    font.add(option);
  });
  refresh.push(()=>{
    font.value = value.font;
    font.style.fontFamily = value.font === 'Palatino' ? 'Palatino Linotype' : value.font;
  });
  font.onchange = () => set('font',font.value);
  for (const [name,label,unit,min,max,step] of fields) {
    const row = document.createElement('div');
    row.className = 'setting';
    const caption = document.createElement('label');
    caption.textContent = label;
    caption.htmlFor = name;
    const numeric = document.createElement('label');
    numeric.className = 'num';
    const input = document.createElement('input');
    Object.assign(input,{type:'number',id:name,min,max,step});
    input.setAttribute('aria-label',label);
    const suffix = document.createElement('span');
    suffix.textContent = unit;
    numeric.append(input,suffix);
    row.append(caption);
    const change = v=>set(name, Number(bound(v,min,max).toFixed(2)));
    if (name === 'size' || name === 'title') {
      const stepper = document.createElement('div');
      stepper.className = 'stepper';
      const btn = delta => {
        const b = document.createElement('button');
        const increase = delta>0;
        b.title = (increase ? '增大' : '减小') + label;
        b.setAttribute('aria-label',b.title);
        b.append(icon(increase ? 'plus' : 'minus',15));
        b.onclick = () => change(value[name]+delta*step);
        refresh.push(()=>b.disabled = increase ? value[name]>=max : value[name]<=min);
        return b;
      };
      stepper.append(btn(-1),numeric,btn(1));
      row.append(stepper);
      $('fontSizes').append(row);
    } else {
      const range = document.createElement('input');
      Object.assign(range,{type:'range',min,max,step,id:name+'Range'});
      range.setAttribute('aria-label',label+'滑块');
      range.oninput = () => change(range.valueAsNumber);
      row.append(range,numeric);
      $('spacing').append(row);
      refresh.push(()=>{
        range.value = value[name];
        range.style.setProperty('--value',fraction(value[name],min,max));
      });
    }
    refresh.push(()=>{if (document.activeElement !== input) input.value = value[name];});
    input.oninput = () => {
      if (input.value !== '' && input.validity.valid) change(input.valueAsNumber);
    };
    input.onblur = () => {
      if (input.value !== '') change(min+Math.round((input.valueAsNumber-min)/step)*step);
      input.value = value[name];
    };
    input.onkeydown = e=>{if(e.key==='Enter') input.blur();};
    input.onfocus = ()=>input.select();
  }
  for (const button of $('alignment').children) {
    const align = button.dataset.value;
    button.onclick = ()=>set('align',align);
    refresh.push(()=>{
      button.classList.toggle('active',value.align === align);
      button.setAttribute('aria-pressed',String(value.align === align));
    });
  }
  for (const [name,caption] of toggles) {
    const label = document.createElement('label');
    label.textContent = caption;
    const toggle = document.createElement('input');
    Object.assign(toggle,{type:'checkbox',id:name});
    toggle.setAttribute('role','switch');
    label.append(toggle);
    $('switches').append(label);
    toggle.onchange = ()=>set(name,toggle.checked);
    refresh.push(()=>{
      if (name==='journalHeader') {
        toggle.disabled = !value.source;
        label.title = value.source ? '在每页左上角显示刊名、栏目及刊期或发布日期' : '请先开启“显示文章来源”';
      }
      toggle.checked = !toggle.disabled && value[name];
    });
  }
  $('reset').onclick = ()=>{
    Object.assign(value,defaults);
    refresh.forEach(f=>f());
    onChange(value,true);
  };
  refresh.forEach(f=>f());
  return value;
}
