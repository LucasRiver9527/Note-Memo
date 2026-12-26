const $ = id => document.getElementById(id);
const form = $('capture');
const title = $('title');
const content = $('content');
const group = $('group');
const pin = $('pin');
const save = $('save');
const status = $('status');
const api = window.quickCaptureApi;
const mode = $('mode'), target = $('target'), again = $('again');
let templates = [];
const appending = () => mode.value==='append';
const template = () => templates.find(t=>'t:'+t.id===mode.value);
const copy = {
  zh: {
    note:'便签', todo:'待办清单', append:'追加到…', templates:'套用模板', target:'选择最近编辑的便签',
    none:'暂无可追加的普通便签', lines:'每行一项，也可以粘贴清单…', extra:'补充内容，将接在模板后面…',
    again:'保存并继续', saved:'已保存，可以继续记录', conflict:'目标已变更，内容已保留，请重新选择。',
    heading: '快速记录', title: '标题', optional: '标题（可选）', body: '正文',
    placeholder: '写下刚想到的事…', group: '分组', ungrouped: '未分组', pin: '钉到桌面',
    save: '保存', saving: '保存中…', done: '完成', empty: '写下标题或正文即可保存。',
    failed: '保存失败，内容已保留，可以重试。', readonly: '存档处于只读状态，请先在工作区恢复。',
    unpinned: '便签已保存，钉到桌面失败。', retry: '重试钉桌', pinning: '正在钉桌…',
    missing: '原便签已变更，请回到工作区查看。', palette: '本次便签颜色', custom: '自定义颜色',
    colors: ['默认颜色', '明黄', '粉红', '薄荷', '天蓝', '丁香', '杏橙']
  },
  en: {
    note:'Note',todo:'Checklist',append:'Append to…',templates:'Templates',target:'Choose a recent note',
    none:'No editable notes',lines:'One task per line…',extra:'Add text after the template…',
    again:'Save & next',saved:'Saved. Ready for another.',conflict:'Target changed. Text kept. Choose again.',
    heading: 'Quick Capture', title: 'Title', optional: 'Title (optional)', body: 'Note',
    placeholder: 'Write down a thought…', group: 'Group', ungrouped: 'Ungrouped', pin: 'Pin to desktop',
    save: 'Save', saving: 'Saving…', done: 'Done', empty: 'Enter a title or a note to save.',
    failed: 'Save failed. Your text is still here. Try again.', readonly: 'Storage is read-only. Recover it in the workspace first.',
    unpinned: 'Note saved. Could not pin it to the desktop.', retry: 'Retry pin', pinning: 'Pinning…',
    missing: 'The original note changed. Check the workspace.', palette: 'Color for this note', custom: 'Custom color',
    colors: ['Default color', 'Yellow', 'Pink', 'Mint', 'Blue', 'Lilac', 'Peach']
  }
};
let text = copy.zh;
let pending = false;
let savedWithoutPin = false;
let selectedColor = '';
let defaultColor = '';
let message = '';
let revision = 0;
const validColor = value => /^#[0-9a-f]{6}$/i.test(value);

function updateControls() {
  const locked = pending || savedWithoutPin;
  title.readOnly = content.readOnly = locked;
  group.disabled = pin.disabled = $('customColor').disabled = locked;
  for (const button of $('swatches').children) button.disabled = locked;
  $('toggleTitle').disabled = pending;

  mode.disabled = target.disabled = again.disabled = locked;
  target.hidden = !appending();
  $('toggleTitle').hidden = group.hidden = $('palette').hidden = appending();
  if (appending()) title.hidden = true;
  $('toggleTitle').setAttribute('aria-expanded', String(!title.hidden));
  target.title=target.selectedOptions[0]?.textContent || '';
  $('titleLabel').textContent = title.hidden && title.value.trim() || text.title;
  again.hidden = savedWithoutPin;
  again.textContent = text.again;
  again.title = text.again+' · Ctrl + Shift + Enter';
  pin.hidden = savedWithoutPin || appending();
  const seed = template();
  const list = mode.value==='todo' || seed?.todo;
  content.placeholder = list ? text.lines : seed ? text.extra : text.placeholder;
  title.placeholder = seed?.title || text.optional;
  $('sample').textContent = $('sample').title = seed?.sample || (list ? text.lines : '');
  form.classList.toggle('append',appending());
  $('done').hidden = !savedWithoutPin;
  $('done').disabled = pending;
  $('done').textContent = text.done;
  save.disabled = pending || message === 'missing';
  save.textContent = savedWithoutPin ? (pending ? text.pinning : text.retry) : (pending ? text.saving : text.save);
  status.textContent = text[message] || '';
}

function chooseColor(color) {
  selectedColor = color;
  const value = color || defaultColor;
  document.documentElement.style.setProperty('--note', value);
  $('customColor').value = value;
  let custom = true;
  for (const button of $('swatches').children) {
    const selected = button.dataset.color === color;
    if (selected) custom = false;
    button.setAttribute('aria-pressed', String(selected));
  }
  $('custom').classList.toggle('selected', custom && !!color);
}

function showColors(config) {
  defaultColor = validColor(config.defaultColor) ? config.defaultColor : '#a8e6cf';
  const colors = ['', ...config.colors.filter(validColor)];
  $('palette').setAttribute('aria-label', text.palette);
  $('customColor').setAttribute('aria-label', text.custom);
  $('custom').title = text.custom;
  $('swatches').replaceChildren(...colors.map((color, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', button.title = text.colors[i]);
    button.dataset.color = color;
    button.style.setProperty('--swatch', color || defaultColor);
    button.onclick = () => chooseColor(color);
    return button;
  }));
  chooseColor(selectedColor);
}

async function refresh() {
  const request = ++revision;
  const config = await api.config().catch(() => null);
  if (!config || request !== revision) return;
  text = config.language === 'en' ? copy.en : copy.zh;
  document.documentElement.lang = config.language === 'en' ? 'en' : 'zh-CN';
  document.documentElement.toggleAttribute('data-dark', !config.light);
  if (validColor(config.accent)) document.documentElement.style.setProperty('--accent', config.accent);
  $('heading').textContent = text.heading;
  title.placeholder = text.optional;
  title.setAttribute('aria-label', text.title);
  content.placeholder = text.placeholder;
  content.setAttribute('aria-label', text.body);
  group.setAttribute('aria-label', text.group);
  $('pinLabel').textContent = text.pin;
  const current = group.value;
  group.replaceChildren(new Option(text.ungrouped, ''), ...config.groups.map(({ name, id }) => new Option(name, id)));
  group.value = config.groups.some(({ id }) => id === current) ? current : '';
  const prev = mode.value;
  templates = config.templates || [];
  mode.setAttribute('aria-label',text.heading);
  mode.replaceChildren(new Option(text.note,'note'),new Option(text.todo,'todo'),new Option(text.append,'append'));
  const groupOptions=document.createElement('optgroup');
  groupOptions.label=text.templates;
  for(const entry of templates)groupOptions.append(new Option(entry.name,'t:'+entry.id));
  mode.append(groupOptions);
  if (prev) {
    if (![...mode.options].some(o=>o.value===prev)) mode.add(new Option(text.conflict,prev));
    mode.value=prev;
  }
  target.setAttribute('aria-label',text.target);
  const previous = target.value;
  const options = config.recent || [];
  target.replaceChildren(new Option(options.length ? text.target : text.none,''),
    ...options.map(o=>new Option(o.name,o.key)));
  target.value = options.some(o=>o.key===previous) ? previous : '';
  if (appending() && previous && !target.value) message='conflict';
  showColors(config);
  updateControls();
}

function reset() {
  form.reset();
  group.selectedIndex = 0;
  title.hidden = true;
  pin.setAttribute('aria-pressed', 'false');
  message = '';
  savedWithoutPin = false;
  chooseColor('');
  updateControls();
}

function hide() {
  if (pending) return;
  if (savedWithoutPin) reset();
  api.hide();
}

mode.onchange = () => {
  message='';
  chooseColor(template()?.color || '');
  updateControls();
  (appending()?target:content).focus();
};
target.onchange = () => { message=''; updateControls(); content.focus(); };
content.oninput = () => { if (message==='saved' || message==='empty') {message='';updateControls()} };
$('done').onclick = hide;
$('toggleTitle').onclick = () => {
  title.hidden = !title.hidden;
  updateControls();
  (title.hidden ? content : title).focus();
};
$('customColor').oninput = event => chooseColor(event.target.value);
pin.addEventListener('click', () => pin.setAttribute('aria-pressed', String(pin.getAttribute('aria-pressed') !== 'true')));
document.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') hide();
  else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit(event.shiftKey && !savedWithoutPin ? again : save);
  } else if (event.key === 'Enter' && event.target === title) {
    event.preventDefault();
    content.focus();
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (pending || message === 'missing') return;
  const keepOpen = event.submitter===again && !savedWithoutPin;
  if (!savedWithoutPin && appending() && !target.value) {
    message='target';updateControls();target.focus();return;
  }
  if (!savedWithoutPin && !mode.value.startsWith('t:') && !content.value.trim() && (mode.value!=='note'||!title.value.trim())) {
    message = 'empty';
    updateControls();
    content.focus();
    return;
  }
  pending = true;
  message = '';
  updateControls();
  const request = savedWithoutPin ? { retryPin: true } : {
    mode:mode.value.startsWith('t:')?'template':mode.value,
    key:appending()?target.value:mode.value.slice(2),again:keepOpen,
    title: title.value, content: content.value, groupId: group.value, color: selectedColor,
    pin: pin.getAttribute('aria-pressed') === 'true'
  };
  const result = await api.save(request).catch(() => 'failed');
  pending = false;
  if (result === 'saved') {
    const groupId = group.value, kind = mode.value;
    reset();
    if (keepOpen) {
      group.value = groupId;
      if (kind==='todo') mode.value=kind;
      message='saved';updateControls();content.focus();refresh();
    }
    return;
  }
  if (result === 'conflict') { target.value=''; refresh(); }
  if (result === 'unpinned') savedWithoutPin = true;
  message = savedWithoutPin && result === 'failed' ? 'unpinned' : text[result] ? result : 'failed';
  updateControls();
  (save.disabled ? $('done') : savedWithoutPin ? save : content).focus();
});

window.addEventListener('focus', () => {
  if (!pending) (save.disabled ? $('done') : savedWithoutPin ? save : content).focus();
  refresh();
});
refresh();
