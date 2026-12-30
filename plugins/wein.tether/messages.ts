// The tether plugin's texts people see.

import { tetherPlugin } from "./plugin.ts";

/** The tether plugin's texts, by key. */
export const messages = tetherPlugin.messages({
	en: {
		tetherMachine: "Tether machine",
		tickEdit: "Edit",
		socket: "Socket",
		socketHint: "The tunnel's Unix socket on this machine, as the tether forwards it here.",
		host: "Tethered from",
		hostHint: "The ssh host the laptop tethers in through.",
		status: "Status",
		ready: "Ready",
		unavailable: "Unavailable",
		problem: "Last problem",
		notThere: "The tether isn't connected: its socket on this machine is missing.",
		refused: "The tether refused the channel.",
		closed: "The tether closed the channel.",
		notAgent: "Only a session's agents may work on this machine here.",
	},
});
