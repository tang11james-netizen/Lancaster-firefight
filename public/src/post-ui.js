import { focusPhone } from './phone.js';
import { OBJECTIVE_LIMIT } from './sim/capacity.js';
import { buildingAt } from './sim/game.js';
import { inZone } from './sim/zones.js';
import { kits, kitOf, mayEquip } from './sim/garrison.js';

const $=id=>document.getElementById(id);
const labels={guard:'Guard',hmg:'HMG position',sniper:'Sniper position',reserve:'Reserve',medic:'Medic'};
const floorName=f=>f ? 'Floor '+f : 'Ground';
const mark=(b,active)=>{
  b.classList.toggle('active',active);
  b.setAttribute('aria-pressed',String(active));
};

export function postEditor({state,map,terrain,R,command,current,zone,hint}) {
  let building=null, floor=0, mode='choose', selected=null, overview=null;
  const posts=()=>state().plans[zone()].posts;
  const person=id=>state().units.find(u=>u.id===id && u.alive);
  const matches=p=>p.building===building && p.floor===floor;
  const room=()=>building!=null;
  const restore=()=>{ if (overview) Object.assign(R.cam,overview); overview=null; };

  function enter(id,f=0) {
    if (id==null) restore();
    else {
      if (!overview) overview={x:R.cam.x,y:R.cam.y,zoom:R.cam.zoom};
      const b=map.buildings[id], xs=b.poly.map(p=>p[0]), ys=b.poly.map(p=>p[1]);
      const x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x,h=Math.max(...ys)-y;
      if (!focusPhone(R.cam, $('planner'), x+w/2, y+h/2, w+5, h+5, 16)) {
        const panel=$('planner').getBoundingClientRect().right;
        const zoom=Math.min(16,(innerWidth-panel)*0.74/Math.max(1,w),innerHeight*0.51/Math.max(1,h));
        Object.assign(R.cam,{zoom,x:x+w/2-panel/(2*zoom),y:y+h/2-60/zoom});
      }
      $('postFloor').replaceChildren(...Array.from({length:b.levels||1},(_,i)=>new Option(floorName(i),i)));
      $('postFloor').value=String(f);
    }
    building=id; floor=f; choose('guard');
  }
  function choose(next) {
    mode=next; selected=null;
    if (next==='choose') { restore(); building=null; floor=0; }
    hint(next==='choose' ? 'Tap a building to put posts in it, or choose Outdoors for open ground.'
      : next==='edit' ? 'Tap a soldier or a post to change equipment. Choose a position type to resume placing.'
      : next==='reserve' ? 'Tap inside the building for each reserve. They fill guard vacancies first on this floor.'
      : next==='medic' ? 'Tap a treatment point near the centre. A medic will bring wounded soldiers here on this floor.'
      : next==='hmg' ? 'Tap once per heavy machine gun position. Whoever holds it gets an M2 .50 cal and stays put.'
      : next==='sniper' ? 'Tap once per sniper position. Whoever holds it gets a sniper rifle and stays put.'
      : next==='room' ? 'Tap the room the squad should hold (everything on this floor within 6 m of where you tap).'
      : 'Tap once per guard or drag to set facing. Tap a marker to edit it. Each position saves immediately.');
    update();
  }
  function reset() { choose('choose'); }
  $('postBuilding').onclick=reset;
  $('postOutdoor').onclick=()=>enter(null);
  $('postSoldier').onclick=()=>choose(mode==='edit' ? building==null ? 'choose' : 'guard' : 'edit');
  $('postFloor').onchange=()=>{ floor=Number($('postFloor').value); choose(mode); };
  for (const b of document.querySelectorAll('[data-slot]')) b.onclick=()=>choose(b.dataset.slot);
  for (const b of document.querySelectorAll('[data-kit]')) b.onclick=()=>{
    if (!selected) return;
    command({action:'kit',...selected,kit:b.dataset.kit});
    update();
  };

  function edit(p,u) {
    if (p?.slot==='medic' || u?.medic) return hint('Medic positions need a medic team. Use × to remove a marker.');
    if (p?.slot==='hmg' || p?.slot==='sniper') return hint(labels[p.slot]+' · its weapon is fixed. Use × to remove a marker.');
    selected=p ? {post:p.id} : {unit:u.id};
    hint(p ? 'Choose equipment for this post. A replacement will inherit the choice.'
      : 'Choose equipment for this soldier. Their remaining ammunition carries over.');
    update();
  }

  function tap(x,y,end) {
    const s=state(), o=current(), id=buildingAt(terrain,x,y);
    const near=p=>Math.hypot(x-p.x,y-p.y);
    const closest=list=>list.filter(p=>near(p)<Math.max(0.8,Math.min(5,13/R.cam.zoom))).sort((a,b)=>near(a)-near(b))[0];
    const u=closest(s.units.filter(u=>u.team==='blue' && mayEquip(u) && inZone(o,u.x,u.y) &&
      (building==null || matches(u))));
    const p=closest(posts().filter(p=>building==null && mode==='edit' || matches(p)));
    if (mode==='edit') {
      if (u) return edit(null,u);
      if (p) return edit(p,person(p.unit));
      return hint('Tap a defender on foot or a position marker.');
    }
    if (mode==='choose') {
      if (id==null || !inZone(o,x,y)) return hint('Choose a building inside this objective.');
      return enter(id);
    }
    if (mode==='room') {   // Dec 17: a squad holds one room (its windows and doors)
      if (id!==building || !inZone(o,x,y)) return hint('Tap inside the highlighted building.');
      command({action:'area',squad:+$('areaSquad').value,scope:'room',building,floor,x,y});
      choose('guard');
      return hint('Squad assigned to this room. They hold its windows and doors and stay in it.');
    }
    if (p) return edit(p,person(p.unit));
    if (u && matches(u) && ['guard','hmg','sniper'].includes(mode)) return edit(null,u);
    // Dec 18 (Yusuf): tap any building in the objective to put posts in it (no Choose building step)
    if (id!=null && id!==building && inZone(o,x,y)) return enter(id);
    if (!inZone(o,x,y) || id!==building || terrain.at(x,y)<0)
      return hint(building==null ? 'Choose open ground inside this objective.' : 'Tap inside the highlighted building and objective.');
    const dx=end[0]-x, dy=end[1]-y;
    if (posts().length>=OBJECTIVE_LIMIT) return hint(OBJECTIVE_LIMIT+' positions marked. Remove a position to make room.');
    command({action:'post',slot:mode,building,floor,x,y,face:Math.hypot(dx,dy)*R.cam.zoom>7 ? Math.atan2(dy,dx) : null});
    selected=null;
    hint(labels[mode]+' · '+floorName(floor)+' · Tap again to place another.');
  }

  function update() {
    mark($('postBuilding'),mode==='choose'); mark($('postSoldier'),mode==='edit');
    mark($('postOutdoor'),building==null && ['guard','hmg','sniper'].includes(mode));
    $('postRoom').hidden=!room() && (mode==='choose' || mode==='edit');
    $('floorLabel').hidden=building==null;
    for (const b of document.querySelectorAll('[data-slot]')) {
      b.hidden=building==null && !['guard','hmg','sniper'].includes(b.dataset.slot);
      mark(b,b.dataset.slot===mode);
    }
    const p=selected?.post && posts().find(p=>p.id===selected.post);
    const u=selected && person(p?.unit || selected.unit);
    $('postEdit').hidden=!p && !u;
    if (p || u) {
      $('postPerson').textContent=u?.name || labels[p.slot]+' · '+floorName(p.floor);
      for (const b of document.querySelectorAll('[data-kit]'))
        mark(b,b.dataset.kit===(p?.kit || (u && kitOf(u))));
    }
    const rows=[];
    for (const [i,p] of posts().entries()) {
      if (building!=null && !matches(p)) continue;
      const u=person(p.unit), role=u?.rescue ? {collect:'Collecting',drag:'Dragging',treat:'Treating'}[u.rescue.phase]
        : (u && kits[kitOf(u)]) || kits[p.kit];
      const text=[labels[p.slot]+' '+(i+1),floorName(p.floor),u?.name || 'Waiting',role].filter(Boolean).join(' · ');
      rows.push([text,p.id,true]);
    }
    return rows;
  }
  function focus(id) {
    const p=posts().find(p=>p.id===id);
    if (!p) return;
    if (!matches(p) || mode==='choose') enter(p.building,p.floor);
    edit(p,person(p.unit));
  }
  return {reset,restore,tap,update,focus,pickRoom:()=>choose('room'),view:()=>({building,floor,mode,selected})};
}
