// A local preparation preview. It samples empty map cells and friendly
// positions only, and never writes to the game's spotting or contact lists.
import { canSee, inFront, viewRange, RANGE_PER_FLOOR } from './sim/game.js';
import { T, CELL } from './sim/terrain.js';
import { inZone } from './sim/zones.js';
import { inPrep, roleTeam } from './sim/invasion.js';

const range=u=>viewRange(u)+RANGE_PER_FLOOR*(u.floor||0);
const bounds=o=>{
  const xs=o.poly.map(p=>p[0]),ys=o.poly.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
};
export function observers(s,team,zone) {
  if(!inPrep(s) || roleTeam(s,'defender')!==team) return [];
  return s.units.filter(u=>u.team===team && u.alive && (!u.kind || u.kind==='crew') &&
    !u.mounted && !u.shelter?.at && !u.ducked && inZone(zone,u.x,u.y));
}

// Preview a vacant zone too. Pick representative open ground and outside
// windows, including the top storey. Keep real troops and post markers.
function possiblePositions(t,map,zone,s,team,index) {
  const [x0,y0,x1,y1]=bounds(zone), bins=new Map();
  const span=Math.max(12,Math.sqrt((x1-x0)*(y1-y0)/52));
  const [a,b]=t.toCell(x0,y0),[c,d]=t.toCell(x1,y1);
  for(let iy=b;iy<=d;iy++) for(let ix=a;ix<=c;ix++) {
    if(!t.inside(ix,iy)) continue;
    const i=iy*t.w+ix, type=t.type[i];
    if([T.VOID,T.WATER,T.RAILFENCE].includes(type) || t.wallCells?.has(i)) continue;
    const [x,y]=t.cellCentre(ix,iy);
    if(!inZone(zone,x,y)) continue;
    const building=type===T.BUILDING?t.building[i]:null;
    if(building!=null && [1,-1,t.w,-t.w].every(k=>t.building[i+k]===building)) continue;
    const floor=building==null?0:Math.max(0,(map.buildings[building]?.levels||1)-1);
    const key=[Math.floor((x-x0)/span),Math.floor((y-y0)/span),building!=null].join();
    const old=bins.get(key);
    if(!old || old.floor<floor) bins.set(key,{x,y,building,floor,team});
  }
  const posts=(s.plans?.[index]?.posts||[]).map(p=>({...p,team,weapon:p.slot==='sniper'?'sniper':'carbine'}));
  return [...observers(s,team,zone),...posts,...bins.values()];
}

export function visibleCell(t,s,people,target,turn) {
  for(const u of people) {
    const dx=u.x-target.x,dy=u.y-target.y;
    if(dx*dx+dy*dy>range(u)**2 || (!turn && !inFront(u,target.x,target.y))) continue;
    if(canSee(t,u,target,s)) return true;
  }
  return false;
}

// Work in short slices to keep touch controls responsive. The canvas is
// in map coordinates so panning and zooming never restart a calculation.
function scan(t,s,units,zone,turn) {
  const [x,y,right,bottom]=bounds(zone);
  const step=2*CELL, margin=Math.ceil(Math.max(0,...units.map(range))/step)*step;
  const layer=document.createElement('canvas');
  const w=layer.width=Math.ceil((right-x+margin*2)/step),h=layer.height=Math.ceil((bottom-y+margin*2)/step);
  const ctx=layer.getContext('2d'),left=x-margin,top=y-margin;
  ctx.fillStyle='#03a7ae';
  const people=units.map(u=>({...u}));
  for(const u of people) if(!Number.isFinite(u.facing)) u.facing=0;
  let cursor=0;
  return {layer,left,top,step,advance(){
    const end=performance.now()+5;
    while(cursor<w*h && performance.now()<end) {
      const a=cursor%w,b=Math.floor(cursor/w);cursor++;
      const x=left+(a+.5)*step,y=top+(b+.5)*step,i=t.at(x,y);
      if(i<0 || t.type[i]===T.VOID || t.type[i]===T.WATER) continue;
      const building=t.type[i]===T.BUILDING?t.building[i]:null;
      if(visibleCell(t,s,people,{x,y,building,floor:0},turn)) ctx.fillRect(a,b,1,1);
    }
    return cursor/(w*h);
  }};
}

export function prepView(t,map,team,caption) {
  let key='', pending, complete, prevZone, prevMode;
  return (state,index,mode)=>{
    if(!mode || !inPrep(state) || team!==roleTeam(state,'defender') || index<0) {
      key='';pending=complete=null;return null;
    }
    const zone=state.invasion.objectives[index], possible=mode==='possible';
    if(index!==prevZone || mode!==prevMode) {
      key='';pending=complete=null;prevZone=index;prevMode=mode;
    }
    const people=observers(state,team,zone);
    if(!pending) {
      const stamp=JSON.stringify([people.map(u=>[Math.round(u.x),Math.round(u.y),u.floor,Math.round((u.facing||0)*10),u.weapon]),
        state.hasco?.map(h=>h.id),state.plans?.[index]?.posts?.map(p=>p.id),state.smoke?.length]);
      if(stamp!==key) {
        key=stamp;
        const sources=possible?possiblePositions(t,map,zone,state,team,index):people;
        pending=scan(t,state,sources,zone,possible);
      }
    }
    const progress=pending?.advance()??1;
    if(progress===1 && pending) {complete=pending;pending=null;}
    const label=progress<1 && !complete?'Calculating view · '+Math.floor(progress*100)+'%':
      possible?'Teal shows estimated ground visible from inside the zone, including windows.':
      people.length?'Teal shows the combined view of '+people.length+' troops on foot inside the zone.':'No troops on foot here yet. Choose Potential view to preview the zone.';
    if(caption.textContent!==label) caption.textContent=label;
    return complete||pending;
  };
}
