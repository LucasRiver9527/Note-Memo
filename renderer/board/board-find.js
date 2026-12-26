'use strict';
function bindBoardFind(){
 const input=$('#searchInput'), box=input.closest('.search-box'), recent=$('#btnRecentNotes'), oldPanel=$('#recentNotes');
 const strip=$('#filterStatus'),canvas=$('#canvas'), clear=$('#searchClear'), board=$('#board');
 const el=(tag,cls,text)=>{
   const e=document.createElement(tag);
   if(cls)e.className=cls;
   if(text!==undefined)e.textContent=text;
   return e;
 };
 const symbol=(id,cls='')=>'<svg aria-hidden="true" class="ui-icon '+cls+'"><use href="#ui-'+id+'"/></svg>';
 const popup=el('section','find-pop'),announce=el('div','find-sr');
 popup.id='findPop';
 popup.setAttribute('aria-label','查找便签');
 popup.hidden=true;
 announce.setAttribute('role','status');announce.setAttribute('aria-atomic','true');
 popup.innerHTML='<div class="find-left"><div class="find-hd"><b id="findHeading"></b><span id="findScope"></span><button type="button" class="find-topclose" aria-label="收起结果">'+symbol('close')+'</button></div>'+
    '<div id="findList" role="listbox" aria-labelledby="findHeading"></div>'+
    '<div id="findNone" hidden>'+symbol('search')+'<b></b><span></span><button type="button"></button></div></div>'+
    '<div class="find-right"><div id="findPaper" aria-hidden="true"></div>'+
    '<div class="find-actions"><button type="button" id="findOpen"></button><button type="button" id="findGo"></button></div></div>'+
    '<div class="find-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> <span id="returnHint">定位</span></span>'+
    '<span id="keyOpen"><kbd>Ctrl</kbd><kbd>Enter</kbd> 打开</span><button type="button" id="findDismiss">收起 <kbd>Esc</kbd></button></div>';
 document.body.append(popup,announce);
 const list=$('#findList'), paper=$('#findPaper'), none=$('#findNone'), primary=$('#findGo'), secondary=$('#findOpen');
 const toolbar=el('div','find-navigator');
 toolbar.innerHTML='<button id="findResults" type="button" aria-haspopup="listbox" aria-controls="findList">'+symbol('memo')+'<b></b>'+symbol('chevron-down')+'</button>'+
   '<span class="find-rule"></span><button aria-label="上一条" title="上一条  Shift + Enter" type="button" id="findPrev">'+symbol('back')+'</button>'+
   '<span class="find-num" aria-live="polite"></span><button aria-label="下一条" title="下一条  Enter" type="button" id="findNext">'+symbol('back','find-flip')+'</button>'+
   '<span class="find-rule"></span><div class="find-summary"></div><button type="button" id="findHere"></button>'+
   '<button type="button" id="findAround">'+symbol('map')+'<span></span></button>'+
   '<button type="button" title="仅清除搜索词，保留分组" id="findEnd">结束搜索 '+symbol('close')+'</button>';
 const tb=s=>toolbar.querySelector(s);
 let activeId=null,locatedId=null,items=[],modeKey='',navKey='',ime=false,hover=0,enterMouse=true;
 let marker=null;
 const query=()=>filter.query.trim();
 let recentMode=false;
 const panelQuery=()=>recentMode?'':query();
 const hint=el('button');hint.type='button';hint.id='findHint';
 hint.innerHTML=symbol('back')+'<span></span>';
 hint.setAttribute('aria-haspopup','listbox');hint.setAttribute('aria-controls','findList');
 $('#searchHint').after(hint);
 const expandScope=el('button','tb-btn empty-create hidden',t('find_all'));
 expandScope.type='button';expandScope.id='btnFindElsewhere';
 $('#btnClearFilters').after(expandScope);
 const elsewhere=()=>!!query()&&!filter.archive&&filter.group!=='all'&&state.notes.some(n=>
   !n.archived&&(!n.desktopPin||n.gadget)&&!isGroupCollapsed(n.groupId)&&matchesWorkspaceSearch(n,query().toLowerCase()));
 expandScope.onclick=()=>{applyLinkFilter({group:'all'});input.focus({preventScroll:true})};
 const isOpen=()=>!popup.hidden;
 const allowed=()=>state.settings.viewMode==='board'&&!docPickerReturn&&!multiSelect&&
   !input.closest('[inert]')&&!canvas.classList.contains('canvas-drawing')&&!board.classList.contains('canvas-linking')&&
   !canvas.classList.contains('is-focusing')&&!document.querySelector('dialog[open], [data-modal-overlay], [id$="Overlay"]:not(.hidden)');
 const group=n=>state.groups.find(g=>g.id===n.groupId);
 const label=n=>n.gadget?.kind==='timer'?t('gadget_timer'):n.gadget?t('gadget_calendar'):n.title||t('untitled');
 const groupName=n=>group(n)?.name||t('ungrouped');
 const queryScope=()=>JSON.stringify([filter.query,filter.group,filter.archive]);
 const hits=()=>getSortedNotes(visibleNotes());
 const recentItems=()=>state.notes.filter(n=>!n.gadget&&noteInWorkspaceScope(n)).sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0)).slice(0,6);
 const img=n=>n.boardCover?.id&&n.images?.find(i=>i.id===n.boardCover?.id&&/^(?:note-img:|data:image\/(?:jpe?g|png|webp|gif);base64,)/i.test(i.src));
 const color=n=>CSS.supports('color',n.color||'')?n.color:'#d4efdf';
 function mark(parent,str,key=panelQuery()){
   const s=String(str||''),at=key?s.toLowerCase().indexOf(key.toLowerCase()):-1;
   if(at<0)parent.append(document.createTextNode(s));
   else parent.append(document.createTextNode(s.slice(0,at)),el('mark','',s.slice(at,at+key.length)),document.createTextNode(s.slice(at+key.length)));
 }
 function lines(n){
   if(n.type==='todo')return n.items.map(i=>i.text).filter(Boolean);
   if(n.gadget)return [n.gadget.text||''];
   return noteSearchUnits(n).filter(Boolean);
 }
 function excerpt(n){
   const q=panelQuery().toLowerCase(),src=lines(n);
   const line=(src.find(t=>q&&t.toLowerCase().includes(q))||src[0]||'').trim();
   const i=q?line.toLowerCase().indexOf(q):-1;
   const near=i>=11&&line.length>20?'…'+line.slice(i-6,i+130):line.slice(0,130);
   return near.replace(/\s+/g,' ').slice(0,130)||(n.ink?.length?t('find_ink'):img(n)?t('find_photo'):n.gadget?t('find_clock'):t('find_empty'));
 }
 function addPhoto(host,n){
   const photo=el('img','find-photo');
   photo.alt='';photo.draggable=false;
   photo.style.objectPosition=n.boardCover.x+'% '+n.boardCover.y+'%';
   photo.onerror=()=>{host.classList.add('photo-error');photo.replaceWith(el('span','find-broken',t('find_broken')))};
   photo.src=img(n).src;host.append(photo)
 }
 function preview(n){
   if(!n)return;
   const card=el('div','find-sheet');
   card.style.backgroundColor=color(n);
   card.style.color=autoTextColor(color(n));
   const title=el('div','find-caption',label(n));title.title=title.textContent;
   const body=el('div','find-body'),info=el('div','find-meta');
   const date=el('span','',formatDate(n.updatedAt||n.createdAt));
   const dot=el('i');dot.style.backgroundColor=group(n)?.color||'#989c9c';
   if(img(n)){card.classList.add('photo');addPhoto(card,n)}
   if(n.type==='todo'){
     let pos=n.items.findIndex(i=>panelQuery()&&i.text.toLowerCase().includes(panelQuery().toLowerCase()));
     n.items.slice(Math.max(0,pos-1),Math.max(0,pos-1)+4).forEach(i=>{
       const row=el('div','find-task'+(i.done?' done':'')),txt=el('span');
       row.innerHTML=i.done?symbol('todo'):'<i></i>';mark(txt,i.text);row.append(txt);body.append(row)
     });
   }else{
     const v=lines(n).join('\n').replace(/\uFFFC/g,'').trim();
     const at=panelQuery()?v.toLowerCase().indexOf(panelQuery().toLowerCase()):-1;
     const cut=at>44||at>0&&v.slice(0,at).split('\n').length>3;
     const text=cut?'…'+v.slice(Math.max(0,at-9)):v;
     if(n.gadget?.kind==='timer')body.append(el('div','find-clock',(n.gadget.minutes||25)+t('find_minutes')));
     mark(body,text.slice(0,340));
   }
   card.append(title,body);
   if(n.ink?.length&&!img(n)){const drawing=el('div','find-doodle');drawing.append(memoDrawing(n.ink));card.append(drawing)}
   info.append(dot,el('span','',groupName(n)),date);card.append(info);
   paper.replaceChildren(card);
   const locate=!!panelQuery()||!!n.gadget;
   primary.innerHTML=locate?symbol('locate')+t('find_locate'):symbol('memo-expand')+t('find_edit');
   secondary.hidden=!!n.gadget;
   secondary.innerHTML=locate?symbol('memo-expand')+t('find_edit'):symbol('locate')+t('find_target');
   $('#returnHint').textContent=locate?t('find_visit'):t('find_open');
   $('#keyOpen').hidden=!locate||!!n.gadget;

 }
 function select(index,via='input'){
   if(!items.length)return;
   const selected=(index+items.length)%items.length;
   appendRows(selected+1);
   const n=items[selected],row=document.getElementById('pick-'+selected);
   const prev=list.querySelector('[aria-selected=true]');
   if(prev!==row){
     prev?.setAttribute('aria-selected','false');row.setAttribute('aria-selected','true');
     activeId=n.id;input.setAttribute('aria-activedescendant',row.id);
     preview(n);
   }
   if(via!=='mouse')row.scrollIntoView({block:'nearest',inline:'nearest'});
   const delta=row.offsetTop;
   if(via==='input'||Math.abs(delta-Number(marker.dataset.y))>row.offsetHeight*1.8)marker.classList.add('still');
   marker.style.height=row.offsetHeight+'px';marker.style.transform='translateY('+delta+'px)';marker.dataset.y=delta;
   requestAnimationFrame(()=>marker?.classList.remove('still'));
 }
 function renderEntries(keep){
   clearTimeout(hover);enterMouse=false;
   const byQuery=!!panelQuery(),current=queryScope(),prior=keep&&modeKey===current?activeId:null;
   popup.classList.toggle('find-recent',!byQuery);
   modeKey=current;items=byQuery ? hits() : recentItems();
   const name=$('#workspaceTitle').textContent;
   const count=items.length+(items.length===1&&state.settings.language==='en'?' note':t('find_unit'));
   $('#findHeading').textContent=byQuery?t('find_results'):t('find_recent');
   $('#findScope').textContent=name+' · '+count;
   $('#findScope').title=name;
   list.replaceChildren();paper.replaceChildren();activeId=null;
   popup.classList.toggle('none',!items.length);popup.classList.toggle('solo',items.length===1);
   none.hidden=!!items.length;list.hidden=!items.length;
   input.removeAttribute('aria-activedescendant');
   const msg=$('#findHeading').textContent+' · '+name+' · '+count;
   announce.textContent=msg;
   if(!items.length){
     const more=byQuery&&elsewhere();
     $('b',none).textContent=byQuery?t('find_none').replace('{q}',query()):t('find_no_recent');
     $('span',none).textContent=more?t('find_elsewhere'):!$('#otherMatches').classList.contains('hidden')?t('find_other'):t('find_suggest');
     const b=$('button',none);b.textContent=more?t('find_all'):byQuery?t('find_retry'):t('find_canvas');
     b.onclick=()=>{if(more){applyLinkFilter({group:'all'});show(false)}
       else {dismiss(true);if(byQuery)input.select()}};
     return;
   }
   marker=el('div','find-cursor still');
   marker.setAttribute('aria-hidden','true');
   list.append(marker);
   appendRows(40);
   const index=items.findIndex(n=>n.id===(prior||(byQuery?locatedId:null)));
   select(Math.max(index,0));
 }

 // Keep the common path cheap even with thousands of matching cards.
 function appendRows(limit){
   const first=list.childElementCount-1;
   if(first<0||first>=limit||first>=items.length)return;
   const byQuery=!!panelQuery(),nodes=document.createDocumentFragment();
   for(let i=first;i<Math.min(limit,items.length);i++){
     const n=items[i];
     const row=el('div','find-item');
     row.id='pick-'+i;row.dataset.index=i;row.dataset.note=n.id;row.setAttribute('role','option');row.setAttribute('aria-selected','false');
     const tile=el('span','find-tile');tile.style.backgroundColor=color(n);tile.style.color=autoTextColor(color(n));
     if(img(n)){addPhoto(tile,n)}
     else if(n.ink?.length){tile.append(memoDrawing(n.ink))}
     else tile.innerHTML=symbol(n.gadget?.kind==='timer'?'clock':n.gadget?'calendar':n.type==='todo'?'todo':'doc');
     const core=el('div','find-item-main'),heading=el('div','find-item-hd'),sub=el('div','find-excerpt');
     const headingText=el('strong'),g=el('span','find-group');
     mark(headingText,label(n));mark(g,groupName(n));heading.append(headingText,g);
     const snippet=excerpt(n);mark(sub,snippet);core.append(heading,sub);row.append(tile,core);
     if(!byQuery)row.append(el('span','find-when',formatDate(n.updatedAt||n.createdAt)));
     const tag=el('span','find-pick');tag.innerHTML=symbol('check');row.append(tag);
     row.title=label(n)+' · '+groupName(n)+'\n'+snippet;
     row.setAttribute('aria-posinset',i+1);
     row.setAttribute('aria-setsize',items.length);
     nodes.append(row);
   }
   list.append(nodes);
 }
 list.addEventListener('scroll',()=>{
   if(list.scrollTop+list.clientHeight>=list.scrollHeight-120)appendRows(list.childElementCount+39);
 },{passive:true});


 // Only offer a direction when all matches really are offscreen. Scroll does
 // not trigger a search or a layout rebuild, nor does it change focus.
 const away=el('div','find-away');
 away.hidden=true;
 away.innerHTML='<svg viewBox="0 0 176 82" aria-hidden="true" fill="none" stroke-width="1.5"><g stroke="currentColor" stroke-opacity=".55">'+
    '<rect x="39" y="16" width="88" height="54" rx="6" stroke-dasharray="3 3"/>'+
    '<g class="find-point"><path d="M84 43h52m-6-5 6 5-6 5" stroke-linecap="round" stroke-linejoin="round"/>'+
    '<circle cx="84" cy="43" r="3" fill="currentColor"/><rect x="144" y="32" width="23" height="22" rx="4" fill="var(--paper-color)"/>'+
    '<path d="M150 39h11m-11 5h7" stroke-linecap="round" stroke="#303a41" stroke-opacity=".6"/></g></g></svg>'+
    '<b></b><button type="button">'+symbol('locate')+'<span></span></button>';
 document.body.append(away);
 let awayRaf=0,offscreenSet=[];
 const requestAway=()=>{
   if(!awayRaf)awayRaf=requestAnimationFrame(()=>{awayRaf=0;locateAway()});
 };
 function locateAway(){
   away.hidden=true;
   if(!offscreenSet.length||linkOrigin?.around||isOpen()||!toolbar.isConnected||!allowed()||document.querySelector(':popover-open')||$('#otherMatches').open)return;
   const v=canvas.getBoundingClientRect();
   if(v.height<142||v.width<240)return;
   let best=Infinity,choice,delta;
   for(const n of offscreenSet){
     const card=boardEls.get(n.id);
     if(!card)continue;
     const r=card.getBoundingClientRect();
     if(r.right>v.left+6&&r.left<v.right-6&&r.top<v.bottom-6&&r.bottom>v.top+6)return;
     const dx=r.right<=v.left+6?-1:r.left>=v.right-6?1:0,dy=r.bottom<=v.top+6?-1:r.top>=v.bottom-6?1:0;
     const dist=Math.hypot(r.x+r.width/2-(v.x+v.width/2),r.y+r.height/2-(v.y+v.height/2));
     if(dist<best){best=dist;choice=n;delta=[dx,dy]}
   }
   if(!choice)return;
   const [x,y]=delta;
   away.style.left=(v.x+v.width/2)+'px';away.style.top=(v.y+v.height/2)+'px';
   away.style.setProperty('--paper-color',color(choice));
   away.style.setProperty('--angle',Math.atan2(y,x)+'rad');
   away.classList.toggle('short',v.height<220);
   $('b',away).textContent=offscreenSet.length===1?t('find_offscreen'):t('find_outside');
   $('span',away).textContent=t('find_go')+label(choice);
   $('button',away).onclick=()=>locateSearchResult(1,choice.id);
   away.hidden=false;
 }
 canvas.addEventListener('scroll',()=>{if(offscreenSet.length)requestAway()},{passive:true});
 new ResizeObserver(requestAway).observe(canvas);

 function fit(){
   if(!isOpen())return;
   const rect=box.getBoundingClientRect(),width=popup.offsetWidth;
   const x=Math.min(innerWidth-width-12,Math.max(12,rect.left+rect.width/2-width/2));
   popup.style.left=Math.round(x)+'px';
   const y=Math.max(8,Math.round(rect.bottom)+8);
   popup.style.top=y+'px';popup.style.setProperty('--free',Math.max(115,innerHeight-y-12)+'px');

 }
 function show(keep=true,asRecent=!query()){
   if(!allowed()||ime)return false;
   BoardNavigation.reset();
   recentMode=asRecent;
   oldPanel.classList.add('hidden');recent.setAttribute('aria-expanded',String(recentMode));
   tb('#findResults').setAttribute('aria-expanded',String(!recentMode));
   if(document.activeElement!==input)input.focus({preventScroll:true});
   const wasOpen=isOpen();
   popup.hidden=false;away.hidden=true;input.setAttribute('aria-expanded','true');
   if(!wasOpen){popup.classList.remove('find-in');void popup.offsetWidth;popup.classList.add('find-in')}
   fit();renderEntries(keep);fit();
   return true;
 }
 function dismiss(focus=false){
   clearTimeout(hover);popup.hidden=true;recentMode=false;requestAway();
   items=[];marker=null;list.replaceChildren();paper.replaceChildren();
   tb('#findResults').setAttribute('aria-expanded','false');
   if(input.getAttribute('role')==='combobox')input.setAttribute('aria-expanded','false');
   input.removeAttribute('aria-activedescendant');recent.setAttribute('aria-expanded','false');
   if(focus)input.focus({preventScroll:true});
 }
 function jump(id){
   const n=items.find(n=>n.id===id);
   if(!n||!state.notes.includes(n)||!noteInWorkspaceScope(n)){
     show(false,recentMode);announce.textContent=t('find_gone');return
   }
   const outside=recentMode&&query()&&!matchesWorkspaceSearch(n,query().toLowerCase());
   dismiss(true);
   if(query()&&!outside){locateSearchResult(1,id);return}
   rememberBoardOrigin(n,true);
   linkOrigin.matchId=n.id;
   if(outside){
     linkOrigin.around=false;
     // Only an explicit jump leaves the filtered board. Back restores the original query.
     linkOrigin.query='';applyLinkFilter({query:''});
   }
   syncLinkReturn('board');WorkspaceMotion.locate(boardEls.get(n.id));highlightLinkedCard(n.id);
 }
 function openEditor(n){
   if(!n||n.gadget||!noteInWorkspaceScope(n)||!state.notes.includes(n)){if(n)jump(n.id);return}
   const back={id:n.id,scope:modeKey,recent:recentMode, selection:[input.selectionStart,input.selectionEnd]};
   dismiss();openNoteDetail(n.id,input);
   if(docPickerReturn)docPickerReturn.findPanel=back;
 }
 function action(alt=false){
   const n=items.find(n=>n.id===activeId);
   if(!n)return;
   if((!!panelQuery()!==alt)||n.gadget)jump(n.id);else openEditor(n)
 }
 function resume(back){
   if(!allowed()||queryScope()!==back.scope)return false;
   activeId=back.id;modeKey=back.scope;
   input.focus({preventScroll:true});input.setSelectionRange(...back.selection);return show(true,back.recent)
 }
 function move(delta){
   clearTimeout(hover);enterMouse=false;
   const i=items.findIndex(n=>n.id===activeId);
   select(i+delta,'key');
 }
 // Once the popup is dismissed, move the active match's original field action
 // out of the note. Never write hit markup into the editor.
 function refreshBar(matches){
   const id=locatedId||matches[0]?.id;
   const n=matches.find(n=>n.id===id)||matches[0];
   if(!n)return;
   const nearby=tb('#findAround');
   nearby.hidden=!!filter.archive;
   nearby.setAttribute('aria-pressed',String(!!linkOrigin?.around));
   nearby.onclick=()=>viewAround(n);
   const current=matches.indexOf(n), card=boardEls.get(n.id);
   const src=card?.querySelector(':scope > .memo-search'),snippet=src?.querySelector('.memo-search-snippet'),locate=src?.querySelector('button');
   const desc=tb('.find-summary'),detail=tb('#findHere'),number=tb('.find-num');
   const name=el('b');mark(name,label(n));name.title=label(n);
   desc.replaceChildren(name);
   const snippetCopy=el('span');
   if(snippet&&snippet.textContent!==label(n)){mark(snippetCopy,snippet.textContent)}else mark(snippetCopy,excerpt(n));
   desc.append(snippetCopy);
   detail.hidden=!locate;
   detail.innerHTML=symbol('locate');
   if(locate){
     const text=locate.textContent===t('search_locate')?t('find_field'):locate.textContent;
     detail.append(el('span','',text));detail.title=text;detail.setAttribute('aria-label',text);
     detail.onclick=()=>{
       if(!boardEls.has(n.id)||!allowed())return;
       if(!locatedId)locateSearchResult(1,n.id);
       if(boardZoom()<.8)applyBoardZoomRatio(1);
       boardEls.get(n.id)?.querySelector(':scope > .memo-search button')?.click();
     }
   }

   number.textContent=(current+1)+' / '+matches.length;
   tb('#findPrev').hidden=tb('#findNext').hidden=matches.length===1;
   number.hidden=matches.length===1;
   tb('#findResults b').textContent=matches.length+t(matches.length===1?'find_one':'find_count');
   tb('#findResults').title=t('find_show');
   toolbar.classList.toggle('one',matches.length===1);
   tb('#findPrev').onclick=()=>locateSearchResult(-1,matches[(current-1+matches.length)%matches.length].id);
   tb('#findNext').onclick=()=>locateSearchResult(1,matches[(current+1)%matches.length].id);

   if(locatedId){card?.classList.add('find-current')}
 }
 function jumped(id){
   if(!allowed())return;
   dismiss();locatedId=activeId=id;away.hidden=true;
   board.querySelectorAll('.find-current').forEach(e=>e.classList.remove('find-current'));
   refreshBar(offscreenSet);
 }
 function update(visible){
   const ready=allowed(),key=queryScope();
   staticLabels();
   const noRecents=ready && !state.notes.some(n=>!n.gadget&&noteInWorkspaceScope(n));
   if(ready)recent.disabled=noRecents;
   const actionLabel=query()?t('find_hint'):t('find_recent');
   $('span',hint).textContent=actionLabel;
   hint.title=actionLabel+' ↓';hint.setAttribute('aria-label',actionLabel);
   if(key!==navKey){locatedId=null;navKey=key;activeId=null}
   locatedId=linkOrigin?.fromSearch ? linkOrigin.matchId : null;
   if(isOpen()&&(!ready||(!ime&&document.activeElement!==input&&key!==modeKey)))dismiss();
   if(ready){
     input.setAttribute('role','combobox');input.setAttribute('aria-controls','findList');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded',isOpen());
     recent.setAttribute('aria-controls','findList');
   }else{
     for(const k of ['role','aria-controls','aria-autocomplete','aria-expanded','aria-activedescendant'])input.removeAttribute(k);
     recent.setAttribute('aria-controls','recentNotes');
   }
   const matches=ready&&query()?(visible?getSortedNotes(visible):hits()):[],inBoard=matches.length>0;
   document.body.classList.toggle('with-find-nav',inBoard);
   expandScope.classList.toggle('hidden',!ready||inBoard||!elsewhere());
   offscreenSet=matches;requestAway();toolbar.remove();
   strip.classList.remove('find-simple');
   board.querySelectorAll('.find-current').forEach(e=>e.classList.remove('find-current'));
   if(inBoard){
     if(!matches.some(n=>n.id===locatedId))locatedId=null;
     if(strip.querySelectorAll('.fs-tag').length===1)strip.classList.add('find-simple');
     strip.prepend(toolbar);refreshBar(matches)
   }
   if(isOpen()&&document.activeElement!==input&&!popup.contains(document.activeElement))dismiss();
   else if(isOpen()&&!ime&&key===modeKey)renderEntries(true);
 }
 tb('#findResults').onclick=hint.onclick=()=>show();
 tb('#findResults').setAttribute('aria-expanded','false');
 tb('#findEnd').onclick=()=>{dismiss();clear.click();input.focus()};
 primary.onclick=()=>action();secondary.onclick=()=>action(true);
 function staticLabels(){
   const en=state.settings.language==='en';
   popup.setAttribute('aria-label',t('search'));
   $('.find-topclose',popup).setAttribute('aria-label',t('find_close'));
   for(const [id,key] of [['findPrev','find_prev'],['findNext','find_next'],['findEnd','find_end'],['findAround',linkOrigin?.around?'find_back':'find_around']]){
     const b=tb('#'+id);
     b.title=t(key);
     b.setAttribute('aria-label',b.title);
   }
   tb('#findAround span').textContent=tb('#findAround').title;
   tb('#findEnd').firstChild.textContent=t('find_end')+' ';
   expandScope.textContent=t('find_all');
   const foot=$('.find-foot',popup);
   foot.children[0].lastChild.textContent=en?' Select':' 选择';
   $('#keyOpen').lastChild.textContent=en?' Open':' 打开';
   $('#findDismiss').firstChild.textContent=en?'Close ':'收起 ';
 }
 $('#findDismiss').onclick=$('.find-topclose').onclick=()=>dismiss(true);
 let pointerType;
 list.addEventListener('pointerdown',e=>{pointerType=e.pointerType;clearTimeout(hover);if(e.pointerType==='mouse')e.preventDefault()});
 list.addEventListener('pointermove',e=>{
   const row=e.target.closest('.find-item');
   if(!row||e.pointerType!=='mouse'||!isOpen()||e.buttons)return;
   const index=Number(row.dataset.index);
   if(enterMouse===row)return;enterMouse=row;
   clearTimeout(hover);hover=setTimeout(()=>{if(isOpen()&&row.isConnected&&row.matches(':hover'))select(index,'mouse')},85)
 });
 list.addEventListener('pointerleave',()=>{clearTimeout(hover);enterMouse=false});
 list.addEventListener('click',e=>{
   const row=e.target.closest('.find-item');if(!row)return;
   const was=row.dataset.note===activeId;
   clearTimeout(hover);select(+row.dataset.index,'click');
   if(pointerType==='touch'&&!was)return input.focus({preventScroll:true});
   action()
 });
 const consume=e=>{e.preventDefault();e.stopImmediatePropagation()};
 document.addEventListener('pointerdown',e=>{
   if(isOpen()&&!popup.contains(e.target)&&!box.contains(e.target)&&!recent.contains(e.target))dismiss();
 },true);
 document.addEventListener('focusin',e=>{
   if(isOpen()&&!popup.contains(e.target)&&!box.contains(e.target)&&!recent.contains(e.target))dismiss();
 });
 // Focus and typing are always inline. Refresh an explicitly requested panel only.
 input.addEventListener('click',e=>{
   if(!allowed())return;
   e.stopImmediatePropagation();
   if(isOpen())dismiss()
 },true);
 recent.addEventListener('click',e=>{
   if(!allowed())return;
   consume(e);
   if(isOpen()&&recentMode)dismiss(true);
   else show(false,true)
 },true);
 input.addEventListener('compositionstart',()=>{ime=true});
 input.addEventListener('compositionend',()=>{
   ime=false;
   queueMicrotask(()=>{if(isOpen()&&document.activeElement===input&&modeKey!==queryScope())show(false)})
 });
 input.addEventListener('input',e=>{
   if(!isOpen()||ime||e.isComposing||!allowed())return;
   show(false)
 });
 clear.addEventListener('click',()=>{if(allowed())dismiss(true)});
 popup.addEventListener('keydown',e=>{
   if(e.key==='Escape'){consume(e);dismiss(true);return}
   if(e.key==='Tab'){
     const buttons=[secondary,primary,$('button',none),$('#findDismiss'),$('.find-topclose')].filter(b=>b.offsetWidth>0);
     const next=buttons[buttons.indexOf(e.target)+(e.shiftKey?-1:1)];
     consume(e);
     if(next)next.focus();else if(e.shiftKey)input.focus();else dismiss(true)
   }
 });
 input.addEventListener('keydown',e=>{
   if(!allowed())return;
   if(ime||e.isComposing||e.keyCode===229){e.stopImmediatePropagation();return}
   if(e.key==='Tab'&&isOpen()){
     if(!e.shiftKey){consume(e);(none.hidden?(secondary.hidden?primary:secondary):$('button',none)).focus()}else dismiss();
     return;
   }
   if(e.key==='Escape'&&isOpen()){consume(e);dismiss(true);return}
   if(e.altKey||e.metaKey)return;
   if(['ArrowDown','ArrowUp'].includes(e.key)&&!e.ctrlKey&&!e.shiftKey){
     consume(e);
     if(!isOpen()){show();if(e.key==='ArrowUp'&&items.length)select(items.length-1,'key')}
     else if(items.length)move(e.key==='ArrowDown'?1:-1);
     return;
   }
   if(e.key==='Enter'&&isOpen()){
     if(e.shiftKey&&panelQuery()){dismiss();return}
     consume(e);
     if(items.length){if(e.ctrlKey)openEditor(items.find(n=>n.id===activeId));else action()}
     else $('button',none).click();
   }
 },true);
 window.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!e.defaultPrevented&&!ime&&!e.isComposing&&linkOrigin&&allowed()&&
       !document.querySelector(':popover-open,.ctx-menu:not(.hidden),#canvasToolbar.expanded,#boardOverview:not(.hidden)')){
     consume(e);returnFromLink();return;
   }
   if(e.ctrlKey&&e.key.toLowerCase()==='k'&&!ime&&!e.isComposing&&document.activeElement===input&&allowed()&&isOpen())dismiss(true);
 });
 new ResizeObserver(fit).observe(box);
 window.addEventListener('resize',()=>{if(isOpen())requestAnimationFrame(()=>{fit();if(items.length&&isOpen())select(items.findIndex(n=>n.id===activeId))})});
 board.addEventListener('input',()=>{
   if(toolbar.isConnected)requestAnimationFrame(()=>{if(toolbar.isConnected)refreshBar(offscreenSet)})
 });
 window.BoardFind={update,resume,jumped,dismiss,requestAway,
   zoom:()=>linkOrigin?.temporaryZoom,
   setZoom(value){
     if(!linkOrigin)return false;
     linkOrigin.temporaryZoom=value;
     return true;
   }
 };
}
