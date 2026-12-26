// Geometry is in unscaled board units. Never mutate a note while previewing.
(function(root,factory){
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.FineLayout=api;
})(globalThis,function(){
  'use strict';
  function plan(rects,op,gap=12) {
    const out=rects.map(r=>({...r}));
    if(out.length<2) return out;
    const horizontal=['left','center','right','x','w'].includes(op);
    const pos=horizontal?'x':'y', extent=horizontal?'w':'h';
    const min=Math.min(...out.map(r=>r[pos]));
    const max=Math.max(...out.map(r=>r[pos]+r[extent]));
    if(op==='w'||op==='h'){
      const largest=Math.max(...out.map(r=>r[extent]));
      for (const r of out) r[extent]=largest;
    }else if(op==='x'||op==='y'){
      const sorted=out.slice().sort((a,b)=>a[pos]-b[pos]);
      const room=max-min-out.reduce((sum,r)=>sum+r[extent],0);
      const step=room>=0 ? room/(out.length-1) : gap;
      let at=min;
      for(const r of sorted){ r[pos]=Math.round(at);at+=r[extent]+step; }
    }else{
      for(const r of out) r[pos]=['left','top'].includes(op)?min:
        ['right','bottom'].includes(op)?max-r[extent]:Math.round((min+max-r[extent])/2);
    }
    return out;
  }
  const hits=(a,b)=>a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h;

  // Align on one axis and keep reading order on the other. Equal-size
  // operations instead flow along the growing dimension. Distribution can
  // slide across rows/columns without changing its prescribed gaps.
  function resolve(source,op,fixed,gap=12) {
    const out=plan(source,op,gap);
    const axis=['left','right','center','x','h'].includes(op)?'y':'x';
    const size=axis==='x'?'w':'h',cross=axis==='x'?'y':'x';
    const crossSize=cross==='x'?'w':'h';
    const lane=!['w','h','x','y'].includes(op);
    const moving=out.slice().sort((a,b)=>a[axis]-b[axis]||a[cross]-b[cross]);
    const obstacles=fixed.slice().sort((a,b)=>a[axis]-b[axis]);
    const placed=[];
    let separated=false, avoided=null;
    for(const r of moving){
      let end=-Infinity;
      for(const other of placed){
        if(lane || (r[cross]<other[cross]+other[crossSize] &&
            other[cross]<r[cross]+r[crossSize])){
          end=Math.max(end,other[axis]+other[size]);
        }
      }
      if(end>r[axis]){
        separated=true;
        r[axis]=Math.ceil(end+gap);
      }
      // Jump past each fixed interval at most once. No pixel-by-pixel search.
      for(const other of obstacles){
        if(other[axis]>=r[axis]+r[size])break;
        if(!hits(r,other))continue;
        avoided ||= other;
        r[axis]=Math.ceil(other[axis]+other[size]+gap);
      }
      placed.push(r);
    }
    return {out,separated,avoided};
  }
  function conflicts(out,fixed) {
    const collision=new Set();
    out.forEach((r,i)=>{
      if(fixed.some(f=>hits(f,r)))collision.add(i);
      for(let j=0;j<i;j++)if(hits(r,out[j])){collision.add(i);collision.add(j)}
    });
    return collision;
  }
  function blocked(out,fixed){
    return conflicts(out,fixed).size>0;
  }
  const groups=[['align','left','center','right','top','middle','bottom'],['space','x','y'],['size','w','h']];
  const paths={
    left:'M4 3v18M8 8h12M8 16h8',center:'M12 2v20M3 8h18M6 16h12',right:'M20 3v18M4 8h12M8 16h8',
    top:'M3 4h18M8 8v12M16 8v8',middle:'M2 12h20M8 3v18M16 6v12',bottom:'M3 20h18M8 4v12M16 8v8',
    x:'M3 4v16M21 4v16M9 7v10h6V7Z',y:'M4 3h16M4 21h16M7 9h10v6H7Z',
    w:'M3 4v16M21 4v16M6 12h12m-3-3 3 3-3 3M9 9l-3 3 3 3',h:'M4 3h16M4 21h16M12 6v12m-3-3 3 3 3-3M9 9l3-3 3 3'
  };
  let panel,button,op='',signature,projection;
  const selected=()=>visibleNotes().filter(n=>selectedNotes.has(n.id)&&boardEls.has(n.id));
  const rects=notes=>notes.map(n=>({id:n.id,x:effPos(n).x,y:effPos(n).y,w:n.w||LAYOUT.defaultW,h:Math.max(n.h||0,LAYOUT.defaultH)}));
  const stamp=r=>JSON.stringify([layoutScopeKey(),filter.archive,r]);
  const placed=new Map();
  function clear(){
    for(const [card,scroll] of placed){
      card.removeAttribute('data-layout');
      for(const key of ['x','y','w','h'])card.style.removeProperty('--layout-'+key);
      if(scroll)scroll.body.scrollTo(scroll.x,scroll.y);
    }
    if(placed.size)scheduleCanvasLinks();
    placed.clear();
    op='';
  }
  let beforePan;
  function revealChange(){
    const canvas=$('#canvas'), first=$('#board .note[data-layout=target]');
    if(!first)return;
    const box=canvas.getBoundingClientRect(), rect=first.getBoundingClientRect();
    if(rect.left>=box.left && rect.top>=box.top && rect.right<=box.left+canvas.clientWidth &&
        rect.bottom<=box.top+canvas.clientHeight)return;
    beforePan ||= {left:canvas.scrollLeft,top:canvas.scrollTop,zoom:boardZoom()};
    first.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'});
  }
  function close(focus=false,applied=false){
    clear();
    panel.hidden=true;
    $('#batchBar').classList.remove('fine-active');
    button.setAttribute('aria-expanded','false');
    $('use',button).setAttribute('href','#ui-cm-align-left');
    if(beforePan && !applied && beforePan.zoom===boardZoom()){
      $('#canvas').scrollTo(beforePan.left,beforePan.top);
    }
    beforePan=null;
    if(focus)button.focus({preventScroll:true});
  }
  function sync(board,count){
    if(!button)return;
    button.classList.toggle('hidden',!board);
    button.disabled=!board||dataReadonly||count<2;
    if(!panel.hidden && (button.disabled || !multiSelect || stamp(rects(selected()))!==signature))close();
  }
  function preview(action,commit=false){
    const notes=selected(),source=rects(notes);
    if(!multiSelect||dataReadonly||state.settings.viewMode!=='board'||stamp(source)!==signature){
      close();return;
    }
    const fixed=fixedLayoutRects(notes);
    const {out,separated,avoided}=resolve(source,action,fixed,LAYOUT.gap);
    const next=stamp(out);
    // Never apply a different projection after an intervening layout edit.
    const revised=commit && projection!==next;
    const collisions=conflicts(out,fixed);
    const changed=out.map((r,i)=>['x','y','w','h'].some(k=>source[i][k]!==r[k]));
    const valid=!collisions.size && changed.some(Boolean);
    if(commit && valid && !revised){
      close(false,true);
      pushUndo();
      notes.forEach((note,i)=>{
        const r=out[i];
        if (source[i].x!==r.x || source[i].y!==r.y) setEffPos(note,r.x,r.y);
        if (source[i].w!==r.w) note.w=r.w;
        if (source[i].h!==r.h) note.h=r.h;
      });
      save();renderAll('layout');
      button.focus({preventScroll:true});
      return;
    }
    clear();op=action;projection=next;
    for(const b of panel.querySelectorAll('[data-op]'))b.setAttribute('aria-pressed',String(b.dataset.op===action));
    $('#applyLayout').disabled=!valid;
    const hint=$('output',panel);
    const reason=collisions.size?'fine_block':revised?'fine_revised':
      avoided?(boardEls.has(avoided.id)?'fine_fixed':'fine_hidden'):
      !valid?'fine_none':separated?'fine_separated':'fine_preview';
    const location=avoided || out[collisions.values().next().value];
    hint.textContent=t(reason)+(location?' ('+Math.round(location.x)+', '+Math.round(location.y)+')':'');
    hint.classList.toggle('conflict',!!collisions.size);
    // Project geometry on the actual paper. Do not clone editors, update
    // persisted positions, or paint a second rectangle at either endpoint.
    out.forEach((r,i)=>{
      const card=boardEls.get(r.id);
      const body=card.querySelector('.note-body,.gadget-body');
      placed.set(card,body && {body,x:body.scrollLeft,y:body.scrollTop});
      card.dataset.layout=collisions.has(i)?'conflict':valid&&changed[i]?'target':'anchor';
      if(valid&&changed[i])for(const key of ['x','y','w','h'])card.style.setProperty('--layout-'+key,r[key]+'px');
    });
    if(valid && (avoided || separated))revealChange();
    scheduleCanvasLinks();
  }
  function open(){
    if(!panel.hidden)return close(true);
    const notes=selected();
    if(notes.length<2||dataReadonly)return;
    WorkspaceMotion.interrupt();
    signature=stamp(rects(notes));
    panel.replaceChildren();
    for(const [name,...actions] of groups){
      const row=document.createElement('div');
      row.className='fine-row';
      row.setAttribute('role','group');
      row.setAttribute('aria-label',t('fine_'+name));
      for(const action of actions){
        const b=document.createElement('button');
        b.dataset.op=action;
        b.title=t('fine_'+action);
        b.setAttribute('aria-label',b.title);
        b.setAttribute('aria-pressed','false');
        b.disabled=name==='space'&&notes.length<3;
        b.innerHTML='<svg aria-hidden="true" class="ui-icon" viewBox="0 0 24 24"><path d="'+paths[action]+'"/></svg>';
        b.onclick=()=>preview(action);
        row.append(b);
      }
      panel.append(row);
    }
    const footer=document.createElement('div');
    footer.className='fine-actions';
    footer.innerHTML='<output aria-live="polite"></output><button id="cancelLayout"></button><button id="applyLayout" disabled></button>';
    footer.querySelector('output').textContent=t('fine_hint');
    const apply=footer.querySelector('#applyLayout'),cancel=footer.querySelector('#cancelLayout');
    apply.textContent=t('fine_apply');
    cancel.textContent=t('cancel');
    cancel.onclick=()=>close(true);
    apply.onclick=()=>preview(op,true);
    panel.append(footer);
    panel.hidden=false;
    button.setAttribute('aria-expanded','true');
    $('use',button).setAttribute('href','#ui-back');
    $('#batchBar').classList.add('fine-active');
    panel.querySelector('button').focus({preventScroll:true});
  }
  function bind(){
    button=$('#btnFine');
    panel=document.createElement('div');
    panel.id='finePanel';panel.hidden=true;
    button.after(panel);
    button.setAttribute('aria-controls',panel.id);
    button.onclick=open;
    document.addEventListener('keydown',e=>{
      if(panel.hidden || e.isComposing)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();close(true);
      }else if(e.key==='Enter'&&op&&!$('#applyLayout').disabled&&e.target.dataset.op===op){
        e.preventDefault();preview(op,true);
      }else if(e.target.dataset.op && ['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();
        const options=[...panel.querySelectorAll('[data-op]:enabled')];
        const i=options.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1);
        options[(i+options.length)%options.length].focus({preventScroll:true});
      }
    },true);
    document.addEventListener('pointerdown',e=>{
      if(panel.hidden||e.button===1||spaceDown||e.target.closest('#batchBar,#canvasToolbar'))return;
      // Scrolling (including scrollbar dragging) never dismisses the preview.
      const canvas=$('#canvas'),box=canvas.getBoundingClientRect();
      if(e.target===canvas&&(e.clientX>=box.left+canvas.clientWidth||e.clientY>=box.top+canvas.clientHeight))return;
      if(e.target.closest('#canvas')){
        e.preventDefault();e.stopImmediatePropagation();
      }
      close();
    },true);
    sync(state.settings.viewMode==='board',0);
  }
  return {bind,sync,plan,resolve,blocked};
});
