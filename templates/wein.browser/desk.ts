import { readLocal, saveLocal } from "./local-profile.ts";
import { randomUUID } from "node:crypto";
import {
	mkdir,
	readdir,
	readFile,
	unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { VM } from "./vm.ts";
const dir = join(
	homedir(),
	"Library",
	"Application Support",
	"Pi",
	"pis",
	"default",
	"wein.browser",
	"vault",
);
const valid = (s: unknown) =>
	typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,39}$/.test(s);
const error = (error: string) => ({ error });
async function profiles(a: any, seat?: Seat) {
	await mkdir(dir, { mode: 0o700, recursive: true });
	const files = await readdir(dir);
	const names = files.filter(f => /\.(local|sealed)$/.test(f)).map(f => f.slice(0, f.lastIndexOf("."))).filter(valid).sort();
	if (a.op === "profiles") return { names };
	if (!valid(a.name)) return error("Invalid profile name.");
	const existing = names.find(n => n.toLowerCase() === a.name.toLowerCase());
	const name = existing || a.name;
	const legacy = files.includes(name + ".sealed");
	const path = join(dir, name + (legacy ? ".sealed" : ".local"));
	if (a.op === "erase") {
		await unlink(path);
		return { ok: true };
	}
	if (a.op === "load") return legacy ? { blob: await readFile(path, "utf8") } : { local: true };
	if (a.op !== "saveLocal" || !seat || seat.mode !== "owner" || seat.engine !== "chromium" || seat.epoch !== a.epoch)
		return error("Take control of Chromium before saving.");
	if (legacy) return error("Older protected profile. Save under a new name.");
	if (!!existing !== a.replace) return error("Profile list changed. Reopen Save profile.");
	const { state } = await seat.vm.call({op: "state"});
	if (!state) return error("Could not read browser storage.");
	await saveLocal(dir, name, state, !!existing);
	seat.used = Date.now();
	seat.profile = name;
	seat.savedAt = seat.used;
	return { ok: true, profile: name, savedAt: seat.savedAt };
}
class Seat {
	profile?: string;
	savedAt?: number;
	vm = new VM();
	epoch = randomUUID();
	mode: "owner" | "agent";
	engine: string;
	auto: boolean;
	ready = false;
	born = Date.now();
	used = this.born;
	constructor(engine: string, auto: boolean) {
		this.engine = engine;
		this.auto = auto;
		this.mode = auto ? "agent" : "owner";
	}
	info() {
		return {
			engine: this.engine,
			profile: this.profile,
			savedAt: this.savedAt,
			epoch: this.epoch,
			mode: this.mode,
			ready: this.ready,
			auto: this.auto,
			expires: Math.min(
				this.born + 4 * 3600000,
				this.used + (this.auto ? 8 : 30) * 60000,
			),
		};
	}
}
export class Desk {
	seats = new Map<string, Seat>();
	// Reserve while opening or saving so two sessions cannot auto-save over each other.
	pendingProfiles = new Set<string>();
	queues = new Map<string, Promise<any>>();
	ended = false;
	timer = setInterval(() => {
		for (const [id, s] of this.seats)
			if ((s.vm.dead || s.info().expires < Date.now()) && !this.queues.has(id))
				this.drop(id);
	}, 10000);
	shutdown() {
		this.ended = true;
		clearInterval(this.timer);
		for (const key of this.seats.keys()) this.drop(key);
	}
	drop(session: string) {
		const s = this.seats.get(session);
		this.seats.delete(session);
		if (s) void s.vm.stop();
	}
	async start(session: string, engine: string, auto: boolean, state?: any) {
		if (this.seats.size >= 3) throw Error("capacity");
		const s = new Seat(engine, auto);
		this.seats.set(session, s);
		try {
			await s.vm.start(engine, state);
			s.ready = true;
			return s;
		} catch {
			this.drop(session);
			throw Error("launch");
		}
	}
	// One operation at a time. Freeze access before waiting for any pending agent
	// action and invalidate its answer, as well as queued actions from the old epoch.
	async request(session: string, human: boolean, a: any): Promise<string> {
		const current = this.seats.get(session);
		const prior = current?.epoch;
		const fail = (msg: string) => JSON.stringify(error(msg));
		if (this.ended) return fail("Browser stopped.");
		if (!human && current?.mode === "owner")
			return fail("Owner has control. Wait for Resume agent.");
		if (human && a.op === "take" && current && a.epoch === prior) {
			current.mode = "owner";
			current.auto = false;
			current.epoch = randomUUID();
			current.used = Date.now();
		}
		if (human && a.op === "frame" && this.queues.has(session))
			return JSON.stringify({ busy: true });
		const job = (this.queues.get(session) ?? Promise.resolve()).then(
			async () => {
				if (this.ended) return fail("Browser stopped.");
				let reservation: string | undefined;
				try {
					let seat = this.seats.get(session);
					if (seat?.vm.dead) {
						this.drop(session);
						seat = undefined;
					}
					if (human) {
						const target = a.op === "start" ? a.profile :
							["saveLocal", "erase"].includes(a.op) ? a.name : undefined;
						if (valid(target)) {
							const key = target.toLowerCase();
							if (this.pendingProfiles.has(key) || [...this.seats.values()].some(other =>
								other.profile?.toLowerCase() === key && !(other === seat && a.op === "saveLocal")))
								return fail("This profile is already open. End its session first.");
							this.pendingProfiles.add(key);
							reservation = key;
						}
						if (["profiles", "load", "saveLocal", "erase"].includes(a.op))
							return JSON.stringify(await profiles(a, seat));
						if (a.op === "take")
							return JSON.stringify(seat?.info() ?? { closed: true });
						if (a.op === "start") {
							if (seat)
								return fail(
									"Close the active browser before starting another.",
								);
							if (this.seats.size >= 3)
								return fail("Three browser sessions are already running.");
							if (
								!["chromium", "blood"].includes(a.engine) ||
								(a.state && a.engine !== "chromium")
							)
								return fail("Invalid profile type.");
							if (a.profile !== undefined) {
								if (a.engine !== "chromium" || !valid(a.profile)) return fail("Invalid profile.");
								a.state = await readLocal(dir, a.profile);
							}
							seat = await this.start(session, a.engine, false, a.state);
							seat.profile = a.profile;
							return JSON.stringify(seat.info());
						}
						if (a.op === "frame") {
							if (!seat) return JSON.stringify({ closed: true });
							const shot = await seat.vm.call({
								op: "frame",
								hash: a.epoch === seat.epoch ? a.hash : "",
							});
							return JSON.stringify({ ...shot, ...seat.info() });
						}
						if (!seat || a.epoch !== seat.epoch)
							return fail("Browser changed. Try again.");
						if (a.op === "end") {
							const profile = seat.profile;
							if (profile !== a.profile) return fail("Active profile changed. Check the name and try again.");
							if (profile) {
								seat.mode = "owner";
								seat.epoch = randomUUID();
								seat.used = Date.now();
								try {
									const result = await profiles({ op: "saveLocal", name: profile, replace: true, epoch: seat.epoch }, seat);
									if ("error" in result) return fail("Not closed. " + result.error);
								} catch {
									return fail("Save failed. Browser left open. Retry End or save under another name.");
								}
							}
							this.drop(session);
							return JSON.stringify({ closed: true, saved: profile });
						}
						if (seat.mode !== "owner")
							return fail("Take control before interacting.");
						if (a.op === "resume") {
							seat.mode = "agent";
							seat.epoch = randomUUID();
							seat.used = Date.now();
							return JSON.stringify(seat.info());
						}
						if (a.op === "state" && seat.engine !== "chromium")
							return fail("Only Chromium profiles can be saved.");
						if (
							![
								"state",
								"goto",
								"back",
								"forward",
								"reload",
								"pointer",
								"press",
								"insert",
								"scroll",
								"tab",
								"closeTab",
								"new",
							].includes(a.op)
						)
							return fail("Unavailable action.");
					} else {
						if (["state", "init", "saveLocal", "profiles", "load", "erase"].includes(a.op)) return fail("Owner only.");
						if (!seat && !prior && a.op === "goto" && this.seats.size < 3)
							seat = await this.start(session, "blood", true);
						else if (!seat || seat.epoch !== prior || seat.mode !== "agent")
							return fail(
								"Unavailable or owner has control. Use goto to open a fresh browser, or wait for handoff.",
							);
						if (a.op === "end") {
							if (!seat.auto)
								return fail("Only the owner can close this browser.");
							this.drop(session);
							return JSON.stringify({ closed: true });
						}
					}
					if (!seat) return fail("Browser closed.");
					if (!human && seat.mode !== "agent")
						return fail("Owner took control.");
					const epoch = seat.epoch;
					seat.used = Date.now();
					const result = await seat.vm.call(a);
					if (!human && (seat.mode !== "agent" || epoch !== seat.epoch))
						return fail("Owner took control.");
					return JSON.stringify(result);
				} catch {
					return fail("Browser or profile unavailable. Please retry.");
				} finally {
					if (reservation) this.pendingProfiles.delete(reservation);
				}
			},
		);
		this.queues.set(session, job);
		try {
			return await job;
		} finally {
			if (this.queues.get(session) === job) this.queues.delete(session);
		}
	}
}
