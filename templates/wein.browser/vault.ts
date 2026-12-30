// Client-side encryption. Only ciphertext and the display name go to the vault.
const encode = (b: Uint8Array) => {
	let s = "";
	for (let i = 0; i < b.length; i += 16384)
		s += String.fromCharCode(...b.subarray(i, i + 16384));
	return btoa(s);
};
const decode = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
const bytes = (s: string) => new TextEncoder().encode(s);
async function key(secret: string, salt: Uint8Array) {
	const k = await crypto.subtle.importKey(
		"raw",
		bytes(secret),
		"PBKDF2",
		false,
		["deriveKey"],
	);
	return crypto.subtle.deriveKey(
		{ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
		k,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}
export async function unlockLegacy(blob: string, name: string, password: string) {
	const [v, s, i, c] = blob.split(".");
	if (v !== "v1" || !s || !i || !c) throw Error("Invalid envelope");
	const plain = await crypto.subtle.decrypt(
		{
			name: "AES-GCM",
			iv: decode(i),
			additionalData: bytes("pi-browser/1/" + name),
		},
		await key(password, decode(s)),
		decode(c),
	);
	return JSON.parse(new TextDecoder().decode(plain));
}

// Use the login provider's non-session-changing assertion ceremony. Only the
// public assertion goes to Pi; never send or log client extension results.
export async function profileKey(name: string, blob: string | undefined) {
	if (!window.isSecureContext || !window.PublicKeyCredential?.parseRequestOptionsFromJSON)
		throw Error('Open Pi at its HTTPS passkey sign-in address in a current browser.');
	async function verify(step: 'begin' | 'finish', response?: unknown) {
		const headers = new Headers({'Content-Type': 'application/json'});
		const r = await fetch('/_pi-roam/sign-in/passkey/' + step, {
			method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store', headers,
			body: JSON.stringify({ mode: 'test', response }),
		});
		if (!r.ok) throw Error('Pi could not verify your login passkey. Try again.');
		return r.json();
	}
	const parts = blob?.split('.');
	if (parts && (parts.length !== 5 || parts[0] !== 'v2')) throw Error('Invalid profile.');
	const salt = parts ? decode(parts[2]) : crypto.getRandomValues(new Uint8Array(32));
	const options = PublicKeyCredential.parseRequestOptionsFromJSON(await verify('begin'));
	if (!options.rpId || location.hostname !== options.rpId) throw Error('Use the Pi passkey sign-in address.');
	options.userVerification = 'required';
	// Same discoverable credential selection as login, including for updates.
	// Check the saved credential ID after selection, not via a picker filter.
	const first = await crypto.subtle.digest('SHA-256', bytes('pi-browser/v2/' + name + '/' + encode(salt)));
	options.extensions = { ...options.extensions, prf: { eval: { first } } } as AuthenticationExtensionsClientInputs;
	const credential = await navigator.credentials.get({publicKey: options}) as PublicKeyCredential | null;
	if (!credential) throw Error('Passkey verification cancelled.');
	const id = encode(new Uint8Array(credential.rawId));
	if (parts && id !== parts[1]) throw Error('Choose the passkey used to save this profile.');
	const ext = credential.getClientExtensionResults() as {prf?: {results?: {first?: ArrayBuffer}}};
	const secret = ext.prf?.results?.first;
	if (secret?.byteLength !== 32) throw Error('This passkey or browser does not support WebAuthn PRF. No profile was changed.');
	try {
		const {response, type, rawId, id: publicId} = credential.toJSON();
		const proof = await verify('finish', {id: publicId, rawId, type, response, clientExtensionResults: {}});
		if (proof.ok !== true) throw Error('Passkey verification failed.');
		const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt','decrypt']);
		const header = ['v2', id, encode(salt)].join('.');
		const additionalData = bytes('pi-browser/' + name + '/' + header);
		return {
			async seal(state: unknown) {
				const iv = crypto.getRandomValues(new Uint8Array(12));
				const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData},key,bytes(JSON.stringify(state)));
				return [header,encode(iv),encode(new Uint8Array(cipher))].join('.');
			},
			async open() {
				if (!parts) throw Error('Missing profile.');
				const plain = await crypto.subtle.decrypt({name:'AES-GCM', iv:decode(parts[3]), additionalData},key,decode(parts[4]));
				return JSON.parse(new TextDecoder().decode(plain));
			},
		};
	} finally { new Uint8Array(secret).fill(0); }
}
