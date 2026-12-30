import {
	generateRegistrationOptions,
	verifyRegistrationResponse,
	generateAuthenticationOptions,
	verifyAuthenticationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { randomBytes } from "node:crypto";
import {
	readFile,
	writeFile,
	rename,
	link,
	unlink,
	stat,
} from "node:fs/promises";
import { join } from "node:path";
export const rpID = "example.invalid";
export const origin = "https://" + rpID;
const expected = {
	expectedOrigin: origin,
	expectedRPID: rpID,
	requireUserVerification: true,
};
type RecordKey = {
	id: string;
	publicKey: string;
	counter: number;
	person: string;
	handle: string;
	label: string;
	created: number;
	lastUsed: number | null;
};
type Mode = "register" | "other" | "login" | "test" | "local" | "remove";
type Details = { label?: string; target?: string; session?: string };
type Pending = {
	challenge: string;
	expires: number;
	person: string;
	handle: string;
	mode: Mode;
	label: string;
	target: string;
	session: string;
	allowed?: string[];
};
const MAX_KEYS = 20;
function labelOf(value: unknown) {
	if (
		typeof value !== "string" ||
		!value.trim() ||
		value.trim().length > 48 ||
		/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
	)
		throw Error("Invalid name");
	return value.trim();
}
function checkLabel(records: RecordKey[], label: string) {
	if (records.some((k) => k.label.toLowerCase() === label.toLowerCase()))
		throw Error("Name already used");
}
export class Ceremonies {
	private pending = new Map<string, Pending>();
	private path: string;
	private chain: Promise<void> = Promise.resolve();
	constructor(privateDir: string) {
		this.path = join(privateDir, "owner.json");
	}
	private serialize<T>(work: () => Promise<T>) {
		const task = this.chain.then(work);
		this.chain = task.then(
			() => {},
			() => {},
		);
		return task;
	}
	// Read the original single-key format without changing it. Upgrade only on a successful write.
	private async read(person: string): Promise<RecordKey[]> {
		let raw: string;
		try {
			raw = await readFile(this.path, "utf8");
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
			throw e;
		}
		const data = JSON.parse(raw);
		const keys: RecordKey[] =
			data.version === 2
				? data.keys
				: [
						{
							...data,
							label: "Original passkey",
							created: Math.floor((await stat(this.path)).birthtimeMs),
							lastUsed: null,
						},
					];
		if (
			!Array.isArray(keys) ||
			!keys.length ||
			keys.some(
				(k) =>
					!k.id ||
					!k.publicKey ||
					!k.handle ||
					!k.label ||
					k.person !== person ||
					!Number.isSafeInteger(k.counter),
			) ||
			new Set(keys.map((k) => k.id)).size !== keys.length ||
			new Set(keys.map((k) => k.handle)).size !== keys.length
		)
			throw Error("Invalid credential store");
		return keys;
	}
	async list(person: string) {
		const keys = await this.read(person);
		return keys.map(({ handle, label, created, lastUsed }) => ({
			ref: handle,
			label,
			created,
			lastUsed,
		}));
	}
	private async store(keys: RecordKey[], first = false) {
		const tmp = this.path + "." + randomBytes(16).toString("hex");
		await writeFile(tmp, JSON.stringify({ version: 2, keys }), {
			mode: 0o600,
			flag: "wx",
		});
		try {
			if (first) await link(tmp, this.path);
			else await rename(tmp, this.path);
		} finally {
			await unlink(tmp).catch(() => {});
		}
	}
	rename(person: string, target: string, value: string) {
		return this.serialize(async () => {
			const keys = await this.read(person),
				key = keys.find((k) => k.handle === target);
			if (!key) throw Error("Unknown key");
			const label = labelOf(value);
			checkLabel(
				keys.filter((k) => k !== key),
				label,
			);
			key.label = label;
			await this.store(keys);
		});
	}
	async begin(mode: Mode, person: string, details: Details = {}) {
		for (const [id, x] of this.pending)
			if (x.expires < Date.now()) this.pending.delete(id);
		if (this.pending.size >= 256) throw Error("Busy");
		const keys = await this.read(person);
		const registering = mode === "register" || mode === "other";
		const label = registering ? labelOf(details.label) : "";
		const target = details.target ?? "";
		if (registering) {
			if (keys.length >= MAX_KEYS) throw Error("Limit reached");
			checkLabel(keys, label);
		}
		if (
			mode === "remove" &&
			(keys.length < 2 || !keys.some((k) => k.handle === target))
		)
			throw Error("Cannot remove this key");
		const candidates =
			mode === "remove"
				? keys.filter((k) => k.handle !== target)
				: mode === "local" && target
					? keys.filter((k) => k.handle === target)
					: keys;
		const named = mode === "local" || mode === "remove";
		if (named && !candidates.length) throw Error("No matching credential");
		// A distinct discoverable handle per passkey avoids replacing an existing synced credential for this RP.
		const handle = randomBytes(32);
		const options = registering
			? await generateRegistrationOptions({
					rpName: "Pi Roam · host",
					rpID,
					userID: new Uint8Array(handle),
					userName: label + " · " + rpID,
					userDisplayName: label,
					attestationType: "none",
					timeout: 90000,
					authenticatorSelection: {
						authenticatorAttachment:
							mode === "register" ? "platform" : "cross-platform",
						residentKey: "required",
						userVerification: "required",
					},
				})
			: await generateAuthenticationOptions({
					rpID,
					timeout: 90000,
					userVerification: "required",
					...(named
						? {
								allowCredentials: candidates.map((k) => ({
									id: k.id,
									...(mode === "local" ? { transports: ["internal"] } : {}),
								})),
							}
						: {}),
				});
		const id = randomBytes(32).toString("base64url");
		this.pending.set(id, {
			challenge: options.challenge,
			expires: Date.now() + 120000,
			person,
			handle: handle.toString("base64url"),
			mode,
			label,
			target,
			session: details.session ?? "",
			...(named ? { allowed: candidates.map((k) => k.id) } : {}),
		});
		return { id, options };
	}
	async finish(
		id: string,
		mode: Mode,
		person: string,
		response: RegistrationResponseJSON | AuthenticationResponseJSON,
		session = "",
	) {
		const x = this.pending.get(id);
		this.pending.delete(id);
		if (
			!x ||
			x.mode !== mode ||
			x.person !== person ||
			x.session !== session ||
			Date.now() >= x.expires
		)
			throw Error("Challenge expired");
		return this.serialize(async () => {
			const keys = await this.read(person);
			if (mode === "register" || mode === "other") {
				if (keys.length >= MAX_KEYS) throw Error("Limit reached");
				checkLabel(keys, x.label);
				const reg = await verifyRegistrationResponse({
					...expected,
					expectedChallenge: x.challenge,
					response: response as RegistrationResponseJSON,
				});
				if (!reg.verified || !reg.registrationInfo.userVerified)
					throw Error("Not verified");
				const { credential } = reg.registrationInfo;
				if (keys.some((k) => k.id === credential.id || k.handle === x.handle))
					throw Error("Duplicate key");
				const record = {
					person,
					id: credential.id,
					publicKey: Buffer.from(credential.publicKey).toString("base64url"),
					counter: credential.counter,
					handle: x.handle,
					label: x.label,
					created: Date.now(),
					lastUsed: null,
				};
				await this.store([...keys, record], !keys.length);
				return { ref: record.handle, label: record.label, removed: "" };
			}
			const assertion = response as AuthenticationResponseJSON;
			const key = keys.find((k) => k.id === assertion.id);
			if (
				!key ||
				(x.allowed && !x.allowed.includes(key.id)) ||
				(assertion.response.userHandle !== key.handle &&
					!(x.allowed && assertion.response.userHandle == null))
			)
				throw Error("Wrong credential");
			const auth = await verifyAuthenticationResponse({
				...expected,
				expectedChallenge: x.challenge,
				response: assertion,
				credential: {
					id: key.id,
					counter: key.counter,
					publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")),
				},
			});
			if (!auth.verified || !auth.authenticationInfo.userVerified)
				throw Error("Not verified");
			key.counter = auth.authenticationInfo.newCounter;
			key.lastUsed = Date.now();
			if (mode === "remove") {
				if (
					keys.length < 2 ||
					key.handle === x.target ||
					!keys.some((k) => k.handle === x.target)
				)
					throw Error("Cannot remove this key");
				await this.store(keys.filter((k) => k.handle !== x.target));
			} else await this.store(keys);
			return {
				ref: key.handle,
				label: key.label,
				removed: mode === "remove" ? x.target : "",
			};
		});
	}
}
