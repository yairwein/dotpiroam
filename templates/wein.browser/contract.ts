import {
	Server,
	SessionId,
	obj,
	str,
	method,
	oneOf,
	opt,
	int,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { browserPlugin as p } from "./plugin.ts";
export const mac = "REPLACE_MAC_ID";
export const BrowserApp = p.app("viewer");
export const messages = p.messages({
	en: {
		title: "Browser",
		tools: "Browser tools",
		note: "Let agents use the session browser when you are not in control.",
		hidden: "No session browser tools here.",
		act: "Control and read the browser",
	},
});
export const switches = ["act"] as const;
export const BrowserKind = p.thing(
	"tools",
	toolSwitches(switches, "Browser tools"),
);
export const task = obj({
	op: oneOf(
		"goto",
		"back",
		"forward",
		"reload",
		"click",
		"hover",
		"pointer",
		"press",
		"select",
		"fill",
		"check",
		"scroll",
		"wait",
		"text",
		"elements",
		"links",
		"screenshot",
		"new",
		"tabs",
		"tab",
		"closeTab",
		"end",
	),
	url: opt(str({ max: 4096 })),
	selector: opt(str({ max: 800 })),
	value: opt(str({ max: 16000 })),
	x: opt(int()),
	y: opt(int()),
	index: opt(int()),
	offset: opt(int()),
	ms: opt(int()),
	key: opt(str({ max: 64 })),
});
const answer = str({ max: 5_500_000 });
export const Panel = p.remote("panel", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { ask: method(obj({ data: answer }), answer) },
});
export const Agent = p.remote("agent", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { act: method(task, answer) },
});
