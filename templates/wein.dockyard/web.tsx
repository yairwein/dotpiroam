import {defineFacet,Translations,Pi} from '@earendil-works/pi-roam/v1';
import {Recommended,ComputerIcon,thingPage,workspacePage,useMakeState,type MakeProps,type WorkspaceViewProps,useThings,useWorkspace,useAction,useManagedThings} from '@earendil-works/pi-roam/v1/web';
import {ModelProvider} from '@earendil-works/pi-roam/v1/providers';
import {StartComposer} from '@earendil-works/pi-roam/v1/web/coding';
import {SessionDefaultsKind,SessionWorkspace} from '@earendil-works/pi-roam/v1/sessions';
import {useState} from 'react';
import {Lab,Box,view,messages,type Size} from './plugin.ts';
function Header(){return <div style={{padding:22,borderRadius:16,background:'linear-gradient(110deg,#103936,#26665b)',color:'white'}}><b style={{letterSpacing:2,color:'#d3fc9c',fontSize:11}}>◈　DOCKYARD　 /　 APPLE CONTAINER</b><h2 style={{margin:'10px 0 4px'}}>Ubuntu 24.04</h2>Private · Public TCP + UDP · LAN blocked · No host mounts<br/><small>Git, Python & Linux tools　/　/home/dev/workspace</small></div>}
function Make({onState}:MakeProps<Size>){const [cpu,C]=useState(2),[ram,R]=useState(4);useMakeState(onState,()=>({kind:'ready',input:{cpu,ram}}),[cpu,ram]);return <div style={{display:'grid',gap:16}}><Header/><label>CPU · {cpu} cores<input style={{width:'100%',accentColor:'#398a74'}} type="range" min={1} max={4} value={cpu} onChange={e=>C(+e.target.value)}/></label><label>Memory · {ram} GB<input style={{width:'100%',accentColor:'#398a74'}} type="range" min={2} max={8} value={ram} onChange={e=>R(+e.target.value)}/></label><small>Inherited machines and providers start disabled. Share only as Viewer or Participant. Deleting the workspace deletes its container and files.</small></div>}
const none=[] as const;
function Providers({workspace}:{workspace:WorkspaceViewProps['workspace']}){
 const rows=useManagedThings(workspace,{kind:ModelProvider,from:'above'});
 const held=useWorkspace(workspace,none);
 const ready=held.kind==='ready'?held.held:undefined;
 const hide=ready?.can.hide, action=useAction(ready);
 if(!hide)return null;
 return <section style={{margin:'18px 0',padding:16,border:'1px solid #88998a55',borderRadius:14}}>
 <strong>Model access</strong>
 <p style={{fontSize:13,opacity:.8}}>Choose a provider for this workspace. Collaborators’ prompts can use its quota. Pi handles sign-in outside the container.</p>
 {rows.kind==='ready'?rows.rows.length?rows.rows.map(row=><div key={row.thing} style={{display:'flex',gap:12,justifyContent:'space-between',alignItems:'center',padding:'6px 0'}}><span>{row.name}</span><button disabled={action.pending||!row.places} style={{background:row.hidden?'#c7f887':'#dfebe8',color:'#143f35',border:0,borderRadius:9,padding:'7px 14px',cursor:'pointer'}} onClick={()=>action.run(ctx=>hide.hideThing({thing:row.thing,shown:row.hidden},ctx))}>{row.hidden?'Enable':'Enabled · Disable'}</button></div>):'No providers available from the parent workspace.':rows.kind==='loading'?'Checking providers…':'Cannot load providers.'}
 {action.error&&<p role="alert">{action.error}</p>}</section>
}
function Studio({workspace}:WorkspaceViewProps){const defaults=useThings(workspace,{kind:SessionDefaultsKind});return <div style={{width:'100%',maxWidth:760,margin:'auto',padding:20,overflow:'auto'}}><Header/><Providers workspace={workspace}/>{defaults.kind==='ready'&&defaults.rows.some(r=>!r.hidden&&r.from===null)?<StartComposer place={workspace}/>:<p>Waiting for workspace defaults…</p>}</div>}
export default defineFacet((_,self)=>{self.contribute(Recommended,[{place:Pi,kinds:[Lab]},{place:Lab,kinds:[SessionWorkspace]}]);self.contribute(Translations,messages.translations);thingPage(self,Box,{title:messages.message('box'),icon:ComputerIcon,views:[],configuration:true});workspacePage(self,Lab,{title:messages.message('lab'),icon:ComputerIcon,make:{component:Make},views:[{id:view,title:messages.message('lab'),component:Studio}]})});
