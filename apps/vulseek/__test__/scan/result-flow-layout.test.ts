import { describe, expect, it } from "vitest";
import {
	computeSankeyLayout,
	type FlowLink,
	type FlowNode,
} from "../../components/dashboard/scanning/result-flow-layout";

describe("computeSankeyLayout", () => {
	it("keeps both ends of every ribbon strictly inside source and target nodes at large counts", () => {
		const nodes: FlowNode[] = [
			{
				id: "analysis_real_vulnerability",
				stage: "analysis",
				label: "Real",
				count: 90,
			},
			{
				id: "analysis_likely_vulnerability",
				stage: "analysis",
				label: "Likely",
				count: 61,
			},
			{
				id: "analysis_plausible_but_unproven",
				stage: "analysis",
				label: "Plausible",
				count: 0,
			},
			{
				id: "analysis_false_positive",
				stage: "analysis",
				label: "False",
				count: 19,
			},
			{ id: "verify_true", stage: "verify", label: "Facts True", count: 129 },
			{
				id: "verify_likely",
				stage: "verify",
				label: "Facts Likely",
				count: 22,
			},
			{ id: "verify_false", stage: "verify", label: "Facts False", count: 0 },
			{
				id: "triage_security_issue",
				stage: "triage",
				label: "Security Issue",
				count: 87,
			},
			{
				id: "triage_non_security",
				stage: "triage",
				label: "Non Security",
				count: 9,
			},
			{
				id: "triage_hardening",
				stage: "triage",
				label: "Hardening",
				count: 48,
			},
			{
				id: "triage_needs_review",
				stage: "triage",
				label: "Needs Review",
				count: 7,
			},
		];
		const links: FlowLink[] = [
			{
				source: "analysis_real_vulnerability",
				target: "verify_true",
				count: 88,
			},
			{
				source: "analysis_real_vulnerability",
				target: "verify_likely",
				count: 2,
			},
			{
				source: "analysis_likely_vulnerability",
				target: "verify_true",
				count: 41,
			},
			{
				source: "analysis_likely_vulnerability",
				target: "verify_likely",
				count: 20,
			},
			{ source: "verify_true", target: "triage_security_issue", count: 86 },
			{ source: "verify_true", target: "triage_hardening", count: 35 },
			{ source: "verify_true", target: "triage_non_security", count: 8 },
			{ source: "verify_likely", target: "triage_security_issue", count: 1 },
			{ source: "verify_likely", target: "triage_hardening", count: 13 },
			{ source: "verify_likely", target: "triage_non_security", count: 1 },
			{ source: "verify_likely", target: "triage_needs_review", count: 7 },
		];

		const layout = computeSankeyLayout({ nodes, links, containerWidth: 780 });
		expect(layout.positionedLinks.length).toBe(links.length);

		for (const item of layout.positionedLinks) {
			expect(item.y0t).toBeGreaterThanOrEqual(item.src.y);
			expect(item.y0b).toBeLessThanOrEqual(item.src.y + item.src.h);
			expect(item.y1t).toBeGreaterThanOrEqual(item.tgt.y);
			expect(item.y1b).toBeLessThanOrEqual(item.tgt.y + item.tgt.h);
			expect(item.srcRibbonH).toBeGreaterThanOrEqual(2);
			expect(item.tgtRibbonH).toBeGreaterThanOrEqual(2);
		}
	});
});
