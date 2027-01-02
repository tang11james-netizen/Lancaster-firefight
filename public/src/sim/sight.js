// Sight tests use the actual footprint and canopy, independently of the
// coarser navigation grid. Heights are measured above the local ground.
import { pointInPoly, STOREY_HEIGHT, ROOF_RISE, residential } from './osm.js';

export const TREE_HEIGHT=2;
export function roofProfile(b) {
  const eaves=Math.max(1,b.levels||1)*STOREY_HEIGHT, poly=b.poly;
  if (!residential(b.type)) return {poly,eaves};
  // Put the ridge along the longest side. Project the gable onto its normal.
  let longest=0,nx=0,ny=0;
  for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const dx=poly[i][0]-poly[j][0],dy=poly[i][1]-poly[j][1],d=Math.hypot(dx,dy);
    if (d>longest) { longest=d; nx=-dy/d; ny=dx/d; }
  }
  let lo=Infinity,hi=-Infinity;
  for (const [x,y] of poly) {
    const v=x*nx+y*ny;
    lo=Math.min(lo,v); hi=Math.max(hi,v);
  }
  if (hi-lo<.01) return {poly,eaves};
  return {poly,eaves,nx,ny,centre:(lo+hi)/2,half:(hi-lo)/2};
}
export function roofAt(b,x,y) {
  if (!b.half) return b.eaves;
  const across=Math.abs(x*b.nx+y*b.ny-b.centre);
  return b.eaves+ROOF_RISE*Math.max(0,1-across/b.half);
}

// Index even small buildings with no walkable cell centres.
export function sightIndex(map,profiles,toCell,w,h) {
  const index=new Map();
  function put(shape,x0,y0,x1,y1) {
    const [a,b]=toCell(x0,y0),[c,d]=toCell(x1,y1);
    for(let y=Math.max(0,b);y<=Math.min(h-1,d);y++) for(let x=Math.max(0,a);x<=Math.min(w-1,c);x++) {
      const key=y*w+x;
      index.set(key,{shape,next:index.get(key)});
    }
  }
  profiles.forEach((b,id)=>{
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (const [x,y] of b.poly) {
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    b.id=id;
    put(b,x0,y0,x1,y1);
  });
  for (const {x,y,r,trunk,h} of map.trees) {
    const radius=trunk || (r>0?r:1.5);   // scenario forests: only the trunk and low branches block the view
    put({x,y,r:radius,h:h||TREE_HEIGHT},x-radius,y-radius,x+radius,y+radius);
  }
  return index;
}

// On one bilinear DEM tile, ground along the ray is quadratic. Between
// roof edges the roof profile is linear. Test the endpoints and any
// interior minimum of clearance so that even a grazing ridge blocks sight.
function blocked(ray,a,b,shape) {
  const A=ray.x+a*ray.dx,B=ray.y+a*ray.dy,C=ray.x+b*ray.dx,D=ray.y+b*ray.dy;
  const ha=typeof shape==='number'?shape:roofAt(shape,A,B);
  const hb=typeof shape==='number'?shape:roofAt(shape,C,D);
  const start=ray.e+a*ray.de-ha,end=ray.e+b*ray.de-hb;
  if(!ray.dem) return Math.min(start,end)<=0;
  const left=start-ray.ground(A,B),right=end-ray.ground(C,D);
  if(Math.min(left,right)<=0) return true;
  const mid=(start+end)/2-ray.ground((A+C)/2,(B+D)/2);
  if(mid<=0) return true;
  const q=2*(left+right-2*mid),slope=right-left-q;
  return q>0 && slope<0 && slope>-2*q && 4*q*left<=slope*slope;
}

function crosses(ray,b,lo,hi,ignore) {
  const {x,y,dx,dy}=ray;
  if (b.r) {
    const vx=x-b.x,vy=y-b.y,l2=dx*dx+dy*dy;
    if (!l2) return vx*vx+vy*vy<=b.r*b.r && blocked(ray,lo,hi,b.h);
    const centre=-(vx*dx+vy*dy)/l2;
    const disc=b.r*b.r*l2-(vx*dy-vy*dx)**2;
    if (disc<=0) return false;
    const half=Math.sqrt(disc)/l2, a=Math.max(lo,centre-half), end=Math.min(hi,centre+half);
    return a<end && blocked(ray,a,end,b.h);
  }
  if (ignore.includes(b.id)) return false;
  const poly=b.poly,cuts=[lo,hi];
  // Clip against each edge rather than treating the entire grid cell as solid.
  for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const ax=poly[j][0],ay=poly[j][1],ux=poly[i][0]-ax,uy=poly[i][1]-ay;
    const det=dx*uy-dy*ux;
    if (!det) continue;
    const t=((ax-x)*uy-(ay-y)*ux)/det;
    if(t<=lo || t>=hi) continue;
    const u=((ax-x)*dy-(ay-y)*dx)/det;
    if(u>=0 && u<=1) cuts.push(t);
  }
  if (b.half) {
    const ridge=(b.centre-x*b.nx-y*b.ny)/(dx*b.nx+dy*b.ny);
    if(ridge>lo && ridge<hi) cuts.push(ridge);
  }
  if(cuts.length>2) cuts.sort((a,b)=>a-b);
  for (let j=1;j<cuts.length;j++) {
    const a=cuts[j-1],end=cuts[j],t=(a+end)/2;
    if(end>a && pointInPoly(x+dx*t,y+dy*t,poly) && blocked(ray,a,end,b)) return true;
  }
  return false;
}

// Advance to the next cell edge on either grid. This also covers short rays
// and the corners missed by sampling the path every few metres.
function firstEdge(pos,delta,origin,spacing) {
  if (!delta) return Infinity;
  const cell=Math.floor((pos-origin)/spacing);
  return (origin+(cell+(delta>0?1:0))*spacing-pos)/delta;
}
export function traceSight(t,x,y,e,bx,by,eb,ignore,cell,types) {
  const dx=bx-x,dy=by-y,dem=t.dem;
  const ray={x,y,dx,dy,e,de:eb-e,ground:t.groundAt,dem};
  let cx=firstEdge(x,dx,t.minX,cell),cy=firstEdge(y,dy,t.minY,cell);
  let mx=dem?firstEdge(x,dx,dem.minX,dem.spacing):Infinity;
  let my=dem?firstEdge(y,dy,dem.minY,dem.spacing):Infinity;
  const sx=cell/Math.abs(dx),sy=cell/Math.abs(dy);
  const ux=dem?dem.spacing/Math.abs(dx):Infinity,uy=dem?dem.spacing/Math.abs(dy):Infinity;
  for(let a=0;a<1;) {
    const end=Math.min(1,cx,cy,mx,my);
    if(cx<=end) cx+=sx;
    if(cy<=end) cy+=sy;
    if(mx<=end) mx+=ux;
    if(my<=end) my+=uy;
    if(end<=a) continue;
    if(dem && blocked(ray,a,end,0)) return {clear:false,hill:true,t:a};
    const mid=(a+end)/2,i=t.at(x+dx*mid,y+dy*mid);
    if(i>=0) {
      const kind=t.type[i];
      if ((kind===types.FENCE || kind===types.HEDGE || kind===types.WOOD) &&
          t.height[i]>0 && blocked(ray,a,end,t.height[i])) return {clear:false,t:a};
      for(let node=t.sight.get(i);node;node=node.next) {
        if(crosses(ray,node.shape,a,end,ignore)) return {clear:false,t:a};
      }
    }
    a=end;
  }
  return {clear:true,foliage:0};
}
