// A session's worker's tether machine connections (its `MachineEnvs` entry): one pi-env connection
// per machine through the tunnel, for its environments, its programs and the requests sent from it
// (`pi-env http`, `connectionFetch`). It is kept while the server's target for the machine stays
// the same, and replaced (the old one closed) when it changed. Closing latches first: a lookup
// still waiting when the entry's object ends opens nothing afterwards.
//
// Mirrors the ssh plugin's `host-connections.ts` and the radius plugin's `machine-connections.ts`,
// with the tunnel socket in the target's place and `Connection` imported directly (the worker's
// own module root, the same one `RemoteExecutionEnv` comes from).

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	type ConnectionFetch,
	type connectionFetch,
	type ExecutionEnv,
	type openProcess,
	RemoteExecutionEnv,
	type RemoteInfo,
} from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/pi-roam/v1/worker/harness";
import type { TetherMachineId } from "./contract.ts";
import { filesOf } from "./files.ts";
import type { TetherTarget } from "./own.ts";
import { tunneled } from "./tunneled.ts";

/**
 * How a machine's target is found (the server's `TetherTargets`), and what environments and
 * programs are made with.
 */
export type MachineConnecting = {
	readonly lookup: (machine: TetherMachineId, workspace: WorkspaceId, context: Context) => Promise<TetherTarget>;
	readonly Connection: typeof Connection;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
	/** pi-env's `connectionFetch`, for the requests sent from the machine. */
	readonly connectionFetch: typeof connectionFetch;
};

/** A machine's connection on this worker, the target it was made for, and its fetch. */
type Kept = { readonly target: TetherTarget; readonly connection: Connection; readonly http: ConnectionFetch };

/** The worker's tether machine connections, one per machine, for the entry's object's life. */
export class MachineConnections {
	readonly #connecting: MachineConnecting;
	readonly #kept = new Map<TetherMachineId, Kept>();
	#closed = false;

	constructor(connecting: MachineConnecting) {
		this.#connecting = connecting;
	}

	/** The environment at `location` on machine `machine`, held in `workspace`, on its current connection. */
	async env(
		machine: TetherMachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		context: Context,
	): Promise<ExecutionEnv> {
		const { connection } = await this.#connected(machine, workspace, context);
		return new this.#connecting.RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: location.folder });
	}

	/** A program started at `location` on machine `machine`, held in `workspace`, on its current connection. */
	async process(
		machine: TetherMachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	/** An HTTP request sent from machine `machine`, held in `workspace`, over its current connection. */
	async fetch(
		machine: TetherMachineId,
		workspace: WorkspaceId,
		input: string | URL | Request,
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response> {
		const { http } = await this.#connected(machine, workspace, context);
		return http.fetch(input, init);
	}

	/** What machine `machine`'s daemon, held in `workspace`, said in its `hello`, on its current connection. */
	async info(machine: TetherMachineId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
		const { connection } = await this.#connected(machine, workspace, context);
		return connection.info(context.abortSignal);
	}

	/** Every connection closed, latched first: an environment on one fails from then on, and none is made after. */
	close(): void {
		this.#closed = true;
		for (const kept of this.#kept.values()) closeKept(kept);
		this.#kept.clear();
	}

	/** Machine `machine`'s connection for the target the server answers now. */
	async #connected(machine: TetherMachineId, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("tether: the worker's tether machine connections closed");
		return this.#connectionFor(machine, target);
	}

	/** Machine `machine`'s kept connection while made for `target`, else a new one replacing it. */
	#connectionFor(machine: TetherMachineId, target: TetherTarget): Kept {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && kept.target.socket === target.socket && kept.target.revision === target.revision)
			return kept;
		if (kept !== undefined) closeKept(kept);
		const connection = new Connection({
			transport: (token, events) => tunneled(target, token, events),
		});
		const next = { target, connection, http: this.#connecting.connectionFetch(connection) };
		this.#kept.set(machine, next);
		return next;
	}
}

/** Closes a kept connection, its fetch's program first. */
function closeKept({ connection, http }: Kept): void {
	http.close();
	connection.close();
}
