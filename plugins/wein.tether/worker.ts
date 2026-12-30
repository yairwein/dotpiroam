// The tether plugin on a session's worker: the tether machine kind and its `MachineEnvs` entry,
// for the agent's tools on the tethered machine. Each environment, program and request asks the
// server for the machine's target first (`TetherTargets`, admitted while the session's agent has
// Work there), then runs on the worker's own connection through the tunnel, which the entry's
// object owns and closes at its end.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import {
	chord,
	Connection,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { TetherMachine, type TetherMachineId } from "./contract.ts";
import { filesOf } from "./files.ts";
import { MachineConnections } from "./machine-connections.ts";
import { TetherTargets } from "./own.ts";
import { tetherPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, TetherMachine);
	contribute(host, tetherPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new MachineConnections({
					lookup: (machine, workspace, context) =>
						chord(async (ctx) => (await ctx.get(TetherTargets, { workspace, machine })).target(ctx), context),
					Connection,
					RemoteExecutionEnv,
					openProcess,
					connectionFetch,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: TetherMachine.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, context) =>
					connections.value.env(machine as TetherMachineId, workspace, location, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as TetherMachineId, workspace, location, options, context),
				fetch: (machine, workspace, input, init, context) =>
					connections.value.fetch(machine as TetherMachineId, workspace, input, init, context),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await connections.value.info(machine as TetherMachineId, workspace, context)),
			},
		]);
	});
});
