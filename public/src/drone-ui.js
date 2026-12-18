import { droneAvailable, droneFeed } from './sim/drone.js';
import { prepLeft } from './sim/invasion.js';

// Each player can inspect a different objective. The normal camera and
// selection are untouched, including when the clock closes the feed.
export function setupDrone(server,terrain,team,renderer,remote) {
  const byId=id=>document.getElementById(id);
  const panel=byId('dronePanel'), open=byId('openDrone'), pick=byId('droneObjective');
  const canvas=byId('droneCamera'), levels=[1,1.5,2,3,4];
  let zoom=0, drag, last=-1, frame, dirty=true;
  const camera={x:0,y:0,zoom:1};
  const selected=()=>server.state.invasion.objectives[+pick.value];
  function centre() {
    const o=selected(), xs=o.poly.map(p=>p[0]),ys=o.poly.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    camera.x=(left+right)/2; camera.y=(top+bottom)/2;
    camera.fit=Math.min(innerWidth*.85/(right-left),innerHeight*.72/(bottom-top));
    camera.width=right-left; camera.height=bottom-top;
    camera.cx=camera.x; camera.cy=camera.y;
    changeZoom(0);
  }
  function changeZoom(n) {
    zoom=Math.min(levels.length-1,Math.max(0,n));
    camera.zoom=camera.fit*levels[zoom];
    if (!zoom) {camera.x=camera.cx;camera.y=camera.cy;}
    byId('droneZoom').textContent=levels[zoom]+'×';
    byId('droneOut').disabled=!zoom;
    byId('droneIn').disabled=zoom===levels.length-1;
    dirty=true;
  }
  open.onclick=()=>{
    const s=server.state;
    if (!droneAvailable(s,team)) return;
    pick.replaceChildren(...s.invasion.objectives.map((o,i)=>new Option((i+1)+' · '+o.name,i)));
    pick.value=String(s.inv.cur);
    panel.showModal(); centre(); update(s);
  };
  pick.onchange=centre;
  byId('droneExit').onclick=()=>panel.close();
  byId('droneIn').onclick=()=>changeZoom(zoom+1);
  byId('droneOut').onclick=()=>changeZoom(zoom-1);
  panel.onclose=()=>{frame=null;drag=null;canvas.width=0;};
  window.addEventListener('resize',()=>{if(panel.open) centre();});
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,fromX:camera.x,fromY:camera.y};
  };
  canvas.onpointermove=e=>{
    if(!drag || !zoom) return;
    const clamp=(x,c,n)=>Math.max(c-n/2,Math.min(c+n/2,x));
    camera.x=clamp(drag.fromX+(drag.x-e.clientX)/camera.zoom,camera.cx,camera.width);
    camera.y=clamp(drag.fromY+(drag.y-e.clientY)/camera.zoom,camera.cy,camera.height);
    dirty=true;
  };
  canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
  function update(s) {
    const available=droneAvailable(s,team);
    open.hidden=!available;
    if (!panel.open) return false;
    if (!available) { panel.close(); return false; }
    const remain=Math.ceil(prepLeft(s));
    byId('droneTime').textContent=Math.floor(remain/60)+':'+String(remain%60).padStart(2,'0');
    byId('droneSignal').textContent=s.paused?'Paused':'Live';
    if (dirty || Math.abs(last-s.time)>=.09) {
      frame=remote?s.drone:droneFeed(s,terrain,team);
      renderer.drawDrone(canvas,camera,selected(),frame?.[+pick.value]);
      last=s.time; dirty=false;
    }
    return true;
  }
  return {update,active:()=>panel.open};
}
