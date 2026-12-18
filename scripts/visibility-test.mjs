// Terrain, visibility and preparation camera regressions on a controlled map.
import assert from 'node:assert/strict';
import { FIXTURE_BBOX } from '../test/fixture.mjs';
import { osmToGameMap, estimateLevels } from '../public/src/sim/osm.js';
import { buildTerrain, lineOfSight } from '../public/src/sim/terrain.js';
import { canSee, eyeHeight, visibleEnemies } from '../public/src/sim/game.js';
import { droneAvailable, droneFeed } from '../public/src/sim/drone.js';
import { cropDem } from '../public/src/sim/dem.js';
import { guestView } from '../public/src/net/online.js';
import { Encoder } from '../public/src/net/sync.js';

const map=osmToGameMap({elements:[]},FIXTURE_BBOX);
function check(t,a,b,clear) {
  for (const [start,end] of [[a,b],[b,a]]) {
    assert.equal(lineOfSight(t,...start,...end).clear,clear,`${start} to ${end}`);
  }
}
const dem={minX:-5,minY:-5,w:2,h:2,spacing:10,min:0,max:12,data:[0,12,12,0]};
const bounds={minX:-5,minY:-5,maxX:5,maxY:5};
assert.equal(cropDem(dem,bounds),dem);
assert.equal(cropDem({...dem,spacing:0},bounds),null);
assert.equal(cropDem({...dem,data:[0,12,NaN,0]},bounds),null);
const hill=buildTerrain({...map,dem});
// The diagonal rises 6 m above the endpoints without hitting a DEM sample.
check(hill,[-5,-5,5.99],[5,5,5.99],false);
check(hill,[-5,-5,6.01],[5,5,6.01],true);
const man=(id,team,x,y)=>({id,team,x,y,facing:0,alive:true,weapon:'carbine'});
const a=man(1,'blue',-5,-5),b=man(2,'red',5,5);
a.sight={2:0};
assert(!visibleEnemies({units:[a,b],time:20},hill,'blue').has(b.id));
assert(!canSee(hill,b,a));
const tree=buildTerrain({...map,trees:[{x:0,y:0,r:.25}]});
check(tree,[-1,0,1.5],[1,0,1.5],false);
check(tree,[0,-10,1.99],[0,10,1.99],false);
check(tree,[0,-10,2.01],[0,10,2.01],true);
check(tree,[-1,.3,1.5],[1,.3,1.5],true);
const rect=(x,y)=>[[-x,-y],[x,-y],[x,y],[-x,y],[-x,-y]];
const house={type:'house',levels:2,poly:rect(10,4)};
const town=buildTerrain({...map,buildings:[house]});
assert.equal(estimateLevels({building:'house',height:'6'}).levels,2);
check(town,[-12,0,5.99],[12,0,5.99],false);
check(town,[0,-12,5.99],[0,12,5.99],false);
check(town,[0,-12,6.01],[0,12,6.01],true);
check(town,[-12,3.9,4.1],[12,3.9,4.1],true);
check(town,[-12,3.9,3.99],[12,3.9,3.99],false);
const factory=buildTerrain({...map,buildings:[{...house,type:'industrial'}]});
check(factory,[-12,0,4.01],[12,0,4.01],true);
const narrow=buildTerrain({...map,buildings:[{...house,poly:rect(.1,2)}]});
check(narrow,[-1,0,1.5],[1,0,1.5],false);
const inside={...man(3,'blue',0,0),building:0,floor:1};
assert.equal(eyeHeight(inside),3.5);
assert(!canSee(town,inside,{...inside,floor:0}));
assert(canSee(town,inside,{...inside,x:1}));
const windowMan={...inside,x:8}, pilot={...a,x:12,y:0,heli:true,alt:50};
assert(!canSee(town,pilot,windowMan),'a steep sight line hits the roof before the window');
assert(!canSee(town,windowMan,pilot));
assert(canSee(town,windowMan,{...a,x:50,y:0}),'shallow ray through window');

const outside=man(4,'blue',20,0);
const s={time:179.95,invasion:{prep:360,objectives:[{poly:rect(40,40)},{poly:rect(5,5)}]},
  sides:{blue:{role:'defender'},red:{role:'attacker'}},log:[],effects:[],squads:[],
  units:[inside,outside,man(5,'blue',2,0),{...outside,mounted:true},{...outside,alive:false},
    {...outside,shelter:{at:true}},man(6,'blue',50,0)],
  crates:[{x:120,y:120,n:20,team:'red'},{x:20,y:10,n:25,team:'blue'},{x:0,y:0,n:4},{x:21,y:11,n:0}],
  wire:[{a:[20,20],b:[21,20],to:[25,20]},{a:[20,25],b:[24,25]}],
  hasco:[{x:22,y:0,angle:1,id:25,team:'blue'}],plans:[{jobs:[{what:'mines',tasks:[{p:[20,5]}]}]}]};
assert.equal(droneFeed(s,town,'red'),undefined);
assert.deepEqual(guestView(s,town,'red').hasco,[]);
assert.deepEqual(guestView(s,town,'red').crates,[s.crates[0]]);
assert.deepEqual(guestView(s,town,'blue').hasco,s.hasco);
s.time=180;
assert(droneAvailable(s,'red'));
assert.equal(guestView(s,town,'blue').drone,undefined);
const enc=new Encoder(),snapshot=enc.full(guestView(s,town,'red'));
assert.equal(snapshot.units.length,0,'camera does not reveal targets on the tactical map');
assert.deepEqual(snapshot.drone[0],{
  people:[{x:20,y:0,facing:0,team:'blue'}],crates:[{x:20,y:10}],
  wire:[{a:[20,25],b:[24,25]}],bags:[],walls:[{x:22,y:0,angle:1}],traps:[],shelters:[]
});
assert(!snapshot.drone[1].people.length);
s.time=359.95;
outside.x=26;
assert.equal(enc.delta(guestView(s,town,'red')).d.drone[0].people[0].x,26);
s.time=360;
assert.equal(enc.delta(guestView(s,town,'red')).d.drone,null);
assert(!droneAvailable(s,'red'));
assert.deepEqual(guestView(s,town,'red').hasco,s.hasco);
console.log('Ridges, canopy, pitched roofs, floors and preparation camera visibility OK');
