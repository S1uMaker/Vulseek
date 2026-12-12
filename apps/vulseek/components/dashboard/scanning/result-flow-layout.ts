export type FlowNode = {
	id: string;
	stage: string;
	label: string;
	count: number;
};

export type FlowLink = {
	source: string;
	target: string;
	count: number;
};

export type PositionedNode = {
	node: FlowNode;
	x: number;
	y: number;
	h: number;
	stageTotal: number;
};

export type PositionedLink = {
	key: string;
	link: FlowLink;
	src: PositionedNode;
	tgt: PositionedNode;
	y0t: number;
	y0b: number;
	y1t: number;
	y1b: number;
	srcRibbonH: number;
	tgtRibbonH: number;
	fillPath: string;
	topEdgePath: string;
	bottomEdgePath: string;
	midX: number;
	midY: number;
};

const ACTIVE_NODE_BASE_H = 56;
const ACTIVE_NODE_MAX_EXTRA_H = 34;
const ZERO_NODE_H = 36;
const NODE_GAP = 10;
const CANVAS_PAD_Y = 4;
const NODE_RIBBON_PAD_Y = 5;
const MIN_READABLE_RIBBON_H = 2.5;

export function layoutColumnBalanced(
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

function allocateSideHeights(
	links: FlowLink[],
	node: PositionedNode,
	pxPerUnit: number,
): number[] {
	if (links.length === 0) return [];
	const usableH = Math.max(4, node.h - NODE_RIBBON_PAD_Y * 2);
	const minPerLink = Math.min(MIN_READABLE_RIBBON_H, usableH / links.length);
	const desired = links.map((link) =>
		Math.max(minPerLink, link.count * pxPerUnit),
	);
	const desiredTotal = desired.reduce((sum, h) => sum + h, 0);
	if (desiredTotal <= usableH) {
		return desired;
	}
	const excess = desiredTotal - usableH;
	const shrinkable = desired.reduce(
		(sum, h) => sum + Math.max(0, h - minPerLink),
		0,
	);
	if (shrinkable <= 0) {
		const scale = usableH / desiredTotal;
		return desired.map((h) => h * scale);
	}
	const shrinkRatio = Math.min(1, excess / shrinkable);
	return desired.map((h) => h - Math.max(0, h - minPerLink) * shrinkRatio);
}

export function computeSankeyLayout({
	nodes,
	links,
	containerWidth,
}: {
	nodes: FlowNode[];
	links: FlowLink[];
	containerWidth: number;
}) {
	const nodeW = Math.max(156, Math.min(206, Math.floor(containerWidth * 0.24)));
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

	const outLinksByNode = new Map<string, FlowLink[]>();
	const inLinksByNode = new Map<string, FlowLink[]>();
	for (const link of activeLinks) {
		const outList = outLinksByNode.get(link.source) ?? [];
		outList.push(link);
		outLinksByNode.set(link.source, outList);

		const inList = inLinksByNode.get(link.target) ?? [];
		inList.push(link);
		inLinksByNode.set(link.target, inList);
	}

	let pxPerUnit = 22;
	for (const [id, list] of outLinksByNode) {
		const pos = byId.get(id);
		const total = list.reduce((sum, l) => sum + l.count, 0);
		if (pos && total > 0) {
			pxPerUnit = Math.min(pxPerUnit, (pos.h - NODE_RIBBON_PAD_Y * 2) / total);
		}
	}
	for (const [id, list] of inLinksByNode) {
		const pos = byId.get(id);
		const total = list.reduce((sum, l) => sum + l.count, 0);
		if (pos && total > 0) {
			pxPerUnit = Math.min(pxPerUnit, (pos.h - NODE_RIBBON_PAD_Y * 2) / total);
		}
	}

	// Sort links by source y then target y to minimize crossings
	const sortedLinks = [...activeLinks].sort((a, b) => {
		const sa = byId.get(a.source)?.y ?? 0;
		const sb = byId.get(b.source)?.y ?? 0;
		if (sa !== sb) return sa - sb;
		const ta = byId.get(a.target)?.y ?? 0;
		const tb = byId.get(b.target)?.y ?? 0;
		return ta - tb;
	});

	const srcSideHeights = new Map<FlowLink, number>();
	const tgtSideHeights = new Map<FlowLink, number>();
	const srcCursor = new Map<string, number>();
	const tgtCursor = new Map<string, number>();

	for (const [id] of outLinksByNode) {
		const pos = byId.get(id)!;
		const nodeLinks = sortedLinks.filter((l) => l.source === id);
		const heights = allocateSideHeights(nodeLinks, pos, pxPerUnit);
		const stackH = heights.reduce((sum, h) => sum + h, 0);
		srcCursor.set(id, pos.y + (pos.h - stackH) / 2);
		nodeLinks.forEach((l, idx) => srcSideHeights.set(l, heights[idx]!));
	}

	for (const [id] of inLinksByNode) {
		const pos = byId.get(id)!;
		const nodeLinks = sortedLinks.filter((l) => l.target === id);
		const heights = allocateSideHeights(nodeLinks, pos, pxPerUnit);
		const stackH = heights.reduce((sum, h) => sum + h, 0);
		tgtCursor.set(id, pos.y + (pos.h - stackH) / 2);
		nodeLinks.forEach((l, idx) => tgtSideHeights.set(l, heights[idx]!));
	}

	const positionedLinks: PositionedLink[] = sortedLinks.map((link) => {
		const src = byId.get(link.source)!;
		const tgt = byId.get(link.target)!;
		const srcRibbonH = srcSideHeights.get(link) ?? MIN_READABLE_RIBBON_H;
		const tgtRibbonH = tgtSideHeights.get(link) ?? MIN_READABLE_RIBBON_H;

		const y0t =
			srcCursor.get(link.source) ?? src.y + src.h / 2 - srcRibbonH / 2;
		const y1t =
			tgtCursor.get(link.target) ?? tgt.y + tgt.h / 2 - tgtRibbonH / 2;
		srcCursor.set(link.source, y0t + srcRibbonH);
		tgtCursor.set(link.target, y1t + tgtRibbonH);

		const y0b = y0t + srcRibbonH;
		const y1b = y1t + tgtRibbonH;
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
			link,
			src,
			tgt,
			y0t,
			y0b,
			y1t,
			y1b,
			srcRibbonH,
			tgtRibbonH,
			fillPath,
			topEdgePath,
			bottomEdgePath,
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
		positionedLinks,
	};
}
