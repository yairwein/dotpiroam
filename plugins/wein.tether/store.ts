// The tether plugin's store (`wein.tether.store`): each tether machine's own data, one document
// per machine keyed by its id. Read by key, never listed: a document, not a table. It checks no
// caller and orders nothing: the kind's object is its one writer.

import { type FacetHost, int, obj, type PiRoamPrincipal, type Static, str } from "@earendil-works/pi-roam/v1";
import { keyed, method } from "@earendil-works/pi-roam/v1";
import { TetherMachineId } from "./contract.ts";
import { tetherPlugin } from "./plugin.ts";

/** A tether machine's stored data: the socket and host, and the revision counting their changes. */
const Stored = obj({
	socket: str(),
	host: str(),
	/** Counts the changes of the socket and host: a connection made before one is out of date. */
	revision: int(),
});

/** A tether machine's stored data (see `Stored`). */
export type StoredMachine = Static<typeof Stored>;

/** Every tether machine's data, by its id; absent until made (`at` answers a blank machine). */
const Machines = tetherPlugin.document("machines", {
	schema: Stored,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ socket: "", host: "", revision: 0 }),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The tether machines' data and its writes. */
export const TetherStore = tetherPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Tether machine `key`'s data: `get` answers `undefined` until it is made, `at` a blank machine. */
		machines: keyed(Stored),
		/** Writes tether machine `thing`'s whole data. */
		set: method(obj({ thing: TetherMachineId, machine: Stored })),
		/** Removes tether machine `thing`'s data. Safe to repeat. */
		clear: method(obj({ thing: TetherMachineId })),
		/**
		 * Tether machine `thing`'s data (`""` fields when absent), for readers outside this object: the keyed
		 * member's late-read API, as the ssh plugin's access reads its hosts.
		 */
		read: method(obj({ thing: TetherMachineId }), Stored),
	},
});

/** Serves `TetherStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TetherStore, (_params, self) => {
		const machines = self.document(Machines);
		return {
			machines,
			set: async ({ thing, machine: value }, ctx) => {
				await machines.change(
					thing,
					(draft) => {
						draft.socket = value.socket;
						draft.host = value.host;
						draft.revision = value.revision;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				await machines.forget(thing, ctx);
				return null;
			},
			read: async ({ thing }, ctx) => machines.get(thing, ctx),
		};
	});
}

