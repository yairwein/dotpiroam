import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	TOKEN_PROTOCOL,
	type PersonId,
	type SignInId,
} from "@earendil-works/pi-roam/v1";
import {
	Http,
	PublicAddresses,
	Authenticators,
	hashToken,
	matchesHash,
	newToken,
	PageHeadScripts,
	People,
	ServerRuntime,
	type HttpRequest,
	type HttpResponse,
} from "@earendil-works/pi-roam/v1/server";
import {
	SignIns,
	SignInProviders,
	RelayedIdentities,
	type SignInRoute,
} from "@earendil-works/pi-roam/v1/server/sign-in";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { keys } from "./plugin.ts";
import { Ceremonies, origin } from "./ceremony.ts";
import { base, page, css } from "./page.ts";
import {
	appTarget,
	pageKite,
	protectedRequest,
	relayName,
	routePolicy,
} from "./required.ts";
const name = "passkey";
const messages = keys.messages({
	en: { title: "Passkey" },
	de: { title: "Passkey" },
});
const idle = 8 * 3600000,
	lifetime = 7 * 86400000;
const secretName = "__Host-wein-session",
	nonceName = "__Host-wein-ceremony";
const suffix = ".wein-passkey";
const cookie = (name: string, x: string, seconds: number) =>
	`${name}=${x}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}`;
function getCookie(r: HttpRequest, name: string) {
	const prefix = name + "=";
	const values = (r.headers.get("cookie") ?? "")
		.split(";")
		.map((s) => s.trim())
		.filter((s) => s.startsWith(prefix));
	return values.length === 1 ? values[0]!.slice(prefix.length) : "";
}
function marker(r: HttpRequest) {
	const auth = r.headers.get("authorization");
	if (auth) return /^Bearer (\S+)$/i.exec(auth)?.[1];
	return r.headers
		.get("sec-websocket-protocol")
		?.split(",")
		.map((p) => p.trim())
		.find((p) => p.startsWith(TOKEN_PROTOCOL))
		?.slice(TOKEN_PROTOCOL.length);
}
const noCache = {
	"Cache-Control": "no-store",
	"Referrer-Policy": "no-referrer",
	"X-Frame-Options": "DENY",
};
const refuse = (status = 403): HttpResponse => ({
	kind: "error",
	status,
	headers: noCache,
});
const allowed = (r: HttpRequest) =>
	r.origin === origin &&
	(protectedRequest(r) || r.provenance.kind === "remote") &&
	!r.framer;
const same = (r: HttpRequest) =>
	allowed(r) && r.headers.get("origin") === origin;
type Session = {
	keyRef: string;
	subject: string;
	signIn: SignInId;
	person: PersonId;
	hash: string;
	token: string;
	created: number;
	last: number;
};
const expired = (s: Session) =>
	Date.now() - s.last >= idle || Date.now() - s.created >= lifetime;
// The UI marker conveys no authority. Pi's actual token stays in the server's memory only.
export default defineFacet((host) => {
	contribute(host, keys.id("provider"), (self) => {
		const runtime = self.registry(ServerRuntime),
			signIns = self.get(SignIns, {}),
			people = self.get(People, {});
		const sessions = new Map<string, Session>();
		let db: Ceremonies | undefined;
		async function revoke(s: Session) {
			runtime.value.closeLinks(s.signIn);
			await signIns.revoke(
				{ person: s.person, signIn: s.signIn },
				BACKGROUND_CONTEXT,
			);
			sessions.delete(s.signIn + suffix);
		}
		function retire(s: Session) {
			s.last = 0;
			void revoke(s).catch(() => {});
		}
		self.open(
			async () => {
				const directory = join(runtime.value.dataDir, "wein.passkeys");
				await mkdir(directory, { recursive: true, mode: 0o700 });
				db = new Ceremonies(directory);
				return setInterval(() => {
					for (const s of sessions.values()) if (expired(s)) retire(s);
				}, 5000);
			},
			(timer) => {
				clearInterval(timer);
				db = undefined;
				for (const s of sessions.values()) retire(s);
				sessions.clear();
			},
		);
		// A browser must prove possession of its session cookie even for URL-token requests.
		function sessionFor(r: HttpRequest) {
			const secret = getCookie(r, secretName);
			if (!secret || !db) return;
			for (const s of sessions.values())
				if (!expired(s) && matchesHash(secret, s.hash)) return s;
		}
		// Mandatory in the relay path: pi.sign-in refuses all other bearer identities before HTTP or
		// WebSocket admission. Only Pi's path-scoped file/terminal tickets for THIS session may match.
		self.contribute(RelayedIdentities, {
			relay: relayName,
			route: "wein-passkeys-transport",
			leave: base,
			joined: async () => {
				throw Error("Remote invites disabled");
			},
			identityOf(r) {
				if (
					!protectedRequest(r) ||
					!r.query.has("pi-roam-token") ||
					routePolicy(r.path) !== "other" ||
					r.path === "/chord"
				)
					return;
				const current = sessionFor(r);
				return current
					? { kind: "admission", provider: name, subject: current.subject }
					: undefined;
			},
		});
		self.contribute(PublicAddresses, { kind: "host", origin });
		self.contribute(Http, {
			relays: [pageKite],
			wraps: [
				{
					name: "wein.passkeys.policy",
					scope: "all",
					phase: "headers",
					wrap: async (r, next, ctx) => {
						if (!protectedRequest(r)) return next(r);
						const route = routePolicy(r.path);
						if (route === "deny") return refuse();
						const s = sessionFor(r);
						if (
							ctx.principal &&
							(ctx.principal.kind !== "person" ||
								!s ||
								ctx.principal.signIn !== s.signIn)
						)
							return refuse(401);
						if (
							route === "app" &&
							(r.method === "GET" || r.method === "HEAD")
						) {
							const target = appTarget(r.path + "?" + r.query.toString());
							if (!s) {
								const to =
									base +
									(target === "/" ? "" : "?next=" + encodeURIComponent(target));
								return { kind: "redirect", to, headers: noCache };
							}
							if (/^\/coding(?:\/|$)/i.test(r.path))
								return { kind: "redirect", to: target, headers: noCache };
						}
						return next(r);
					},
				},
			],
		});
		self.contribute(Authenticators, async (r, ctx) => {
			const tag = marker(r);
			if (!tag?.endsWith(suffix) || !allowed(r)) return;
			if (r.headers.has("origin") && !same(r)) return;
			if (r.headers.has("sec-websocket-protocol") && !same(r)) return;
			if (r.method !== "GET" && !same(r)) return;
			const s = sessions.get(tag);
			if (!s || !matchesHash(getCookie(r, secretName), s.hash)) return;
			if (expired(s)) {
				retire(s);
				return;
			}
			// Native sign-out refuses a different authenticator's principal. Revoke here; native UI treats 401 as signed out.
			if (r.method === "POST" && r.path === SIGN_OUT_PATH) {
				s.last = 0;
				await revoke(s);
				return;
			}
			const principal = await signIns.verify(s.token, ctx);
			if (
				!principal ||
				principal.kind !== "person" ||
				principal.person !== s.person ||
				principal.signIn !== s.signIn ||
				expired(s) ||
				!db
			) {
				retire(s);
				return;
			}
			return principal;
		});
		// No synthetic keepalive. Only trusted human input in a visible passkey tab resets idle time.
		self.contribute(PageHeadScripts, {
			when: "always",
			source: `(()=>{if(location.origin!==${JSON.stringify(origin)})return;const key=${JSON.stringify(SIGN_IN_STORAGE)},tag=localStorage.getItem(key);if(!tag?.endsWith('${suffix}')){const q=new URLSearchParams(location.search),keep=new URLSearchParams();for(const k of ['app','view','from','modal'])if(q.has(k))keep.set(k,q.get(k));const target=location.pathname+(keep.size?'?'+keep:'');location.replace('${base}?next='+encodeURIComponent(target));return;}let last=0;function active(e){if(!e.isTrusted||document.hidden||Date.now()-last<30000||localStorage.getItem(key)!==tag)return;last=Date.now();fetch('${base}activity',{method:'POST',headers:{Authorization:'Bearer '+tag,'Content-Type':'application/json'},body:'{}',redirect:'error'}).catch(()=>{});}for(const name of ['pointerdown','keydown','wheel','touchstart'])window.addEventListener(name,active,{capture:true,passive:true});})();`,
		});
		const post =
			(
				action: "begin" | "finish" | "activity" | "logout" | "list" | "rename",
			): SignInRoute =>
			async (r, ctx) => {
				if (
					!same(r) ||
					!db ||
					r.headers.get("content-type")?.split(";")[0] !== "application/json"
				)
					return refuse();
				try {
					const me = ctx.principal;
					if (action === "activity" || action === "logout") {
						const s = sessions.get(marker(r) ?? "");
						if (
							!s ||
							expired(s) ||
							me?.kind !== "person" ||
							me.signIn !== s.signIn ||
							me.person !== s.person ||
							!matchesHash(getCookie(r, secretName), s.hash)
						)
							return refuse();
						if (action === "activity") {
							s.last = Date.now();
							return { kind: "json", value: { ok: true }, headers: noCache };
						}
						s.last = 0;
						await revoke(s);
						return {
							kind: "json",
							value: { ok: true },
							headers: { ...noCache, "Set-Cookie": cookie(secretName, "", 0) },
						};
					}
					const body = (await r.json(65536)) as any;
					const mode = body?.mode;
					const owner = await people.owner({}, ctx);
					const ownerSession =
						me?.kind === "person" &&
						me.person === owner.person &&
						me.signIn &&
						r.headers.has("authorization")
							? me.signIn
							: "";
					if (action === "list" || action === "rename") {
						if (!ownerSession) return refuse();
						if (action === "rename")
							await db.rename(owner.person, body.target, body.label);
						const session = sessions.get(marker(r) ?? "");
						return {
							kind: "json",
							value: {
								keys: await db.list(owner.person),
								current: session?.keyRef ?? "",
							},
							headers: noCache,
						};
					}
					if (
						!["register", "other", "local", "test", "login", "remove"].includes(
							mode,
						)
					)
						return refuse();
					const management = mode !== "login" && mode !== "test";
					if (management && !ownerSession) return refuse();
					if (mode === "login" && r.headers.has("authorization"))
						return refuse(409);
					const binding = management ? ownerSession : "";
					if (action === "begin") {
						const { id, options } = await db.begin(mode, owner.person, {
							label: body.label,
							target: body.target,
							session: binding,
						});
						return {
							kind: "json",
							value: JSON.parse(JSON.stringify(options)),
							headers: { ...noCache, "Set-Cookie": cookie(nonceName, id, 120) },
						};
					}
					const proof = await db.finish(
						getCookie(r, nonceName),
						mode,
						owner.person,
						body.response,
						binding,
					);
					if (proof.removed) {
						for (const session of sessions.values())
							if (session.keyRef === proof.removed) retire(session);
					}
					const cleared = cookie(nonceName, "", 0);
					if (mode !== "login")
						return {
							kind: "json",
							value: { ok: true },
							headers: { ...noCache, "Set-Cookie": cleared },
						};
					const subject = newToken();
					const issued = await signIns.issue(
						{
							person: owner.person,
							name: owner.name,
							provider: name,
							subject,
							label: "Passkey · " + proof.label,
							kind: "browser",
						},
						ctx,
					);
					const secret = newToken(),
						tag = issued.signIn + suffix,
						now = Date.now();
					const prior = getCookie(r, secretName);
					if (prior)
						for (const s of sessions.values())
							if (matchesHash(prior, s.hash)) retire(s);
					sessions.set(tag, {
						...issued,
						keyRef: proof.ref,
						subject,
						person: owner.person,
						hash: hashToken(secret),
						last: now,
						created: now,
					});
					// A revocation might have committed while Pi was issuing the sign-in.
					try {
						if (
							!(await db.list(owner.person)).some((k) => k.ref === proof.ref) ||
							!sessions.has(tag)
						)
							throw Error("Retired");
					} catch {
						const s = sessions.get(tag);
						if (s) retire(s);
						return refuse();
					}
					return {
						kind: "json",
						value: { marker: tag },
						headers: {
							...noCache,
							"Set-Cookie": [
								cleared,
								cookie(secretName, secret, lifetime / 1000),
							],
						},
					};
				} catch {
					return refuse();
				}
			};
		const style = Buffer.from(css);
		self.contribute(SignInProviders, {
			name,
			title: messages.message("title"),
			routes: {
				"GET /": async (r) =>
					allowed(r)
						? {
								kind: "html",
								body: page(
									r.nonce,
									SIGN_IN_STORAGE,
									protectedRequest(r)
										? (sessionFor(r)?.signIn ?? null)
										: undefined,
									r.query.has("next")
										? appTarget(r.query.get("next") ?? "/")
										: undefined,
								),
								headers: noCache,
							}
						: refuse(404),
				"GET /style.css": async () => ({
					kind: "bytes",
					mime: "text/css",
					size: style.length,
					read: async (offset, length) =>
						style.subarray(offset, offset + length),
				}),
				"POST /list": post("list"),
				"POST /rename": post("rename"),
				"POST /begin": post("begin"),
				"POST /finish": post("finish"),
				"POST /activity": post("activity"),
				"POST /logout": post("logout"),
			},
		});
	});
});
