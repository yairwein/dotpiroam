import {
	allow,
	constant,
	deny,
	contribute,
	defineFacet,
} from "@earendil-works/pi-roam/v1";
import {
	callerOfPrincipal,
	givesTo,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	machineAnswer,
} from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { browserPlugin as p } from "./plugin.ts";
import { Agent, Panel, BrowserKind, mac, switches } from "./contract.ts";
import { Desk } from "./desk.ts";
const owner = "REPLACE_OWNER_ID";
const flags = p.thingValue(BrowserKind, "switches", switchesValue(switches));
const yes = allow({}),
	no = deny("Browser requires the host owner or this session’s worker.");
export default defineFacet((host) => {
	const desk = new Desk();
	contribute(host, p.id("runtime"), (self) => {
		self.open(
			async () => desk,
			(d) => d.shutdown(),
		);
	});
	serveToolSwitches(host, BrowserKind, switches, flags);
	function admit({ session }: any, principal: any, self: any) {
		const caller = callerOfPrincipal(principal);
		return self.derive([givesTo(self, session, caller)], ([given]: any) =>
			Object.hasOwn(given, session) ? yes : no,
		);
	}
	function access(self: any, session: any, principal: any) {
		const things = self.get(Things, {});
		const caller = callerOfPrincipal(principal);
		return async (ctx: any) =>
			checkMachine(
				mac,
				caller,
				await machineAnswer(things, session, mac, caller, ctx),
			);
	}
	host.serve(
		Panel,
		({ session }, principal, _ad, self) => {
			const check = access(self, session, principal);
			return {
				ask: async ({ data }, ctx) => {
					await check(ctx);
					return desk.request(session, true, JSON.parse(data));
				},
			};
		},
		{
			admit: (params, pr, self) =>
				pr.kind === "person" && pr.person === owner
					? admit(params, pr, self)
					: constant(no),
		},
	);
	host.serve(
		Agent,
		({ session }, principal, _ad, self) => {
			const check = access(self, session, principal);
			return {
				act: async (args, ctx) => {
					await check(ctx);
					return desk.request(session, false, args);
				},
			};
		},
		{
			admit: (params, pr, self) =>
				pr.kind === "worker" && pr.session === params.session
					? admit(params, pr, self)
					: constant(no),
		},
	);
});
