// PageKite forwards this single HTTPS service to Pi's loopback listener. The routing headers
// identify the transport only. They NEVER establish a user/session/identity.
import type { HttpRequest, HttpRelay } from "@earendil-works/pi-roam/v1/server";
import { origin, rpID } from "./ceremony.ts";
import { base } from "./page.ts";
export const relayName = "wein.passkeys.pagekite";
export const pageKite: HttpRelay = {
	name: relayName,
	verify(req) {
		const h = req.headers;
		if (
			h.get("host") !== "127.0.0.1:REPLACE_PORT" ||
			h.get("x-old-host")?.toLowerCase() !== rpID ||
			h.get("x-forwarded-proto") !== "https" ||
			h.get("x-pagekite-port") !== "443" ||
			!h.has("x-forwarded-for")
		)
			return;
		return { origin };
	},
};
export const protectedRequest = (r: HttpRequest) =>
	r.provenance.kind === "relayed" &&
	r.provenance.relay === relayName &&
	r.origin === origin;
export function routePolicy(path: string) {
	let decoded: string;
	try {
		decoded = decodeURIComponent(path).replace(/\/{2,}/g, "/");
	} catch {
		return "deny";
	}
	if (path.startsWith(base)) return "passkey";
	if (/^\/coding(?:\/|$)/i.test(decoded)) return "app";
	if (/^\/(?:_pi-roam|_p4)\/(?:invite|sign-in)(?:\/|$)/.test(decoded))
		return "deny";
	if (
		/^\/(?:-(?:\/.*)?|w\/[^/]+(?:\/.*)?|at\/w\/[^/]+(?:\/.*)?)?$/.test(decoded)
	)
		return "app";
	return "other";
}

// Pi's home app is selected by query, not a path. Support a short Coding bookmark
// and keep only Pi navigation fields (never forward tickets or arbitrary URLs).
export function appTarget(raw: string): string {
	if (
		!raw.startsWith("/") ||
		raw.startsWith("//") ||
		/[\\\x00-\x1f\x7f]/.test(raw) ||
		raw.length > 4096
	)
		return "/";
	const u = new URL(raw, origin);
	if (u.origin !== origin || routePolicy(u.pathname) !== "app") return "/";
	const coding = /^\/coding(?:\/|$)/i.test(u.pathname);
	const path = coding
		? u.pathname.length > 8
			? "/-/" + u.pathname.slice(8)
			: "/"
		: u.pathname;
	if (path.startsWith("//")) return "/";
	const q = new URLSearchParams();
	if (coding) q.set("app", "pi.coding.app");
	for (const key of ["app", "view", "from", "modal"]) {
		if (coding && key !== "modal") continue;
		const value = u.searchParams.get(key);
		if (value && value.length <= 1024) q.set(key, value);
	}
	return path + (q.size ? "?" + q.toString() : "");
}
