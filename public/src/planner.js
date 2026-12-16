import { idleTruck, atBase, blueprintLine, openingPieces, eraserHits, inUse } from './sim/operations.js';
import { firstObjectiveSetup, setupGround, defencePrices, defenceCost } from './sim/setup.js';
import { buildingAt, lineOk, loadText, ART, CATALOGUE, MAX_EACH, musterBought, fundsLeft } from './sim/game.js';
import { inZone } from './sim/zones.js';
import { T } from './sim/terrain.js';

const $ = id => document.getElementById(id);
const store = { wire:'Barbed wire', mines:'Mines', sandbags:'Sandbags' };
const floorName = f => f ? 'Floor ' + f : 'Ground';
export function options(el, rows, empty) {
  const key = JSON.stringify(rows);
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
    for (const ammo of ['he','smoke']) loads.push([cal+'/'+ammo,spec.cal + ' ' + ammo.toUpperCase()]);
  }
  return loads;
}

export function planner({server,team,map,terrain,R,send,canvas}) {
  const panel = $('planner'), state = () => server.state;
  let zone = -1, tab = 'build', tool = '', draft = null, line = null;
  const current = () => state().invasion.objectives[zone];
  const setup = () => firstObjectiveSetup(state(),team,zone);
  const immediate = () => setup() && $('buildNow').checked;
  const eraseRadius=()=>Math.max(1,Math.min(10,14/R.cam.zoom));
  const money=n=>'£'+n.toLocaleString('en-GB');
  let spawn=null, wasSetup=false;
  options($('openingItem'),CATALOGUE.map(c=>[c.id,c.name+' · '+money(c.cost*1e6)]));
  $('openingPrices').textContent='Wire '+money(defencePrices.wire)+'/m · Sandbags '+money(defencePrices.sandbags)+'/m · Mines '+money(defencePrices.mines)+' each';
  $('buildNow').onchange=()=>selectTool(tool);
  $('openingItem').onchange=()=>update();
  $('deployHere').onclick=()=>{
    if (!setup()) return;
    send({type:'buy', at:'objective-1', item:$('openingItem').value, ...spawn});
  };
  const hint = text => { $('planHint').textContent = text; };
  const command = data => send({ type:'plan', zone, ...data });
  const selectTool = name => {
    tool = name; draft = line = null;
    $('postEdit').hidden = true;
    for (const b of panel.querySelectorAll('[data-tool]')) b.classList.toggle('active', b.dataset.tool === tool);
    hint(name === 'erase' ? 'Tap or drag across unbuilt sections. Red marks show what will be erased.' +
        (setup() ? ' For paid defences use × to refund.' : ' Built and in-progress pieces stay.')
      : name === 'spawn' ? 'Tap open ground inside the zone to move the deployment marker.'
      : tab === 'deploy' ? 'Deploy at the marker before play starts. Use Posts to assign individual positions.'
      : name === 'post' ? 'Tap a position or drag to set its facing. Choose a floor before saving.'
      : name === 'mines' ? 'Tap for a single mine or drag a line inside the zone.'
      : tab==='build' && immediate() ? (name ? 'Drag inside the zone to build. Remove a defence before play for a refund.'
        : 'Draw defences to build them immediately, or untick Build now to queue blueprints.')
      : name ? 'Drag a line inside the zone. Engineers start when a matching crate arrives.'
      : tab === 'build' ? 'Choose a blueprint. Request its supplies and an engineer squad under Logistics.'
      : tab === 'posts' ? 'Arriving infantry fill posts. Reserves wait indoors and relieve casualties.'
      : 'Choose a free truck and a pickup. The truck stays here after delivery.');
  };
  const switchTab = id => {
    tab = id;
    for (const b of panel.querySelectorAll('[data-tab]')) b.classList.toggle('active',b.dataset.tab === id);
    for (const section of panel.querySelectorAll('section')) section.hidden = section.id !== 'plan-' + id;
    selectTool(id === 'posts' ? 'post' : '');
    update();
  };
  function close() {
    zone = -1; tool = ''; line = draft = null; panel.hidden = true;
    document.body.classList.remove('planning');
  }
  function open(index) {
    if (team !== 'blue' || index < state().inv.cur) { close(); return; }
    zone = index;
    panel.hidden = false; document.body.classList.add('planning');
    $('planTitle').textContent = current().n + ' · ' + current().name;
    wasSetup=setup(); spawn=null;
    switchTab(wasSetup?'deploy':'build');
  }

  function update() {
    if (zone < 0) return;
    const s = state(), z = s.plans[zone];
    if (zone < s.inv.cur || s.winner) return close();
    const initial=setup();
    $('openingWorks').hidden=!initial;
    panel.querySelector('[data-tab="deploy"]').hidden=!initial;
    if (wasSetup && !initial) {
      wasSetup=false; spawn=null;
      return switchTab(tab==='deploy'?'build':tab);
    }
    const summary = [];
    if (tab==='deploy') {
      const c=CATALOGUE.find(item=>item.id===$('openingItem').value);
      const count=musterBought(s,c.id,team), remaining=fundsLeft(s,team);
      $('deployHere').disabled=count>=MAX_EACH || c.cost*1e6>remaining;
      $('openingStock').textContent=money(remaining)+' left · '+count+' of '+MAX_EACH+' fielded';
      for (const q of s.squads) if (q.team===team && q.startZone===0 && q.item)
        summary.push([q.name+' · '+money(CATALOGUE.find(c=>c.id===q.item).cost*1e6)]);
    } else if (tab === 'logistics') {
      const mode = $('tripType').value;
      $('stockPicker').hidden = mode !== 'supplies';
      $('squadPicker').hidden = mode !== 'troops';
      $('transferPicker').hidden = mode !== 'transfer';
      options($('truckList'),s.units.filter(t=>idleTruck(s,t,team)).map(t => [t.id,t.name + ' · ' + (3-t.loads.length) + ' free slots']), 'No idle logistics truck');
      options($('squadList'),atBase(s,team).map(g=>[g.id,g.name]),'No squad waiting at base');
      const sources = [];
      for (const [j,o] of s.invasion.objectives.entries()) if (j !== zone && j >= s.inv.cur) {
        for (const k of s.crates) if (!inUse(s,k) && k.n > 0 && k.team === team && inZone(o,k.x,k.y))
          sources.push([j+'/'+k.id,'Obj ' + o.n + ' · ' + loadText(k)]);
      }
      options($('crateList'),sources,'No crates at other objectives');
      $('dispatch').disabled = !$('truckList').value || mode === 'troops' && !$('squadList').value || mode === 'transfer' && !$('crateList').value;
      for (const t of s.units) if (t.team === team && t.trip?.zone === zone) summary.push([t.name + ' · ' + t.trip.phase + ' · ' + t.trip.label]);
      for (const k of s.crates) if (k.team === team && inZone(current(),k.x,k.y)) summary.push(['On site · ' + loadText(k)]);
    } else if (tab === 'build') {
      for (const j of z.jobs) {
        const price = j.cost ? ' · '+money(j.cost) : '';
        const left = j.tasks.filter(t=>t.s!==2).length;
        const removable = j.cost ? initial : !j.squad && left>0;
        summary.push([store[j.what]+' · '+j.status+price+(left ? ' · '+left+' left' : ''),removable ? j.id : null]);
      }
    } else {
      for (const [i,p] of z.posts.entries()) {
        const u = s.units.find(u=>u.id === p.unit && u.alive);
        summary.push(['P' + (i+1) + ' · ' + floorName(p.floor) + ' · ' + (u ? u.name : 'Vacant'),p.id]);
      }
      if (z.posts.length) summary.push([(z.reserves || 0) + ' in reserve']);
    }
    const list = $('planList'), key = JSON.stringify(summary);
    if (list.dataset.key !== key) {
      list.dataset.key = key; list.replaceChildren();
      for (const [label,id] of summary) {
        const row = document.createElement('div'); row.textContent = label;
        if (id) {
          const b = document.createElement('button'); b.textContent = '×'; b.title = 'Remove ' + label;
          b.onclick = () => command({action:'remove',id}); row.append(b);
        }
        list.append(row);
      }
    }
  }
  $('closePlan').onclick = close;
  $('planOut').onclick = () => R.cam.zoom = Math.max(0.2,R.cam.zoom / 1.45);
  $('planIn').onclick = () => R.cam.zoom = Math.min(16,R.cam.zoom * 1.45);
  for (const b of panel.querySelectorAll('[data-tab]')) b.onclick = () => switchTab(b.dataset.tab);
  for (const b of panel.querySelectorAll('[data-tool]')) b.onclick = () => selectTool(tool === b.dataset.tool ? '' : b.dataset.tool);
  $('postSave').onclick = () => {
    if (!draft) return;
    command({action:'post', ...draft, floor:+$('postFloor').value});
    selectTool('post');
  };
  options($('stockList'),supplyOptions());
  $('tripType').onchange = update;
  $('dispatch').onclick = () => {
    const [cal,ammo] = $('stockList').value.split('/'), [source,crate] = $('crateList').value.split('/').map(Number);
    send({ type:'dispatch', zone, truck:+$('truckList').value, cargo:$('tripType').value,
      cal, ammo, source, crate, squad:+$('squadList').value });
  };
  for (const b of panel.querySelectorAll('[data-recruit]')) b.onclick = () => send({ type:'buy',at:'base',item:b.dataset.recruit });

  // Capture drawing gestures before the normal formation controls. Two fingers still pan and zoom.
  const world = e => R.screenToWorld(e.clientX,e.clientY);
  function eraseTo([x,y]) {
    const [ax,ay]=line[line.length-1], dx=x-ax, dy=y-ay;
    const steps=Math.min(400-line.length, Math.ceil(Math.hypot(dx,dy)/eraseRadius()));
    for (let i=1;i<=steps;i++) line.push([ax+dx*i/steps,ay+dy*i/steps]);
  }
  canvas.addEventListener('pointerdown', e => {
    if (!tool || e.button !== 0) return;
    if (!e.isPrimary) { line = null; return; }
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    line = [world(e)];
  });
  canvas.addEventListener('pointermove', e => {
    if (!line || !e.isPrimary) return;
    if (tool==='erase') return eraseTo(world(e));
    const p = world(e), prev = line[line.length-1];
    if (tool === 'post' || tool === 'spawn') line[1] = p;
    else if (line.length < 399 && Math.hypot(p[0]-prev[0],p[1]-prev[1]) > 2) line.push(p);
    if (tab==='build' && immediate()) {
      const draftLine=blueprintLine(tool,[...line,p]);
      if (!draftLine) return;
      const cost=defenceCost(tool,openingPieces(tool,draftLine));
      hint(store[tool]+' · '+money(cost)+(cost>fundsLeft(state(),team) ? ' · Not enough funds' : ' · Release to build'));
    }
  });
  canvas.addEventListener('pointercancel', () => { if (line) selectTool(tool); });
  canvas.addEventListener('pointerup', e => {
    if (!line || !e.isPrimary) return;
    if (tool==='erase') {
      eraseTo(world(e));
      const points=line; line=null;
      const hits=eraserHits(state().plans[zone],points,eraseRadius());
      if (hits.size) {
        command({action:'erase',line:points,radius:eraseRadius()});
        hint('Tap or drag to erase more. Tap Eraser again to pan.');
      } else hint('No waiting section here. Only unbuilt blueprints can be erased.');
      return;
    }
    const end = world(e), pts = [...line,end]; line = null;
    const [x,y] = pts[0];
    if (tool==='spawn') {
      if (!setup() || !setupGround(terrain,current(),x,y)) return hint('Choose a road or open ground inside the outline.');
      spawn={x,y}; selectTool(''); return;
    }
    if (tool === 'post') {
      const i = terrain.at(x,y), b = map.buildings[buildingAt(terrain,x,y)];
      if (!inZone(current(),x,y) || i < 0 || [T.WATER,T.RAILFENCE,T.VOID].includes(terrain.type[i])) return hint('Choose a walkable point inside the outline.');
      const dx=end[0]-x, dy=end[1]-y;
      draft = {x,y,face:Math.hypot(dx,dy)*R.cam.zoom > 6 ? Math.atan2(dy,dx) : null};
      options($('postFloor'),Array.from({length:b?.levels || 1},(_,i)=>[i,floorName(i)]));
      $('postEdit').hidden = false;
      hint(b ? 'Choose a floor and save this post.' : 'Outdoor post · ground level');
    } else {
      const valid = blueprintLine(tool,pts);
      if (!valid || !lineOk(terrain,valid) || valid.some(p=>!inZone(current(),...p))) return hint('Draw at least 3 m on clear ground inside the outline.');
      if (immediate()) {
        const cost=defenceCost(tool,openingPieces(tool,valid));
        if (cost>fundsLeft(state(),team)) return hint('Not enough funds for '+money(cost)+' of defences.');
        command({action:'setup',what:tool,line:valid});
        return hint(store[tool]+' · '+money(cost)+' · Use × for a refund before play starts.');
      }
      command({action:'build',what:tool,line:valid});
      hint(tool === 'mines' ? 'Plan submitted. Tap or drag to add more.' : 'Plan submitted. Draw another line or tap the selected tool to pan.');
    }
  });
  return { open, close, update, drawing:()=>!!tool, active:()=>zone>=0,
    view:()=>zone<0 ? null : {zone, tab, tool, line, draft,
      radius:eraseRadius(), erase:tool==='erase' && line ? eraserHits(state().plans[zone],line,eraseRadius()) : null,
      spawn:tab==='deploy' ? spawn || current().drop : null} };
}
