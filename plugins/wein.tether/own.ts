// The tether plugin's own names, which its facets share: not its public API (its contract files),
// so no other plugin imports them.

import { int, method, obj, str, Server, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Static } from "@earendil-works/pi-roam/v1";
import { TetherMachineId } from "./contract.ts";
import { tetherPlugin } from "./plugin.ts";

/**
 * What a connection to a tether machine needs on the server's machine: the tunnel socket's path
 * and the machine's revision (a change of its data replaces a connection made before).
 */
export const TetherTarget = obj({
	socket: str(),
	revision: int(),
});

/** What a connection to a tether machine needs (see `TetherTarget`). */
export type TetherTarget = Static<typeof TetherTarget>;

/**
 * A session's worker's way to its tether machines: for the session's agent with Work on `machine`
 * in `workspace` (the machine rule), `target` answers what the worker's own connection needs.
 */
export const TetherTargets = tetherPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: TetherMachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		target: method(undefined, TetherTarget),
	},
});
