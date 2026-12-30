import {
	defineFacet,
	ThingPlace,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { WidgetView } from "@earendil-works/pi-roam/v1/html-widgets";
import {
	createPortal,
	OpenInNewIcon,
	ArrowBackIcon,
	pageHold,
	useLinks,
	useHeld,
	type Links,
} from "@earendil-works/pi-roam/v1/web";
import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import styles from "./away.module.css";

const view = "[data-html-widgets-view]";
const prefix = "wein.widget.";
const dock = "wein:widget-return";
type Widget = { thing: ThingId; workspace: WorkspaceId; session?: WorkspaceId };
type Bar = { el: HTMLElement; key: number; target: Widget };

// A tab is identified by its own pane, not the address of the focused pane.
// For a page (including a widget hosted in Coding), Pi's canonical /t/ link names it.
function pageTarget(url: Location): Widget | undefined {
	const path = url.pathname.match(/\/([^/]+)\/t\/([^/]+)(?:\/|$)/);
	if (!path) return;
	try {
		return {
			workspace: decodeURIComponent(path[1]!) as WorkspaceId,
			thing: decodeURIComponent(path[2]!) as ThingId,
		};
	} catch {
		return;
	}
}
function targetOf(el: HTMLElement): Widget | undefined {
	const pane =
		el.closest<HTMLElement>("[data-coding-view]")?.dataset.codingView;
	if (!pane) return pageTarget(window.location);
	const session = el.closest<HTMLElement>("[data-coding-session]")?.dataset
		.codingSession as WorkspaceId | undefined;
	if (session && pane.startsWith("thing:"))
		return { thing: pane.slice(6) as ThingId, workspace: session, session };
}
function piece(el: HTMLElement) {
	const n = el.dataset.htmlWidgetsView;
	return n &&
		/^\d{1,9}$/.test(n) &&
		el.querySelector("[data-html-widgets-newest]")
		? [n]
		: [];
}
function restore(links: Links, target: Widget, version: string[]) {
	if (target.session)
		links.open(
			{ kind: "workspace", workspace: target.session },
			{
				kind: "app",
				app: CodingApp,
				piece: ["~thing", target.thing, ...version],
			},
		);
	else
		links.open(
			{ kind: "thing", workspace: target.workspace, thing: target.thing },
			{ kind: "app", app: CodingApp, piece: version },
		);
}
function release(el: HTMLElement, t: Widget) {
	if (!t.session || !el.isConnected || targetOf(el)?.thing !== t.thing) return;
	const pane = CSS.escape("thing:" + t.thing);
	const parent = el.closest("[data-coding-session]");
	parent
		?.querySelector<HTMLButtonElement>(
			`[data-pane-close="${pane}"], [data-coding-chip-close="${pane}"]`,
		)
		?.click();
}

// The window belongs to the page, not to the tab it replaces. The original
// page can bring it back even after the session tab has unmounted.
type Entry = {
	win: Window;
	stop: () => void;
	ready: boolean;
	source: HTMLElement;
	bringBack: () => void;
};
function useWindows() {
	const links = useLinks();
	const latest = useRef(links);
	latest.current = links;
	const entries = useRef(new Map<ThingId, Entry>());
	const [, redraw] = useState(0);
	useEffect(
		() => () => {
			for (const entry of entries.current.values()) entry.stop();
			entries.current.clear();
		},
		[],
	);
	function open(target: Widget, el: HTMLElement) {
		const { thing, workspace } = target;
		const existing = entries.current.get(thing);
		if (existing && !existing.win.closed) {
			existing.win.focus();
			return true;
		}
		existing?.stop();
		const version = piece(el);
		const url = links.href(
			{ kind: "thing", workspace, thing },
			{ kind: "view", view: WidgetView, piece: version },
		);
		const width = Math.min(1100, Math.round(screen.availWidth * 0.85)),
			height = Math.min(860, Math.round(screen.availHeight * 0.86));
		const child = window.open(
			"about:blank",
			"_blank",
			`popup=yes,resizable=yes,scrollbars=yes,width=${width},height=${height}`,
		);
		if (!child) return false;
		// Never pass a sign-in, frame URL or widget source. The native viewer does
		// its own access check and creates a fresh sandbox. It has no opener access.
		child.opener = null;
		child.name = prefix + thing;
		let bound: Document | undefined;
		function stop() {
			window.clearInterval(timer);
			bound?.removeEventListener(dock, back);
			bound = undefined;
		}
		function forget() {
			stop();
			if (entries.current.get(thing) === entry) {
				entries.current.delete(thing);
				redraw((x) => x + 1);
			}
		}
		function back(e: Event) {
			if (
				!bound ||
				bound !== child!.document ||
				pageTarget(child!.location)?.thing !== thing
			)
				return;
			const shown = bound.querySelector<HTMLElement>(view);
			if (!shown) return;
			e.preventDefault();
			const current = piece(shown);
			forget();
			window.focus();
			if (
				target.session ||
				!el.isConnected ||
				targetOf(el)?.thing !== thing ||
				current.join() !== piece(el).join()
			)
				restore(latest.current, target, current);
			child!.close();
		}
		function check() {
			if (child!.closed) {
				forget();
				return;
			}
			try {
				const doc = child!.document;
				if (child!.location.href === "about:blank") return;
				if (pageTarget(child!.location)?.thing !== thing) {
					if (entry.ready) forget();
					return;
				}
				if (doc === bound) return;
				const shown = doc.querySelector<HTMLElement>(view);
				if (!shown?.querySelector("iframe[data-html-widgets-frame]")) return;
				bound?.removeEventListener(dock, back);
				bound = doc;
				bound.addEventListener(dock, back);
				if (!entry.ready) {
					entry.ready = true;
					redraw((x) => x + 1);
					if (piece(el).join() === version.join()) release(el, target);
				}
			} catch {
				forget();
			}
		}
		const timer = window.setInterval(check, 300);
		const entry: Entry = {
			win: child,
			source: el,
			stop,
			ready: false,
			bringBack() {
				try {
					if (
						bound &&
						bound === child.document &&
						!bound.dispatchEvent(new Event(dock, { cancelable: true }))
					)
						return;
				} catch {
					/* The other window has moved away. */
				}
				forget();
			},
		};
		entries.current.set(thing, entry);
		redraw((x) => x + 1);
		child.location.replace(url);
		return true;
	}
	return { open, entries: entries.current };
}
type Windows = ReturnType<typeof useWindows>;
function Control({ bar, windows }: { bar: Bar; windows: Windows }) {
	const { el, target } = bar;
	const place = useHeld(ThingPlace, { thing: target.thing }, [
		"workspace",
	] as const);
	const home =
		(place.kind === "ready" && place.held.data.workspace) || target.workspace;
	const links = useLinks();
	const [blocked, setBlocked] = useState(false);
	const popped = window.name === prefix + target.thing;
	const active = windows.entries.get(target.thing);
	const away = active?.ready && active.source === el;
	useLayoutEffect(() => {
		if (!away) return;
		el.classList.add(styles.away);
		return () => el.classList.remove(styles.away);
	}, [el, away]);
	// Direct widget pages have no tab to dismiss. Keep their original sandbox
	// mounted, but out of view so visibility-aware connectors see one live view.
	if (away)
		return createPortal(
			<div className={styles.notice} data-widget-away="">
				<OpenInNewIcon />
				<span>This widget is open in another window.</span>
				<div className={styles.actions}>
					<Button
						onClick={() => active.win.focus()}
						hierarchy="secondary"
						density="compact"
					>
						Show window
					</Button>
					<Button
						data-widget-restore=""
						onClick={active.bringBack}
						density="compact"
					>
						Bring back
					</Button>
				</div>
			</div>,
			el,
		);
	const label = popped
		? "Pop back in"
		: active
			? "Focus widget window"
			: "Open widget in new window";
	function press() {
		if (popped) {
			// A local event, handled only by the same-origin parent watching this exact document.
			// The popup can finish painting before the original tab wakes up.
			const request = () =>
				document.dispatchEvent(new Event(dock, { cancelable: true }));
			if (request())
				window.setTimeout(() => {
					if (
						el.isConnected &&
						targetOf(el)?.thing === target.thing &&
						window.name === prefix + target.thing &&
						request()
					) {
						window.name = "";
						restore(links, target, piece(el));
					}
				}, 1200);
			return;
		}
		setBlocked(!windows.open({ ...target, workspace: home }, el));
	}
	return (
		<span
			style={{
				display: "inline-flex",
				marginInlineStart: "auto",
				alignItems: "center",
				gap: 8,
			}}
		>
			{blocked ? (
				<span role="status">Allow pop-ups for this site and try again.</span>
			) : null}
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<IconButton
							hierarchy="tertiary"
							data-widget-window={popped ? "return" : active ? "focus" : "open"}
							aria-label={label}
							onClick={press}
						/>
					}
				>
					{popped ? <ArrowBackIcon /> : <OpenInNewIcon />}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner side="bottom">
						<Tooltip.Popup>{label}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		</span>
	);
}

// The native widget toolbar has no action slot. Keep the original bar and
// sandbox; mount only the extra button. Don't observe inside any iframe.
function WidgetWindows() {
	const [bars, set] = useState<Bar[]>([]);
	const windows = useWindows();
	useLayoutEffect(() => {
		const ids = new WeakMap<HTMLElement, number>();
		let next = 0;
		function scan() {
			const all: Bar[] = [];
			for (const el of document.querySelectorAll<HTMLElement>(view)) {
				const target = targetOf(el);
				if (!target || !el.querySelector("[data-html-widgets-version]"))
					continue;
				let key = ids.get(el);
				if (!key) {
					key = ++next;
					ids.set(el, key);
				}
				all.push({ el, key, target });
			}
			set((old) =>
				old.length === all.length &&
				all.every(
					(b, i) =>
						b.key === old[i]?.key &&
						b.target.thing === old[i]?.target.thing &&
						b.target.workspace === old[i]?.target.workspace,
				)
					? old
					: all,
			);
		}
		const observer = new MutationObserver((records) => {
			for (const r of records) {
				if (r.type === "attributes") {
					scan();
					return;
				}
				for (const n of [...r.addedNodes, ...r.removedNodes])
					if (
						n instanceof HTMLElement &&
						(n.matches(view) || n.querySelector(view))
					) {
						scan();
						return;
					}
			}
		});
		observer.observe(document.body, {
			subtree: true,
			childList: true,
			attributeFilter: ["data-coding-view", "data-html-widgets-view"],
		});
		scan();
		window.addEventListener("popstate", scan);
		return () => {
			observer.disconnect();
			window.removeEventListener("popstate", scan);
		};
	}, []);
	return (
		<>
			{bars.map((bar) => {
				const parent = bar.el.querySelector(
					"[data-html-widgets-version]",
				)?.parentElement;
				return parent
					? createPortal(
							<Control bar={bar} windows={windows} />,
							parent,
							String(bar.key),
						)
					: null;
			})}
		</>
	);
}
export default defineFacet((_host, self) => pageHold(self, WidgetWindows));
