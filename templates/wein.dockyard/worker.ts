import {contribute,defineFacet} from '@earendil-works/pi-roam/v1';
import {Connection,connectionFetch,RemoteExecutionEnv,remoteUploadsDir,openProcess} from '@earendil-works/pi-roam/v1/worker';
import {MachineEnvs} from '@earendil-works/pi-roam/v1/worker/environments';
import {thingHarness} from '@earendil-works/pi-roam/v1/worker/harness';
import {dock,Box} from './plugin.ts';
import {command} from './transport.ts';
export default defineFacet((host,self)=>{
 thingHarness(self,Box);
 contribute(host,dock.id('envs'),part=>{
 const pool=part.open(async()=>new Map<string,{c:Connection,http:ReturnType<typeof connectionFetch>}>(),p=>{for(const {c,http} of p.values()){http.close();c.close()}});
 function get(id:string){const current=pool.value.get(id);if(current)return current;const c=new Connection({command:command(id)}),entry={c,http:connectionFetch(c)};pool.value.set(id,entry);return entry}
 part.contribute(MachineEnvs,[{kind:Box.name,
 env:async(id,_,loc)=>new RemoteExecutionEnv({connection:get(id).c,id:'dock:'+id,cwd:loc.folder}),
 process:(id,_,loc,options)=>openProcess(get(id).c,{...options,cwd:loc.folder}),
 fetch:(id,_,input,init)=>get(id).http.fetch(input,init),
 uploads:async(id,_,ctx)=>remoteUploadsDir(await get(id).c.info(ctx.abortSignal))}]);
 });
});
