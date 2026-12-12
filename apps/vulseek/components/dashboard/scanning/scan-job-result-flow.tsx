import { ArrowRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { RouterOutputs } from "@/utils/api";
import {
	formatAnalysisResultLabel,
	formatTriageResultLabel,
	formatTruthResultLabel,
	type ScanTranslation,
	scanT,
} from "./scan-i18n";

// ─── Result flow visualization (Analysis → Verify → Triage) ─────────────────

const formatSummaryCount = (value?: number | null) =>
	new Intl.NumberFormat().format(value ?? 0);

const formatPercent = (part: number, total: number) => {
	if (total <= 0) return "0%";
	const pct = Math.round((part / total) * 100);
	return `${pct}%`;
};

type FlowNode = { id: string; stage: string; label: string; count: number };
type FlowLink = { source: string; target: string; count: number };
type ScanResultSummary = RouterOutputs["scan"]["resultSummary"];

type NodePalette = {
	accent: string;
	accentSoft: string;
	cardClass: string;
	badgeClass: string;
	dotClass: string;
};

const NODE_PALETTES: Record<string, NodePalette> = {
	analysis_real_vulnerability: {
		accent: "#e11d48",
		accentSoft: "#fb7185",
		cardClass:
			"border-rose-500/25 bg-rose-500/[0.045] hover:border-rose-500/50 dark:border-rose-400/25 dark:bg-rose-500/[0.09] dark:hover:border-rose-400/60",
		badgeClass:
			"bg-rose-500/15 text-rose-700 ring-1 ring-inset ring-rose-500/20 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-400/30",
		dotClass: "bg-rose-500",
	},
	analysis_likely_vulnerability: {
		accent: "#ea580c",
		accentSoft: "#fb923c",
		cardClass:
			"border-orange-500/25 bg-orange-500/[0.045] hover:border-orange-500/50 dark:border-orange-400/25 dark:bg-orange-500/[0.09] dark:hover:border-orange-400/60",
		badgeClass:
			"bg-orange-500/15 text-orange-700 ring-1 ring-inset ring-orange-500/20 dark:bg-orange-500/20 dark:text-orange-200 dark:ring-orange-400/30",
		dotClass: "bg-orange-500",
	},
	analysis_plausible_but_unproven: {
		accent: "#d97706",
		accentSoft: "#fbbf24",
		cardClass:
			"border-amber-500/25 bg-amber-500/[0.045] hover:border-amber-500/50 dark:border-amber-400/25 dark:bg-amber-500/[0.09] dark:hover:border-amber-400/60",
		badgeClass:
			"bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/30",
		dotClass: "bg-amber-500",
	},
	analysis_false_positive: {
		accent: "#64748b",
		accentSoft: "#94a3b8",
		cardClass:
			"border-slate-400/25 bg-slate-500/[0.04] hover:border-slate-400/50 dark:border-slate-500/30 dark:bg-slate-400/[0.07] dark:hover:border-slate-400/50",
		badgeClass:
			"bg-slate-500/15 text-slate-700 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-400/15 dark:text-slate-300 dark:ring-slate-400/25",
		dotClass: "bg-slate-400",
	},
	verify_true: {
		accent: "#059669",
		accentSoft: "#34d399",
		cardClass:
			"border-emerald-500/25 bg-emerald-500/[0.045] hover:border-emerald-500/50 dark:border-emerald-400/25 dark:bg-emerald-500/[0.09] dark:hover:border-emerald-400/60",
		badgeClass:
			"bg-emerald-500/15 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-200 dark:ring-emerald-400/30",
		dotClass: "bg-emerald-500",
	},
	verify_likely: {
		accent: "#d97706",
		accentSoft: "#fbbf24",
		cardClass:
			"border-amber-500/25 bg-amber-500/[0.045] hover:border-amber-500/50 dark:border-amber-400/25 dark:bg-amber-500/[0.09] dark:hover:border-amber-400/60",
		badgeClass:
			"bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/30",
		dotClass: "bg-amber-500",
	},
	verify_false: {
		accent: "#64748b",
		accentSoft: "#94a3b8",
		cardClass:
			"border-slate-400/25 bg-slate-500/[0.04] hover:border-slate-400/50 dark:border-slate-500/30 dark:bg-slate-400/[0.07] dark:hover:border-slate-400/50",
		badgeClass:
			"bg-slate-500/15 text-slate-700 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-400/15 dark:text-slate-300 dark:ring-slate-400/25",
		dotClass: "bg-slate-400",
	},
	triage_security_issue: {
		accent: "#e11d48",
		accentSoft: "#fb7185",
		cardClass:
			"border-rose-500/25 bg-rose-500/[0.045] hover:border-rose-500/50 dark:border-rose-400/25 dark:bg-rose-500/[0.09] dark:hover:border-rose-400/60",
		badgeClass:
			"bg-rose-500/15 text-rose-700 ring-1 ring-inset ring-rose-500/20 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-400/30",
		dotClass: "bg-rose-500",
	},
	triage_non_security: {
		accent: "#64748b",
		accentSoft: "#94a3b8",
		cardClass:
			"border-slate-400/25 bg-slate-500/[0.04] hover:border-slate-400/50 dark:border-slate-500/30 dark:bg-slate-400/[0.07] dark:hover:border-slate-400/50",
		badgeClass:
			"bg-slate-500/15 text-slate-700 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-400/15 dark:text-slate-300 dark:ring-slate-400/25",
		dotClass: "bg-slate-400",
	},
	triage_hardening: {
		accent: "#2563eb",
		accentSoft: "#60a5fa",
		cardClass:
			"border-blue-500/25 bg-blue-500/[0.045] hover:border-blue-500/50 dark:border-blue-400/25 dark:bg-blue-500/[0.09] dark:hover:border-blue-400/60",
		badgeClass:
			"bg-blue-500/15 text-blue-700 ring-1 ring-inset ring-blue-500/20 dark:bg-blue-500/20 dark:text-blue-200 dark:ring-blue-400/30",
		dotClass: "bg-blue-500",
	},
	triage_needs_review: {
		accent: "#d97706",
		accentSoft: "#fbbf24",
		cardClass:
			"border-amber-500/25 bg-amber-500/[0.045] hover:border-amber-500/50 dark:border-amber-400/25 dark:bg-amber-500/[0.09] dark:hover:border-amber-400/60",
		badgeClass:
			"bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/30",
		dotClass: "bg-amber-500",
	},
};

const DEFAULT_PALETTE: NodePalette = {
	accent: "#64748b",
	accentSoft: "#94a3b8",
	cardClass:
		"border-border bg-muted/30 hover:border-border/90 dark:bg-muted/20",
	badgeClass: "bg-muted text-muted-foreground",
	dotClass: "bg-muted-foreground/60",
};

const getNodePalette = (id: string): NodePalette =>
	NODE_PALETTES[id] ?? DEFAULT_PALETTE;

const ACTIVE_NODE_BASE_H = 56;
const ACTIVE_NODE_MAX_EXTRA_H = 34;
const ZERO_NODE_H = 36;
const NODE_GAP = 10;
const CANVAS_PAD_Y = 4;

type PositionedNode = {
	node: FlowNode;
	x: number;
	y: number;
	h: number;
	stageTotal: number;
};

function layoutColumnBalanced(
	colNodes: FlowNode[],
	colX: number,
	maxNodeCount: number,
): { items: PositionedNode[]; totalHeight: number; stageTotal: number } {
	const stageTotal = colNodes.reduce((sum, n) => sum + (n.count || 0), 0);
	let y = CANVAS_PAD_Y;
	const items = colNodes.map((node) => {
		const isActive = (node.count || 0) > 0;
		const ratio =
			isActive && maxNodeCount > 0 ? Math.sqrt(node.count / maxNodeCount) : 0;
		const h = isActive
			? Math.round(ACTIVE_NODE_BASE_H + ACTIVE_NODE_MAX_EXTRA_H * ratio)
			: ZERO_NODE_H;
		const item: PositionedNode = { node, x: colX, y, h, stageTotal };
		y += h + NODE_GAP;
		return item;
	});
	const totalHeight =
		items.length > 0
			? y - NODE_GAP + CANVAS_PAD_Y
			: ZERO_NODE_H + CANVAS_PAD_Y * 2;
	return { items, totalHeight, stageTotal };
}

type HoverTarget =
	| { kind: "node"; nodeId: string }
	| { kind: "link"; linkKey: string };

type LinkTooltipState = {
	sourceLabel: string;
	targetLabel: string;
	sourceColor: string;
	targetColor: string;
	count: number;
	shareOfSource: string;
	x: number;
	y: number;
};

const SankeyFlowDiagram = ({
	nodes,
	links,
	formatLabel,
	formatCount,
	labelAnalysis,
	labelVerify,
	labelTriage,
}: {
	nodes: FlowNode[];
	links: FlowLink[];
	formatLabel: (node: FlowNode) => string;
	formatCount: (n?: number | null) => string;
	labelAnalysis: string;
	labelVerify: string;
	labelTriage: string;
}) => {
	const gradientPrefix = useId().replace(/:/g, "");
	const containerRef = useRef<HTMLDivElement>(null);
	const [containerWidth, setContainerWidth] = useState(760);
	const [hovered, setHovered] = useState<HoverTarget | null>(null);
	const [linkTooltip, setLinkTooltip] = useState<LinkTooltipState | null>(null);

	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		const update = (w: number) => {
			if (w > 0) setContainerWidth(Math.floor(w));
		};
		const obs = new ResizeObserver(([entry]) => {
			if (entry) update(entry.contentRect.width);
		});
		obs.observe(el);
		update(el.getBoundingClientRect().width);
		return () => obs.disconnect();
	}, []);

	const layout = useMemo(() => {
		const nodeW = Math.max(
			156,
			Math.min(206, Math.floor(containerWidth * 0.24)),
		);
		const col0x = 0;
		const col1x = Math.round((containerWidth - nodeW) / 2);
		const col2x = Math.max(col1x + nodeW + 32, containerWidth - nodeW);

		const analysisNodes = nodes.filter((n) => n.stage === "analysis");
		const verifyNodes = nodes.filter((n) => n.stage === "verify");
		const triageNodes = nodes.filter((n) => n.stage === "triage");

		const maxNodeCount = Math.max(1, ...nodes.map((n) => n.count || 0));

		const col0 = layoutColumnBalanced(analysisNodes, col0x, maxNodeCount);
		const col1 = layoutColumnBalanced(verifyNodes, col1x, maxNodeCount);
		const col2 = layoutColumnBalanced(triageNodes, col2x, maxNodeCount);

		const canvasHeight = Math.max(
			col0.totalHeight,
			col1.totalHeight,
			col2.totalHeight,
			160,
		);

		const allPositioned = [...col0.items, ...col1.items, ...col2.items];
		const byId = new Map(allPositioned.map((item) => [item.node.id, item]));

		const activeLinks = links.filter(
			(l) => l.count > 0 && byId.has(l.source) && byId.has(l.target),
		);

		// Compute a shared px-per-unit scale across both spans so the exact same
		// candidate count keeps a uniform ribbon thickness from left to right.
		// No minimum thickness: a ribbon must stay inside its node, otherwise it
		// spills onto the next node and reads as connected to it.
		const outTotals = new Map<string, number>();
		const inTotals = new Map<string, number>();
		for (const link of activeLinks) {
			outTotals.set(
				link.source,
				(outTotals.get(link.source) ?? 0) + link.count,
			);
			inTotals.set(link.target, (inTotals.get(link.target) ?? 0) + link.count);
		}

		let pxPerUnit = 22;
		for (const [id, total] of outTotals) {
			const pos = byId.get(id);
			if (pos && total > 0) {
				pxPerUnit = Math.min(pxPerUnit, (pos.h - 14) / total);
			}
		}
		for (const [id, total] of inTotals) {
			const pos = byId.get(id);
			if (pos && total > 0) {
				pxPerUnit = Math.min(pxPerUnit, (pos.h - 14) / total);
			}
		}

		// Track stacked offsets centered vertically inside each node
		const srcCursor = new Map<string, number>();
		const tgtCursor = new Map<string, number>();
		for (const [id, total] of outTotals) {
			const pos = byId.get(id);
			if (pos) {
				const stackH = Math.min(pos.h - 10, total * pxPerUnit);
				srcCursor.set(id, pos.y + (pos.h - stackH) / 2);
			}
		}
		for (const [id, total] of inTotals) {
			const pos = byId.get(id);
			if (pos) {
				const stackH = Math.min(pos.h - 10, total * pxPerUnit);
				tgtCursor.set(id, pos.y + (pos.h - stackH) / 2);
			}
		}

		// Sort links by target y to minimize crossings
		const sortedLinks = [...activeLinks].sort((a, b) => {
			const sa = byId.get(a.source)?.y ?? 0;
			const sb = byId.get(b.source)?.y ?? 0;
			if (sa !== sb) return sa - sb;
			const ta = byId.get(a.target)?.y ?? 0;
			const tb = byId.get(b.target)?.y ?? 0;
			return ta - tb;
		});

		const renderedLinks = sortedLinks.map((link, idx) => {
			const src = byId.get(link.source)!;
			const tgt = byId.get(link.target)!;
			const ribbonH = Math.max(6, link.count * pxPerUnit);

			const y0t = srcCursor.get(link.source) ?? src.y + src.h / 2 - ribbonH / 2;
			const y1t = tgtCursor.get(link.target) ?? tgt.y + tgt.h / 2 - ribbonH / 2;
			srcCursor.set(link.source, y0t + ribbonH);
			tgtCursor.set(link.target, y1t + ribbonH);

			const y0b = y0t + ribbonH;
			const y1b = y1t + ribbonH;
			const x0 = src.x + nodeW;
			const x1 = tgt.x;
			const dx = (x1 - x0) * 0.48;

			const fillPath = [
				`M ${x0} ${y0t}`,
				`C ${x0 + dx} ${y0t}, ${x1 - dx} ${y1t}, ${x1} ${y1t}`,
				`L ${x1} ${y1b}`,
				`C ${x1 - dx} ${y1b}, ${x0 + dx} ${y0b}, ${x0} ${y0b}`,
				"Z",
			].join(" ");

			const topEdgePath = `M ${x0} ${y0t} C ${x0 + dx} ${y0t}, ${x1 - dx} ${y1t}, ${x1} ${y1t}`;
			const bottomEdgePath = `M ${x0} ${y0b} C ${x0 + dx} ${y0b}, ${x1 - dx} ${y1b}, ${x1} ${y1b}`;

			const midX = (x0 + x1) / 2;
			const midY = ((y0t + y0b) / 2 + (y1t + y1b) / 2) / 2;

			return {
				key: `${link.source}__${link.target}`,
				gradId: `${gradientPrefix}-link-${idx}`,
				link,
				src,
				tgt,
				srcPalette: getNodePalette(link.source),
				tgtPalette: getNodePalette(link.target),
				fillPath,
				topEdgePath,
				bottomEdgePath,
				ribbonH,
				midX,
				midY,
			};
		});

		return {
			nodeW,
			col0x,
			col1x,
			col2x,
			col0,
			col1,
			col2,
			allPositioned,
			canvasHeight,
			renderedLinks,
		};
	}, [containerWidth, gradientPrefix, links, nodes]);

	const isLinkHighlighted = (item: (typeof layout.renderedLinks)[number]) => {
		if (!hovered) return false;
		if (hovered.kind === "link") return hovered.linkKey === item.key;
		return (
			item.link.source === hovered.nodeId || item.link.target === hovered.nodeId
		);
	};

	const isNodeConnectedToHover = (nodeId: string) => {
		if (!hovered) return true;
		if (hovered.kind === "node") {
			if (hovered.nodeId === nodeId) return true;
			return layout.renderedLinks.some(
				(r) =>
					(r.link.source === hovered.nodeId && r.link.target === nodeId) ||
					(r.link.target === hovered.nodeId && r.link.source === nodeId),
			);
		}
		return layout.renderedLinks.some(
			(r) =>
				r.key === hovered.linkKey &&
				(r.link.source === nodeId || r.link.target === nodeId),
		);
	};

	const columns = [
		{
			step: "01",
			label: labelAnalysis,
			x: layout.col0x,
			total: layout.col0.stageTotal,
		},
		{
			step: "02",
			label: labelVerify,
			x: layout.col1x,
			total: layout.col1.stageTotal,
		},
		{
			step: "03",
			label: labelTriage,
			x: layout.col2x,
			total: layout.col2.stageTotal,
		},
	];

	const arrow0x = Math.round(
		(layout.col0x + layout.nodeW + layout.col1x) / 2 - 8,
	);
	const arrow1x = Math.round(
		(layout.col1x + layout.nodeW + layout.col2x) / 2 - 8,
	);

	return (
		<div className="hidden w-full md:block" ref={containerRef}>
			{/* Unified stage header bar aligned directly above each column */}
			<div className="relative mb-3 h-8">
				{columns.map((col) => (
					<div
						key={col.step}
						className="absolute top-0 flex h-8 items-center justify-between rounded-lg border border-border/60 bg-muted/40 px-2.5"
						style={{ left: col.x, width: layout.nodeW }}
					>
						<div className="flex min-w-0 items-center gap-1.5">
							<span className="font-mono text-[10px] font-medium text-muted-foreground/75">
								{col.step}
							</span>
							<span className="truncate text-xs font-semibold tracking-wide text-foreground/90 uppercase">
								{col.label}
							</span>
						</div>
						<span className="ml-2 shrink-0 rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums ring-1 ring-inset ring-border/50">
							{formatCount(col.total)}
						</span>
					</div>
				))}
				<div
					className="pointer-events-none absolute top-2 text-muted-foreground/50"
					style={{ left: arrow0x }}
				>
					<ArrowRight className="size-4" />
				</div>
				<div
					className="pointer-events-none absolute top-2 text-muted-foreground/50"
					style={{ left: arrow1x }}
				>
					<ArrowRight className="size-4" />
				</div>
			</div>

			{/* Flow canvas: SVG gradient ribbons behind crisp HTML node cards */}
			<div
				className="relative select-none"
				style={{ height: layout.canvasHeight }}
			>
				<svg
					width={containerWidth}
					height={layout.canvasHeight}
					className="pointer-events-none absolute inset-0 overflow-visible"
				>
					<defs>
						{layout.renderedLinks.map((item) => (
							<linearGradient
								key={item.gradId}
								id={item.gradId}
								x1="0%"
								y1="0%"
								x2="100%"
								y2="0%"
							>
								<stop offset="0%" stopColor={item.srcPalette.accent} />
								<stop offset="100%" stopColor={item.tgtPalette.accent} />
							</linearGradient>
						))}
					</defs>
					{layout.renderedLinks.map((item) => {
						const highlighted = isLinkHighlighted(item);
						const dimmed = hovered !== null && !highlighted;
						return (
							<g
								key={item.key}
								className="pointer-events-auto cursor-pointer transition-opacity duration-200"
								style={{ opacity: dimmed ? 0.16 : 1 }}
								onMouseEnter={(e) => {
									setHovered({ kind: "link", linkKey: item.key });
									const rect = containerRef.current?.getBoundingClientRect();
									if (rect) {
										setLinkTooltip({
											sourceLabel: formatLabel(item.src.node),
											targetLabel: formatLabel(item.tgt.node),
											sourceColor: item.srcPalette.accent,
											targetColor: item.tgtPalette.accent,
											count: item.link.count,
											shareOfSource: formatPercent(
												item.link.count,
												item.src.node.count,
											),
											x: e.clientX - rect.left,
											y: e.clientY - rect.top,
										});
									}
								}}
								onMouseMove={(e) => {
									const rect = containerRef.current?.getBoundingClientRect();
									if (rect) {
										setLinkTooltip((prev) =>
											prev
												? {
														...prev,
														x: e.clientX - rect.left,
														y: e.clientY - rect.top,
													}
												: null,
										);
									}
								}}
								onMouseLeave={() => {
									setHovered(null);
									setLinkTooltip(null);
								}}
							>
								<path
									d={item.fillPath}
									fill={`url(#${item.gradId})`}
									fillOpacity={highlighted ? 0.36 : 0.22}
									className="transition-[fill-opacity] duration-200"
								/>
								<path
									d={item.topEdgePath}
									fill="none"
									stroke={`url(#${item.gradId})`}
									strokeWidth={highlighted ? 1.5 : 1}
									strokeOpacity={highlighted ? 0.7 : 0.35}
								/>
								<path
									d={item.bottomEdgePath}
									fill="none"
									stroke={`url(#${item.gradId})`}
									strokeWidth={highlighted ? 1.5 : 1}
									strokeOpacity={highlighted ? 0.7 : 0.35}
								/>
							</g>
						);
					})}
				</svg>

				{/* Subtle midpoint flow count badges */}
				{layout.renderedLinks.map((item) => {
					const highlighted = isLinkHighlighted(item);
					const dimmed = hovered !== null && !highlighted;
					return (
						<div
							key={`pill-${item.key}`}
							className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums shadow-sm backdrop-blur-sm transition-all duration-200 ${
								highlighted
									? "scale-105 border-foreground/20 bg-popover text-foreground"
									: "border-border/70 bg-background/90 text-foreground/80"
							}`}
							style={{
								left: item.midX,
								top: item.midY,
								opacity: dimmed ? 0.2 : 1,
							}}
						>
							{formatCount(item.link.count)}
						</div>
					);
				})}

				{/* Crisp HTML/Tailwind node cards */}
				{layout.allPositioned.map(({ node, x, y, h, stageTotal }) => {
					const palette = getNodePalette(node.id);
					const isActive = (node.count || 0) > 0;
					const connected = isNodeConnectedToHover(node.id);
					const isSelfHovered =
						hovered?.kind === "node" && hovered.nodeId === node.id;
					const share = formatPercent(node.count || 0, stageTotal);

					return (
						<div
							key={node.id}
							onMouseEnter={() =>
								isActive ? setHovered({ kind: "node", nodeId: node.id }) : null
							}
							onMouseLeave={() => setHovered(null)}
							style={{ left: x, top: y, width: layout.nodeW, height: h }}
							className={`absolute flex items-center justify-between gap-2 overflow-hidden rounded-xl border px-3 transition-all duration-200 ${
								isActive
									? `${palette.cardClass} shadow-sm ${
											isSelfHovered ? "ring-2 ring-foreground/10" : ""
										}`
									: "border-dashed border-border/60 bg-muted/20 text-muted-foreground/70"
							}`}
						>
							{/* Left vertical semantic accent bar for active nodes */}
							{isActive ? (
								<span
									className="absolute inset-y-2 left-0 w-[3.5px] rounded-r-full"
									style={{ backgroundColor: palette.accent }}
								/>
							) : null}

							<div
								className="flex min-w-0 flex-col justify-center pl-1 transition-opacity duration-200"
								style={{
									opacity: !isActive ? 0.72 : connected ? 1 : 0.4,
								}}
							>
								<div className="flex items-center gap-1.5">
									{!isActive ? (
										<span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
									) : null}
									<span
										className={`truncate text-xs ${
											isActive
												? "font-semibold text-foreground"
												: "font-medium text-muted-foreground"
										}`}
									>
										{formatLabel(node)}
									</span>
								</div>
								{isActive && h >= 54 ? (
									<span className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
										{share}
									</span>
								) : null}
							</div>

							<span
								className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums transition-opacity duration-200 ${
									isActive ? palette.badgeClass : "text-muted-foreground/60"
								}`}
								style={{
									opacity: !isActive ? 0.7 : connected ? 1 : 0.4,
								}}
							>
								{formatCount(node.count)}
							</span>
						</div>
					);
				})}

				{/* Floating link transition tooltip */}
				{linkTooltip ? (
					<div
						className="pointer-events-none absolute z-50 rounded-lg border bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur-sm"
						style={{
							left: Math.min(
								Math.max(12, linkTooltip.x + 14),
								Math.max(12, containerWidth - 220),
							),
							top: Math.max(4, linkTooltip.y - 54),
						}}
					>
						<div className="flex items-center gap-1.5 font-medium text-foreground">
							<span
								className="size-2 rounded-full"
								style={{ backgroundColor: linkTooltip.sourceColor }}
							/>
							<span>{linkTooltip.sourceLabel}</span>
							<ArrowRight className="size-3 text-muted-foreground" />
							<span
								className="size-2 rounded-full"
								style={{ backgroundColor: linkTooltip.targetColor }}
							/>
							<span>{linkTooltip.targetLabel}</span>
						</div>
						<div className="mt-1 flex items-center gap-2 text-muted-foreground tabular-nums">
							<span className="font-semibold text-foreground">
								{formatCount(linkTooltip.count)}
							</span>
							<span>·</span>
							<span>{linkTooltip.shareOfSource}</span>
						</div>
					</div>
				) : null}
			</div>
		</div>
	);
};

const formatFlowNodeLabel = (
	t: ScanTranslation,
	node: { id: string; stage: string; label: string },
) => {
	if (node.stage === "analysis") {
		return formatAnalysisResultLabel(t, node.id.replace("analysis_", ""));
	}
	if (node.stage === "verify") {
		return formatTruthResultLabel(t, node.id.replace("verify_", ""));
	}
	if (node.stage === "triage") {
		return formatTriageResultLabel(t, node.id.replace("triage_", ""));
	}
	return node.label;
};

const getResultFlowNodeLabel = (
	t: ScanTranslation,
	id: string,
	fallback: string,
) => {
	switch (id) {
		case "analysis_real":
			return scanT(t, "scan.results.flow.node.analysisReal", "Analysis Real");
		case "analysis_likely":
			return scanT(
				t,
				"scan.results.flow.node.analysisLikely",
				"Analysis Likely",
			);
		case "verify_true":
			return scanT(t, "scan.results.flow.node.verifyTrue", "Verify True");
		case "verify_likely":
			return scanT(t, "scan.results.flow.node.verifyLikely", "Verify Likely");
		case "verify_false":
			return scanT(t, "scan.results.flow.node.verifyFalse", "Verify False");
		case "verify_missing":
			return scanT(t, "scan.results.flow.node.verifyMissing", "Wait Verifying");
		case "triage_security_issue":
			return scanT(t, "scan.results.flow.node.triageTrue", "Triage True");
		case "triage_not_security":
			return scanT(t, "scan.results.flow.node.triageFalse", "Triage False");
		case "triage_missing":
			return scanT(t, "scan.results.flow.node.triageMissing", "Wait Triage");
		default:
			return fallback;
	}
};

export const ResultFlowChart = ({
	summary,
	t,
}: {
	summary?: ScanResultSummary | null;
	t: ScanTranslation;
}) => {
	const nodes = summary?.flow.nodes ?? [];
	const links = summary?.flow.links ?? [];
	const nodeById = new Map(nodes.map((node) => [node.id, node]));

	if (!summary || nodes.length === 0) {
		return (
			<div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-border/70 bg-muted/20 text-sm text-muted-foreground">
				{scanT(t, "scan.results.flowEmpty", "No candidates to visualize.")}
			</div>
		);
	}

	const activeVerifyLinks = links.filter(
		(link) => link.count > 0 && link.source.startsWith("analysis_"),
	);
	const activeTriageLinks = links.filter(
		(link) => link.count > 0 && link.source.startsWith("verify_"),
	);

	return (
		<>
			{/* Mobile stacked flow */}
			<div className="grid gap-4 md:hidden">
				<div className="grid gap-2">
					<div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
						<span className="font-mono text-[10px]">01</span>
						<span>{scanT(t, "scan.results.flowAnalysis", "Analysis")}</span>
					</div>
					<div className="grid grid-cols-2 gap-2">
						{nodes
							.filter((node) => node.stage === "analysis")
							.map((node) => {
								const palette = getNodePalette(node.id);
								const isActive = (node.count || 0) > 0;
								return (
									<div
										key={node.id}
										className={`relative flex items-center justify-between overflow-hidden rounded-xl border px-3 py-2.5 ${
											isActive
												? palette.cardClass
												: "border-dashed border-border/60 bg-muted/20 opacity-70"
										}`}
									>
										{isActive ? (
											<span
												className="absolute inset-y-2 left-0 w-[3px] rounded-r-full"
												style={{ backgroundColor: palette.accent }}
											/>
										) : null}
										<span className="truncate pl-1 text-xs font-medium">
											{formatFlowNodeLabel(t, node)}
										</span>
										<span
											className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
												isActive ? palette.badgeClass : "text-muted-foreground"
											}`}
										>
											{formatSummaryCount(node.count)}
										</span>
									</div>
								);
							})}
					</div>
				</div>

				{activeVerifyLinks.length > 0 ? (
					<div className="grid gap-2">
						<div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
							<span className="font-mono text-[10px]">02</span>
							<span>{scanT(t, "scan.results.flowVerify", "Verify")}</span>
						</div>
						{activeVerifyLinks.map((link) => {
							const target = nodeById.get(link.target);
							const source = nodeById.get(link.source);
							const palette = getNodePalette(link.target);
							return (
								<div
									key={`${link.source}-${link.target}`}
									className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-xl border px-3 py-2.5 ${palette.cardClass}`}
								>
									<span
										className="absolute inset-y-2 left-0 w-[3px] rounded-r-full"
										style={{ backgroundColor: palette.accent }}
									/>
									<div className="min-w-0 pl-1">
										<div className="truncate text-xs font-semibold">
											{target ? formatFlowNodeLabel(t, target) : link.target}
										</div>
										<div className="mt-0.5 text-[11px] text-muted-foreground">
											{scanT(t, "scan.results.flow.from", "from")}{" "}
											{getResultFlowNodeLabel(
												t,
												link.source,
												source ? formatFlowNodeLabel(t, source) : link.source,
											)}
										</div>
									</div>
									<span
										className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums ${palette.badgeClass}`}
									>
										{formatSummaryCount(link.count)}
									</span>
								</div>
							);
						})}
					</div>
				) : null}

				{activeTriageLinks.length > 0 ? (
					<div className="grid gap-2">
						<div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
							<span className="font-mono text-[10px]">03</span>
							<span>{scanT(t, "scan.results.flowTriage", "Triage")}</span>
						</div>
						{activeTriageLinks.map((link) => {
							const source = nodeById.get(link.source);
							const target = nodeById.get(link.target);
							const palette = getNodePalette(link.target);
							return (
								<div
									key={`${link.source}-${link.target}`}
									className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-xl border px-3 py-2.5 ${palette.cardClass}`}
								>
									<span
										className="absolute inset-y-2 left-0 w-[3px] rounded-r-full"
										style={{ backgroundColor: palette.accent }}
									/>
									<div className="min-w-0 pl-1">
										<div className="truncate text-xs font-semibold">
											{target ? formatFlowNodeLabel(t, target) : link.target}
										</div>
										<div className="mt-0.5 text-[11px] text-muted-foreground">
											{scanT(t, "scan.results.flow.from", "from")}{" "}
											{source ? formatFlowNodeLabel(t, source) : link.source}
										</div>
									</div>
									<span
										className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums ${palette.badgeClass}`}
									>
										{formatSummaryCount(link.count)}
									</span>
								</div>
							);
						})}
					</div>
				) : null}
			</div>

			{/* Desktop Sankey diagram */}
			<SankeyFlowDiagram
				nodes={nodes}
				links={links}
				formatLabel={(node) => formatFlowNodeLabel(t, node)}
				formatCount={formatSummaryCount}
				labelAnalysis={scanT(t, "scan.results.flowAnalysis", "Analysis")}
				labelVerify={scanT(t, "scan.results.flowVerify", "Verify")}
				labelTriage={scanT(t, "scan.results.flowTriage", "Triage")}
			/>
		</>
	);
};

export const RunningCapacityBars = ({
	running,
	limit,
}: {
	running: number;
	limit: number;
}) => {
	const blockCount = Math.max(1, limit, running);
	return (
		<div className="flex items-center justify-end gap-2">
			<div className="flex min-h-3 items-center gap-1">
				{Array.from({ length: blockCount }, (_, index) => (
					<span
						key={index}
						className={`h-3 w-1 rounded-[1px] shadow-[0_0_0_1px_hsl(var(--background))] ${
							index < running ? "bg-sky-500" : "bg-muted-foreground/20"
						}`}
					/>
				))}
			</div>
			<span className="min-w-12 text-right tabular-nums">
				{running} / {Math.max(1, limit)}
			</span>
		</div>
	);
};
