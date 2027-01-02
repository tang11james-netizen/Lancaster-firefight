import { focusPhone } from './phone.js';
// Local draft routes stay on this device. Only a complete assault order goes
// to the host, which validates the rally, squads, paths and transports together.
import { FORMATIONS, musterPoints, seatCap } from './sim/game.js';
import { availableVehicle } from './sim/rescue.js';
import { inPrep } from './sim/invasion.js';
import { resolveLeg, traceRoute } from './assault-routes.js';
import { gridRef } from './grid.js';

const clock=t=>Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
const html=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const button=(id,title,disabled=false)=>'<button data-do="'+id+'" '+(disabled?'disabled':'')+'>'+title+'</button>';
const options=(items,active)=>items.map(([k,text])=>'<option value="'+html(k)+'" '+(String(active)===String(k)?'selected':'')+'>'+html(text)+'</option>').join('');
export function setupOrders({server,team,map,canvas,R,send,M,plans,selKeys,endFocus}) {
  const el=id=>document.getElementById(id), st=()=>server.state;
  const box=el('ordersBox'),body=el('ordersBody'),pad=el('ordersPad'),pins=el('extractionPins');
  const attack=team==='red', sites=()=>st().extractions?.filter(p=>p.team===team)||[];
  const mine=()=>st().units.filter(u=>u.team===team);
  const squad=id=>st().squads.find(q=>q.id===+id && q.team===team);
  const people=q=>mine().filter(u=>u.alive && !u.kind && u.squad===q?.id);
  const vehicles=()=>mine().filter(v=>availableVehicle(st(),v,team));
  const squads=()=>st().squads.filter(q=>q.team===team && !q.kind && people(q).length);
  const loc=p=>gridRef(map,p.x,p.y);
  let tab=attack?'assault':'extract', rally, site, tool, teamId, vehicle, which=0;
  let awaitingSite=0, legs=[], draft=[], hint='', last='', msgAt=0;
  const job=()=>legs[which];
  const current=()=>sites().find(p=>p.id===site);
  const markers=new Map();
  let refreshAt=0;
  function aim(p) {
    if (!p) return;
    const zoom = Math.max(1.1, R.cam.zoom);
    if (!focusPhone(R.cam, box, p.x, p.y, 1, 1, zoom)) Object.assign(R.cam, {x:p.x, y:p.y, zoom});
  }
  function target(mode) {
    drag=null;tool=mode;hint='';pad.hidden=!tool;draft=[];
  }
  function close() {target();box.hidden=true;el('ordersBtn').classList.remove('active');}
  function show(t) {
    M.fold();plans.close();M.cancelPlacement();endFocus();
    tab=t;box.hidden=false;el('ordersBtn').classList.add('active');target();
    if(tab==='engineer') teamId=Number.parseInt(selKeys()[0]) || teamId;
    if(tab==='extract') site??=sites()[0]?.id;
    render();
  }
  function render() {
    if(box.hidden) return;
    for(const b of box.querySelectorAll('[data-tab]')) {
      b.hidden=b.dataset.tab==='assault' && !attack;
      b.classList.toggle('active',b.dataset.tab===tab);
    }
    const old=body.scrollTop;
    body.innerHTML=(tool?'<div class="ordersRow">'+button('minus','− Zoom')+button('plus','+ Zoom')+'</div>':'')+(tab==='extract'?extractionView():tab==='engineer'?engineeringView():assaultView())+
      '<div class="ordersNote" role="status" id="ordersNote"></div>';
    body.scrollTop=old;
    el('ordersNote').textContent=hint;
    last=signature();
  }
  function signature() {
    const s=st();
    const inventory=tab==='engineer' ? people(squad(teamId)).map(u=>[u.c4,u.mines,u.at?.n].join(',')).join('/') : '';
    const idle=tab==='engineer' ? '' : vehicles().map(v=>v.id+':'+(v.kind==='tank'?1:seatCap(v))).join();
    return [inPrep(s),s.musters?.[team]?.posts.length,sites().length,inventory,idle,mine().filter(u=>u.casualty).map(u=>u.id+u.casualty.phase).join(),
      (s.assaults||[]).filter(p=>p.team===team).flatMap(p=>p.legs.map(l=>l.phase+l.done)).join(),
      s.squads.length,mine().filter(u=>u.evacTrip).map(v=>v.evacTrip.phase).join()].join('/');
  }
  function extractionView() {
    const places=sites(), casualties=mine().filter(u=>u.casualty);
    if(!current()) site=places[0]?.id;
    const choices=places.map(p=>[p.id,p.name+' · '+loc(p)]);
    const waiting=casualties.filter(u=>u.casualty.phase==='waiting' && u.casualty.site===site);
    const idle=vehicles().filter(v=>v.kind==='tank' || seatCap(v)>=2);
    if(!idle.some(v=>v.id===vehicle)) vehicle=idle[0]?.id;
    const trip=mine().find(v=>v.alive && v.evacTrip?.site===site && v.evacTrip);
    return '<h3>Casualty collection</h3><p>Available medics pick the nearest casualty within 500 m. Two medics lift the casualty while the third covers them. They use the nearest reachable site.</p>'+
      (tool?'<p class="actionNote">Tap open ground near a road or landing area.</p>'+button('cancel','Cancel placement'):button('site','+ Place extraction site'))+
      (places.length?'<label>Extraction site<select id="siteId">'+options(choices,site)+'</select></label><div class="ordersRow">'+button('centre','Show on map')+button('remove','Remove',!!trip || casualties.some(u=>u.casualty.site===site))+'</div>'+
      '<h3>'+waiting.length+' waiting for pickup</h3>'+
      (trip?'<p>'+html(trip.name)+' · '+(trip.evacTrip.phase==='pickup'?'Collecting':'Returning to base')+'</p>':
        '<label>Transport<select id="evacVehicle">'+(options(idle.map(v=>[v.id,v.name+' · '+(v.kind==='tank'?'1 stretcher':Math.floor(seatCap(v)/2)+' stretchers')]),vehicle)||'<option>No idle vehicles</option>')+'</select></label>'+
        button('evac','Collect and return to base',!waiting.length || !vehicle)):'')+
      '<h3>Casualties · '+casualties.length+'</h3>'+casualties.map(u=>button('find-'+u.id,html(u.name)+' <span data-life="'+u.id+'"></span>')).join('')+
      '<p>Medics carry four smoke grenades each. A stretcher stops the clock. Returning to base restores the soldier and kit.</p>';
  }
  function engineeringView() {
    const choices=squads().filter(q=>people(q).some(u=>u.eng || u.at?.kind==='rpg7'));
    if(!choices.some(q=>q.id===teamId)) teamId=choices[0]?.id;
    if(teamId==null) return '<h3>Field engineering</h3><p>Deploy combat engineers or an RPG-7 team first.</p>';
    const men=people(squad(teamId)), count=k=>men.reduce((n,u)=>n+(u[k]||0),0);
    const eng=men.some(m=>m.eng), rpg=men.reduce((n,u)=>n+(u.at?.kind==='rpg7'?u.at.n:0),0);
    const tools={wire:'Wire',sandbags:'Sandbags',hasco:'HASCO wall',shelter:'Shelter',traps:'Tank trap',mines:'Mine',c4:'C4 breach',rpg:'RPG breach'};
    const text=tool==='c4' || tool==='rpg'?'Tap a built HASCO section.':tool==='mines' || tool==='traps'?'Tap to place one.':tool==='shelter'?'Tap the centre and then the entrance direction.':'Tap the start and end of a straight line.';
    return '<h3>Field engineering</h3><label>Team<select id="engSquad">'+options(choices.map(q=>[q.id,q.name]),teamId)+'</select></label>'+
      '<p>'+(eng?count('mines')+' mines · '+count('c4')+' C4 charges':rpg+' RPG rounds')+'</p>'+
      (tool?'<p class="actionNote">'+tools[tool]+' · '+text+'</p>'+button('cancel','Cancel'):
      '<div class="ordersRow">'+button('locate','Show team')+(eng?button('c4','Use C4',!count('c4')):'')+(rpg?button('rpg','Fire RPG at wall'):'')+'</div>'+
      '<p>One C4 charge or two direct RPG hits open a section after preparation.</p>'+
      (eng?'<h3>Build in the field</h3><div class="ordersGrid">'+Object.entries(tools).slice(0,6).map(([k,v])=>button(k,v)).join('')+'</div><p>Work within 150 m of a £500 Supplies crate. Tank traps need a trap crate. Engineers use their own mines first.</p>':''));
  }
  // Local drafts are keyed by stable flag IDs. Each can be revisited
  // without changing any other rally's squad or transport assignments.
  const drafts=new Map();
  let page;
  function selectRally(id,centre=false) {
    if(page) page.which=which;
    rally=id;
    if(!drafts.has(id)) drafts.set(id,{legs:[],which:0});
    page=drafts.get(id);legs=page.legs;which=page.which;
    if(centre) aim(musterPoints(st(),team).find(f=>f.id===id));
    target();
  }
  const planRows=d=>d.legs.map(l=>resolveLeg(l,d.destination));
  const complete=d=>d.legs.length>0 && planRows(d).every(l=>l.foot.length && (!l.vehicle || l.road.length));
  function assaultView() {
    const flags=musterPoints(st(),team);
    for(const id of drafts.keys()) if(!flags.some(f=>f.id===id)) drafts.delete(id);
    if(!page || !drafts.has(rally)) selectRally(flags[0]?.id);
    const all=[...drafts.values()].flatMap(d=>d.legs);
    const j=job(), men=people(squad(j?.squad));
    const local=q=>(q?.spawnPoint||'base')===rally;
    const free=squads().filter(q=>!q.assault && !all.some(l=>l.squad===q.id) &&
      people(q).every(u=>!u.mounted && !u.board && !u.evac && !u.pickup && !u.broken && !u.shelter && !u.work));
    const available=free.sort((a,b)=>Number(local(b))-Number(local(a)));
    const cars=vehicles().filter(v=>v.kind==='truck' && seatCap(v)>=men.length && !all.some(l=>l!==j && l.vehicle===v.id))
      .sort((a,b)=>Number(local(squad(b.squad)))-Number(local(squad(a.squad))) || Number(!!b.apc)-Number(!!a.apc));
    const active=(st().assaults||[]).filter(p=>p.team===team);
    const selected=active.filter(p=>p.rally.id===rally);
    const route=(key,label,point)=>button(key,(tool===key?'✓ Done':label)+(point && tool!==key?' ✓':''));
    const count=[...drafts.values()].filter(complete).length;
    const car=j?.vehicle && cars.find(v=>v.id===j.vehicle);
    const hasTransport=legs.some(l=>l.vehicle);
    const current=flags.find(f=>f.id===rally);
    const text={
      convoy:'Tap a destination for every vehicle at this rally. Troops get out here unless you mark a different drop-off.',
      park:'Tap where this vehicle should finish. A separate drop-off takes priority for passengers.',
      road:'Draw or tap the vehicle route. The last point is the troop drop-off.',
      foot:'Draw or tap the infantry path from the drop-off or rally. The last point is the destination.'
    };
    const description=tool && text[tool] ? '<p class="actionNote">'+text[tool]+'</p>'+
      '<div class="ordersRow">'+(['road','foot'].includes(tool)?button('undo','Undo',!j[tool].length):'')+
      button('reset','Clear')+button('cancel','Done')+'</div>' : '';
    const draftCounts=f=>drafts.get(f.id)?.legs.length||0;
    const flagTitle=f=>f.name+(draftCounts(f)?' · '+draftCounts(f)+' planned':
      active.some(p=>p.rally.id===f.id)?' · launched':'')+' · '+loc(f);
    const source=q=>local(q)?'':' · from '+(flags.find(f=>f.id===q?.spawnPoint)?.name||'elsewhere');
    return '<div class="ordersRow rallyChooser"><select id="rallyId" aria-label="Rally point">'+options(flags.map(f=>[f.id,flagTitle(f)]),rally)+'</select>'+button('centreFlag','Locate')+'</div>'+
      '<div class="ordersRow"><select id="newSquad" aria-label="Available squads">'+(options(available.map(q=>[q.id,q.name+source(q)]),page.pending)||'<option>No free squads</option>')+'</select>'+button('add','Add squad',!available.length)+'</div>'+
      (!j?'<p>Choose a squad for '+html(current?.name||'this rally')+'. Local units appear first. Each rally keeps its own draft.</p>':
      '<div class="legList">'+legs.map((l,i)=>'<button data-do="leg-'+i+'" class="'+(i===which?'active':'')+'">'+html(squad(l.squad)?.name)+' '+(complete({legs:[l],destination:page.destination})?'✓':'')+'</button>').join('')+'</div>'+
      '<label>Transport<select id="legVehicle">'+options([['','On foot'],...cars.map(v=>[v.id,v.name+' · '+seatCap(v)+' seats'+source(squad(v.squad))]),...(j.vehicle&&!car?[[j.vehicle,'Vehicle unavailable']]:[])],j.vehicle||'')+'</select></label>'+
      (hasTransport?'<div class="ordersRow destinations">'+route('convoy','Convoy destination',page.destination)+(j.vehicle?route('park','Vehicle only',j.park):'')+'</div>':'')+
      (j.vehicle?'<div class="ordersRow">'+route('road','Route & drop-off',j.road.length)+'</div>':'')+
      '<label>Infantry formation<select id="legFormation">'+options(Object.entries(FORMATIONS),j.formation)+'</select></label>'+
      '<div class="ordersRow">'+route('foot','Draw infantry path',j.foot.length)+'</div>'+
      (description||'<p>'+(j.vehicle&&!car?'Choose an idle vehicle or select On foot.':j.vehicle&&!j.road.length&&!page.destination&&!j.park?'Set a shared destination or mark a drop-off for this vehicle.':!j.foot.length?'Draw a line or tap points for the infantry.':'Orange shows the vehicle route. Blue shows the infantry path.')+'</p>')+
      '<div class="ordersRow">'+button('deleteLeg','Remove squad')+button('launch','Launch '+html(current?.name),!complete(page) || (j.vehicle&&!car))+'</div>')+
      (count>1?button('launchAll','Launch all ready rallies ('+count+')'):'')+
      (inPrep(st())?'<p class="prepNote">Launch queues movement for the end of preparation.</p>':'')+
      selected.map(p=>'<h3>'+html(p.rally.name)+'</h3>'+p.legs.filter(l=>!l.done).map(l=>'<p>'+html(squad(l.squad)?.name)+' · '+FORMATIONS[l.formation]+' · '+l.phase+'</p>').join('')+button('halt-'+p.id,'Cancel assault')).join('');
  }
  function submit(cmd) {
    msgAt=st().log.length;
    // Do not let another tap edit a queued local order.
    send(structuredClone(cmd));target();hint='Order sent';render();
  }
  box.onchange=e=>{
    const v=e.target.value;
    if(e.target.id==='newSquad') {page.pending=+v;return;}
    if(e.target.id==='siteId') {site=+v;aim(current());}
    if(e.target.id==='engSquad') teamId=+v;
    if(e.target.id==='evacVehicle') vehicle=+v;
    if(e.target.id==='rallyId') selectRally(v,true);
    if(e.target.id==='legFormation') job().formation=v;
    if(e.target.id==='legVehicle') {job().vehicle=+v||null;if(!job().vehicle) {job().road=[];job().park=null;}}
    target();render();
  };
  el('ordersBtn').onclick=()=>box.hidden?show(tab):close();
  el('mAssault').onclick=()=>{selectRally(M.point()?.id);show('assault');};
  box.onclick=e=>{
    const b=e.target.closest('button');if(!b) return;
    if(b.dataset.tab) return show(b.dataset.tab);
    const [k,num]=b.dataset.do.split('-');
    if(k==='close') return close();
    if(k==='minus' || k==='plus') {R.cam.zoom=Math.max(.1,Math.min(12,R.cam.zoom*(k==='plus'?1.5:1/1.5)));return;}
    if(k==='centreFlag') return aim(musterPoints(st(),team).find(f=>f.id===rally));
    if(k==='centre') return aim(current());
    if(k==='locate') return aim(people(squad(teamId))[0]);
    if(k==='find') return aim(mine().find(u=>u.id===+num));
    if(k==='evac') return submit({type:'evacuate',site,vehicle});
    if(k==='remove') return submit({type:'removeExtraction',site});
    if(k==='halt') return submit({type:'cancelAssault',id:+num});
    if(k==='add') {
      const q=squad(el('newSquad').value);
      if(!q) return;
      legs.push({squad:q.id,formation:q.formation||'arrow',vehicle:null,foot:[],road:[]});
      which=legs.length-1;page.pending=null;target();
    } else if(k==='leg') {which=+num;target();}
    else if(k==='deleteLeg') {legs.splice(which,1);which=Math.max(0,which-1);target();}
    else if(k==='launch' || k==='launchAll') {
      for(const [id,d] of drafts) if((id===rally || k==='launchAll') && complete(d))
        submit({type:'assault',rally:id,legs:planRows(d)});
      return;
    } else if(k==='reset') {
      if(tool==='convoy') page.destination=null;
      else if(tool==='park') job().park=null;
      else job()[tool]=[];
    } else if(k==='undo') job()[tool].pop();
    else if(k==='cancel' || k===tool) target();
    else target(k);
    render();
  };
  function tap(x,y) {
    if(tool==='site') {awaitingSite=sites().length+1;return submit({type:'extraction',x,y});}
    if(tool==='convoy' || tool==='park') {
      if(tool==='convoy') page.destination=[x,y];else job().park=[x,y];
      target();render();return;
    }
    if(tool==='foot' || tool==='road') {
      const path=job()[tool];
      if(path.length<9) path.push([x,y]);else hint='Nine points maximum. Undo a point to change it.';
      render();return;
    }
    const groups=[String(teamId)];
    if(tool==='c4' || tool==='rpg') {
      const h=(st().hasco||[]).filter(h=>Math.hypot(x-h.x,y-h.y)<Math.max(5,14/R.cam.zoom))
        .sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
      if(!h) {hint='Tap closer to a built HASCO section';render();return;}
      return submit({type:'wallAttack',wall:h.id,groups,tool});
    }
    draft.push([x,y]);
    if(draft.length===2 || tool==='mines' || tool==='traps')
      submit({type:'lay',groups,what:tool,line:draft,personal:true});
    else {hint='Start marked. Tap the end point.';render();}
  }
  let drag;
  // Placement hides the pad on pointerup. Suppress the follow-up mouse
  // event on touchscreens so the same tap cannot also open a flag below.
  pad.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
  pad.onpointerdown=e=>{
    e.preventDefault();if(drag) return;
    pad.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx:R.cam.x,cy:R.cam.y};
    if(tool==='road' || tool==='foot') drag.points=[R.screenToWorld(e.clientX,e.clientY)];
  };
  pad.onpointermove=e=>{
    if(!drag || e.pointerId!==drag.id) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.pan && Math.hypot(dx,dy)<=6) return;
    drag.pan=true;
    if(drag.points) {
      const p=R.screenToWorld(e.clientX,e.clientY),a=drag.points.at(-1);
      if(Math.hypot(p[0]-a[0],p[1]-a[1])*R.cam.zoom>4) drag.points.push(p);
    } else {R.cam.x=drag.cx-dx/R.cam.zoom;R.cam.y=drag.cy-dy/R.cam.zoom;}
  };
  pad.onpointerup=e=>{
    if(!drag || e.pointerId!==drag.id) return;
    const p=R.screenToWorld(e.clientX,e.clientY),stroke=drag;drag=null;
    if(!stroke.pan) tap(...p);
    else if(stroke.points && (tool==='road'||tool==='foot')) {
      const pts=traceRoute([...stroke.points,p],5/R.cam.zoom);
      job()[tool]=pts;target();render();
    }
  };
  pad.onpointercancel=()=>{drag=null;};
  pad.onwheel=e=>{e.preventDefault();R.cam.zoom=Math.max(.1,Math.min(12,R.cam.zoom*Math.exp(-e.deltaY*.0015)));};
  function draw(s) {
    const c=canvas.getContext('2d'), z=R.cam.zoom;
    c.save();c.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    const marker=(p,text,colour)=>{
      const [x,y]=R.worldToScreen(p.x,p.y);
      c.font='bold 12px system-ui';c.textAlign='center';c.textBaseline='middle';
      const w=c.measureText(text).width+12;
      c.fillStyle=colour;c.fillRect(x-w/2,y-27,w,20);c.fillStyle='white';c.fillText(text,x,y-17);
    };
    const path=(start,pts,colour,number=true)=>{
      if(!pts.length) return;
      c.lineWidth=3;c.strokeStyle=colour;c.beginPath();c.moveTo(...R.worldToScreen(...start));
      for(const p of pts)c.lineTo(...R.worldToScreen(...p));
      c.stroke();
      if(number) pts.forEach((p,i)=>{
        const last=pts[i-1]||start;
        if(Math.hypot(p[0]-last[0],p[1]-last[1])*z>28 || i===pts.length-1)
          marker({x:p[0],y:p[1]},String(i+1),colour);
      });
    };
    if(!box.hidden && tab==='assault') {
      const r=musterPoints(s,team).find(p=>p.id===rally);
      if(r) {
        marker(r,r.name,'#263c43');
        // Keep submitted routes visible while switching flags or inspecting a queued plan.
        for(const plan of s.assaults||[]) if(plan.team===team) {
          c.globalAlpha=plan.rally.id===rally ? .85 : .35;
          const start=[plan.rally.x,plan.rally.y];
          for(const l of plan.legs) if(!l.done) {
            const drop=l.road.at(-1);
            path(start,l.road,'#b65a09',false);
            if(drop && l.park) {c.setLineDash([6,4]);path(drop,[l.park],'#92602b',false);c.setLineDash([]);}
            if(drop && plan.rally.id===rally) marker({x:drop[0],y:drop[1]},'Drop','#9c4709');
            path(drop||start,l.foot,'#1852ad',false);
          }
        }
        for(const l of legs) {
          c.globalAlpha=l===job()?1:.4;
          const origin=[r.x,r.y];
          const preview=l===job() && drag?.points && drag.pan ? {...l,[tool]:traceRoute(drag.points,4/z)} : l;
          const {road,foot,park}=resolveLeg(preview,page.destination);
          const drop=road.at(-1);
          path(origin,road,'#b65a09',false);
          if(drop) marker({x:drop[0],y:drop[1]},'Drop','#9c4709');
          if(park) {
            c.setLineDash([6,4]);path(drop,[park],'#92602b',false);c.setLineDash([]);
            marker({x:park[0],y:park[1]},'Park','#744a27');
          }
          path(drop||origin,foot,'#1852ad');
        }
        c.globalAlpha=1;
      }
    }
    if(!box.hidden && tab==='engineer') {
      for(const k of s.crates) if(k.team===team && ['supplies','traps','mines'].includes(k.ammo)) {
        c.beginPath();c.arc(...R.worldToScreen(k.x,k.y),150*z,0,2*Math.PI);c.fillStyle='#32735017';c.fill();
        c.lineWidth=1.5;c.strokeStyle='#247957';c.stroke();
      }
      if(draft.length) marker({x:draft[0][0],y:draft[0][1]},'Start','#1c5540');
    }
    const places=sites();
    for(const [id,b] of markers) if(!places.some(p=>p.id===id)) {b.remove();markers.delete(id);}
    for(const p of places) {
      let b=markers.get(p.id);
      if(!b) {
        b=document.createElement('button');pins.append(b);markers.set(p.id,b);
        b.onclick=()=>{site=p.id;show('extract');};
      }
      const [x,y]=R.worldToScreen(p.x,p.y);
      b.hidden=!!tool && tab!=='assault';
      b.style.left=x+'px';b.style.top=y+'px';
      const n=mine().filter(u=>u.casualty?.site===p.id && u.casualty.phase==='waiting').length;
      const text='✚ '+p.name+' · '+n;
      if(b.textContent!==text) b.textContent=text;
    }
    for(const u of mine()) if(u.casualty) {
      const a=u.casualty;
      const label=a.phase==='down'?s.scenario?'Down':clock(Math.max(0,Math.ceil(a.until-s.time))):({carry:'Stretcher',waiting:'Waiting',aboard:'To base'})[a.phase];
      const span=box.querySelector('[data-life="'+u.id+'"]');if(span) span.textContent=label;
      if(a.phase==='down' || a.phase==='carry') {
        const [x,y]=R.worldToScreen(u.x,u.y);
        c.save();c.translate(x,y);c.rotate(u.facing||0);c.fillStyle=a.phase==='down'?'#a32025':'#176052';
        c.fillRect(-Math.max(6,z),-4,Math.max(12,z*2),8);c.fillStyle='white';c.fillRect(-3,-1,6,2);c.fillRect(-1,-3,2,6);c.restore();
        marker(u,'✚ '+label,a.phase==='down'?'#95282a':'#185749');
      }
    }
    c.restore();
    if(!box.hidden && !el('muster').classList.contains('folded')) close();
    if(!box.hidden) {
      for(const d of drafts.values()) if(d.legs.length && d.legs.every(l=>squad(l.squad)?.assault)) {
        d.legs.length=0;d.which=0;d.destination=null;
        if(d===page) {which=0;target();}
        last='';
      }
      if(awaitingSite && sites().length>=awaitingSite) {site=sites().at(-1).id;awaitingSite=0;}
      const now=performance.now();
      if(now<refreshAt) return;
      refreshAt=now+200;
      if(signature()!==last || hint==='Order sent' && s.log.slice(msgAt).some(m=>m.team===team)) {
        const msg=s.log.slice(msgAt).find(l=>l.team===team);
        if (msg && hint==='Order sent') hint=msg.msg;
        render();
      }
    }
  }
  return {draw,close};
}
