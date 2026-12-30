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
import { phonePlugin as p } from "./plugin.ts";
export const mac = "REPLACE_MAC_ID";
export const PhoneApp = p.app("viewer");
export const messages = p.messages({
	en: {
		title: "Phone",
		tools: "Phone tools",
		note: "Control the shared USB iPhone only while you allow this session.",
		hidden: "No session phone tools here.",
		act: "Control and read the phone",
	},
});
export const switches = ["act"] as const;
export const PhoneKind = p.thing(
	"tools",
	toolSwitches(switches, "Phone tools"),
);
export const task = obj({
	op: oneOf(
		"status",
		"screenshot",
		"home",
		"launch",
		"tap",
		"hold",
		"swipe",
		"type",
		"elements",
		"release",
	),
	app: opt(str({ max: 150 })),
	text: opt(str({ max: 512 })),
	x: opt(int()),
	y: opt(int()),
	x2: opt(int()),
	y2: opt(int()),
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
