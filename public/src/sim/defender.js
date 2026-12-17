// Solo defence uses the same purchases and objective assignments as the player.
// A reserve squad travels to the next zone while the others hold the active one.
import { roleTeam } from './invasion.js';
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

export function defenderStep(s,ctx,send) {
  const cpu=s.defenderAI, cur=s.inv.cur;
  if (s.winner || s.time<cpu.next || !s.plans[cur]) return;
  cpu.next=s.time+2;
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
