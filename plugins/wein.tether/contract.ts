// The tether machine's contract: the kind `wein.tether.machine`, a machine reached through the
// laptop's tether (its SSH connection to this machine and the Unix socket it forwards here).
// Registered from `machines.wein-tether.json` by the config keeper (one thing per entry, in Pi).

import { type IdOf, type Static, obj, Problem, nul, str, union } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { tetherPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The file entry's input: the socket on this machine and the ssh host it tethers in from. */
export const TetherInput = obj({ socket: str({ min: 1, max: 4096 }), host: str({ min: 1, max: 255 }) });

/** The file entry's input (see `TetherInput`). */
export type TetherInput = Static<typeof TetherInput>;

/**
 * A tether machine: a machine on the far end of a tether, its socket on this machine. Edit gives
 * its socket, the ssh host it tethers in through, and the last problem connecting to it.
 */
export const TetherMachine = tetherPlugin.thing("machine", {
	implements: Machine,
	version: 1,
	input: TetherInput,
	state: {
		/** The tunnel's Unix socket on this machine (the forward's listen path on the host). */
		socket: str({ min: 1, max: 4096 }),
		/** The ssh host the laptop tethers in through, as its configuration names it. */
		host: str({ min: 1, max: 255 }),
		/** The last connect's problem, `null` after one that worked. */
		problem: union([Problem, nul()]),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["socket", "host", "problem"],
			atLeast: "editor",
		},
	},
});

/** A tether machine's id. */
export type TetherMachineId = IdOf<typeof TetherMachine>;

/** A tether machine's id as a schema (see `TetherMachine`). */
export const TetherMachineId = str<TetherMachineId>();
