import { focusPhone } from './phone.js';
import { prepView } from './prep-view.js';
import { inPrep } from './sim/invasion.js';
import { HASCO, wallRun } from './sim/fortifications.js';
import { accessPoint } from './sim/access.js';
import { eligibleDefenders, rallyGround, suggestRally, withdrawalStatus } from './sim/withdrawal.js';
import { postEditor } from './post-ui.js';
import { idleTruck, atBase, plansFor, blueprintLine, eraserHits, inUse, objectiveNeeds } from './sim/operations.js';
import { DEFENDER_LIMIT, OBJECTIVE_LIMIT, defenderCount, heldDefenders, objectiveRoom, deploymentSize } from './sim/capacity.js';
import { firstObjectiveSetup, setupGround } from './sim/setup.js';
import { lineOk, loadText, makeLoad, ART, CATALOGUE, MAX_EACH, musterBought, fundsLeft, TRUCK } from './sim/game.js';
import { inZone } from './sim/zones.js';
import { areaSquad, areaLabel } from './sim/areas.js';
import { crateTypes, cargoKey, missionPlan, crateRoom, missionCraft, freeSeats } from './sim/missions.js';

const $ = id => document.getElementById(id);
const store = { supplies:'Supplies · 500 · £500', traps:'Tank traps', mines:'Mines' };
const built = { ...store, wire:'Barbed wire',sandbags:'Sandbags',hasco:'HASCO wall',shelter:'Indirect fire shelter' };
export function options(el, rows, empty) {
  const key = rows.length ? JSON.stringify(rows) : empty;
  if (key === el.dataset.list) return;
  el.dataset.list = key;
  const old = el.value;
  el.replaceChildren(...rows.map(([value,label]) => new Option(label,value)));
  if (!rows.length) el.add(new Option(empty,''));
  if (rows.some(r => String(r[0]) === old)) el.value = old;
}

export function supplyOptions() {
  const loads = [['/infantry','Infantry supplies'], ['/cram','C-RAM ammunition']];
  for (const [a,label] of Object.entries(store)) loads.push(['/'+a,label]);
  for (const [cal,spec] of Object.entries(ART)) if (cal !== 'cram') {
    for (const ammo of ['he','smoke']) loads.push([cal+'/'+ammo,spec.cal + ' ' + ammo.toUpperCase() + ' · '+makeLoad(ammo,cal).n]);
  }
  return loads;
}

export function planner({server,team,map,terrain,R,send,canvas}) {
  const panel = $('planner'), state = () => server.state;
  const attack=team==='red', ownPlans=()=>plansFor(state(),team);
  const coverage=prepView(terrain,map,team,$('sightCaption'));
  let sight=null;
  function setSight(value) {
    sight=value;
    for(const b of $('prepSight').querySelectorAll('button')) {
      b.classList.toggle('active',b.dataset.sight===value);
      b.setAttribute('aria-pressed',String(b.dataset.sight===value));
    }
    $('sightCaption').textContent='';
  }
  for(const b of $('prepSight').querySelectorAll('button')) b.onclick=()=>{
    setSight(sight===b.dataset.sight?null:b.dataset.sight);
    if(!sight) return;
    const o=current(),xs=o.poly.map(p=>p[0]),ys=o.poly.map(p=>p[1]);
    if (focusPhone(R.cam, panel, (Math.min(...xs)+Math.max(...xs))/2, (Math.min(...ys)+Math.max(...ys))/2,
        Math.max(...xs)-Math.min(...xs)+510, Math.max(...ys)-Math.min(...ys)+510)) return;
    const width=innerWidth-panel.offsetWidth;
    R.cam.zoom=Math.max(.25,Math.min(width/(Math.max(...xs)-Math.min(...xs)+510),
      (innerHeight-$('topbar').offsetHeight)/(Math.max(...ys)-Math.min(...ys)+510)));
    R.cam.x=(Math.min(...xs)+Math.max(...xs))/2-panel.offsetWidth/2/R.cam.zoom;
    R.cam.y=(Math.min(...ys)+Math.max(...ys))/2-$('topbar').offsetHeight/2/R.cam.zoom;
  };
  const rotating=()=>tool==='shelter' || tool==='hasco';
  let angle=0, flip=false;
  function rotate(deg) {
    angle=(angle+deg*Math.PI/180+Math.PI*2)%(Math.PI*2);
    $('angleReadout').textContent=Math.round(angle*180/Math.PI)%360+'°';
  }
  $('turnLeft').onclick=()=>rotate(-15);
  $('turnRight').onclick=()=>rotate(15);
  $('reverse').onclick=()=>{
    if (tool!=='hasco') return rotate(180);
    flip=!flip;
    $('angleReadout').textContent=flip?'Wire faces in':'Wire faces out';
  };
  let zone = -1, tab = 'build', tool = '', line = null;
  const current = () => state().invasion.objectives[zone];
  const setup = () => firstObjectiveSetup(state(),team,zone);
  const eraseRadius=()=>Math.max(1,Math.min(10,14/R.cam.zoom));
  const money=n=>'£'+n.toLocaleString('en-GB');
  let spawn=null, wasSetup=false, rally=null;
  const ctx={map,terrain};
  const retreatText='Two groups take turns every six seconds. One watches the objective while the other moves. Troops use available smoke to screen the withdrawal. Troops spread out around the marker and face back towards the objective. Vehicles and weapon crews stay.';
  function showRally() {
    const s=state(), w=s.plans[zone].withdrawal;
    rally=w && withdrawalStatus(s,w).active ? {x:w.x,y:w.y} : suggestRally(s,ctx,zone);
    if (!rally) return;
    // Keep the objective and its proposed exit clear of the planner on tablets.
    const o=current(), side=panel.offsetWidth+16;
    if (focusPhone(R.cam, panel, (rally.x+o.x)/2, (rally.y+o.y)/2,
        Math.abs(rally.x-o.x)+60, Math.abs(rally.y-o.y)+60, R.cam.zoom)) return;
    const width=Math.max(100,innerWidth-side-80), height=Math.max(100,innerHeight-210);
    R.cam.zoom=Math.max(.2,Math.min(R.cam.zoom,width/(Math.abs(rally.x-o.x)+60),height/(Math.abs(rally.y-o.y)+60)));
    R.cam.x=(rally.x+o.x)/2-side/(2*R.cam.zoom);
    R.cam.y=(rally.y+o.y)/2-48/R.cam.zoom;
  }
  options($('openingItem'),CATALOGUE.filter(c=>!c.attackerOnly).map(c=>[c.id,c.name+' · '+money(c.cost*1e6)]));
  $('openingItem').onchange=()=>update();
  $('deployHere').onclick=()=>{
    if (!setup()) return;
    send({type:'buy', at:'objective-1', item:$('openingItem').value, ...spawn});
  };
  const hint = text => { $('planHint').textContent = text; };
  const command = data => send({ type:'plan', zone, ...data });
  const posts=postEditor({state,map,terrain,R,command,current,zone:()=>zone,hint});
  const selectTool = name => {
    tool = name; line = null; $('orient').hidden=!rotating();
    $('turnLeft').hidden=$('turnRight').hidden=tool==='hasco';
    if (tool==='hasco') { flip=false; $('angleReadout').textContent='Wire faces out'; }
    else rotate(0);
    $('postEdit').hidden = true;
    for (const b of panel.querySelectorAll('[data-tool]')) b.classList.toggle('active', b.dataset.tool === tool);
    hint(name === 'gate' ? 'Tap near a road or open ground on the objective boundary. Trucks use this crossing both ways.'
      : name === 'lz' ? 'Tap open ground inside the objective. The marker snaps to a clear landing area.'
      : name === 'rally' ? 'Tap clear ground outside the objectives. Tap Move rally point again to pan.'
      : tab === 'retreat' ? retreatText
      : name === 'erase' ? 'Tap or drag over waiting blueprints to erase them.'
      : name === 'traps' ? 'Tap once per tank trap. Deliver a tank trap crate inside the objective.'
      : name === 'shelter' ? 'Tap to place or drag to rotate. Both ends are entrances. Leave space for the doors.'
      : name==='hasco' ? 'Drag a straight line. The arrow points toward the enemy. Tap Flip before drawing to reverse the wire.'
      : name==='sandbags' ? 'Draw waist-high cover. Troops firing across it from close behind gain accuracy and protection.'
      : name==='wire' ? 'Draw a line inside the objective. One Supplies crate builds up to 50 m.'
      : name === 'spawn' ? 'Tap open ground inside the zone to move the deployment marker.'
      : tab === 'deploy' ? 'Deploy at the marker before play starts. Use Posts to assign individual positions.'
      : name === 'post' ? 'Tap a building to select its floor.'
      : name === 'mines' ? 'Tap for a single mine or drag a line inside the zone.'
      : name ? 'Drag a line inside the zone. Engineers build straight from a matching crate once it is inside the objective.'
      : tab === 'build' ? 'Deliver supplies inside the zone. Posted troops can help during preparation. Only combat engineers build after that.'
      : tab === 'posts' ? 'Arriving infantry fill posts. Reserves wait indoors and relieve casualties.'
      : 'Choose transport and a load. Vehicles stay here after delivery.');
  };
  const switchTab = id => {
    if (tab==='posts') posts.restore();
    tab = id;
    if (id==='retreat') showRally();
    for (const b of panel.querySelectorAll('[data-tab]')) b.classList.toggle('active',b.dataset.tab === id);
    for (const section of panel.querySelectorAll('section')) section.hidden = section.id !== 'plan-' + id;
    selectTool(id === 'posts' ? 'post' : '');
    if (id==='posts') posts.reset();
    update();
  };
  function close() {
    posts.restore();
    setSight(null);coverage(state(),-1,null);
    zone = -1; tool = ''; line = null; panel.hidden = true;
    document.body.classList.remove('planning');
  }
  function open(index) {
    if (attack || !ownPlans()?.[index] || index < state().inv.cur) { close(); return; }
    if (index!==zone) {
      setSight(null);
      mix={};
      for (const el of panel.querySelectorAll('#missionTrucks input,#missionTroops input')) el.checked=false;
    }
    zone = index;
    panel.hidden = false; document.body.classList.add('planning');
    $('planTitle').textContent = current().n + ' · ' + current().name;
    wasSetup=setup(); spawn=null;
    const w=ownPlans()[zone].withdrawal;
    switchTab(w && withdrawalStatus(state(),w).active ? 'retreat' : wasSetup?'deploy':'build');
  }

  // What this objective asks for: construction supplies, ammunition on site and soldiers for its posts.
  const UNIT = { supplies:' supplies', mines:' mines', traps:' tank traps' };
  const describe=(s,entries)=>{
    const cargo=new Map(), squads=[];
    let men=0;
    for (const {v,onboard,selected,loads,men:n,squads:ids} of entries) {
      for (const load of [...(selected || v.loads.slice(0,onboard)),...loads]) {
        const name=loadText(load);
        cargo.set(name,(cargo.get(name)||0)+1);
      }
      if (n) {
        men+=n;
        for (const id of ids) squads.push(s.squads.find(q=>q.id===id)?.name);
      }
    }
    const items=[...cargo].map(([name,count])=>count+' × '+name);
    if (men) items.push(men+' troops ('+squads.filter(Boolean).join(', ')+')');
    return items.join(' · ');
  };
  const manifest=(s,vs)=>describe(s,vs.map(v=>({v,...v.convoy})));
  function needsCard(s) {
    const N=objectiveNeeds(s,zone,team), el=$('zoneNeeds'); if (!N) { el.textContent=''; return; }
    const esc=t=>String(t).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
    const req=Object.entries(N.need).filter(([k,v])=>k!=='supplies' && v>0.05).map(([k,v])=>{ const have=N.site[k]||0, sh=v>have+0.05;
      return `<span class="${sh?'short':''}">${Math.ceil(v)}${UNIT[k]} (${Math.floor(have)} here)</span>`; });
    const am=Object.entries(N.ammo).map(([k,v])=>{ const [cal,kind]=k.split('/'); return kind ? v+' '+(ART[cal]?.cal||cal)+' '+kind.toUpperCase() : k==='infantry' ? Math.round(v)+' infantry refills' : k==='cram' ? v+' C-RAM' : v+' '+k; });
    const slots={guard:'guard',hmg:'HMG',sniper:'sniper',reserve:'reserve',medic:'medic'};
    const posts=Object.entries(N.posts).map(([k,v])=>v+' '+(slots[k]||k));
    const stock=Math.floor(N.site.supplies||0);
    const stockLine='<div><b>Supplies</b> · '+stock+' here · '+Math.ceil(N.need.supplies)+' needed for plans</div>';
    el.innerHTML=stockLine+`<div><b>Other materials</b> · ${req.length ? req.join(' · ') : 'none'}</div>`+
      `<div><b>Ammunition</b> · ${N.rounds.toLocaleString('en-GB')} rounds carried by ${N.men} soldiers${am.length ? ' · crates: '+esc(am.join(', ')) : ' · no crates'}</div>`+
      `<div><b>Troops requested</b> · ${N.postCount ? N.postCount+' for posts ('+posts.join(', ')+'), '+N.filled+' filled' : 'no posts'}${N.areas ? ' · '+N.areas+' squad area'+(N.areas>1?'s':'')+' ('+N.areaMen+' men)' : ''}</div>`;
    const arrivals=[];
    for (const m of s.missions||[]) if (m.zone===zone && m.team===team) {
      const desc=manifest(s,s.units.filter(v=>v.alive && v.convoy?.id===m.id));
      if (desc) arrivals.push(desc);
    }
    for (const v of s.units) if (v.team===team && v.alive && v.trip?.zone===zone)
      arrivals.push(v.trip.label+(v.trip.men?' · '+v.trip.men.length+' troops':''));
    if (arrivals.length) el.innerHTML+='<div class="incoming"><b>On the way</b> · '+arrivals.map(esc).join('<br>')+'</div>';
  }
  // Supply missions: tick the trucks to send; the load they will fill with is shown before you start.
  const PHASE = { toBase:'fetching troops', boarding:'troops boarding', toWarehouse:'to the warehouse', loading:'loading', onRoute:'on the route', parking:'parking', unloading:'unloading' };
  const picked = () => [...$('missionTrucks').querySelectorAll('input:checked')].map(b=>+b.value);
  const pickedTroops = () => [...$('missionTroops').querySelectorAll('input:checked')].map(b=>+b.value);
  function checkList(box, rows, empty, was) {   // rows: [value, label]; keeps ticks while the list is the same
    const key=rows.map(r=>r.join(':')).join('|'); if (box.dataset.key===key) return;
    box.dataset.key=key; box.replaceChildren();
    for (const [value,label] of rows) { const l=document.createElement('label'), c=document.createElement('input');
      c.type='checkbox'; c.value=value; c.checked=was.has(+value); c.onchange=()=>update(); l.append(c,' '+label); box.append(l); }
    if (!rows.length) box.textContent=empty;
  }
  let mix={}, canSend=false;
  const sliders=new Map(), names=new Map(supplyOptions());
  for(const key of crateTypes()) {
    const row=document.createElement('label'), slider=document.createElement('input');
    const counter=document.createElement('output'), name=document.createElement('span');
    name.textContent=names.get(key);
    slider.type='range'; slider.min=slider.max=slider.value=0; slider.step=1;
    slider.dataset.cargo=key; slider.setAttribute('aria-label',name.textContent);
    slider.oninput=()=>{ mix[key]=+slider.value; update(); };
    row.append(name,slider,counter); $('cargoSliders').append(row);
    sliders.set(key,{slider,counter});
  }
  $('clearCargo').onclick=()=>{mix={};update();};
  $('autoCargo').onclick=()=>{
    const s=state(), craft=picked().map(id=>s.units.find(u=>u.id===id)).filter(Boolean);
    const {entries}=missionPlan(s,team,zone,craft,pickedTroops());
    mix={};
    for (const e of entries) for(const l of [...e.v.loads.slice(0,e.onboard),...e.loads]) {
      const k=cargoKey(l); mix[k]=(mix[k]||0)+1;
    }
    update();
  };
  function missionPicker(s) {
    const trucks=s.units.filter(t=>missionCraft(s,t,team));
    checkList($('missionTrucks'),trucks.map(t=>[t.id,t.name+' · '+(crateRoom(s,t)+t.loads.length)+(t.heli ? ' crates and '+freeSeats(s,t)+' seats' : ' crates or '+(TRUCK.seats+TRUCK.front-t.loads.length*TRUCK.crateSeats)+' seats')]),'No idle logistics truck or Chinook. Buy one at the army base.',new Set(picked()));
    const waiting=atBase(s,team), alive=q=>q.unitIds.filter(id=>s.units.some(u=>u.id===id && u.alive)).length;
    checkList($('missionTroops'),waiting.map(q=>[q.id,q.name+' · '+alive(q)+' men']),'No troops waiting at the army base.',new Set(pickedTroops()));
    const chosen=picked().map(id=>s.units.find(u=>u.id===id)).filter(Boolean);
    const {capacity,count,left,entries,counts,limits}=missionPlan(s,team,zone,chosen,pickedTroops(),null,mix);
    canSend=!!entries.length;
    mix=counts;
    for (const [key,{slider,counter}] of sliders) {
      slider.max=limits[key]; slider.disabled=!limits[key];
      slider.value=counts[key]; counter.textContent=counts[key];
      slider.parentElement.classList.toggle('loaded',!!counts[key]);
    }
    $('autoCargo').disabled=!capacity; $('clearCargo').disabled=!count;
    $('crateCount').textContent=count+' / '+capacity;
    const cargo=describe(s,entries);
    const price=entries.reduce((n,e)=>n+500*e.loads.filter(l=>l.ammo==='supplies').length,0);
    $('missionLoad').textContent=!chosen.length ? 'Choose transport to see capacity.'
      : (cargo || 'Move a slider or select troops only.')+(price?' · £'+price.toLocaleString('en-GB')+' for new Supplies':'')+(left.length?' · No room for '+left.join(', '):'');

  }
  function update() {
    logiUpdate();
    if (zone < 0) return;
    const s = state(), z = ownPlans()[zone];
    if (zone < s.inv.cur || s.winner) return close();
    $('prepSight').hidden=attack || !inPrep(s);
    if(sight && $('prepSight').hidden) setSight(null);
    const initial=setup(), n=defenderCount(s,current()), free=objectiveRoom(s,current());
    $('zoneCount').textContent='Defenders '+n+' / '+OBJECTIVE_LIMIT+' · All objectives '+heldDefenders(s)+' / '+DEFENDER_LIMIT+(free<=0 ? ' · Full' : '')+
      (tab==='posts' ? ' · Positions '+z.posts.length+' / '+OBJECTIVE_LIMIT : '');
    $('zoneCount').classList.toggle('full',free<=0);
    $('zoneNeeds').hidden=tab==='retreat';
    if (tab!=='retreat') needsCard(s);
    panel.querySelector('[data-tab="deploy"]').hidden=!initial;
    if (wasSetup && !initial) {
      wasSetup=false; spawn=null;
      return switchTab(tab==='deploy'?'build':tab);
    }
    const summary = [];
    if (tab==='retreat') {
      const w=z.withdrawal, status=w && withdrawalStatus(s,w), active=!!status?.active;
      const n=eligibleDefenders(s,zone).length;
      $('chooseRally').hidden=$('startRetreat').hidden=active;
      $('haltRetreat').hidden=!active;
      $('startRetreat').disabled=!rally || !n || !!tool;
      const count=n===1 ? '1 soldier available' : n+' soldiers available';
      $('retreatStatus').textContent=active
        ? status.waiting+' holding · '+status.moving+' moving · '+status.arrived+' rallied'
        : count+(rally ? ' · '+Math.round(Math.hypot(rally.x-current().x,rally.y-current().y))+' m from centre' : ' · Choose a rally point');
      if (w?.blocked) summary.push([w.blocked+' could not find a route. Choose a different point for them.']);
      if (!active && w?.units.length) summary.push([status.arrived+' of '+w.units.length+' at the rally point']);
    } else if (tab==='deploy') {
      const c=CATALOGUE.find(item=>item.id===$('openingItem').value);
      const count=musterBought(s,c.id,team), remaining=fundsLeft(s,team);
      const tooMany=deploymentSize(c)>free;
      $('deployHere').disabled=tooMany || count>=MAX_EACH || c.cost*1e6>remaining;
      $('openingStock').textContent=money(remaining)+' left · '+(tooMany ? 'Needs '+deploymentSize(c)+' free places' : count+' of '+MAX_EACH+' fielded');
      for (const q of s.squads) if (q.team===team && q.startZone===0 && q.item)
        summary.push([q.name+' · '+money(CATALOGUE.find(c=>c.id===q.item).cost*1e6)]);
    } else if (tab === 'logistics') {
      $('clearGate').disabled=!z.gate;
      $('clearLz').disabled=!z.lz;
      $('gateBtn').textContent=z.gate?'Move truck entrance':'Set truck entrance';
      $('lzBtn').textContent=z.lz?'Move Chinook landing area':'Set Chinook landing area';
      const mode = $('tripType').value;
      $('stockPicker').hidden = mode !== 'supplies';
      $('missionPicker').hidden = mode !== 'mission';
      $('truckPicker').hidden = mode === 'mission';
      if (mode === 'mission') missionPicker(s);
      $('squadPicker').hidden = mode !== 'troops';
      $('transferPicker').hidden = mode !== 'transfer';
      options($('truckList'),s.units.filter(t=>idleTruck(s,t,team)).map(t => [t.id,t.name + ' · ' + (3-t.loads.length) + ' free slots']), 'No idle logistics truck');
      options($('squadList'),atBase(s,team).filter(g=>
        g.unitIds.filter(id=>s.units.some(u=>u.id===id && u.alive)).length<=free
      ).map(g=>[g.id,g.name]),'No waiting squad fits');
      const sources = [];
      for (const [j,o] of s.invasion.objectives.entries()) if (j !== zone && j >= s.inv.cur) {
        for (const k of s.crates) if (!inUse(s,k) && k.n > 0 && k.team === team && inZone(o,k.x,k.y))
          sources.push([j+'/'+k.id,'Obj ' + o.n + ' · ' + loadText(k)]);
      }
      options($('crateList'),sources,'No crates at other objectives');
      $('dispatch').textContent = mode === 'mission' ? 'Start supply mission' : 'Send truck';
      $('dispatch').disabled = mode === 'mission' ? !canSend : !$('truckList').value || mode === 'troops' && !$('squadList').value || mode === 'transfer' && !$('crateList').value;
      for (const m of s.missions || []) if (m.team === team && m.zone === zone) {
        const vs = m.trucks.map(id=>s.units.find(u=>u.id===id)).filter(v=>v?.alive && v.convoy?.id===m.id);
        summary.push(['Supply mission · ' + vs.map(v=>v.name).join(', ') + ' · ' + [...new Set(vs.map(v=>PHASE[v.convoy.phase]))].join(', '), 'mission:' + m.id]);
      }
      for (const t of s.units) if (t.team === team && t.trip?.zone === zone) summary.push([t.name + ' · ' + t.trip.phase + ' · ' + t.trip.label]);
      for (const k of s.crates) if (k.team === team && inZone(current(),k.x,k.y)) summary.push([k.cache!=null
        ? (k.building==null ? 'Outdoor' : 'Building '+(k.building+1)+' · '+(k.floor?'Floor '+k.floor:'Ground'))+' · '+k.n+' refills'
        : k.unpackAt ? 'Infantry · '+(k.unpackAt>s.time ? 'Unpacking '+Math.ceil(k.unpackAt-s.time)+' s':'Waiting for troops')
        : 'On site · ' + loadText(k)]);
    } else if (tab === 'build') {
      for (const j of z.jobs) {
        const left = j.tasks.filter(t=>t.s!==2).length;
        const removable = !j.squad && left>0;
        summary.push([built[j.what]+' · '+j.status+(left>1 ? ' · '+left+' left' : ''),removable ? j.id : null]);
      }
    } else {
      summary.push(...posts.update());
      if (z.posts.length) summary.push([(z.reserves || 0) + ' in reserve']);
      // Squad defence areas: a squad takes a floor, a building or the whole objective and spreads itself over it.
      const room=posts.view(), squads=s.squads.filter(q=>areaSquad(s,q,team));
      const where=q=>{ for (const [k,p] of s.plans.entries()) { const a=p.areas?.find(a=>a.squad===q.id); if (a) return ' · Obj '+(k+1)+' '+areaLabel(a); } return ''; };
      options($('areaSquad'),squads.map(q=>[q.id,q.name+where(q)]),'No rifle squads yet');
      const pick=!!$('areaSquad').value;
      $('areaFloor').disabled=!pick || room.building==null; $('areaBuilding').disabled=!pick || room.building==null; $('areaObjective').disabled=!pick; $('areaRoom').disabled=!pick || room.building==null;
      $('areaFloor').textContent=room.building==null ? 'Defend a floor' : 'Defend '+(room.floor ? 'floor '+room.floor : 'ground floor');
      for (const a of z.areas || []) {
        const q=s.squads.find(g=>g.id===a.squad);
        if (q) summary.push([q.name+' · '+areaLabel(a), a.id]);
      }
    }
    const list = $('planList'), key = JSON.stringify(summary);
    if (list.dataset.key !== key) {
      list.dataset.key = key; list.replaceChildren();
      for (const [label,id,position] of summary) {
        const row = document.createElement('div'); row.textContent = label;
        if (position) {
          const open=document.createElement('button');
          open.className='postLink'; open.textContent=label; open.onclick=()=>posts.focus(id);
          row.replaceChildren(open);
        }
        if (id) {
          const b = document.createElement('button'); b.textContent = '×'; b.title = 'Remove ' + label;
          b.onclick = () => String(id).startsWith('mission:') ? send({type:'cancelMission',mission:+String(id).slice(8)}) : command({action:'remove',id}); row.append(b);
        }
        list.append(row);
      }
    }
  }
  for (const [id,key] of [['clearGate','gate'],['clearLz','lz']]) {
    $(id).onclick=()=>{ command({action:'access',key,reset:true}); selectTool(''); };
  }
  $('startRetreat').onclick=()=>{ if (rally && !tool) command({action:'retreat',...rally}); };
  $('haltRetreat').onclick=()=>command({action:'haltRetreat'});
  $('closePlan').onclick = close;
  $('planOut').onclick = () => R.cam.zoom = Math.max(0.2,R.cam.zoom / 1.45);
  $('planIn').onclick = () => R.cam.zoom = Math.min(16,R.cam.zoom * 1.45);
  for (const b of panel.querySelectorAll('[data-tab]')) b.onclick = () => switchTab(b.dataset.tab);
  for (const b of panel.querySelectorAll('[data-tool]')) b.onclick = () => selectTool(tool === b.dataset.tool ? '' : b.dataset.tool);
  options($('stockList'),supplyOptions());
  $('tripType').onchange = update;
  $('dispatch').onclick = () => {
    if ($('tripType').value === 'mission') {
      send({ type:'mission', zone, trucks:picked(), squads:pickedTroops(), mix:{...mix} });
      for (const b of panel.querySelectorAll('#missionTrucks input, #missionTroops input')) b.checked=false;
      mix={}; update();
      hint('The selected cargo will be delivered to this objective. Drag a white route point to change it. The Logistics button at the top shows every route and lets you cancel or redirect a mission.');
      return;
    }
    const [cal,ammo] = $('stockList').value.split('/'), [source,crate] = $('crateList').value.split('/').map(Number);
    send({ type:'dispatch', zone, truck:+$('truckList').value, cargo:$('tripType').value,
      cal, ammo, source, crate, squad:+$('squadList').value });
  };
  const assign=scope=>{
    const room=posts.view(), squad=+$('areaSquad').value;
    if (!squad || (scope!=='objective' && room.building==null)) return hint('Choose a building first, or use Whole objective.');
    command({action:'area',squad,scope,building:room.building,floor:room.floor});
    hint('Squad assigned. Arriving men spread out and face outwards. Any direct order to the squad ends it.');
  };
  $('areaRoom').onclick=()=>{ if (!+$('areaSquad').value || posts.view().building==null) return hint('Choose a building first.'); posts.pickRoom(); };
  $('areaFloor').onclick=()=>assign('floor'); $('areaBuilding').onclick=()=>assign('building'); $('areaObjective').onclick=()=>assign('objective');
  $('areaSquad').onchange=()=>update();
  for (const b of panel.querySelectorAll('[data-recruit]')) b.onclick = () => send({ type:'buy',at:'base',item:b.dataset.recruit });

  // Capture drawing gestures before the normal formation controls. Two fingers still pan and zoom.
  const world = e => R.screenToWorld(e.clientX,e.clientY);
  function eraseTo([x,y]) {
    const [ax,ay]=line[line.length-1], dx=x-ax, dy=y-ay;
    const steps=Math.min(400-line.length, Math.ceil(Math.hypot(dx,dy)/eraseRadius()));
    for (let i=1;i<=steps;i++) line.push([ax+dx*i/steps,ay+dy*i/steps]);
  }
  // The Logistics button (top bar): shows every supply route and a list to cancel a mission or change where it goes.
  // Routes are hidden otherwise, except while this objective's Logistics tab is open.
  let routesOn=false;
  const routesShown=()=>routesOn || (zone>=0 && tab==='logistics');
  $('logiBtn').hidden = team!=='blue';
  function showLogistics(open) {
    routesOn=open;
    $('logiBtn').classList.toggle('on',open);
    $('logiPanel').hidden=!open;
    logiUpdate();
  }
  $('logiBtn').onclick=()=>showLogistics(!routesOn);
  $('closeLogi').onclick=()=>showLogistics(false);
  function logiUpdate() {
    if (!routesOn) return;
    const s=state(), list=(s.missions||[]).filter(m=>m.team===team), objs=s.invasion?.objectives||[];
    const trucksOf=m=>m.trucks.map(id=>s.units.find(u=>u.id===id)).filter(v=>v?.alive && v.convoy?.id===m.id);
    const key=JSON.stringify([s.inv?.cur,list.map(m=>[m.id,m.zone,trucksOf(m).map(v=>[v.id,v.convoy.phase,v.convoy.men])])]), box=$('logiList');
    if (box.dataset.key===key) return; box.dataset.key=key; box.replaceChildren();
    if (!list.length) { box.textContent='No supply missions. Start one from an objective\'s Logistics tab.'; return; }
    for (const m of list) {
      const vs=trucksOf(m), row=document.createElement('div'); row.className='mrow';
      const head=document.createElement('div'); head.textContent=m.name+' · '+vs.map(v=>v.name+' '+PHASE[v.convoy.phase]).join(', ');
      const cargo=document.createElement('div'); cargo.className='loads'; cargo.textContent=manifest(s,vs);
      const ctl=document.createElement('div'), sel=document.createElement('select'), stop=document.createElement('button');
      for (const [i,o] of objs.entries()) if (i>=s.inv.cur) sel.add(new Option('Go to '+o.n+' · '+o.name,i));
      sel.value=m.zone; sel.onchange=()=>send({type:'missionDest',mission:m.id,zone:+sel.value});
      stop.textContent='Cancel'; stop.onclick=()=>send({type:'cancelMission',mission:m.id});
      const look=document.createElement('button'); look.textContent='Show';
      look.onclick=()=>{ const xs=m.line.map(p=>p[0]), ys=m.line.map(p=>p[1]); R.cam.x=(Math.min(...xs)+Math.max(...xs))/2; R.cam.y=(Math.min(...ys)+Math.max(...ys))/2;
        if (focusPhone(R.cam, $('logiPanel'), R.cam.x, R.cam.y, Math.max(...xs)-Math.min(...xs)+100, Math.max(...ys)-Math.min(...ys)+100, 2)) return;
        R.cam.zoom=Math.max(0.1,Math.min(2,0.8*Math.min(canvas.clientWidth/(Math.max(...xs)-Math.min(...xs)+100),canvas.clientHeight/(Math.max(...ys)-Math.min(...ys)+100)))); };
      ctl.append(sel,look,stop); row.append(head,cargo,ctl); box.append(row);
    }
  }
  // Drag one point of a supply mission's route to a new spot; the route is worked out again from it.
  let routeDrag=null;
  const routePoint=([x,y])=>{ let best=null, bd=16/R.cam.zoom;
    for (const m of state().missions || []) if (m.team===team) for (const [i,p] of m.points.entries()) { const d=Math.hypot(p[0]-x,p[1]-y); if (d<bd) { bd=d; best={mission:m.id,index:i,x:p[0],y:p[1]}; } }
    return best; };
  canvas.addEventListener('pointerdown', e => {
    if (!tool && e.button===0 && e.isPrimary && team==='blue' && routesShown()) { const hit=routePoint(world(e)); if (hit) { e.preventDefault(); canvas.setPointerCapture(e.pointerId); routeDrag=hit; return; } }
    if (!tool || e.button !== 0) return;
    if (!e.isPrimary) { line = null; return; }
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    line = [world(e)];
  });
  canvas.addEventListener('pointermove', e => {
    if (routeDrag && e.isPrimary) { [routeDrag.x,routeDrag.y]=world(e); return; }
    if (!line || !e.isPrimary) return;
    if(tool==='hasco') {
      line[1]=world(e);
      const n=wallRun(current(),line,flip).length;
      hint(n ? (n*HASCO.length)+' m · '+n+' × 7 m · '+(n*HASCO.cost)+' supplies · Arrow faces enemy' : 'Drag further for a 7 m section.');
      return;
    }
    if(rotating()) {
      const [x,y]=world(e), [a,b]=line[0];
      if(Math.hypot(x-a,y-b)*R.cam.zoom>8) { angle=Math.atan2(y-b,x-a); rotate(0); }
      return;
    }
    if (tool==='traps' || tool==='rally' || tool==='gate' || tool==='lz') return;
    if (tool==='erase') return eraseTo(world(e));
    const p = world(e), prev = line[line.length-1];
    if (tool === 'post' || tool === 'spawn') line[1] = p;
    else if (line.length < 399 && Math.hypot(p[0]-prev[0],p[1]-prev[1]) > 2) line.push(p);
  });
  canvas.addEventListener('pointercancel', () => { routeDrag=null; if (line) selectTool(tool); });
  canvas.addEventListener('pointerup', e => {
    if (routeDrag && e.isPrimary) { const [x,y]=world(e), d=routeDrag; routeDrag=null; send({type:'missionRoute',mission:d.mission,index:d.index,x,y}); return; }
    if (!line || !e.isPrimary) return;
    if (tool==='erase') {
      eraseTo(world(e));
      const points=line; line=null;
      const hits=eraserHits(ownPlans()[zone],points,eraseRadius());
      if (hits.size) {
        command({action:'erase',line:points,radius:eraseRadius()});
        hint('Tap or drag to erase more. Tap Eraser again to pan.');
      } else hint('No waiting section here. Only unbuilt blueprints can be erased.');
      return;
    }
    const end = world(e), pts = [...line,end]; line = null;
    const [x,y] = pts[0];
    if (tool==='gate' || tool==='lz') {
      if (!accessPoint(state(),ctx,zone,tool,x,y)) return hint(tool==='gate'
        ? 'No crossing here. Tap within 25 m of a drivable edge.'
        : 'No landing space here. Choose a wider clearing inside the objective.');
      command({action:'access',key:tool,x,y});
      selectTool('');
      hint('Markers apply to new routes. Use Reset to restore automatic routing.');
      return;
    }
    if (tool==='rally') {
      if (!rallyGround(state(),ctx,x,y)) return hint('Choose open ground or a road outside the objectives and restricted zones.');
      rally={x,y}; selectTool(''); update(); return;
    }
    if (tool==='hasco') {
      const run=[pts[0],end], walls=wallRun(current(),run,flip);
      if (!walls.length) return hint('Drag a straight line at least 3.5 m long.');
      command({action:'build',what:tool,line:run,flip});
      hint('Drag another wall or tap Flip to reverse the wire for the next line.');
      return;
    }
    if (tool==='traps' || rotating()) {
      if (!rotating() && Math.hypot(end[0]-x,end[1]-y)*R.cam.zoom>12) return hint('Tap once per tank trap.');
      if (!inZone(current(),x,y) || !lineOk(terrain,[[x,y],[x,y]])) return hint('Tap clear ground inside the objective.');
      command({action:'build',what:tool,angle,line:[[x,y]]});
      return;
    }
    if (tool==='spawn') {
      if (!setup() || !setupGround(terrain,current(),x,y)) return hint('Choose a road or open ground inside the outline.');
      spawn={x,y}; selectTool(''); return;
    }
    if (tool==='post') return posts.tap(x,y,end);
    {
      const valid = blueprintLine(tool,pts);
      if (!valid || !lineOk(terrain,valid) || valid.some(p=>!inZone(current(),...p))) return hint('Draw at least 3 m on clear ground inside the outline.');
      command({action:'build',what:tool,line:valid});
      hint(tool === 'mines' ? 'Plan submitted. Tap or drag to add more.' : 'Plan submitted. Draw another line or tap the selected tool to pan.');
    }
  });
  return { open, close, update, routesShown, showLogistics, drawing:()=>!!tool || !!routeDrag, active:()=>zone>=0, routeDrag:()=>routeDrag,
    view:()=>zone<0 ? (routeDrag ? {zone:-1,routeDrag} : null) : {routeDrag,zone, tab, tool, line,angle,coverage:coverage(state(),zone,sight),walls:tool==='hasco' && line ? wallRun(current(),line,flip) : null, room:tab==='posts'?posts.view():null,
      radius:eraseRadius(), erase:tool==='erase' && line ? eraserHits(ownPlans()[zone],line,eraseRadius()) : null,
      rally:tab==='retreat' && rally ? {...rally,radius:ownPlans()[zone].withdrawal?.radius || 0} : null,
      spawn:tab==='deploy' ? spawn || current().drop : null} };
}
