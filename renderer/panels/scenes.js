// Scene layouts stay local to this display setup. The main process owns visibility.
const renderSceneBar = (() => {
  let layout, wired = false;
  const update = next => { layout = next; renderDesktopNotes(); };
  async function request(action) {
    try {
      const result = await window.api.desktopScene(action);
      if (result) { update(result); return true; }
    } catch (err) { console.error('[scenes]',err); }
    renderDesktopNotes();
    toast(t('scene_error'));
    return false;
  }

  function edit(scene, notes) {
    const modal = document.createElement('dialog');
    modal.className = 'scene-dialog';
    modal.setAttribute('aria-label',t(scene?'scene_edit':'scene_new'));
    modal.innerHTML = '<form><h3></h3><input maxlength="36" required autofocus><p></p><section></section>' +
      '<footer><button type="button" class="sp-btn ghost remove"></button><button class="sp-btn ghost cancel" type="button"></button>' +
      '<button type="submit" class="sp-btn primary"></button></footer></form>';
    $('h3',modal).textContent=modal.getAttribute('aria-label');
    const input=$('input',modal);
    input.placeholder = t('scene_name');
    input.setAttribute('aria-label', t('scene_name'));
    input.value = scene?.name || '';
    $('p',modal).textContent=t('scene_info');
    for (const note of notes) {
      const row=document.createElement('label');
      const box=document.createElement('input');
      box.type='checkbox';
      box.checked=!scene || scene.ids.includes(note.id);
      box.value=note.id;
      row.append(box,document.createTextNode(note.title || note.content?.slice(0,56) || t('untitled')));
      $('section',modal).append(row);
    }
    const remove=$('.remove',modal);
    remove.hidden=!scene;
    remove.textContent=t('scene_remove');
    remove.onclick=async()=>{
      modal.close();
      if (await confirmModal(t('scene_remove'),t('scene_confirm'))) await request({type:'delete',id:scene.id});
    };
    const cancel=$('.cancel',modal);
    cancel.textContent=t('cancel');
    cancel.onclick=()=>modal.close();
    $('button[type=submit]',modal).textContent=t('save');
    input.oninput=()=>input.setCustomValidity('');
    $('form',modal).onsubmit=async e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name || layout.scenes.some(s=>s.id!==scene?.id && s.name===name)) {
        input.setCustomValidity(t('scene_error')); input.reportValidity(); return;
      }
      const ids=Array.from(modal.querySelectorAll('input:checked'), el=>el.value);
      if (await request({type:'save',id:scene?.id, name,ids})) modal.close();
      else $('p',modal).textContent=t('scene_error');
    };
    modal.onclose=()=>modal.remove();
    document.body.append(modal);
    modal.showModal();
    input.select();
  }
  return notes=>{
    if (!wired) {
      wired=true;
      window.api.onDesktopScenes(update);
      window.api.desktopScene({type:'get'}).then(update).catch(()=>toast(t('scene_error')));
    }
    if (!layout) return;
    const active=layout.scenes.find(s=>s.id===layout.active);
    $('#sceneBar').classList.toggle('hidden',!notes.length && !layout.scenes.length);
    const selector=$('#sceneSelect');
    selector.setAttribute('aria-label',t('scene_select'));
    selector.replaceChildren(new Option(t('scene_all'),''),...layout.scenes.map(s=>new Option(s.name,s.id)));
    selector.value=layout.active;
    selector.title=active?.name || t('scene_all');
    selector.onchange=()=>request({type:'select',id:selector.value});
    const add=$('#sceneNew'), change=$('#sceneEdit');
    add.setAttribute('aria-label',add.title=t('scene_new'));
    change.setAttribute('aria-label',change.title=t('scene_edit'));
    change.hidden=!active;
    add.onclick=()=>edit(null,notes);
    change.onclick=()=>edit(active,notes);
    return active;
  };
})();
