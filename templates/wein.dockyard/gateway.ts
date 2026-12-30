// The relay terminates guest TCP/UDP in user space. No vmnet, LAN or listening host ports.
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {binary} from './transport.ts';
const dir=join(homedir(),'.local','share','dockyard-net');
export const helper=join(dir,'guest-arm64');
function attach(box:string,done:()=>void){
 const relay=spawn(join(dir,'relay'),[],{stdio:['pipe','pipe','ignore'],env:{GOMAXPROCS:'2'}});
 const cmd=['/usr/local/bin/docknet'];
 const guest=spawn(binary,['exec','--interactive',box,...cmd],{stdio:['pipe','pipe','ignore']});
 let closed=false;
 function stop(){if(closed)return;closed=true;relay.kill();guest.stdin.end();const timer=setTimeout(()=>{if(guest.exitCode===null)guest.kill()},2000);timer.unref();done()}
 for(const child of [relay,guest]){child.once('error',stop);child.once('close',stop);child.stdin.on('error',stop);child.stdout.on('error',stop)}
 relay.stdout.pipe(guest.stdin);guest.stdout.pipe(relay.stdin);return stop;
}
export function supervise(){
 const active=new Map<string,()=>void>();let stopped=false,busy=false;
 async function scan(){if(stopped||busy)return;busy=true;try{
  const {stdout}=await promisify(execFile)(binary,['list','--format','json'],{timeout:5000});if(stopped)return;
  for(const row of JSON.parse(stdout)){const id=row.id;if(/^dnet-[a-f0-9-]{36}$/.test(id)&&row.status.state==='running'&&row.status.networks?.length===0&&row.configuration.capAdd.includes('CAP_NET_ADMIN')&&!active.has(id))active.set(id,attach(id,()=>active.delete(id)))}
 }catch{/* No direct fallback. Retry when the runtime comes back. */}finally{busy=false}}
 void scan();const timer=setInterval(scan,5000);return ()=>{stopped=true;clearInterval(timer);for(const end of active.values())end()};
}
