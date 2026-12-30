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
import {
	forwardRef,
	type SVGProps,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	mac,
	Panel,
	PhoneApp,
	messages,
	switches,
	PhoneKind,
} from "./contract.ts";

import css from "./panel.module.css";
const PhoneIcon = forwardRef<
	SVGSVGElement,
	SVGProps<SVGSVGElement> & { size?: number | string }
>(({ size = 20, ...props }, ref) => (
	<svg
		ref={ref}
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.8"
		aria-hidden="true"
		{...props}
	>
		<rect x="5.75" y="1.75" rx="3" width="12.5" height="20.5" />
		<path strokeLinecap="round" d="M10.5 4.5h3M11 19.5h2" />
	</svg>
));
const token = plugin("wein.phone").sidePart<undefined>("pane");
function Pane({ session, conversation }: SidePartProps<undefined>) {
	const loc = useConversationLocation(session, conversation);
	if (loc.kind !== "ready" || loc.chosen?.machine !== mac)
		return (
			<div className={css.explain}>
				Phone is available in host sessions.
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
			<div className={css.explain}>Only the Pi owner can view this phone.</div>
		);
	return <Viewer session={session} popup={popup} call={call} />;
}
type Frame = {
	mode: "off" | "starting" | "reconnecting" | "other" | "owner" | "agent";
	until: number;
	epoch: string;
	img?: string;
	hash?: string;
	w?: number;
	h?: number;
	note?: string;
	attempt?: number;
};
function Viewer({
	session,
	popup,
	call,
}: {
	session: SessionId;
	popup: boolean;
	call: (a: any) => Promise<any>;
}) {
	const links = useLinks();
	const [v, view] = useState<Frame>(),
		[busy, setBusy] = useState(false),
		[err, error] = useState("");
	const prev = useRef<Frame | undefined>(undefined),
		send = useRef(call),
		gen = useRef(0),
		wake = useRef(() => {}),
		locked = useRef(false);
	send.current = call;
	function update(n: Frame) {
		const old = prev.current;
		if (
			!n.img &&
			old?.img &&
			["agent", "owner"].includes(n.mode) &&
			old.epoch === n.epoch
		)
			n = { ...old, ...n };
		prev.current = n;
		view(n);
	}
	useEffect(() => {
		let timer = 0,
			done = false,
			fetching = false;
		async function poll() {
			if (done || fetching) return;
			clearTimeout(timer);
			fetching = true;
			const g = gen.current;
			try {
				if (!document.hidden && !locked.current) {
					const old = prev.current;
					const next = await send.current({
						op: "frame",
						hash: old?.hash,
						epoch: old?.epoch,
					});
					if (!done && gen.current === g) {
						update(next);
						error((current) =>
							current === "Connection interrupted. Reconnecting…"
								? ""
								: current,
						);
					}
				}
			} catch {
				if (!done && gen.current === g) {
					prev.current = undefined;
					view(undefined);
					error("Connection interrupted. Reconnecting…");
				}
			} finally {
				fetching = false;
				if (!done)
					timer = window.setTimeout(
						poll,
						document.hidden
							? 1500
							: prev.current?.mode === "off" || prev.current?.mode === "other"
								? 1400
								: prev.current?.mode === "starting" ||
										prev.current?.mode === "reconnecting"
									? 400
									: 100,
					);
			}
		}
		wake.current = () => void poll();
		const visible = () => void poll();
		document.addEventListener("visibilitychange", visible);
		void poll();
		return () => {
			done = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", visible);
		};
	}, []);
	const mine = v?.mode === "owner",
		agent = v?.mode === "agent";
	const live = mine || agent,
		stage = useRef<HTMLDivElement>(null);
	const [box, setBox] = useState({ width: 0, height: 0 });
	useEffect(() => {
		const el = stage.current;
		if (!live || !el) return;
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			const { width, height } = entry.contentRect;
			setBox({ width, height });
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [live]);
	const sw = v?.w || 428,
		sh = v?.h || 926,
		scale = Math.min(box.width / sw, box.height / sh);

	async function action(op: string, extra: any = {}) {
		if (locked.current) return;
		gen.current++;
		locked.current = true;
		setBusy(true);
		error("");
		try {
			const r = await send.current({ op, epoch: v?.epoch, ...extra });
			if (r.mode) update(r);
		} catch (e: any) {
			error(e.message || "Please try again.");
		} finally {
			locked.current = false;
			setBusy(false);
			wake.current();
		}
	}
	function pop() {
		const href = links.href(
			{ kind: "workspace", workspace: session },
			{ kind: "app", app: PhoneApp },
		);
		const w = window.open(
			"about:blank",
			"_blank",
			"popup=yes,width=472,height=980,resizable=yes,scrollbars=yes",
		);
		if (!w) {
			error("Allow pop-ups for this site.");
			return;
		}
		w.opener = null;
		w.location.replace(href);
	}
	const gesture = useRef<
		{ id: number; x: number; y: number; t: number; epoch: string } | undefined
	>(undefined);
	function point(e: any) {
		const box = e.currentTarget.getBoundingClientRect();
		const width = v?.w || 428,
			height = v?.h || 926;
		return {
			x: Math.max(
				0,
				Math.min(
					width - 1,
					Math.floor(((e.clientX - box.left) / box.width) * width),
				),
			),
			y: Math.max(
				0,
				Math.min(
					height - 1,
					Math.floor(((e.clientY - box.top) / box.height) * height),
				),
			),
		};
	}
	return (
		<div
			className={css.panel}
			data-phone-panel=""
			data-control={v?.mode || "loading"}
		>
			<div className={css.bar}>
				<div className={css.brand}>
					<PhoneIcon size={18} />
					Pi Phone
				</div>
				{(mine || agent) && (
					<span className={css.pill} data-mine={mine}>
						{mine
							? "You control"
							: "Agent · " +
								Math.max(1, Math.ceil(((v?.until || 0) - Date.now()) / 60000)) +
								" min"}
					</span>
				)}
				<div className={css.spacer} />
				{agent && (
					<button
						className={css.primary}
						disabled={busy}
						onClick={() => action("take")}
					>
						Take control
					</button>
				)}
				{mine && (
					<button
						className={css.primary}
						disabled={busy || !v?.img}
						title="Share this phone and its signed-in apps with this session for 15 minutes"
						onClick={() => action("grant")}
					>
						Allow agent
					</button>
				)}
				{!popup && (
					<button
						onClick={pop}
						aria-label="Open phone in new window"
						title="Open phone in new window"
					>
						<OpenInNewIcon size={16} />
					</button>
				)}
			</div>
			{err && (
				<small role="alert" className={css.banner} onClick={() => error("")}>
					{err}
				</small>
			)}
			{!v ? (
				<div className={css.card}>Connecting…</div>
			) : v.mode === "off" ? (
				<div className={css.card}>
					<div className={css.badge}>
						<PhoneIcon size={31} />
					</div>
					<h2>iPhone</h2>
					<p>
						One real iPhone shared by host sessions. Connecting opens the
						Home Screen and keeps agents blocked.
					</p>
					{v.note && (
						<p role="status" className={css.banner}>
							{v.note}
						</p>
					)}
					<button
						disabled={busy}
						className={css.primary}
						onClick={() => action("connect")}
					>
						Connect iPhone
					</button>
					<small>
						USB · Install real apps in the App Store. Complete sign-in and
						purchases on the phone.
					</small>
				</div>
			) : v.mode === "other" ? (
				<div className={css.card}>
					<h2>In another session</h2>
					<p>Move the live screen here and stop the other session’s access.</p>
					<button
						disabled={busy}
						className={css.primary}
						onClick={() => action("take")}
					>
						Take control here
					</button>
				</div>
			) : v.mode === "starting" || v.mode === "reconnecting" ? (
				<div className={css.card} role="status">
					<div className={css.badge}>
						<PhoneIcon size={30} />
					</div>
					{v.mode === "reconnecting" ? (
						<>
							<h2>Reconnecting iPhone…</h2>
							<p>
								Attempt {v.attempt} · Keep the iPhone plugged in and unlocked.
								The screen will return to Home. No taps will be repeated.
							</p>
							{v.until > 0 && (
								<button
									disabled={busy}
									className={css.primary}
									onClick={() => action("take")}
								>
									Take control
								</button>
							)}
						</>
					) : (
						<>
							<h2>Connecting iPhone…</h2>
							<p>
								Starting Apple’s USB controls. Keep the phone connected and
								unlocked.
							</p>
						</>
					)}
					<button disabled={busy} onClick={() => action("disconnect")}>
						Disconnect
					</button>
				</div>
			) : (
				<>
					<div ref={stage} className={css.stage}>
						{v.img ? (
							<img
								alt="Live iPhone screen"
								data-phone-screen=""
								width={Math.floor(scale * sw)}
								height={Math.floor(scale * sh)}
								data-landscape={(v.w ?? 428) > (v.h ?? 926)}
								draggable={false}
								src={"data:image/jpeg;base64," + v.img}
								className={css.display}
								data-interactive={mine && !busy}
								onContextMenu={(e) => e.preventDefault()}
								onPointerDown={(e) => {
									if (!mine || busy || !e.isPrimary || e.button !== 0) return;
									e.preventDefault();
									e.currentTarget.setPointerCapture(e.pointerId);
									gesture.current = {
										...point(e),
										id: e.pointerId,
										t: performance.now(),
										epoch: v.epoch,
									};
								}}
								onPointerCancel={() => {
									gesture.current = undefined;
								}}
								onPointerUp={(e) => {
									const start = gesture.current;
									gesture.current = undefined;
									if (
										!mine ||
										busy ||
										!start ||
										start.epoch !== v.epoch ||
										start.id !== e.pointerId
									)
										return;
									const to = point(e);
									const swipe = Math.hypot(start.x - to.x, start.y - to.y) > 12;
									void action(
										swipe
											? "swipe"
											: performance.now() - start.t > 530
												? "hold"
												: "tap",
										{ x: start.x, y: start.y, x2: to.x, y2: to.y },
									);
								}}
							/>
						) : (
							<span>Fetching screen…</span>
						)}
					</div>
					<div className={css.bar}>
						{mine && (
							<>
								<button disabled={busy} onClick={() => action("home")}>
									Home
								</button>
								<button
									disabled={busy}
									onClick={() =>
										action("launch", { app: "com.apple.AppStore" })
									}
								>
									App Store
								</button>
							</>
						)}
						<div className={css.spacer} />
						<button disabled={busy} onClick={() => action("disconnect")}>
							Disconnect
						</button>
					</div>
					<small className={css.foot}>
						{mine
							? "Tap, hold or drag to swipe. Allow agent shares the screen and signed-in apps with this session for 15 minutes."
							: "Watch only · Take control before entering private information."}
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
			icon: PhoneIcon,
			component: Pane,
		}),
	]);
	appView(self, {
		id: PhoneApp,
		title: messages.message("title"),
		icon: PhoneIcon,
		component: App,
		listed: false,
	});
	self.contribute(Translations, messages.translations);
	switchesPage(self, PhoneKind, {
		title: messages.message("tools"),
		icon: PhoneIcon,
		makeRow: CheckRow,
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		switches,
		labels: { act: { label: messages.message("act") } },
	});
});
