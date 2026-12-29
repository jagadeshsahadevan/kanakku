// Builds page elements from text only, so nothing typed into the sheet can run as code.
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : String(x))));
  return el;
}
const dlg = () => document.getElementById('sheet');
export const closeDialog = () => dlg().close();
export function openDialog(...content) {
  const d = dlg();
  d.replaceChildren(...content);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
let timer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000);
}

/* fields: { name, label, type:'text|number|date|month|select|checks|textarea', value, options:[[value,label]], hint, optional, when(values) }
   submit(values) may throw an Error with a message to show in the form. live(values) returns preview content. */
export function formDialog({ title, intro, fields, action = 'Save', submit, live, remove }) {
  const inputs = {};
  const error = h('p.err', { role: 'alert' }), preview = h('div');
  const read = () => Object.fromEntries(fields.map((f) => {
    const el = inputs[f.name];
    if (f.type === 'checks') return [f.name, [...el.querySelectorAll('input:checked')].map((x) => x.value)];
    if (f.type === 'number') return [f.name, el.value.trim() === '' ? '' : Number(el.value)];
    return [f.name, el.value.trim()];
  }));
  const wraps = fields.map((f) => {
    let el;
    if (f.type === 'select') { el = h('select', {}, f.options.map(([v, l]) => h('option', { value: v }, l))); el.value = f.value ?? f.options[0]?.[0] ?? ''; }
    else if (f.type === 'checks') el = h('div.checks', {}, f.options.map(([v, l]) => h('label', {}, h('input', { type: 'checkbox', value: v, checked: (f.value || []).includes(v) }), l)));
    else if (f.type === 'textarea') el = h('textarea', { rows: 2, value: f.value ?? '' });
    else el = h('input', { type: f.type || 'text', value: f.value ?? '', ...(f.type === 'number' && { step: 'any', inputmode: 'decimal' }), autocomplete: 'off', list: f.suggest && 'dl-' + f.name });
    inputs[f.name] = el;
    const tag = f.type === 'checks' ? 'div.field' : 'label.field';
    return h(tag, {}, h('span', {}, f.label), el, f.suggest && h('datalist', { id: 'dl-' + f.name }, f.suggest.map((v) => h('option', { value: v }))), f.hint && h('small', {}, f.hint));
  });
  const update = () => {
    const v = read();
    fields.forEach((f, i) => { wraps[i].hidden = f.when ? !f.when(v) : false; });
    if (live) { try { preview.replaceChildren(...[live(v)].flat().filter(Boolean)); } catch (e) { preview.replaceChildren(h('p.soft', {}, e.message)); } }
  };
  const save = h('button.btn.main', { type: 'submit' }, action);
  const run = async (fn) => {
    error.textContent = ''; save.disabled = true;
    try { await fn(); } catch (e) { error.textContent = e.message; error.scrollIntoView({ block: 'nearest' }); } finally { save.disabled = false; }
  };
  const form = h('form', {
    novalidate: true, oninput: update, onsubmit: (e) => {
      e.preventDefault();
      if (save.disabled) return;
      run(async () => {
        const v = read();
        for (const f of fields) {
          if (f.when && !f.when(v)) continue;
          const x = v[f.name];
          if (f.type === 'number' && Number.isNaN(x)) throw new Error(`${f.label}: enter a number.`);
          if (!f.optional && (x === '' || x?.length === 0)) throw new Error(`Fill in "${f.label}".`);
        }
        await submit(v);
      });
    },
  }, h('h2', {}, title), intro && h('p.soft', {}, intro), wraps, live && h('div.result', {}, preview), error,
  h('div.acts', {}, save, h('button.btn', { type: 'button', onclick: closeDialog }, 'Cancel'),
    remove && h('button.btn.bad', { type: 'button', onclick: (e) => {
      if (e.currentTarget.dataset.sure) run(remove); else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Tap again to delete'; }
    } }, 'Delete')));
  openDialog(form); update();
}
