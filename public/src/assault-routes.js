// Keep the ends and the most pronounced bends of a drawn line. A game
// movement order supports eight intermediate points and a destination.
export function traceRoute(points, tolerance, limit=9) {
  if(points.length<=1 || limit<2) return points.slice(-limit);
  const keep=[0,points.length-1];
  while(keep.length<limit) {
    let best=tolerance, bend;
    for(let k=1;k<keep.length;k++) {
      const [x,y]=points[keep[k-1]], [a,b]=points[keep[k]], dx=a-x,dy=b-y;
      for(let i=keep[k-1]+1;i<keep[k];i++) {
        const u=points[i][0]-x,v=points[i][1]-y;
        const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy||1)));
        const d=Math.hypot(u-t*dx,v-t*dy);
        if(d>best) {best=d;bend=i;}
      }
    }
    if(bend==null) break;
    keep.push(bend);keep.sort((a,b)=>a-b);
  }
  return keep.map(i=>points[i]);
}

// A shared destination doubles as the default drop-off. A custom vehicle
// route unloads at its own end, then continues to the parking point.
export function resolveLeg(leg,destination) {
  const end=leg.vehicle && (leg.park || destination);
  const road=leg.road.length || !end ? leg.road : [end];
  const park=end && end!==road.at(-1) ? end : null;
  return {...leg,road,park};
}
