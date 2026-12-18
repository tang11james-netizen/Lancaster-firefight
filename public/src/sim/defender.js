// Solo defence uses the same purchases and objective assignments as the player.
// A reserve squad travels to the next zone while the others hold the active one.
import { roleTeam } from './invasion.js';
import { idleTruck } from './operations.js';
import { inZone } from './zones.js';
import { objectiveBuildings } from './areas.js';

const roster=['rifle_wpn','rifle_cg','rifle_mk','rifle'];
function buy(s,ctx,send,item,at) {
  const team=s.defenderAI.team, n=s.squads.length;
  send(s,ctx,{team,type:'buy',at,item});
  if (at!=='base' && s.squads.length===n) send(s,ctx,{team,type:'buy',at:'base',item});
}

export function startDefender(s,ctx,send) {
  s.defenderAI={team:roleTeam(s,'defender'),next:0,buyAt:90,round:0};
  roster.forEach((item,i)=>buy(s,ctx,send,item,i===3?'base':'objective-1'));
  defenderStep(s,ctx,send);
}

// The defending computer pays for transport just like the player. An
// unloading truck or a crate being unpacked already counts as a delivery.
function requestAmmo(s,ctx,send,cpu,zone) {
  if (s.time<(cpu.checkStores||0)) return;
  cpu.checkStores=s.time+15;
  const team=cpu.team, o=s.invasion.objectives[zone];
  if (s.missions?.some(m=>m.team===team && m.zone===zone)) return;
  const stores=s.crates.filter(k=>k.team===team && k.n && k.ammo==='infantry' && inZone(o,k.x,k.y));
  if (stores.some(k=>k.cache==null)) return;
  const low=s.units.some(u=>u.team===team && u.alive && !u.kind && !u.mounted &&
    u.ammo<=u.maxAmmo*.45 && inZone(o,u.x,u.y) &&
    !stores.some(k=>k.building===u.building && k.floor===u.floor));
  if (!low) return;
  const free=v=>idleTruck(s,v,team) && !v.loads.length;
  let truck=s.units.find(free);
  if (!truck) {
    if (s.units.some(v=>v.alive && v.team===team && v.kind==='truck' && !v.fixedGun && !v.heli && !v.immobile)) return;
    buy(s,ctx,send,'truck','base');
    truck=s.units.find(free);
  }
  if (truck) send(s,ctx,{team,type:'mission',zone,trucks:[truck.id]});
}

export function defenderStep(s,ctx,send) {
  const cpu=s.defenderAI, cur=s.inv.cur;
  if (s.winner || s.time<cpu.next || !s.plans[cur]) return;
  cpu.next=s.time+2;
  requestAmmo(s,ctx,send,cpu,cur);
  const live=new Set(s.units.filter(u=>u.alive && !u.kind && u.team===cpu.team).map(u=>u.id));
  if (s.time>=cpu.buyAt && live.size<24) {
    cpu.buyAt=s.time+75;
    buy(s,ctx,send,roster[cpu.round++%roster.length],'base');
  }
  const squads=s.squads.filter(q=>q.team===cpu.team && q.type?.startsWith('rifle') &&
    q.unitIds.some(id=>live.has(id)));
  // Dec 17 (Yusuf): squads get a building each (biggest first); the weapons squad takes the top floor of the
  // biggest one (the best view); with more squads than buildings the rest hold the whole objective.
  const o=s.invasion.objectives[cur], blds=o ? objectiveBuildings(ctx,o) : [];
  let k=0;
  for (const [i,q] of squads.entries()) {
    const zone=i===3 && s.plans[cur+1]?cur+1:cur;
    if (s.plans[zone].areas?.some(a=>a.squad===q.id)) continue;
    let order={scope:'objective'};
    if (zone===cur && blds.length) {
      const b=blds[k++ % blds.length], levels=Math.max(1,ctx.map.buildings[b].levels||1);
      order=q.type==='rifle_wpn' && levels>1 ? {scope:'floor',building:b,floor:levels-1} : k<=blds.length ? {scope:'building',building:b} : {scope:'objective'};
    }
    send(s,ctx,{type:'plan',action:'area',...order,zone,squad:q.id,team:cpu.team});
  }
}
