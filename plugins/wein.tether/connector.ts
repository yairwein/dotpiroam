// The tether machine kind's connector on the server (`MachineHosts`, target §7): connects through
// the tunnel's Unix socket and waits for the daemon's `hello`. A tether that isn't connected makes
// the machine unavailable; the problem is kept for its Settings until a connection works.
// The host is the whole tethered machine from `/`: nothing of Pi's is on it to hide.
// Its HTTP requests go through `pi-env http` on the same connection (`connectionFetch`).
// The keeper closes what a connect opened.

import type { Context, FolderPath } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	connectionFetch,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
	type MachineHost,
	type MachinePlatform,
} from "@earendil-works/pi-roam/v1/server/environments";
import { TetherMachine, type TetherMachineId } from "./contract.ts";
import { filesOf, type TetherTarget } from "./files.ts";
import { tunneled } from "./tunneled.ts";

/** The store as the connector reaches it: its `read` method, called with a context. */
export type TetherStoreLike = {
	read(args: { thing: TetherMachineId }, context: Context): Promise<StoredMachine>;
	set(args: { thing: TetherMachineId; machine: StoredMachine }, context: Context): Promise<null>;
};

/** The tether machine kind's connector, reading each machine's socket through the store. */
export function tetherConnector(store: TetherStoreLike): MachineConnector {
	return {
		kind: TetherMachine.name,
		// The keeper calls a kind's connector only for things of its kind.
		connect: (machine, context) => connectMachine(store, machine as TetherMachineId, context),
	};
}

/** Where a tether machine's host starts: the whole machine (Files places every path itself). */
const ROOT = "/";

/** Machine `machine`'s connection: its host, ready to use, and its end. */
async function connectMachine(
	store: TetherStoreLike,
	machine: TetherMachineId,
	context: Context,
): Promise<MachineConnection> {
	const stored = await store.read({ thing: machine }, context);
	const target: TetherTarget = { socket: stored.socket, revision: stored.revision };
	const connection = new Connection({
		// A later start (after a drop) opens its channel long after this call: under no caller's context.
		transport: async (token, events) => tunneled(target, token, events),
	});
	const env = new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: ROOT });
	let platform: MachinePlatform;
	let home: FolderPath;
	let uploads: string;
	try {
		const info = await connection.info(context.abortSignal);
		platform = info.os === "windows" ? "windows" : "posix";
		uploads = remoteUploadsDir(info);
		// The account's home as the machine spells it (`$HOME` can name it through a link), once per connect.
		const placed = await placedFolder(env, info.home, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		connection.close();
		throw error;
	}
	const http = connectionFetch(connection);
	const host: MachineHost = {
		env,
		hidden: [],
		platform,
		home,
		uploads,
		terminals: keptTerminals(connection),
		fetch: http.fetch,
	};
	return {
		host,
		close: () => {
			http.close();
			connection.close();
		},
	};
}
