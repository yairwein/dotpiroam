import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
const dir = join(homedir(), ".local/share/pi-phone");
const answer = JSON.stringify;
const fail = (error: string) => answer({ error });
const denied =
	"Phone access is off for this session. Wait for the owner to choose Allow agent in Phone.";
class Cable {
	proc = spawn("/usr/bin/python3", ["-I", join(dir, "link.py")], {
		cwd: dir,
		stdio: ["pipe", "pipe", "ignore"],
	});
	private response = "";
	dead = false;
	locked = false;
	reason = "USB link lost. Reconnect the iPhone.";
	private wait?: { resolve: (r: any) => void; reject: (err: Error) => void };
	constructor() {
		this.proc.once("exit", () => this.close());
		this.proc.on("error", () => this.close());
		this.proc.stdin.on("error", () => this.close());
		this.proc.stdout.setEncoding("utf8");
		this.proc.stdout.on("data", (chunk: string) => {
			this.response += chunk;
			if (this.response.length > 3500000) return this.close();
			if (!this.response.endsWith("\n")) return;
			try {
				const msg = JSON.parse(this.response);
				this.response = "";
				if (msg.fatal) {
					this.reason = msg.fatal;
					this.locked = msg.locked === true;
					return this.close();
				}
				const w = this.wait;
				this.wait = undefined;
				w?.resolve(msg);
			} catch {
				this.close();
			}
		});
	}
	close() {
		if (this.dead) return;
		this.dead = true;
		this.wait?.reject(Error(this.reason));
		this.wait = undefined;
		this.proc.stdin.end();
		const p = this.proc;
		setTimeout(() => {
			if (p.exitCode === null && !p.killed) p.kill();
		}, 7500).unref();
	}
	async call(a?: any) {
		if (this.dead || this.wait) throw Error(this.reason);
		const timer = setTimeout(() => this.close(), a ? 25000 : 69000);
		try {
			return await new Promise<any>((resolve, reject) => {
				this.wait = { resolve, reject };
				if (a) this.proc.stdin.write(answer(a) + "\n");
			});
		} finally {
			clearTimeout(timer);
		}
	}
}
export class Desk {
	private cable?: Cable;
	private epoch: string = randomUUID();
	private session = "";
	private until = 0;
	private used = 0;
	private touched = 0;
	private ready = false;
	private stopped = false;
	private usb?: number;
	private recovery?: { since: number; next: number; attempt: number };
	private retryTimer?: ReturnType<typeof setTimeout>;
	private failures: number[] = [];
	private dim?: { w: number; h: number };
	private seen = 0;
	private note = "";
	private queue = Promise.resolve();
	private pending = 0;
	private timer = setInterval(() => {
		this.check();
		if (this.ready && !this.pending && Date.now() - this.touched > 11000)
			this.queue = this.queue.then(() => this.ping());
	}, 4000);
	private async ping() {
		const link = this.cable;
		if (!link) return;
		this.pending++;
		try {
			await link.call({ op: "ping" });
			this.touched = Date.now();
		} catch {
			this.lost(link);
		} finally {
			this.pending--;
		}
	}
	private rotate(session = "", grant = false) {
		this.epoch = randomUUID();
		this.session = session;
		this.until = grant ? Date.now() + 900000 : 0;
		this.seen = 0;
		this.used = Date.now();
	}
	private drop(note = "") {
		clearTimeout(this.retryTimer);
		this.recovery = undefined;
		this.usb = undefined;
		this.failures = [];
		const c = this.cable;
		this.cable = undefined;
		this.rotate();
		this.dim = undefined;
		this.note = note;
		this.ready = false;
		c?.close();
	}
	shutdown() {
		this.stopped = true;
		clearInterval(this.timer);
		this.drop();
	}
	private check() {
		if (this.cable?.dead) this.lost(this.cable);
		const age = this.recovery ? Date.now() - this.recovery.since : 0;
		if (age >= 120000) {
			this.drop(
				"Could not reconnect. Check the USB cable and unlock the iPhone.",
			);
			return;
		}
		if (this.until && (Date.now() >= this.until || age >= 45000))
			this.rotate(this.session);
		if (this.ready && !this.until && Date.now() - this.used > 120000)
			this.drop(
				"USB controls paused after inactivity. Your phone is unchanged.",
			);
	}
	private view(s: string) {
		const other = !!this.session && this.session !== s;
		return {
			mode: other
				? "other"
				: this.recovery
					? "reconnecting"
					: !this.cable
						? "off"
						: !this.ready
							? "starting"
							: this.until
								? "agent"
								: "owner",
			until: other ? 0 : this.until,
			epoch: this.epoch,
			note: this.note,
			attempt: this.recovery?.attempt,
		};
	}
	// A failed link invalidates every queued command and outstanding frame. Never replay an action.
	private lost(c: Cable) {
		if (c !== this.cable || this.stopped) return;
		if (c.locked || (!this.ready && !this.recovery)) {
			this.drop(c.reason);
			return;
		}
		const now = Date.now();
		this.failures = this.failures.filter((t) => now - t < 120000);
		this.failures.push(now);
		if (this.failures.length > 8) {
			this.drop("Repeated USB failures. Check the phone and reconnect.");
			return;
		}
		const rec = (this.recovery ??= { since: now, attempt: 0, next: 0 });
		this.cable = undefined;
		c.close();
		this.ready = false;
		this.dim = undefined;
		this.seen = 0;
		this.epoch = randomUUID();
		const delay = Math.min(15000, 2000 * 2 ** rec.attempt);
		rec.next = now + delay;
		rec.attempt++;
		if (rec.next >= rec.since + 120000) {
			this.drop("USB recovery timed out. Check the phone and reconnect.");
			return;
		}
		this.retryTimer = setTimeout(() => {
			this.check();
			if (this.recovery === rec && !this.stopped && !this.cable) this.start();
		}, delay);
	}
	private async start() {
		let c: Cable;
		try {
			c = new Cable();
		} catch {
			this.drop("Could not start phone.");
			return;
		}
		this.cable = c;
		try {
			const r = await c.call();
			this.check();
			if (this.cable !== c) return;
			if (!r.ready || !Number.isSafeInteger(r.usb)) throw Error();
			// Only a brief interruption on the original, still-attached USB device can retain an existing lease.
			if (this.until && r.usb !== this.usb) this.rotate(this.session);
			const sent = await c.call({ op: "home" });
			this.check();
			if (this.cable !== c) return;
			if (!sent.ok) throw Error();
			this.usb = r.usb;
			this.recovery = undefined;
			this.ready = true;
			this.used = this.touched = Date.now();
		} catch {
			this.lost(c);
		}
	}
	async request(s: string, human: boolean, a: any): Promise<string> {
		this.check();
		if (this.stopped) return fail("Phone stopped.");
		const op = a?.op;
		if (!human && this.recovery && this.until && this.session === s) {
			if (op === "status")
				return answer({ allowed: false, reconnecting: true });
			if (op === "release") {
				this.rotate(s);
				return answer({ ok: true });
			}
			return fail(
				"Phone reconnecting. Wait for status, then inspect the new screen. Do not replay actions.",
			);
		}
		if (!human && op === "status")
			return answer({
				allowed: this.ready && this.session === s && !!this.until,
			});
		if (!human && (!this.ready || !this.until || this.session !== s))
			return fail(denied);
		if (human && op === "connect") {
			if (!this.cable && !this.recovery) {
				this.rotate(s);
				this.note = "";
				void this.start();
			}
			return answer(this.view(s));
		}
		if (
			human &&
			op === "frame" &&
			(!this.ready || this.session !== s || this.pending)
		)
			return answer(this.view(s));
		if (human && op !== "frame" && a.epoch !== this.epoch)
			return fail("Phone control changed. Try again.");
		if (human && op === "disconnect" && this.session === s) {
			this.drop();
			return answer(this.view(s));
		}
		if (human && op === "take" && this.session) {
			this.rotate(s);
			return answer(this.view(s));
		}
		if (!this.ready || !this.cable) return fail("Connect the iPhone first.");
		if (!human && op === "release") {
			this.rotate(s);
			return answer(human ? this.view(s) : { ok: true });
		}
		if (this.session !== s) return fail(denied);
		if (human && this.until && op !== "frame")
			return fail("Take control first.");
		if (human && op === "grant") {
			if (!this.dim) return fail("Wait for a live screen.");
			this.rotate(s, true);
			return answer(this.view(s));
		}
		if (this.pending >= 4) return fail("Phone is busy.");
		const c = this.cable,
			epoch = this.epoch;
		const valid = () => {
			this.check();
			return this.cable === c && epoch === this.epoch && !this.stopped;
		};
		this.pending++;
		const job = this.queue
			.then(async () => {
				if (!valid()) return fail(denied);
				const frame =
					(op === "frame" && human) || (!human && op === "screenshot");
				const cmd: any = { op: frame ? "frame" : op };
				if (!frame) {
					if (["tap", "hold", "swipe"].includes(op)) {
						if (
							!this.dim ||
							(!human && (!this.seen || Date.now() - this.seen > 60000))
						)
							return fail("Request a fresh screenshot first.");
						const { w, h } = this.dim;
						Object.assign(cmd, { w, h });
						for (const k of op === "swipe"
							? ["x", "y", "x2", "y2"]
							: ["x", "y"]) {
							if (
								!Number.isInteger(a[k]) ||
								a[k] < 0 ||
								a[k] >= (k[0] === "x" ? w : h)
							)
								return fail("Use logical screen coordinates.");
							cmd[k] = a[k];
						}
					} else if (["type", "elements", "launch"].includes(op)) {
						if (
							typeof a.app !== "string" ||
							a.app.length > 150 ||
							!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(a.app) ||
							/\.xctrunner$/i.test(a.app)
						)
							return fail("Specify an iOS bundle ID.");
						cmd.app = a.app;
						if (op === "type") {
							if (
								typeof a.text !== "string" ||
								!a.text ||
								Buffer.byteLength(a.text) > 512
							)
								return fail("Expected 1–512 bytes of non-secret text.");
							cmd.text = a.text;
						}
					} else if (op !== "home") return fail("Unknown phone action.");
				}
				this.used = Date.now();
				const r = await c.call(cmd);
				this.touched = Date.now();
				if (!valid()) return fail(denied);
				if (r.error) return fail(r.error);
				if (frame) {
					if (!r.img) return fail("No screen.");
					const { w, h } = r;
					if (w !== this.dim?.w) this.seen = 0;
					this.dim = { w, h };
					if (!human) {
						this.seen = Date.now();
						return answer({ ...r, mime: "image/jpeg" });
					}
					const hash = createHash("sha256").update(r.img).digest("hex");
					return answer({
						...this.view(s),
						hash,
						w,
						h,
						img: a.hash === hash && a.epoch === epoch ? undefined : r.img,
					});
				}
				if (!human && op !== "elements") this.seen = 0;
				return answer(r);
			})
			.catch(() => {
				this.lost(c);
				if (human && op === "frame") return answer(this.view(s));
				return fail(
					this.recovery
						? "Phone reconnecting. The previous action might have run. Check the screen before doing anything else."
						: c.reason,
				);
			});
		this.queue = job.then(() => {});
		try {
			return await job;
		} finally {
			this.pending--;
		}
	}
}
