// This Pi's `machines.wein-tether.json` kept as tether machine things (`keepThingsFrom`): one
// `wein.tether.machine` per entry, in Pi (Global). An entry names the tunnel socket on this
// machine and the ssh host the laptop tethers in through; a thing keeps its id and roles while its
// entry wins, and its data follows the file (the store's fenced write).

import {
	type Context,
	type Ctx,
	type FacetHost,
	type JsonValue,
	type PiRoamPrincipal,
	type Static,
	WorkspaceId,
	obj,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	type ConfigDisplay,
	defineConfigFile,
	keptEntry,
	keepThingsFrom,
	type KeptEntry,
	type LayerEntry,
	type LayerValue,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { contribute } from "@earendil-works/pi-roam/v1";
import { TetherMachine, type TetherInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { tetherPlugin } from "./plugin.ts";
import { TetherStore, type StoredMachine } from "./store.ts";

/** One entry of `machines.wein-tether.json`: the socket and the ssh host it tethers in from. */
const TetherFileEntry = obj({ socket: str({ min: 1, max: 4096 }), host: str({ min: 1, max: 255 }) });

/** One entry of the file (see `TetherFileEntry`). */
type TetherFileEntryValue = Static<typeof TetherFileEntry>;

/** The file's whole shape: its tether machines by name. Its root is closed: a misspelled `machines` is a problem of the file. */
const TetherFileSchema = obj({ machines: obj({}, { additionalProperties: TetherFileEntry }) });

/** The file's whole shape (see `TetherFileSchema`). */
type TetherFileValue = Static<typeof TetherFileSchema>;

/** What `pi-roam config` and reports may show: each machine's name, as present. */
const TETHER_DISPLAY: ConfigDisplay = { "/machines/*": "present" };

/** `machines.wein-tether.json`, this Pi's; the file lives in the Pi's config root. */
export const TetherFile = defineConfigFile({
	name: "machines.wein-tether.json",
	format: "json",
	schema: TetherFileSchema,
	display: TETHER_DISPLAY,
	reporters: [tetherPlugin.id("file")],
});

/** Who a thing kept from the file is made by: this plugin. */
const BY = { kind: "plugin", plugin: tetherPlugin.name } as const;

/** Serves the file's keeper on `host`: for the host's life (the file's head). */
export function serveTetherFile(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, tetherPlugin.id("file"), (self) => {
		const things = self.get(Things, {});
		const store = self.get(TetherStore, {});
		const kept = keepThingsFrom(self, TetherFile, {
			keeper: tetherPlugin.name,
			reporter: tetherPlugin.id("file"),
			kinds: [TetherMachine.name],
			dependencies: [],
			by: async () => BY,
			// Where a machine's entry is: its name escaped as a JSON pointer's part (RFC 6901).
			pointer: (name) => `/machines/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
			rawEntries: ({ value }: { value: TetherFileValue }) =>
				Object.fromEntries(Object.entries(value.machines)) as Readonly<Record<string, JsonValue>>,
			entries: async (
				read: LayerValue<TetherFileValue, TetherFileValue>,
				_ctx: Ctx<PiRoamPrincipal>,
				context: Context,
			) => {
				const entries = new Map<string, LayerEntry>();
				for (const [name, raw] of Object.entries(read.value.machines)) {
					const parsed = parseEntry(raw);
					if (parsed === undefined) {
						entries.set(name, {
							kind: "refused",
							reason: "its socket or host is missing or too long",
						});
						continue;
					}
					const input: TetherInput = { socket: parsed.socket, host: parsed.host };
					const entry: KeptEntry = keptEntry(TetherMachine, {
						key: name,
						name,
						input,
						prepared: { socket: parsed.socket, host: parsed.host },
						layer: read.layer,
						update: async (thing, generation, context) => {
							const writer = {
								kind: "keeper",
								keeper: tetherPlugin.name,
								file: TetherFile.name,
								generation,
							} as const;
							const stored = await store.read({ thing }, context);
							const machine: StoredMachine = {
								socket: parsed.socket,
								host: parsed.host,
								revision: (stored?.revision ?? 0) + 1,
							};
							await store.set({ thing, machine }, context);
							void writer;
						},
					});
					entries.set(name, { kind: "entry", entry });
				}
				void things;
				void messages;
				return entries;
			},
		});
		void kept;
	});
}

/** The keeper's registration, kept for the server facet's `contribute` call. */
export function keeperOf() {
	return tetherPlugin.id("file");
}

/** One raw entry checked, `undefined` when it doesn't fit (value-free refusal reason above). */
function parseEntry(raw: JsonValue): TetherFileEntryValue | undefined {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
	const { socket, host } = raw as Record<string, unknown>;
	if (typeof socket !== "string" || socket.length === 0 || socket.length > 4096) return undefined;
	if (typeof host !== "string" || host.length === 0 || host.length > 255) return undefined;
	return { socket, host };
}
