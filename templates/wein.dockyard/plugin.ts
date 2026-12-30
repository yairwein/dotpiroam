import {plugin,admin,obj,int, type Static} from '@earendil-works/pi-roam/v1';
import {Machine} from '@earendil-works/pi-roam/v1/environments';
export const dock=plugin('wein.dockyard');
export const messages=dock.messages({en:{box:'Apple Container',lab:'Dockyard workspace'}});
export const view=dock.view('studio');
export const Size=obj({cpu:int({min:1,max:4}),ram:int({min:2,max:8})});
export type Size=Static<typeof Size>;
export const Box=dock.thing('box',{version:1,implements:Machine,ticks:{},input:Size});
export const Lab=dock.workspace('lab',{leaf:false,make:{atLeast:admin,for:'people'},input:Size});
