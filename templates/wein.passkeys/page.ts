export const base = "/_pi-roam/sign-in/passkey/";
// Shipped as a nonce-bearing script on the standalone sign-in page. No external scripts or analytics.
export function page(
	nonce: string,
	storage: string,
	relaySession?: string | null,
	returnTo?: string,
) {
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Passkeys · Pi Roam</title><link rel="stylesheet" href="${base}style.css"></head>
<body><main><small>PI ROAM &nbsp; / &nbsp; host</small><h1>Passkeys</h1>
<p id="hint">Checking browser…</p><div id="actions"></div><p role="status" id="message"></p><p id="detail"></p>
<section id="keys"></section><p id="platform"></p><div id="exit"></div><a href="/">Return to Pi</a></main>
<script nonce="${nonce}">
'use strict';
const storage=${JSON.stringify(storage)},root='${base}', byId=id=>document.getElementById(id), hint=byId('hint'),message=byId('message'),actions=byId('actions'),platform=byId('platform'),detail=byId('detail'),keys=byId('keys');
// A server-confirmed session marker is public metadata; it cannot authenticate without the HttpOnly cookie.
const returnTo=${JSON.stringify(returnTo ?? null).replaceAll("<", "\\u003c")};
const relaySession=${JSON.stringify(relaySession) ?? "undefined"};
if(relaySession===null){localStorage.removeItem(storage);sessionStorage.removeItem('pi-roam.page-sign-in')}
else if(relaySession)localStorage.setItem(storage,relaySession+'.wein-passkey');
const stored=()=>localStorage.getItem(storage),initial=stored();
let busy=false;
async function post(path,body){
 if(stored()!==initial)throw Error('Sign-in changed. Reload the page.');
 const response=await fetch(root+path,{method:'POST',redirect:'error',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',...(initial?{Authorization:'Bearer '+initial}:{})},body:JSON.stringify(body)});
 if(!response.ok)throw Error(response.status===409?'Another sign-in is active. Try a private window.':response.status===429?'Too many requests. Try later.':'Could not verify this request. Check your owner sign-in or try again.');
 return response.json();
}
function node(parent,type,text){const a=document.createElement(type);a.textContent=text;parent.append(a);return a}
function button(parent,label,fn,style=''){
 const b=node(parent,'button',label);b.className=style;b.type='button';
 b.onclick=async()=>{if(busy)return;busy=true;const buttons=[...document.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);message.textContent='';detail.textContent='';
 try{await fn()}catch(e){message.textContent=e.name==='NotAllowedError'?'Cancelled, timed out, or no matching authenticator.':e.name==='InvalidStateError'?'This provider already has a matching passkey.':e.message}
 finally{buttons.forEach(b=>b.disabled=false);busy=false}};return b;
}
async function run(mode,extra={}){
 const register=mode==='register'||mode==='other',api=PublicKeyCredential;
 const options=await post('begin',{mode,...extra});
 const publicKey=register?api.parseCreationOptionsFromJSON(options):api.parseRequestOptionsFromJSON(options);
 if(mode==='local'||mode==='register')publicKey.hints=['client-device'];
 if(mode==='other')publicKey.hints=['hybrid','security-key'];
 if(mode==='local')detail.textContent='Testing the built-in authenticator. If only a QR code appears, cancel the prompt.';
 if(mode==='remove')detail.textContent='Verify a different, retained passkey to confirm removal.';
 const credential=register?await navigator.credentials.create({publicKey}):await navigator.credentials.get({publicKey});
 if(!credential)throw Error('No credential returned.');
 if(mode==='register'&&credential.authenticatorAttachment==='cross-platform')throw Error('The browser returned an external credential. No passkey was added to Pi.');
 const result=await post('finish',{mode,response:credential.toJSON()});
 if(mode==='login'){if(stored())throw Error('Another sign-in is active. Use a private window.');localStorage.setItem(storage,result.marker);location.replace(returnTo||'/');return}
 message.textContent=register?'Passkey added. Your existing passkeys are unchanged.':mode==='remove'?'Passkey revoked in Pi.':'Passkey verified. Your sign-in has not changed.';
 const kind=credential.authenticatorAttachment;
 detail.textContent=mode==='local'||register?'Authenticator: '+(kind==='platform'?'built-in':kind==='cross-platform'?'external or nearby device':'not reported')+'. Your browser decides how to verify you.':'';
 if(initial)render(await post('list',{}));
}
const date=when=>when?new Date(when).toLocaleString():'Not recorded';
function render({keys:items,current}){
 actions.replaceChildren();keys.replaceChildren();hint.textContent='Add a passkey without replacing your other sign-ins. Your browser controls where it is saved.';
 const input=node(actions,'input','');input.maxLength=48;input.placeholder='Passkey name (optional)';input.setAttribute('aria-label','Passkey name');input.autocomplete='off';
 function add(mode){const prefix=mode==='other'?'Other device':/Macintosh/.test(navigator.userAgent)?'Mac':'This device';let label=input.value.trim()||prefix;
 const used=n=>items.some(k=>k.label.toLowerCase()===n.toLowerCase());
 if(!input.value.trim()){let i=2;while(used(label))label=prefix+' '+i++}
 if(used(label))throw Error('Choose a unique passkey name.');return run(mode,{label})}
 if(items.length<20){button(actions,'Add passkey on this device',()=>add('register'),'primary');button(actions,'Add passkey on another device',()=>add('other'))}
 if(!items.length)return;
 const tests=node(actions,'div','');tests.className='row';button(tests,'Test Touch ID',()=>run('local'));button(tests,'Test passkey',()=>run('test'));
 node(keys,'h2','Registered passkeys · '+items.length);
 for(const item of items){
  const entry=node(keys,'article','');node(entry,'strong',item.label+(current===item.ref?' · Current sign-in':''));
  node(entry,'p','Created: '+date(item.created));node(entry,'p','Last verified: '+date(item.lastUsed));
  const row=node(entry,'div','');row.className='row';
  button(row,'Test here',()=>run('local',{target:item.ref}));
  button(row,'Rename',async()=>{const label=prompt('New name in Pi',item.label)?.trim();if(!label||label===item.label)return;if(label.length>48||items.some(k=>k.ref!==item.ref&&k.label.toLowerCase()===label.toLowerCase()))throw Error('Use a unique name of up to 48 characters.');render(await post('rename',{target:item.ref,label}));message.textContent='Passkey renamed in Pi.'});
  if(items.length>1&&current!==item.ref)button(row,'Revoke',async()=>{if(confirm('Revoke “'+item.label+'” and end its Pi sessions? Use a different passkey to confirm.'))await run('remove',{target:item.ref})},'danger');
 }
}
async function setup(){
 if(!window.isSecureContext||!window.PublicKeyCredential||!PublicKeyCredential.parseCreationOptionsFromJSON||!PublicKeyCredential.parseRequestOptionsFromJSON||!PublicKeyCredential.prototype.toJSON){hint.textContent='Use a current version of Safari or Chrome over HTTPS.';return}
 PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.().then(ok=>{platform.textContent='Built-in user verification: '+(ok?'available':'not available')+'. This checks device capability, not access to a particular key.'}).catch(()=>{});
 if(!initial){hint.textContent='Use a registered passkey to sign in to your host.';button(actions,'Sign in with passkey',()=>run('login'),'primary');button(actions,'Test without signing in',()=>run('test'));return}
 try{const data=await post('list',{});if(relaySession&&returnTo){location.replace(returnTo);return}render(data)}catch{hint.textContent='Open this page in your signed-in owner browser. If your session expired, return to Pi to sign in again.';return}
 if(initial.endsWith('.wein-passkey'))button(byId('exit'),'Sign out of passkey session',async()=>{await post('logout',{});if(stored()===initial)localStorage.removeItem(storage);location.reload()});
}
void setup();
</script></body></html>`;
}
export const css = `*{box-sizing:border-box}body{font:16px/1.45 system-ui;margin:0;padding:20px;color:light-dark(#182022,#e3e9e7);background:light-dark(#f6f8f6,#171b1c)}main{max-width:460px;margin:5vh auto}small{letter-spacing:.14em;font-weight:650;opacity:.72}h1{font-size:36px;letter-spacing:-.04em;margin:8px 0}h2{font-size:17px;margin-top:24px}button,input{display:block;width:100%;font:inherit;margin:9px 0;border-radius:12px;padding:11px;border:1px solid #8886;color:inherit;background:none}button{font-weight:550;cursor:pointer}button.primary{background:#13765e;color:white}button:disabled{opacity:.5}a{color:inherit}#platform,#detail,article p{font-size:14px;opacity:.8}#message{font-weight:550}p:empty{display:none}article{border-top:1px solid #8885;padding:14px 0 4px;overflow-wrap:anywhere}article p{margin:2px 0}.row{display:flex;gap:8px}.row button{font-size:14px;padding:8px 4px;margin:3px 0}.danger{color:light-dark(#a91818,#ffaba8)}`;
