// Infantry deliveries inside an objective. Keep stock as integer refill packs,
// so a partly used crate cannot gain supplies when divided between floors.
import { inZone } from './zones.js';
import { roleTeam } from './invasion.js';
import { buildingCells } from './areas.js';

export const UNPACK = 12, COLLECT = 6;
export function defenceZone(s,p) {
  if (!s.plans || p.team!==roleTeam(s,'defender')) return -1;
  return s.invasion.objectives.findIndex((o,i)=>i>=s.inv.cur && inZone(o,p.x,p.y));
}
const onSite=(s,u,index)=>u.alive && u.hammer && !u.mounted && !u.kind && defenceZone(s,u)===index;

export function middle(t,o,b) {
  const cells=buildingCells(t,o,b);
  if (!cells.length) return null;
  const x=cells.reduce((a,p)=>a+p.x,0)/cells.length, y=cells.reduce((a,p)=>a+p.y,0)/cells.length;
  const d=p=>Math.hypot(p.x-x,p.y-y);
  const c=cells.reduce((a,b)=>d(a)<d(b)?a:b);
  return {x:c.x,y:c.y};
}

function divide(s,t,k,index) {
  const o=s.invasion.objectives[index], groups=new Map();
  const posted=new Map(s.plans[index].posts.filter(p=>p.unit!=null).map(p=>[p.unit,p]));
  let count=0;
  for (const u of s.units) {
    if (!onSite(s,u,index) || u.order?.withdrawal) continue;
    const p=posted.get(u.id) || (u.order?.area || u.order?.reserve ? u.order : u);
    const building=p.building ?? null, floor=building==null ? 0 : p.floor||0;
    const key=building+'/'+floor;
    if (!groups.has(key)) {
      const pos=building==null ? {x:k.x,y:k.y} : middle(t,o,building);
      if (!pos) continue;
      groups.set(key,{...pos,building,floor,men:0});
    }
    groups.get(key).men++;
    count++;
  }
  // If a truck arrived first, keep the intact crate available until troops arrive.
  if (!count) return;
  let assigned=0, men=0;
  for (const p of groups.values()) {
    men+=p.men;
    const share=Math.round(k.n*men/count)-assigned;
    if (!share) continue;
    assigned+=share;
    const old=s.crates.find(c=>c.cache===index && c.building===p.building && c.floor===p.floor);
    if (old) { old.n+=share; old.men=p.men; }
    else s.crates.push({...p,team:k.team,ammo:'infantry',cache:index,n:share,a:0,layer:0,
      id:s.nextEffect=(s.nextEffect||0)+1});
  }
  k.n=0;
}

function canCollect(s,u,c) {
  if (!c.n || !u.alive || !u.hammer || u.kind || u.mounted || u.broken || u.runner || u.board ||
      u.stairsLeft || u.path.length || u.order?.withdrawal || u.shelter || u.work || u.pickup ||
      u.rescue || u.patientOf || u.breach || u.reaction || u.reloadUntil>s.time) return false;
  // After capture the remaining packs can be used on site by the new owners.
  if ((s.inv.cur>c.cache ? roleTeam(s,'attacker') : c.team)!==u.team) return false;
  return (u.building??null)===c.building && (u.floor||0)===c.floor &&
    inZone(s.invasion.objectives[c.cache],u.x,u.y);
}

export function storeStep(s,t,refill) {
  if (!s.plans) return;
  const caches=[];
  for (const k of s.crates.slice()) {
    if (k.ammo!=='infantry' || k.reserved || !k.n || k.cache!=null) continue;
    const index=defenceZone(s,k);
    if (index<0) { delete k.unpackAt; continue; }
    k.unpackAt ??= s.time+UNPACK;
    if (s.time>=k.unpackAt && !s.units.some(u=>u.run?.retrieve===k.id || u.runner?.crate===k.id)) divide(s,t,k,index);
  }
  for (const k of s.crates) if (k.cache!=null && k.n>0) caches.push(k);
  // Limit concurrent collections on a floor so nearby defenders can
  // keep fighting. Give the last available pack to the lowest reserve.
  const busy=new Map(), wait=[];
  for (const u of s.units) {
    if (u.collect) {
      const c=caches.find(k=>k.id===u.collect.id);
      if (!c || !canCollect(s,u,c)) u.collect=null;
      else if (u.collect.until<=s.time) {
        c.n--; refill(u); u.collect=null;
      } else busy.set(c.id,(busy.get(c.id)||0)+1);
    } else if (caches.length && !u.kind && u.alive && (u.ammo<=u.maxAmmo/2 || u.frags<2 || u.smoke<u.maxSmoke || u.glHe<1 || u.glSmoke<4)) {
      wait.push(u);
    }
  }
  wait.sort((a,b)=>a.ammo/a.maxAmmo-b.ammo/b.maxAmmo);
  for (const u of wait) {
    const c=caches.find(k=>canCollect(s,u,k));
    if (!c) continue;
    const n=busy.get(c.id)||0;
    if (n>=Math.min(c.n,Math.ceil(c.men/3))) continue;
    u.collect={id:c.id,until:s.time+COLLECT};
    busy.set(c.id,n+1);
  }
}
