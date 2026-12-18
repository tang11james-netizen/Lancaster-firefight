// All geometry is in map metres. The local X axis runs along the wall
// or through both shelter doors. Positive local Y is the firing step.
export const HASCO={length:7,height:2,step:1.25,climb:1.5,cost:150};
export const SUPPLIES=500, PER_METRE=10;
export function offset(h,along,across=0) {
  const c=Math.cos(h.angle||0), s=Math.sin(h.angle||0);
  return [h.x+along*c-across*s,h.y+along*s+across*c];
}
export function local(h,x,y) {
  const c=Math.cos(h.angle||0),s=Math.sin(h.angle||0);
  return [(x-h.x)*c+(y-h.y)*s,(y-h.y)*c-(x-h.x)*s];
}
export function wallAtStep(walls,u) {
  if (u.kind || u.building!=null || u.layer || u.mounted) return;
  for(const h of walls||[]) {
    const [along,side]=local(h,u.x,u.y);
    if(Math.abs(along)<=HASCO.length/2 && side>=.35 && side<=2.5) return h;
  }
}
export function climbStep(s,u,dt) {
  if(!s.hasco?.length && !u.stepWall) return;
  const wall=(!u.path.length && !u.work && !u.shelter && !u.broken && !u.ducked) && wallAtStep(s.hasco,u);
  if (!wall || u.stepWall!==wall.id) {
    u.stepWall=wall?.id; u.climbing=0; u.onStep=false;
  }
  if (!wall || u.onStep) return;
  u.climbing+=dt;
  if(u.climbing>=HASCO.climb) u.onStep=true;
}
// Intersect the actual 7 m edge, including short shots between adjacent
// cells. The existing terrain model supplies elevation at the crossing.
export function wallBlock(t,ax,ay,ea,bx,by,eb) {
  for (const h of t.hasco||[]) {
    if (h.x<Math.min(ax,bx)-4 || h.x>Math.max(ax,bx)+4 ||
        h.y<Math.min(ay,by)-4 || h.y>Math.max(ay,by)+4) continue;
    const [a,d]=local(h,ax,ay),[b,e]=local(h,bx,by);
    if(d*e>0 || d===e) continue;
    const f=d/(d-e);
    if(Math.abs(a+(b-a)*f)>HASCO.length/2) continue;
    const top=t.groundAt(ax+(bx-ax)*f,ay+(by-ay)*f)+HASCO.height;
    if(ea+(eb-ea)*f<=top) return {clear:false,wall:true,t:f};
  }
}
// Only the face between the soldier and the threat grants protection.
export function supported(s,u,opponent) {
  if (u.kind || u.layer || u.building!=null) return false;
  if (u.onStep) {
    const h=s.hasco?.find(h=>h.id===u.stepWall);
    if(h) {
      const [a,d]=local(h,u.x,u.y),[b,e]=local(h,opponent.x,opponent.y);
      if(d>0 && e<0 && Math.abs(a+(b-a)*d/(d-e))<=HASCO.length/2) return true;
    }
  }
  for (const {a,b,to} of s.sandbags||[]) {
    if (to) continue;
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    const side=p=>dx*(p.y-a[1])-dy*(p.x-a[0]);
    const d=side(u),e=side(opponent);
    if(!len || d*e>0 || Math.abs(d)>2.5*len || d===e) continue;
    const f=d/(d-e);
    const along=(u.x-a[0]+(opponent.x-u.x)*f)*dx+(u.y-a[1]+(opponent.y-u.y)*f)*dy;
    if(along>=0 && along<=len*len) return true;
  }
  return false;
}
