// `TetherTargets { workspace, machine }` on the server: a session's worker's way to a tether
// machine it works on. Admitted for the session's agent only, while the machine rule lets it
// Work there. It answers the tunnel socket and the machine's revision, read through the store.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import { machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { TetherMachine, type TetherMachineId } from "./contract.ts";
import { messages } from "./messages.ts";
import { TetherTarget, TetherTargets } from "./own.ts";
import { TetherStore } from "./store.ts";

/** Serves `TetherTargets` on `host`. */
export function serveTargets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TetherTargets,
		({ machine }, _principal, _admitted, self) => {
			const store = self.get(TetherStore, {});
			return {
				target: async (ctx) => {
					const stored = await store.read({ thing: machine }, ctx);
					const target: TetherTarget = { socket: stored.socket, revision: stored.revision };
					return target;
				},
			};
		},
		{ admit: admitWorking },
	);
}

/** The denial of a caller that is no agent with Work on the tether machine there. */
const NOT_WORKING: Admission<never> = deny(
	"tether: not an agent working on this tether machine here",
	messages.message("notAgent"),
);

/** An admitted agent's admission: one value, so an unchanged one re-admits nobody. */
const WORKING: Admission<Record<string, never>> = allow({});

/** `TetherTargets`' admission: an agent whose answer on `machine` in `workspace` is a tether machine's with Work, live. */
function admitWorking(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: TetherMachineId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "agent") return constant(NOT_WORKING);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers object is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.kind === TetherMachine.name && machineAvailable(caller, answer) ? WORKING : NOT_WORKING;
	});
}
