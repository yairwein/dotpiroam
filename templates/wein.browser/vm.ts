import { createHash, randomBytes } from "node:crypto";
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
const home = homedir(),
	bundle = join(home, ".local/share/pi-panel"),
	cli = join(home, ".local/bin/container"),
	netdir = join(home, "REPLACE_NETWORK_DIR");
const run = (...args: string[]) =>
	promisify(execFile)(cli, args, { cwd: "/", timeout: 24000 });
export class VM {
	id = "pi-view-" + randomBytes(10).toString("hex");
	children: ChildProcess[] = [];
	proc?: ChildProcess;
	dead = false;
	waiting?: { resolve: (x: any) => void; reject: (x: Error) => void };
	response = "";
	async start(engine: string, state?: unknown) {
		const blood = join(home, ".local/share/pi-blood/blood-browser");
		const tar = join(bundle, "playwright.tgz");
		for (const [path, sum] of [
			[tar, "REPLACE_SHA256"],
			...(engine === "blood"
				? [
						[
							blood,
							"REPLACE_SHA256",
						],
					]
				: []),
		])
			if (
				createHash("sha256")
					.update(await readFile(path!))
					.digest("hex") !== sum
			)
				throw Error("Invalid browser package");
		const box = this.id;
		for (const args of [
			[
				"run",
				"--rm",
				"-d",
				"--network",
				"none",
				"--cap-drop",
				"NET_RAW",
				"--cap-add",
				"NET_ADMIN",
				"--cpus",
				engine === "blood" ? "1" : "2",
				"--memory",
				engine === "blood" ? "900M" : "1536M",
				"--name",
				box,
				"--entrypoint",
				"/bin/sleep",
				"mcr.microsoft.com/playwright:v1.66.1-noble",
				"14400",
			],
			["cp", join(netdir, "guest-arm64"), box + ":/opt/docknet"],
			["cp", tar, box + ":/opt/package.tgz"],
			["cp", join(bundle, "guest.cjs"), box + ":/opt/guest.cjs"],
			...(engine === "blood" ? [["cp", blood, box + ":/opt/blood"]] : []),
			[
				"exec",
				box,
				"sh",
				"-ec",
				`cd /opt;tar xzf package.tgz;chmod 644 guest.cjs;chmod 755 docknet${engine === "blood" ? " blood" : ""}`,
			],
		]) {
			if (this.dead) throw Error("closed");
			await run(...args);
		}
		if (this.dead) throw Error("closed");
		const relay = spawn(join(netdir, "relay"), [], {
			env: { GOMAXPROCS: "2" },
			stdio: ["pipe", "pipe", "ignore"],
		});
		const guest = spawn(cli, ["exec", "-i", box, "/opt/docknet"], {
			stdio: ["pipe", "pipe", "ignore"],
		});
		for (const p of [relay, guest]) this.follow(p);
		relay.stdout.pipe(guest.stdin);
		guest.stdout.pipe(relay.stdin);
		await run(
			"exec",
			box,
			"sh",
			"-c",
			`for i in $(seq 1 50);do grep -q '^docknet[[:space:]]*00000000' /proc/net/route && exit 0; sleep .1;done;exit 1`,
		);
		if (this.dead) throw Error("closed");
		const proc = spawn(
			cli,
			[
				"exec",
				"-i",
				"-u",
				"pwuser",
				"-w",
				"/tmp",
				"-e",
				"HOME=/home/pwuser",
				"-e",
				"PLAYWRIGHT_BROWSERS_PATH=/ms-playwright",
				box,
				"/usr/local/bin/node",
				"/opt/guest.cjs",
				engine,
			],
			{ stdio: ["pipe", "pipe", "ignore"] },
		);
		this.proc = proc;
		this.follow(proc);
		proc.stdout.setEncoding("utf8");
		proc.stdout.on("data", (part: string) => {
			this.response += part;
			if (this.response.length > 5_000_000 || !this.waiting) {
				void this.stop();
				return;
			}
			if (!this.response.includes("\n")) return;
			try {
				const value = JSON.parse(this.response);
				this.response = "";
				this.waiting.resolve(value);
				this.waiting = undefined;
			} catch {
				void this.stop();
			}
		});
		const r = await this.call({ op: "init", state });
		if (!r?.opened) throw Error("Cannot launch");
	}
	follow(p: ChildProcess) {
		this.children.push(p);
		for (const em of [p, p.stdin, p.stdout])
			em?.on("error", () => {
				void this.stop();
			});
		p.on("close", () => {
			void this.stop();
		});
	}
	async call(payload: any): Promise<any> {
		if (this.waiting || !this.proc?.stdin || this.dead)
			throw Error("Not ready");
		const handle = setTimeout(() => void this.stop(), 26000);
		try {
			return await new Promise((resolve, reject) => {
				this.waiting = { resolve, reject };
				this.proc!.stdin!.write(JSON.stringify(payload) + "\n");
			});
		} finally {
			clearTimeout(handle);
		}
	}
	async stop() {
		if (this.dead) return;
		this.dead = true;
		this.waiting?.reject(Error("Closed"));
		this.waiting = undefined;
		for (const p of this.children) {
			p.stdin?.end();
			p.kill();
		}
		await run("delete", "--force", this.id).catch(() => {});
	}
}
