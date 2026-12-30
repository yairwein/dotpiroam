import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { useThings } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Tooltip } from "@earendil-works/elanor-react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { marks } from "./plugin.ts";

// Map by stable machine identity, not mutable names. Dockyard runs Apple Container
// locally on Pi's host (wein.dockyard's MachineHosts uses local `container exec`).
const office = "REPLACE_OFFICE_ID";
const personal = "REPLACE_PERSONAL_ID";
const colors = {
	host: "#4789d5",
	office: "#ba7a24",
	personal: "#139782",
	other: "#9274c9",
};
type Glyph = keyof typeof colors;
function SymbolIcon({ glyph, locked }: { glyph: Glyph; locked: boolean }) {
	return (
		<svg
			aria-hidden="true"
			width="17"
			height="17"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.85"
			strokeLinecap="round"
			strokeLinejoin="round"
			style={{
				display: "block",
				color: `color-mix(in srgb, ${colors[glyph]} 82%, var(--semantic-color-text-primary, currentColor))`,
			}}
		>
			{glyph === "host" ? (
				<>
					<rect
						x="2"
						y="5"
						width="20"
						height="14"
						rx="4"
						fill="currentColor"
						fillOpacity=".10"
					/>
					<path d="M2.5 13h19M6 16h3" />
					<circle cx="18" cy="16" r=".45" />
				</>
			) : glyph === "other" ? (
				<>
					<rect x="2" y="3" width="20" height="14" rx="2" />
					<path d="M12 17v4m-5 0h10" />
				</>
			) : (
				<>
					<rect x="4" y="4" width="16" height="13" rx="2" />
					<path d="M4 17 1.5 20h21L20 17" />
					{glyph === "office" ? (
						<path d="M9 13V8h6v5m-7 0h8" />
					) : (
						<path d="m11 8-2.5 2.5L11 13m2.5 0h2" />
					)}
				</>
			)}
			{locked ? (
				<g
					stroke="var(--semantic-color-background-canvas, Canvas)"
					strokeWidth="2.5"
					paintOrder="stroke"
					fill="currentColor"
				>
					<path d="M14 14v-2a4 4 0 0 1 8 0v2h-2v-2a2 2 0 0 0-4 0v2Z" />
					<rect x="12.5" y="13" width="11" height="10" rx="2" />
					<path d="M18 17v2" strokeWidth="1.6" />
				</g>
			) : null}
		</svg>
	);
}

const Badge = memo(function Badge({ session }: { session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	const machines = useThings(session, { kind: Machine });
	if (
		location.kind !== "ready" ||
		machines.kind !== "ready" ||
		!location.chosen
	)
		return null;
	const visible = machines.rows.filter((row) => row.letIn && !row.hidden);
	const machine = visible.find((row) => row.thing === location.chosen?.machine);
	if (!machine) return null;
	const locked = String(machine.kind) === "wein.dockyard.box";
	const host = locked
		? visible.find((row) => row.kind === ThisDevice.name)
		: machine;
	const glyph =
		locked || host?.kind === ThisDevice.name
			? "host"
			: host?.thing === office
				? "office"
				: host?.thing === personal
					? "personal"
					: "other";
	const name =
		glyph === "host"
			? `host${host?.name ? ` · ${host.name}` : ""}`
			: machine.name;
	const label = locked ? `${name} — Dockyard sandbox · ${machine.name}` : name;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<span
						data-machine-mark={glyph}
						data-dockyard={locked ? "" : undefined}
						role="img"
						aria-label={label}
						style={{
							display: "inline-flex",
							flex: "none",
							alignSelf: "center",
							order: -1,
							position: "relative",
							zIndex: 1,
						}}
					/>
				}
			>
				<SymbolIcon glyph={glyph} locked={locked} />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner
					side="top"
					align="start"
					style={{ pointerEvents: "none" }}
				>
					<Tooltip.Popup
						data-machine-tooltip=""
						style={{ pointerEvents: "none" }}
					>
						{label}
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
});

// Coding has no additive per-session lead slot. Keep the original links, tab
// buttons, marks and menus; portal into their flex rows rather than replacing them.
const links =
	'[data-coding-item-of="session"] a[data-coding-row], [data-coding-pinned-item] a[data-coding-row]';
const tabs =
	'[data-coding-session] :is([data-pane-tab="transcript"], [data-coding-chip="transcript"]) > [role="tab"]';
type Target = { node: HTMLElement; session: SessionId; id: number };
function Marks() {
	const anchor = useRef<HTMLSpanElement>(null);
	const [targets, setTargets] = useState<Target[]>([]);
	useLayoutEffect(() => {
		const rail = anchor.current?.closest("[data-coding-rail]");
		if (!rail) return;
		// The phone drawer is portalled outside of the app.
		const app =
			rail.closest("[data-coding-app]") ??
			document.querySelector('[data-coding-app="phone"]');
		const keys = new WeakMap<HTMLElement, number>();
		let next = 0;
		const scan = () => {
			const list: Target[] = [];
			function add(node: HTMLElement, session: string | undefined) {
				if (!session) return;
				let id = keys.get(node);
				if (!id) {
					id = ++next;
					keys.set(node, id);
				}
				list.push({ node, session: session as SessionId, id });
			}
			for (const node of rail.querySelectorAll<HTMLElement>(links))
				add(node, node.dataset.codingRow);
			for (const node of app?.querySelectorAll<HTMLElement>(tabs) ?? [])
				add(
					node,
					node.closest<HTMLElement>("[data-coding-session]")?.dataset
						.codingSession,
				);
			setTargets((old) =>
				old.length === list.length &&
				list.every(
					(item, i) =>
						item.node === old[i]?.node && item.session === old[i]?.session,
				)
					? old
					: list,
			);
		};
		const observer = new MutationObserver((changes) => {
			for (const change of changes) {
				if (change.type === "attributes") {
					scan();
					return;
				}
				// Ignore transcript streaming, timers, and changes inside our marks.
				for (const node of [...change.addedNodes, ...change.removedNodes]) {
					if (
						node instanceof HTMLElement &&
						(node.matches('a[data-coding-row],[role="tab"]') ||
							node.querySelector('a[data-coding-row],[role="tab"]'))
					) {
						scan();
						return;
					}
				}
			}
		});
		const config = {
			childList: true,
			subtree: true,
			attributeFilter: [
				"data-coding-session",
				"data-coding-row",
				"data-pane-tab",
				"data-coding-chip",
			],
		};
		observer.observe(rail, config);
		const main = app?.querySelector(":scope > main");
		if (main) observer.observe(main, config);
		scan();
		return () => observer.disconnect();
	}, []);
	return (
		<>
			<span ref={anchor} hidden />
			{targets.map(({ node, session, id }) =>
				createPortal(<Badge session={session} />, node, String(id)),
			)}
		</>
	);
}
export default defineFacet((_host, self) =>
	self.contribute(CodingRailSections, [
		{ slot: "header", part: marks.id("marks"), order: 99, component: Marks },
	]),
);
