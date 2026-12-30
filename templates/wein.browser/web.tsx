import {
	defineFacet,
	Translations,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import {
	appView,
	type AppProps,
	CheckRow,
	OpenInNewIcon,
	PublicIcon,
	plugin,
	useAction,
	useHeld,
	useLinks,
	useMe,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import {
	SessionParts,
	sidePart,
	type SidePartProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	mac,
	Panel,
	BrowserApp,
	messages,
	switches,
	BrowserKind,
} from "./contract.ts";
import { profileKey, unlockLegacy } from "./vault.ts";
import css from "./panel.module.css";
const token = plugin("wein.browser").sidePart<undefined>("pane");
function Pane({ session, conversation }: SidePartProps<undefined>) {
	const loc = useConversationLocation(session, conversation);
	if (loc.kind !== "ready" || loc.chosen?.machine !== mac)
		return (
			<div className={css.explain}>
				Browser is available in host sessions.
			</div>
		);
	return <Screen key={session} session={session} />;
}
function App({ focus }: AppProps) {
	if (focus?.kind !== "workspace") return null;
	return (
		<Screen
			session={focus.workspace as SessionId}
			key={focus.workspace}
			popup
		/>
	);
}
function Screen({
	session,
	popup = false,
}: {
	session: SessionId;
	popup?: boolean;
}) {
	const me = useMe();
	const hold = useHeld(Panel, { session }, []);
	const held = hold.kind === "ready" ? hold.held.plain : undefined;
	const { overlap } = useAction(held);
	const call = useCallback(
		async (a: any) => {
			if (!held) throw Error("Disconnected.");
			const r = await overlap((ctx) =>
				held.ask({ data: JSON.stringify(a) }, ctx),
			);
			if (r.kind !== "done") throw Error("Connection lost.");
			const v = JSON.parse(r.value);
			if (v.error) throw Error(v.error);
			return v;
		},
		[held, overlap],
	);
	// A fresh pop-out can mount before Pi has identified the signed-in person.
	if (me == null || hold.kind === "loading")
		return (
			<div className={css.explain} role="status">
				Connecting…
			</div>
		);
	if (me.kind !== "person" || !me.owner || !held)
		return (
			<div className={css.explain}>
				Only the Pi owner can view this browser.
			</div>
		);
	return <Viewer session={session} popup={popup} call={call} />;
}
type Frame = {
	profile?: string;
	savedAt?: number;
	engine: string;
	mode: string;
	epoch: string;
	auto: boolean;
	expires: number;
	img?: string;
	hash?: string;
	mime?: string;
	origin?: string;
	tabs?: string[];
	tab?: number;
};
type Call = (a: any) => Promise<any>;
function Viewer({
	session,
	popup,
	call,
}: {
	session: SessionId;
	popup: boolean;
	call: Call;
}) {
	const links = useLinks(),
		root = useRef<HTMLDivElement>(null),
		screen = useRef<HTMLImageElement>(null),
		addr = useRef<HTMLInputElement>(null);
	const [view, show] = useState<Frame | null>(null),
		[init, ready] = useState(false),
		[busy, lock] = useState(""),
		[error, problem] = useState(""),
		[note, notice] = useState(""),
		[engine, choose] = useState("blood"),
		[zoom, enlarge] = useState(false),
		[dialog, menu] = useState(""),
		[name, setName] = useState(""),
		[names, list] = useState<string[]>([]),
		[typing, type] = useState(false);
	const last = useRef<Frame | null>(null),
		gen = useRef(0),
		wake = useRef(() => {}),
		queue = useRef(Promise.resolve()),
		control = useRef(false);
	const send = useRef(call);
	send.current = call;
	const set = (v: Frame | null) => {
		last.current = v;
		show(v);
		ready(true);
	};
	const mine = view?.mode === "owner";
	const [online, status] = useState(true);
	useEffect(() => {
		let cancel = false,
			fetching = false,
			timer = 0;
		async function poll() {
			if (cancel || fetching) return;
			window.clearTimeout(timer);
			const turn = gen.current;
			let delay = 950;
			try {
				if (
					document.hidden ||
					!root.current?.getClientRects().length ||
					control.current
				)
					return;
				fetching = true;
				const prev = last.current;
				const r = await send.current({
					op: "frame",
					epoch: prev?.epoch,
					hash: prev?.hash,
				});
				if (cancel || turn !== gen.current) return;
				status(true);
				if (r.busy) {
					delay = 240;
					return;
				}
				if (r.closed) {
					if (prev) {
						notice("Browser ended.");
						menu("");
						type(false);
						setName("");
					}
					set(null);
					delay = 1450;
					return;
				}
				if (!r.img && r.hash === prev?.hash) r.img = prev?.img;
				if (
					r.profile !== prev?.profile ||
					r.savedAt !== prev?.savedAt ||
					r.hash !== prev?.hash ||
					r.epoch !== prev?.epoch ||
					r.tab !== prev?.tab ||
					r.origin !== prev?.origin ||
					r.tabs?.length !== prev?.tabs?.length ||
					r.expires !== prev?.expires
				)
					set(r);
				delay = r.mode === "owner" ? 360 : 630;
			} catch {
				if (!cancel) {
					status(false);
					set(null);
				}
				delay = 2200;
			} finally {
				fetching = false;
				if (!cancel) timer = window.setTimeout(poll, delay);
			}
		}
		wake.current = () => void poll();
		void poll();
		document.addEventListener("visibilitychange", poll);
		return () => {
			cancel = true;
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", poll);
		};
	}, []);
	useEffect(() => {
		if (addr.current && document.activeElement !== addr.current)
			addr.current.value = "";
	}, [view?.epoch, view?.origin]);
	function task(label: string, fn: () => Promise<void>) {
		if (control.current) return;
		control.current = true;
		gen.current++;
		lock(label);
		notice("");
		problem("");
		queue.current = queue.current
			.then(fn)
			.catch((e) => problem(e.message || "Could not complete action."))
			.finally(() => {
				control.current = false;
				lock("");
				wake.current();
			});
	}
	function transition(op: string) {
		const epoch = view?.epoch;
		if (
			op === "end" &&
			!confirm(
				view?.profile ? `Save changes to ${view.profile} and close?` : "Close this temporary browser? Unsaved cookies and storage will be discarded.",
			)
		)
			return;
		task(
			op === "start" ? "Starting…" : op === "end" ? (view?.profile ? `Saving ${view.profile}…` : "Closing…") : "Switching…",
			async () => {
				const next = await call({ op, epoch, engine, ...(op === "end" ? {profile: view?.profile} : {}) });
				if (next.saved) notice(`${next.saved} saved and closed.`);
				set(next.closed ? null : next);
				if (next.closed) setName("");
				menu("");
				type(false);
				enlarge(false);
			},
		);
	}
	function input(a: any) {
		if (!mine || control.current || dialog) return;
		const epoch = view?.epoch;
		problem("");
		notice("");
		queue.current = queue.current
			.then(async () => {
				if (epoch !== last.current?.epoch) return;
				await call({ ...a, epoch });
				wake.current();
			})
			.catch((e) => problem(e.message));
	}
	function go() {
		const value = addr.current?.value.trim();
		if (!value) return;
		input({
			op: "goto",
			url: /^https?:\/\//i.test(value) ? value : "https://" + value,
		});
		addr.current!.value = "";
		addr.current?.blur();
	}
	function pop() {
		const href = links.href(
			{ kind: "workspace", workspace: session },
			{ kind: "app", app: BrowserApp },
		);
		const w = window.open(
			"about:blank",
			"_blank",
			"popup=yes,width=1280,height=910,resizable=yes,scrollbars=yes",
		);
		if (!w) {
			problem("Allow pop-ups for this site.");
			return;
		}
		w.opener = null;
		w.location.replace(href);
	}
	function profiles(action: string) {
		task("Opening…", async () => {
			const r = await call({ op: "profiles" });
			list(r.names);
			legacyName("");
			setName(action === "load" ? r.names[0] || "" : view?.profile || "");
			menu(action);
		});
	}
	const secret = useRef<HTMLInputElement>(null);
	const [legacy, legacyName] = useState("");
	const existing = names.find((n) => n.toLowerCase() === name.toLowerCase());
	function vault() {
		const password = secret.current?.value || "";
		const epoch = view?.epoch;
		if (!/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,39}$/.test(name)) {
			problem("Use 1–40 letters, numbers, spaces, _ or - for the profile.");
			return;
		}
		if (
			dialog === "save" &&
			existing &&
			!confirm(
				"Replace this encrypted profile with the current cookies and local storage?",
			)
		)
			return;
		if (secret.current) secret.current.value = "";
		task(dialog === "save" ? "Saving on host…" : "Opening profile…", async () => {
			const saveAs = existing || name;
			if (dialog === "save") {
				const saved = await call({ op: "saveLocal", epoch, name: saveAs, replace: !!existing });
				if (view) set({...view, profile: saved.profile, savedAt: saved.savedAt});
				setName(saveAs);
				notice("Saved on the host. End saves future changes.");
			} else {
				if (!existing) throw Error("Select a saved profile.");
				const { blob, local } = await call({ op: "load", name: existing });
				let state;
				if (!local) {
					if (blob.startsWith("v1.")) {
						if (legacy !== existing || !password) {
							legacyName(existing);
							throw Error("Older profile: enter the original passphrase.");
						}
						state = await unlockLegacy(blob, existing, password);
					} else state = await (await profileKey(existing, blob)).open();
				}
				const r = await call({ op: "start", engine: "chromium", ...(local ? {profile: existing} : {state}) });
				set(r);
				notice("Profile restored. Open the site to continue.");
			}
			menu("");
		});
	}
	const wheel = useRef(0);
	return (
		<div
			ref={root}
			className={css.panel}
			data-browser-panel=""
			data-control={view?.mode || "off"}
		>
			<div className={css.bar}>
				<strong className={css.brand}>
					<PublicIcon />
					{view ? (view.engine === "blood" ? "Blood" : `Chromium · ${view.profile || "Temporary"}`) : "Browser"}
				</strong>
				{view && (
					<span className={css.pill} data-mine={mine}>
						{mine ? "You control" : "Agent access"}
					</span>
				)}
				<span className={css.spacer} />
				{view && (
					<button
						className={css.primary}
						disabled={!!busy}
						data-transfer=""
						onClick={() => transition(mine ? "resume" : "take")}
					>
						{mine ? "Resume agent" : "Take control"}
					</button>
				)}
				{!popup && (
					<button
						title="Open browser in new window"
						aria-label="Open browser in new window"
						onClick={pop}
					>
						<OpenInNewIcon />
					</button>
				)}
				{view && (
					<button
						disabled={!!busy}
						title={view.profile ? `Save ${view.profile} and close` : "Close browser and discard unsaved data"}
						onClick={() => transition("end")}
					>
						End
					</button>
				)}
			</div>
			{(!online || error || note || busy) && (
				<div className={css.banner} role="status">
					{!online ? "Disconnected · reconnecting…" : busy || error || note}
				</div>
			)}
			{dialog ? (
				<form
					className={css.card}
					onSubmit={(e) => {
						e.preventDefault();
						vault();
					}}
				>
					<h2>
						{dialog === "save" ? "Save on host" : "Open a profile"}
					</h2>
					<p>
						Chromium cookies and local storage are saved on the host. Your Pi owner login opens new profiles without another prompt.
					</p>
					{dialog === "load" ? (
						names.length ? (
							<select
								aria-label="Profile"
								value={name}
								onChange={(e) => setName(e.target.value)}
							>
								{names.map((n) => (
									<option key={n}>{n}</option>
								))}
							</select>
						) : (
							<p>
								No saved profiles yet. Start Chromium, sign in, then choose Save
								profile.
							</p>
						)
					) : (
						<input
							aria-label="Profile name"
							value={name}
							placeholder="Profile name"
							onChange={(e) => setName(e.target.value)}
							maxLength={40}
						/>
					)}
					{legacy && legacy === existing && (
						<input key={legacy} type="password" ref={secret} autoComplete="off"
							aria-label="Original profile passphrase" placeholder="Original profile passphrase" required />
					)}
					<div className={css.bar}>
						<button
							disabled={!!busy}
							type="button"
							onClick={() => {
								menu("");
								problem("");
							}}
						>
							Cancel
						</button>
						<span className={css.spacer} />
						{dialog === "load" && !!name && (
							<button
								disabled={!!busy}
								type="button"
								onClick={() => {
									if (confirm("Permanently delete this saved profile?"))
										task("Deleting…", async () => {
											await call({ op: "erase", name });
											setName("");
											menu("");
											notice("Profile deleted.");
										});
								}}
							>
								Delete
							</button>
						)}
						{(dialog === "save" || !!name) && (
							<button className={css.primary} disabled={!!busy}>
								{dialog === "save" ? "Save profile" : "Open profile"}
							</button>
						)}
					</div>
				</form>
			) : !view ? (
				init && online ? (
					<div className={css.card}>
						<h2>Open a browser</h2>
						<p>Isolated on your host · Public sites only</p>
						<button
							className={css.choice}
							aria-pressed={engine === "blood"}
							onClick={() => choose("blood")}
						>
							<strong>Blood</strong>
							<small>Fast, temporary browsing. Not for logins.</small>
						</button>
						<button
							className={css.choice}
							aria-pressed={engine === "chromium"}
							onClick={() => choose("chromium")}
						>
							<strong>Chromium</strong>
							<small>For sign-ins, web apps and saved profiles.</small>
						</button>
						<button
							className={css.primary}
							disabled={!!busy}
							onClick={() => transition("start")}
						>
							Start {engine === "blood" ? "Blood" : "Chromium"}
						</button>
						<button disabled={!!busy} onClick={() => profiles("load")}>
							Open saved profile
						</button>
						<small>
							You start in control. End closes the browser; closing the panel
							does not. Use Resume agent to share with the session.
						</small>
					</div>
				) : null
			) : (
				<>
					<div className={css.bar}>
						<button
							title="Back"
							disabled={!mine}
							onClick={() => input({ op: "back" })}
						>
							←
						</button>
						<button
							title="Forward"
							disabled={!mine}
							onClick={() => input({ op: "forward" })}
						>
							→
						</button>
						<button
							title="Reload"
							disabled={!mine}
							onClick={() => input({ op: "reload" })}
						>
							↻
						</button>
						<form
							className={css.address}
							onSubmit={(e) => {
								e.preventDefault();
								go();
							}}
						>
							<input
								type="text"
								autoCapitalize="none"
								autoComplete="off"
								spellCheck={false}
								aria-label="Address"
								ref={addr}
								readOnly={!mine}
								placeholder={
									view.origin && view.origin !== "New tab"
										? view.origin
										: "Enter a public address"
								}
							/>
							<button disabled={!mine}>Go</button>
						</form>
						{mine && (
							<button
								aria-label="New tab"
								title="New tab"
								onClick={() => input({ op: "new" })}
							>
								＋
							</button>
						)}
					</div>
					{(view.tabs?.length || 0) > 1 && (
						<div className={css.bar}>
							<select
								aria-label="Browser tabs"
								disabled={!mine}
								value={view.tab}
								onChange={(e) =>
									input({ op: "tab", index: Number(e.target.value) })
								}
							>
								{view.tabs?.map((t, i) => (
									<option value={i} key={i}>
										{i + 1}. {t}
									</option>
								))}
							</select>
							<button
								disabled={!mine}
								onClick={() => input({ op: "closeTab" })}
							>
								Close tab
							</button>
						</div>
					)}
					{mine && view.origin && view.origin !== "New tab" && (
						<div className={css.origin} dir="ltr">
							{view.origin.startsWith("http:") ? "Not secure · " : ""}
							{view.origin}
						</div>
					)}
					<div
						className={css.stage}
						data-zoom={zoom}
						onWheel={(e) => {
							if (!mine || zoom || e.ctrlKey) return;
							wheel.current += e.deltaY;
							if (Math.abs(wheel.current) > 16) {
								input({
									op: "scroll",
									y: Math.max(-800, Math.min(800, Math.round(wheel.current))),
								});
								wheel.current = 0;
							}
						}}
					>
						{view.img ? (
							<img
								draggable={false}
								alt="Current browser viewport"
								data-viewport=""
								ref={screen}
								tabIndex={mine ? 0 : -1}
								onClick={(e) => {
									if (!mine) return;
									const b = e.currentTarget.getBoundingClientRect();
									e.currentTarget.focus({ preventScroll: true });
									input({
										op: "pointer",
										x: Math.floor((1280 * (e.clientX - b.left)) / b.width),
										y: Math.floor((800 * (e.clientY - b.top)) / b.height),
									});
								}}
								onPaste={(e) => {
									if (mine) {
										e.preventDefault();
										e.stopPropagation();
										input({
											op: "insert",
											value: e.clipboardData.getData("text/plain"),
										});
									}
								}}
								onKeyDown={(e) => {
									if (!mine) return;
									e.stopPropagation();
									if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v")
										return;
									e.preventDefault();
									if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
										input({ op: "press", key: "Control+a" });
										return;
									}
									if (e.ctrlKey || e.metaKey || e.altKey) return;
									if (e.key.length === 1) input({ op: "insert", value: e.key });
									else if (
										/^(Tab|Backspace|Delete|Enter|Escape|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(
											e.key,
										)
									)
										input({
											op: "press",
											key: (e.shiftKey ? "Shift+" : "") + e.key,
										});
								}}
								src={"data:" + view.mime + ";base64," + view.img}
							/>
						) : (
							<small>Waiting for the page…</small>
						)}
					</div>
					{mine && typing && (
						<form
							className={css.bar}
							onSubmit={(e) => {
								e.preventDefault();
								const field = e.currentTarget.elements.namedItem(
									"entry",
								) as HTMLInputElement;
								input({ op: "insert", value: field.value });
								field.value = "";
							}}
						>
							<input
								name="entry"
								autoComplete="off"
								type="password"
								placeholder="Send to focused field"
							/>
							<button>Type</button>
							<button
								type="button"
								onClick={() => input({ op: "press", key: "Enter" })}
							>
								Enter
							</button>
						</form>
					)}
					<div className={css.bar}>
						<button onClick={() => enlarge(!zoom)}>
							{zoom ? "Fit" : "100%"}
						</button>
						{mine && (
							<>
								<button onClick={() => type(!typing)}>
									{typing ? "Hide keys" : "Keyboard"}
								</button>
								<button onClick={() => input({ op: "scroll", y: -500 })}>
									↑
								</button>
								<button onClick={() => input({ op: "scroll", y: 500 })}>
									↓
								</button>
							</>
						)}
						<span className={css.spacer} />
						{mine && view.engine === "chromium" && (
							<button disabled={!!busy} onClick={() => profiles("save")}>
								Save profile
							</button>
						)}
					</div>
					<small className={css.foot}>
						{mine
							? "Agent blocked · Click the page to type. "
							: "Live view · Take control to interact. "}
						{view.engine === "blood"
							? "Use Chromium for sign-ins. "
							: view.profile ? (
								<span role="status">
									{view.savedAt ? `Last saved ${new Date(view.savedAt).toLocaleTimeString()} · ` : ""}
									Saves on End, not on timeout.{" "}
								</span>
							) : "Temporary · Save a profile to keep changes. "}
						Idle limit: {view.auto ? 8 : 30} min.
					</small>
				</>
			)}
		</div>
	);
}
export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token,
			title: messages.message("title"),
			icon: PublicIcon,
			component: Pane,
		}),
	]);
	appView(self, {
		id: BrowserApp,
		title: messages.message("title"),
		icon: PublicIcon,
		component: App,
		listed: false,
	});
	self.contribute(Translations, messages.translations);
	switchesPage(self, BrowserKind, {
		title: messages.message("tools"),
		icon: PublicIcon,
		makeRow: CheckRow,
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		switches,
		labels: { act: { label: messages.message("act") } },
	});
});
