import assert from 'node:assert/strict';
import { EYE, TANK, TANKS, TRIES, ROCKETS, tankAt, nextTank, overlaps } from '../public/src/training/arcade.js';
assert.equal(TANKS,10);
assert.equal(TRIES,3);
assert.deepEqual(Object.values(ROCKETS).map(r=>r.points),[10,12,15]);
let previous;
for(let i=0;i<200;i++) {
  const tank=nextTank(.2,i,previous);
  if(previous) assert(Math.abs(previous.range-tank.range)>=8);
  previous=tank;
  for(const time of [0,.5,3,100]) {
    const pos=tankAt(tank,time);
    assert(Math.abs(pos.x)<=tank.span+1e-8);
    const cursor={az:pos.x/tank.range,el:(TANK.tall/2-EYE)/tank.range};
    for(const type of Object.values(ROCKETS)) {
      assert(overlaps(cursor,tank,pos,type));
      assert(!overlaps({...cursor,el:.05},tank,pos,type));
      assert(!overlaps({...cursor,az:cursor.az+.3},tank,pos,type));
    }
    const edge={...cursor,az:cursor.az+2.4/tank.range};
    assert(overlaps(edge,tank,pos,ROCKETS.comet));
    assert(!overlaps(edge,tank,pos,ROCKETS.bumble));
  }
}
console.log('Arcade checks passed');
