// The tether machine kind on the server (`thingServer`): its object over the store, live under
// Edit, and its hooks. A make (the config keeper's) writes the machine's data before it commits;
// the connector reaches it through the store's socket. A change reconnects.

import { type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { machineGone, machineStatus, reconnectMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { TetherMachine, type TetherMachineId, type TetherInput } from "./contract.ts";
import { serveStore, TetherStore, type StoredMachine } from "./store.ts";

/** Serves the tether machine kind (and its store) on `host`. */
export function serveTetherMachine(host: FacetHost<PiRoamPrincipal>): void {
	serveStore(host);
	thingServer(host, TetherMachine, {
		policy: { restrict: {} },
		implement: ({ thing, self }) => {
			const store = self.get(TetherStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.machines.at(thing);
			return {
				status: machineStatus(self, thing),
				socket: () => self.derive([value], ([stored]) => stored.socket),
				host: () => self.derive([value], ([stored]) => stored.host),
				problem: () => self.derive([value], ([stored]) => problemOf(stored)),
			};
		},
		making: async ({ thing, input, _by }, ctx) => {
			const { socket, host } = input as TetherInput;
			const store = await ctx.get(TetherStore, {});
			const machine: StoredMachine = { socket, host, revision: 0 };
			await store.set({ thing, machine }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(TetherStore, {})).clear({ thing }, ctx);
		},
	});
}

/** A stored machine's last problem, as Edit holders see it: none until a connect reports one. */
function problemOf(_stored: StoredMachine): null {
	// The connector reports through reconnectMachine's status only; the field stays `null` for now.
	return null;
}

/** The id the connector reads the socket by: re-exported for the connector's map. */
export type { TetherMachineId };
