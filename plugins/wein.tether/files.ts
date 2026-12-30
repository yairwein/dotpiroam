// Shared small helpers of the tether plugin's connection code: the file namespace of a machine's
// environments and the target both facets connect through.

import type { TetherMachineId } from "./contract.ts";
import type { TetherTarget } from "./own.ts";

/** The file namespace of tether machine `machine`'s environments (`FileSystem.id`). */
export function filesOf(machine: TetherMachineId): string {
	return `wein.tether:${machine}`;
}

/** The tunnel target both facets connect through: the socket and the machine's revision. */
export type TetherTargetOf = TetherTarget;
