// The tether plugin on the server: the tether machine kind over its store, its config keeper
// (`machines.wein-tether.json`, one thing per entry, in Pi) and its connector (`MachineHosts`).
// The machines are registered globally by the file; the machine rule and the places' sharing
// decide who may use them.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { tetherConnector } from "./connector.ts";
import { serveTetherMachine } from "./tether-machine.ts";
import { serveTetherFile } from "./tether-file.ts";
import { tetherPlugin } from "./plugin.ts";
import { TetherStore } from "./store.ts";
import { ConfigFiles } from "@earendil-works/pi-roam/v1/server";
import { TetherFile } from "./tether-file.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host, self) => {
	// This Pi's machines.wein-tether.json: declared here, kept as tether machine things (`tether-file.ts`).
	self.contribute(ConfigFiles, [TetherFile]);
	serveTetherMachine(host);
	serveTetherFile(host);
	serveTargets(host);
	contribute(host, tetherPlugin.id("connector"), (self) => {
		const store = self.get(TetherStore, {});
		self.contribute(MachineHosts, tetherConnector(store));
	});
});
