import {supervise,helper} from './gateway.ts';
import {contribute,defineFacet,type FolderPath} from '@earendil-works/pi-roam/v1';
import {Connection,connectionFetch,RemoteExecutionEnv,remoteUploadsDir,piEnvDaemons,Things,workspaceServer,thingServer,makeThing} from '@earendil-works/pi-roam/v1/server';
import {MachineHosts,keptTerminals,machineStatus,machineGone} from '@earendil-works/pi-roam/v1/server/environments';
import {SessionDefaultsKind,FIRST_DEFAULTS} from '@earendil-works/pi-roam/v1/sessions';
import {CodingToolsKind} from '@earendil-works/pi-roam/v1/tools';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {dock,Box,Lab} from './plugin.ts';
import {binary,command,folder,name} from './transport.ts';
const run=(...args:string[])=>promisify(execFile)(binary,args,{timeout:60000});
export default defineFacet(host=>{
 contribute(host,dock.id('egress'),self=>{self.open(async()=>supervise(),stop=>stop())});
 workspaceServer(host,Lab,{making:async({by,input},ctx)=>{
   if(by.kind!=='person'||by.person!==await (await ctx.get(Things,{})).owner({},ctx))throw Error('Only the Mac owner can provision Dockyard');
   return {private:true,showsThings:false,things:[{kind:Box,name:'Ubuntu · '+input.cpu+' CPU · '+input.ram+' GB',input,fixed:true},{kind:CodingToolsKind,name:'Coding tools',input:{disabled:[]},fixed:true}]};
 }});
 thingServer(host,Box,{
  policy:{restrict:{}},implement:({thing,self})=>{
   return {status:machineStatus(self,thing)}
  },
  making:async({thing,input},ctx)=>{
   const daemon=piEnvDaemons().for({platform:'linux',arch:'arm64'});if(!daemon)throw Error('Missing Linux arm64 pi-env');
   const box=name(thing);
   await run('run','-d','--network','none','--cap-add','NET_ADMIN','--name',box,'--cpus',String(input.cpu),'--memory',input.ram+'G','--entrypoint','/bin/sleep','dockyard-dev:local','infinity');
   await run('cp',daemon,box+':/usr/local/bin/pi-env');
   await run('exec',box,'chmod','755','/usr/local/bin/pi-env');
   await run('cp',helper,box+':/usr/local/bin/docknet');
   await run('exec',box,'chmod','755','/usr/local/bin/docknet');
   const test=new Connection({command:command(thing)});try{const info=await test.info(AbortSignal.timeout(10000));if(info.home!=='/home/dev'||info.cwd!==folder)throw Error('Guest probe failed')}finally{test.close()}
  },
  made:async({workspace,thing,by},ctx)=>{
    await makeThing(await ctx.get(Things,{}),SessionDefaultsKind,{workspace,by,name:'Session defaults',key:'wein.dockyard:'+thing,input:{defaults:{...FIRST_DEFAULTS,location:{kind:'folder',location:{machine:thing,folder:folder as FolderPath}}}}},ctx);
  },
  deleted:async(machine,ctx)=>{await machineGone(machine,ctx);const id=name(machine);const {stdout}=await run('list','--all');if(stdout.split('\n').some(l=>l.split(/\s+/)[0]===id))await run('delete','--force',id)}
 });
 contribute(host,dock.id('hosts'),self=>self.contribute(MachineHosts,{kind:Box.name,connect:async(machine,ctx)=>{
   const c=new Connection({command:command(machine)});
   try{const info=await c.info(ctx.abortSignal),http=connectionFetch(c);return {host:{env:new RemoteExecutionEnv({connection:c,id:'dock:'+machine,cwd:'/'}),platform:'posix',hidden:[],home:info.home as FolderPath,uploads:remoteUploadsDir(info),terminals:keptTerminals(c),fetch:http.fetch},close(){http.close();c.close()}}}catch(e){c.close();throw e}
 }}));
});
