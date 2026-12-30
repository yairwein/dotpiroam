import {homedir} from 'node:os';
import {join} from 'node:path';
export const binary=join(homedir(),'.local','bin','container');
export const folder='/home/dev/workspace';
export function name(id:string){if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid Dockyard machine ID');return 'dnet-'+id}
export function command(id:string){return [binary,'exec','--interactive','--user','dev','--workdir',folder,name(id),'/usr/local/bin/pi-env']}
