// A tether machine's pi-env connection over the tunnel's Unix socket, on the server and on a
// session's worker alike: the socket is what the laptop's tether forwards here (a private Unix
// socket in the owner's home, one symlink hop: `~/.pi-tether/current`), and each channel opens a
// fresh `pi-env serve` on the laptop through the companion's acceptor on the far end. The stream
// is exactly what `pi-env serve` has on stdio: the companion's acceptor answers with the sync
// line `PI-ENV <token>\n` and then the daemon's bytes.
//
// Imports only Node and types, so both facets use it.

import { homedir } from "node:os";
import { connect } from "node:net";
import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/worker";
import type { TetherTarget } from "./own.ts";

/** How long connecting to the tunnel socket may take before it is abandoned (milliseconds). */
const CONNECT_TIMEOUT_MS = 10_000;

/**
 * The socket path as `net.connect` takes it: a leading `~` names the home directory (the file's
 * entries are a person's to write, and `~` is how they name it); anything else is used as given.
 */
function placed(socket: string): string {
	return socket === "~" ? homedir() : socket.startsWith("~/") ? `${homedir()}/${socket.slice(2)}` : socket;
}

/**
 * A pi-env connection's byte stream through the tunnel at `target`, for the pi-env session
 * `token`. The first line back is the daemon's sync line (or the acceptor's refusal).
 */
export function tunneled(target: TetherTarget, token: string, events: TransportEvents): Promise<Transport> {
	return new Promise((resolve, reject) => {
		const socket = connect(placed(target.socket));
		socket.setTimeout(CONNECT_TIMEOUT_MS);
		let open = false;
		const transport: Transport = {
			write: (data) => socket.write(data),
			close: () => socket.end(),
		};
		const onTimeout = () => {
			if (open) return events.end("The tether did not answer in time");
			socket.destroy();
			reject(new Error("The tether did not answer in time"));
		};
		socket.on("timeout", onTimeout);
		socket.on("error", (error) => {
			if (open) return events.end(`The connection through the tether failed: ${error.message}`);
			socket.destroy();
			reject(new Error(`The tether can't be reached: ${error.message}`));
		});
		socket.on("close", () => {
			if (open) events.end("The connection through the tether closed");
			else reject(new Error("The tether closed the connection"));
		});
		// The head the daemon's sync line replaces on stdio: the token as `serve` takes it.
		// Written at once, before the transport resolves: the connection may send its first
		// frame immediately after, and the acceptor reads the head before any frame.
		socket.write(`${token}\n`);
		socket.on("data", (chunk: Buffer) => {
			// The sync line and the frames after it, as on the daemon's stdout: `Connection` waits
			// for `PI-ENV <token>` and discards whatever came before, then reads frames.
			open = true;
			socket.setTimeout(0);
			socket.off("timeout", onTimeout);
			resolve(transport);
			events.data(chunk);
		});
	});
}

/** The refusal of a tether that isn't there, in the plugin's words. */
function messagesNotConnected(): string {
	return "The tether isn't connected: its socket on this machine is missing.";
}
