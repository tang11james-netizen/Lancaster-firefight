// Exercise the actual relay with a host and independent WebSocket clients.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import WebSocket from 'ws';

const processHandle=spawn(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],
  { env:{...process.env, PORT:'0', GAME_PASSWORD:''}, stdio:['ignore','pipe','inherit'] });
const sockets=[];
let url;
const send=(socket,m)=>socket.send(JSON.stringify(m));
function next(ws,type) {
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('Timed out waiting for '+type)),5000);
    function read(data) {
      const m=JSON.parse(data);
      if (m.t!==type) return;
      clearTimeout(timeout);
      ws.off('message',read);
      resolve(m);
    }
    ws.on('message',read);
  });
}
async function connect(request,reply) {
  const ws=new WebSocket(url);
  sockets.push(ws);
  await once(ws,'open');
  const response=next(ws,reply);
  send(ws,request);
  return [ws,await response];
}
async function seat(code,team,host) {
  const [ws,m]=await connect({t:'join',code,team},'joined');
  assert.equal(m.team,team);
  const ready=next(host,'roster');
  send(ws,{t:'ready'});
  await ready;
  return ws;
}
try {
  const [output]=await once(processHandle.stdout,'data');
  url='ws://127.0.0.1:'+output.toString().match(/localhost:(\d+)/)[1]+'/play';
  const [host,{code,token}]=await connect({t:'host',team:'blue',slots:{blue:2,red:2}},'room');
  const blue=await seat(code,'blue',host);
  const r1=await seat(code,'red',host), r2=await seat(code,'red',host);
  const [,error]=await connect({t:'join',code},'error');
  assert.match(error.msg,/full/);
  const received=next(host,'cmd');
  send(blue,{t:'cmd',team:'red',c:{type:'buy',item:'rifle'}});
  assert.equal((await received).team,'blue','the relay assigns the sender’s actual side');
  const frames=[blue,r1,r2].map(ws=>next(ws,'full'));
  send(host,{t:'full',team:'red',s:{marker:'attack'}});
  send(host,{t:'full',team:'blue',s:{marker:'defend'}});
  assert.deepEqual((await Promise.all(frames)).map(m=>m.s.marker),['defend','attack','attack']);
  const lost=next(host,'roster');
  r1.close();
  assert.equal((await lost).red,1);
  await seat(code,'red',host);
  const down=next(blue,'hostdown');
  host.close();
  await down;
  await connect({t:'rejoin',code},'error');
  const back=next(blue,'hostup');
  await connect({t:'rejoin',code,token},'room');
  await back;
  const [coop,room]=await connect({t:'host',team:'red',slots:{red:4,blue:0}},'room');
  for(let i=0;i<3;i++) await seat(room.code,'red',coop);
  const [,full]=await connect({t:'join',code:room.code},'error');
  assert.match(full.msg,/full/);
  console.log('2v2 team routing, capacity, guest replacement, host reconnect and four-player co-op OK');
} finally {
  for (const ws of sockets) ws.terminate();
  processHandle.kill();
}
