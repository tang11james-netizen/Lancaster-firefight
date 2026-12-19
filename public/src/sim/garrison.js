// Building assignments and treatment are authoritative game state, shared by both players.
import { AT, WEAPONS, MEDIC } from './game.js';
import { inZone } from './zones.js';
import { inPrep } from './invasion.js';

export const kits = { rifle:'Rifle', sniper:'Sniper', antiTank:'Anti-tank', hmg:'Heavy machine gun' };
// Fixed positions (Dec 16): a heavy machine gun or sniper position arms whoever holds it.
const SLOT_KIT = { hmg:'hmg', sniper:'sniper' };
const guardLike = slot => slot==='guard' || slot==='hmg' || slot==='sniper';
export const kitOf = u => u.at ? 'antiTank' : u.weapon==='sniper' ? 'sniper' : u.weapon==='hmg' ? 'hmg' : u.weapon==='carbine' ? 'rifle' : '';
export const mayEquip = u => u?.alive && !u.kind && !u.vehicle && !u.mounted && !u.medic;
export const relieved = u => u.hp < 65;
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const sameRoom = (u,p) => u.building===p.building && u.floor===p.floor;
const byId = (s,id) => s.units.find(u=>u.id===id);
const available = u => u?.alive && !u.evac && !u.kind && !u.vehicle && !u.mounted && !u.broken &&
  !u.board && !u.shelter && !u.reaction && !u.work && !u.breach && !u.runner && !u.pickup && !u.patientOf && !u.hide;

function equip(u,kit) {
  if (!mayEquip(u) || !Object.keys(kits).includes(kit) || kitOf(u)===kit) return;
  // Switching roles preserves the remaining ammunition fraction and specialist stock.
  if (u.at) u.stowedAt=u.at;
  const fraction=u.ammo/(u.maxAmmo || WEAPONS[u.weapon].rounds);
  u.weapon=kit==='sniper' ? 'sniper' : kit==='hmg' ? 'hmg' : 'carbine';
  u.mag=null; u.reloadUntil=0;
  u.maxAmmo=WEAPONS[u.weapon].rounds;
  u.ammo=Math.floor(fraction*u.maxAmmo);
  u.at=kit==='antiTank' ? (u.stowedAt || {kind:'rpg7',n:AT.rpg7.rounds}) : null;
  if (u.at) { u.stowedAt=null; u.atCd ??= 0; }
  u.role=kits[kit]; u.targetId=null;
}

export function changeKit(s,z,o,cmd) {
  if (!Object.keys(kits).includes(cmd.kit)) return;
  if (cmd.post!=null) {
    const p=z.posts.find(p=>p.id===cmd.post);
    if (!p || p.slot==='medic' || SLOT_KIT[p.slot]) return;
    p.kit=cmd.kit;
    const u=byId(s,p.unit);
    if (u?.team===cmd.team) equip(u,p.kit);
    return;
  }
  const u=byId(s,cmd.unit);
  if (mayEquip(u) && u.team===cmd.team && inZone(o,u.x,u.y)) equip(u,cmd.kit);
}

export function releaseStation(s,p) {
  const u=byId(s,p.unit);
  if (u?.order?.post===p.id) { u.order=null; u.path=[]; u.stairsLeft=0; }
  if (u?.returnPost===p.id) delete u.returnPost;
  if (u?.station===p.id) {
    endRescue(s,u);
    u.station=null;
  }
  p.unit=null;
}

function endRescue(s,m) {
  const patient=m.rescue && byId(s,m.rescue.patient);
  if (patient?.patientOf===m.id) patient.patientOf=null;
  if (m.order?.aid) { m.order=null; m.path=[]; }
  m.rescue=null;
}

// Fill guard vacancies first. An assigned reserve in the same room has priority over
// unassigned arrivals, then the vacated reserve marker is available to another soldier.
export function staffPositions(s,t,z,team,soldiers,walk) {
  const assigned=new Map();
  for (const p of z.posts) {
    const u=byId(s,p.unit);
    if (!u) { p.unit=null; continue; }
    if (u.alive && u.work?.plan && u.team===team && inPrep(s)) { assigned.set(u.id,p); continue; }   // building until the preparation time ends
    const here=sameRoom(u,p) && dist(u,p)<0.7;
    if (u.returnPost===p.id && available(u) && !u.order && !relieved(u)) {
      delete u.returnPost;
      if (!here) walk(t,u,p);
    }
    if (!available(u) || u.team!==team || relieved(u) || !!u.medic!==(p.slot==='medic') ||
        (!u.rescue && (u.order ? u.order.post!==p.id : !here))) releaseStation(s,p);
    else assigned.set(u.id,p);
  }
  const pool=soldiers.filter(u=>available(u) && !u.eng && !u.area && !relieved(u) &&
    (!u.order || u.order.reserve || u.order.treat || assigned.has(u.id)));
  for (const role of ['guard','medic','reserve']) for (const p of z.posts) {
    if (p.unit || (guardLike(p.slot||'guard') ? 'guard' : p.slot)!==role) continue;
    const rank=u=>{
      const old=assigned.get(u.id);
      if (old && sameRoom(old,p)) return 0;
      if (sameRoom(u,p)) return 1;
      if (old && old.building===p.building) return 2;
      return old ? 4 : 3;
    };
    const candidates=pool.filter(u=>!!u.medic===(role==='medic') &&
      (!assigned.has(u.id) || (role==='guard' && assigned.get(u.id).slot==='reserve')));
    candidates.sort((a,b)=>rank(a)-rank(b) || dist(a,p)-dist(b,p));
    const u=candidates.find(u=>walk(t,u,p));
    if (!u) continue;
    const old=assigned.get(u.id);
    if (old) old.unit=null;
    p.unit=u.id; assigned.set(u.id,p);
    if (u.medic) { u.station=p.id; u.treat=null; }
    else if (SLOT_KIT[p.slot] || p.kit) equip(u,SLOT_KIT[p.slot] || p.kit);
  }
  z.reserves=pool.filter(u=>!u.medic && (!assigned.has(u.id) || assigned.get(u.id).slot==='reserve')).length;
  for (const p of z.posts) {
    if (p.slot!=='medic' || !p.unit) continue;
    const m=byId(s,p.unit);
    if (m.order || m.rescue || !sameRoom(m,p)) continue;
    const patients=soldiers.filter(u=>available(u) && !u.medic && relieved(u) && sameRoom(u,p) &&
      (!u.order || u.order.reserve)).sort((a,b)=>a.hp-b.hp || dist(a,m)-dist(b,m));
    const patient=patients.find(u=>walk(t,m,u,p.building));
    if (!patient) continue;
    m.order.aid=true; m.order.post=p.id;
    m.rescue={patient:patient.id,phase:'collect',x:p.x,y:p.y,building:p.building,floor:p.floor};
    patient.patientOf=m.id; patient.path=[]; patient.order=null; patient.stairsLeft=0;
  }
  return assigned;
}

// The medic walks both legs using ordinary indoor pathfinding. Only attach the
// casualty on contact and keep them just behind the medic on the way back.
export function rescueStep(s,t,m,dt,walk) {
  const r=m.rescue, u=byId(s,r.patient);
  if (!available(m) || relieved(m) || !u?.alive || u.mounted || u.team!==m.team ||
      u.patientOf!==m.id || u.shelter || u.order || u.pickup || u.board ||
      (m.order && !m.order.aid) || !sameRoom(u,r) || !sameRoom(m,r)) {
    endRescue(s,m); return;
  }
  if (r.phase==='collect') {
    if (dist(m,u)>1) { if (!m.order) endRescue(s,m); return; }
    if (!walk(t,m,r,r.building)) return endRescue(s,m);
    m.order.aid=true; m.order.post=m.station; m.order.pace=0.5;
    r.phase='drag';
  }
  if (r.phase==='drag') {
    const d=dist(m,u);
    if (d>0.7) {
      u.x+=(m.x-u.x)*(d-0.7)/d; u.y+=(m.y-u.y)*(d-0.7)/d;
    }
    if (m.order) return;
    if (dist(m,r)>1) return endRescue(s,m);
    r.phase='treat';
  }
  u.hp=Math.min(MEDIC.cap,u.hp+MEDIC.rate*dt);
  u.morale=Math.min(100,u.morale+2*dt);
  if (u.hp>=MEDIC.cap) {
    s.log.push({ team: m.team,t:s.time,msg:m.name+' treated '+u.name});
    endRescue(s,m);
  }
}
