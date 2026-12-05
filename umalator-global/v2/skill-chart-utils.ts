/**
 * Utility functions for Skill Chart mode
 *
 * Ported from umalator/BasinnChart.tsx for v2
 */

import { Region, RegionList } from '../../uma-skill-tools/Region';
import { CourseData } from '../../uma-skill-tools/CourseData';
import { RaceParameters } from '../../uma-skill-tools/RaceParameters';
import { getParser } from '../../uma-skill-tools/ConditionParser';
import { buildBaseStats, buildSkillData, Perspective } from '../../uma-skill-tools/RaceSolverBuilder';
import type { UmaState } from './uma-panel';
import type { SkillChartResult } from './skill-chart-types';

// Import data files
import skilldata from '../skill_data.json';
import skillmeta from '../../skill_meta.json';
import umas from '../../umas.json';
import globalUmas from '../umas.json';
import notInGame from '../not-in-game.json';
import type { SavedSkillList } from './skill-lists';

const notInGameSkillSet = new Set(notInGame.skills);

export interface ChartSkillVisibilityFilters {
	hideOwned: boolean;
	hidePurple: boolean;
	hideNotInGame: boolean;
	ownedSkills: ReadonlyMap<string, string>;
	hiddenSkills: ReadonlySet<string>;
	outfitId?: string;
}

export function isSkillHiddenByChartFilters(
	skillId: string,
	filters: ChartSkillVisibilityFilters
): boolean {
	const isSelectedUmaEvolution = !!filters.outfitId &&
		isEvolutionSkillForUma(skillId, filters.outfitId);
	return filters.hiddenSkills.has(skillId) ||
		(filters.hideOwned && isSkillHiddenByOwned(skillId, filters.ownedSkills)) ||
		(filters.hidePurple && isPurpleSkill(skillId)) ||
		(filters.hideNotInGame && notInGameSkillSet.has(skillId) && !isSelectedUmaEvolution);
}

export function filterChartSkillsByVisibility(
	skills: string[],
	filters: ChartSkillVisibilityFilters
): string[] {
	return skills.filter(skillId => !isSkillHiddenByChartFilters(skillId, filters));
}

/**
 * Check if a skill is a purple (evolved) variant
 */
export function isPurpleSkill(id: string): boolean {
	const iconId = skillmeta[id]?.iconId;
	if (!iconId) return false;
	return iconId[iconId.length - 1] === '4';
}

function isEvolutionSkillForUma(skillId: string, outfitId: string): boolean {
	return skilldata[skillId]?.rarity === 6 && (
		skillId[0] === '4' ||
		skillId === '92111091' ||
		(outfitId.length === 6 && skillId.startsWith(outfitId))
	);
}

/**
 * Skill groups sorted by rarity and upgraded/downgraded status
 * Used for SP cost calculation
 */
export const skillGroups = Object.keys(skilldata).sort((a, b) =>
	// Sort by:
	//   - rarity (lowest to highest: white → gold → pink)
	//   - if rarity is same, sort ○ before ◎ (◎ skills have lower ID than ○ counterparts)
	//   - sort purple versions last (to avoid counting towards total cost)
	Number(isPurpleSkill(a)) - Number(isPurpleSkill(b)) || skilldata[a].rarity - skilldata[b].rarity || +b - +a
).reduce((groups, id) => {
	const groupId = skillmeta[id]?.groupId;
	if (groupId) {
		if (groups.has(groupId)) {
			groups.get(groupId).push(id);
		} else {
			groups.set(groupId, [id]);
		}
	}
	return groups;
}, new Map<string, string[]>());

export function addImplicitZeroHintSkills(
	hints: Record<string, number>,
	outfitId: string,
	ownedSkills: string[] = []
): Record<string, number> {
	const isAvailableSkill = (skillId: string) =>
		Object.prototype.hasOwnProperty.call(skilldata, skillId) &&
		(!notInGameSkillSet.has(skillId) || isEvolutionSkillForUma(skillId, outfitId)) &&
		!isPurpleSkill(skillId) &&
		(skilldata[skillId].rarity !== 6 || isEvolutionSkillForUma(skillId, outfitId));
	const result = Object.fromEntries(
		Object.entries(hints).filter(([skillId]) =>
			isAvailableSkill(skillId)
		)
	);
	const addHint = (skillId: string, level: number) => {
		if (isAvailableSkill(skillId)) {
			result[skillId] = Math.max(result[skillId] ?? 0, level);
		}
	};
	const addZeroHint = (skillId: string) => {
		if (!Object.prototype.hasOwnProperty.call(result, skillId)) addHint(skillId, 0);
	};

	const outfitMatch = /^(\d{4})(\d{2})$/.exec(outfitId);
	if (outfitMatch) {
		type UmaOutfitData = { awakenings?: unknown } | string;
		type UmaData = { outfits?: Record<string, UmaOutfitData> };
		const character = (globalUmas as Record<string, UmaData>)[outfitMatch[1]];
		const outfit = character?.outfits?.[outfitId];
		if (outfit && typeof outfit === 'object' && Array.isArray(outfit.awakenings)) {
			for (const skillId of outfit.awakenings) {
				if (typeof skillId === 'string') addZeroHint(skillId);
			}
		}
	}

	for (const [skillId, hintLevel] of Object.entries(result)) {
		const groupId = skillmeta[skillId]?.groupId;
		const group = groupId ? skillGroups.get(groupId) : undefined;
		if (!group) continue;
		for (const relatedSkillId of group) {
			if (skilldata[relatedSkillId].rarity === skilldata[skillId].rarity ||
				isEvolutionSkillForUma(relatedSkillId, outfitId)) {
				addHint(relatedSkillId, hintLevel);
			}
		}
	}

	const hintAndOwnedSkills = new Set([
		...Object.keys(result),
		...ownedSkills.filter(isAvailableSkill),
	]);
	for (const skillId of hintAndOwnedSkills) {
		const groupId = skillmeta[skillId]?.groupId;
		const group = groupId ? skillGroups.get(groupId) : undefined;
		const skillIndex = group?.indexOf(skillId) ?? -1;
		if (!group || skillIndex <= 0) continue;
		for (let i = 0; i < skillIndex; i++) {
			addZeroHint(group[i]);
		}
	}

	return result;
}

export function isSkillHiddenByOwned(skillId: string, ownedSkills: ReadonlyMap<string, string>): boolean {
	const groupId = skillmeta[skillId]?.groupId;
	return groupId !== undefined && ownedSkills.get(groupId) === skillId;
}

/**
 * Scale base SP cost by hint level
 * Hint levels 1-3: 10% reduction per level
 * Hint levels 4-5: 30% + 5% per level above 3
 */
function scaleBaseCost(baseCost: number, hint: number, fastLearner: boolean): number {
	const hintCostPercent = hint <= 3 ? 100 - 10 * hint : 65 - 5 * (hint - 4);
	const fastLearnerPercent = fastLearner ? 90 : 100;
	return Math.floor(baseCost * hintCostPercent * fastLearnerPercent / 10000);
}

/**
 * Calculate total SP cost for acquiring a skill
 * Considers skill groups, hint levels, and owned skills
 */
export function calculateSkillCost(
	id: string,
	hints: Map<string, number>,
	ownedSkills: Map<string, string>,
	fastLearner: boolean = false
): number {
	const groupId = skillmeta[id]?.groupId;
	if (!groupId) return 0;

	const group = skillGroups.get(groupId);
	if (!group) return 0;

	const existing = ownedSkills.get(groupId);
	const targetIndex = group.indexOf(id);
	if (targetIndex < 0) return 0;
	const ownedIndex = existing ? group.indexOf(existing) : -1;
	const firstUnownedIndex = ownedIndex >= targetIndex ? -1 : ownedIndex;
	let cost = 0;
	for (let i = firstUnownedIndex + 1; i <= targetIndex; ++i) {
		const hint = hints.get(group[i]) || 0;
		cost += scaleBaseCost(skillmeta[group[i]].baseCost, hint, fastLearner);
	}

	return cost;
}

export function calculateSkillRefund(
	id: string,
	ownedSkills: ReadonlyMap<string, string>,
	hints: ReadonlyMap<string, number> = new Map(),
	fastLearner: boolean = false
): number {
	const groupId = skillmeta[id]?.groupId;
	const ownedId = groupId ? ownedSkills.get(groupId) : undefined;
	if (!ownedId || !groupId) return 0;

	const refund = calculateOwnedSkillCost([ownedId], hints, fastLearner) -
		(id === ownedId ? 0 : calculateOwnedSkillCost([id], hints, fastLearner));
	return Math.max(0, refund);
}

export function getRefundableSkills(
	ownedSkills: ReadonlyMap<string, string>,
	hints: ReadonlyMap<string, number> = new Map(),
	fastLearner: boolean = false
): string[] {
	const refundable: string[] = [];
	for (const [groupId, ownedId] of ownedSkills) {
		const group = skillGroups.get(groupId);
		if (!group?.includes(ownedId)) continue;
		for (const id of group) {
			if (calculateSkillRefund(id, ownedSkills, hints, fastLearner) > 0) {
				refundable.push(id);
			}
		}
	}
	return refundable;
}

/**
 * Calculate the discounted SP cost of owned skills, counting each prerequisite
 * chain only through its highest owned tier.
 */
export function calculateOwnedSkillCost(
	skills: string[],
	hints: ReadonlyMap<string, number> = new Map(),
	fastLearner: boolean = false
): number {
	const selectedByGroup = new Map<string, Set<string>>();
	let total = 0;
	const skillCost = (id: string) => scaleBaseCost(
		skillmeta[id]?.baseCost ?? 0,
		hints.get(id) ?? 0,
		fastLearner
	);

	for (const id of skills) {
		const meta = skillmeta[id];
		if (!meta) continue;
		const groupId = meta.groupId;
		if (!groupId) {
			total += skillCost(id);
			continue;
		}
		if (!selectedByGroup.has(groupId)) selectedByGroup.set(groupId, new Set());
		selectedByGroup.get(groupId)!.add(id);
	}

	for (const [groupId, selectedInGroup] of selectedByGroup) {
		const group = skillGroups.get(groupId);
		if (!group) {
			for (const id of selectedInGroup) total += skillCost(id);
			continue;
		}
		let highestOwnedIndex = -1;
		for (let i = 0; i < group.length; i++) {
			if (selectedInGroup.has(group[i])) highestOwnedIndex = i;
		}
		for (let i = 0; i <= highestOwnedIndex; i++) {
			total += skillCost(group[i]);
		}
	}

	return total;
}

export function calculateRemainingSP(
	importedSP: number,
	currentSkills: string[],
	importedSkills: string[],
	hints: ReadonlyMap<string, number> = new Map(),
	fastLearner: boolean = false
): number {
	return importedSP -
		calculateOwnedSkillCost(currentSkills, hints, fastLearner) +
		calculateOwnedSkillCost(importedSkills, hints, fastLearner);
}

/**
 * Get uma outfit ID for a character-specific skill (unique or inherited)
 * Returns null if skill is not character-specific or uma doesn't exist
 *
 * Skill ID patterns:
 * - Unique: 100XXX (e.g., 100681 → uma 1068, outfit 106801)
 * - Inherited: 90XXX or 9XXXX (e.g., 900681 → uma 1068)
 */
export function umaForUniqueSkill(skillId: string): string | null {
	const sid = parseInt(skillId);

	// Handle inherited skills (9xxxxx pattern)
	if (skillId[0] === '9' && skillId.length >= 6) {
		// Extract uma ID: 90XXX → uma 10XX, 9XXXX → uma 1XXX
		// Pattern: 9 + (uma_id - 1000 padded to 4 digits) + variant
		const umaDigits = skillId.slice(1, 5); // e.g., "0068" from "900681"
		const umaId = 1000 + parseInt(umaDigits, 10); // 1000 + 68 = 1068
		const baseUmaId = umaId.toString();

		// Return first outfit for this uma (01 suffix)
		const outfitId = `${baseUmaId}01`;
		if (umas[baseUmaId] && umas[baseUmaId].outfits[outfitId]) {
			return outfitId;
		}
		return null;
	}

	// Handle unique skills (100xxx-199xxx pattern)
	if (sid < 100000 || sid >= 200000) return null;

	const remainder = sid - 100001;
	if (remainder < 0) return null;

	const i = Math.floor(remainder / 10) % 1000;
	const v = Math.floor(remainder / 10 / 1000) + 1;

	const umaId = i.toString().padStart(3, '0');
	const baseUmaId = `1${umaId}`;
	const outfitId = `${baseUmaId}${v.toString().padStart(2, '0')}`;

	if (umas[baseUmaId] && umas[baseUmaId].outfits[outfitId]) {
		return outfitId;
	}

	return null;
}

/**
 * Filter skills to only those that can activate on the given course
 * Uses condition parser to check if skill has valid activation regions
 */
export function getActivateableSkills(
	skills: string[],
	uma: UmaState,
	course: CourseData,
	racedef: RaceParameters
): string[] {
	const parser = getParser();

	// Build base stats for condition checking
	const baseStats = buildBaseStats(
		{
			speed: uma.speed,
			stamina: uma.stamina,
			power: uma.power,
			guts: uma.guts,
			wisdom: uma.wisdom,
			strategy: uma.strategy,
			distanceAptitude: uma.distanceAptitude,
			surfaceAptitude: uma.surfaceAptitude,
			strategyAptitude: uma.strategyAptitude,
			mood: uma.mood
		} as any,
		uma.mood
	);

	// Create region covering entire course
	const wholeCourse = new RegionList();
	wholeCourse.push(new Region(0, course.distance));

	return skills.filter(id => {
		let sd;
		try {
			sd = buildSkillData(baseStats, racedef, course, wholeCourse, parser, id, Perspective.Any);
		} catch (_) {
			return false;
		}
		// Skill is activateable if it has at least one trigger with valid regions
		return sd.some(trigger => trigger.regions.length > 0 && trigger.regions[0].start < 9999);
	});
}

/**
 * List of pink (unique) skills that are universally accessible
 * - Welfare/collaboration event alternate unique inherits
 * - Skills starting with '4' (scenario skills)
 */
const universallyAccessiblePinks = ['92111091' /* welfare kraft alt pink unique inherit */]
	.concat(Object.keys(skilldata).filter(id => id[0] === '4'));

/**
 * Check if a skill is a "general" skill that should be tested in chart mode
 * - Rarity < 3 (white and gold skills)
 * - OR universally accessible pink skills
 */
export function isGeneralSkill(id: string): boolean {
	return skilldata[id]?.rarity < 3 || universallyAccessiblePinks.indexOf(id) > -1;
}

/**
 * Get base list of skills to test in chart mode.
 * Includes general skills and evolutions available to the selected outfit.
 *
 * When `hideNotInGame` is true, ALSO pre-filters out skills that aren't on
 * the live Global server (per not-in-game.json). This saves chart-mode
 * simulation time on skills that would be filtered from the display anyway —
 * roughly 60% of the previously-tested skills on a typical fast-forward.
 */
export function getBaseSkillsToTest(uma: UmaState, hideNotInGame: boolean = false): string[] {
	return Object.keys(skilldata).filter(id => {
		if (!isGeneralSkill(id) && !isEvolutionSkillForUma(id, uma.outfitId)) return false;
		if (hideNotInGame && notInGameSkillSet.has(id) && !isEvolutionSkillForUma(id, uma.outfitId)) return false;
		return true;
	});
}

export function getSkillsForChartList(
	selection: string,
	hints: Map<string, number>,
	customLists: SavedSkillList[],
	hideNotInGame: boolean,
	outfitId: string = '',
	ownedSkills: ReadonlyMap<string, string> = new Map(),
	fastLearner: boolean = false
): string[] {
	let ids: string[];
	if (selection === 'inherited') {
		ids = Object.keys(skilldata).filter(id => id[0] === '9');
	} else if (selection === 'hints') {
		ids = Array.from(hints.keys());
	} else if (selection === 'refunds') {
		ids = getRefundableSkills(ownedSkills, hints, fastLearner);
	} else if (selection.startsWith('custom:')) {
		const list = customLists.find(item => `custom:${item.id}` === selection);
		ids = list?.skillIds ?? [];
	} else {
		ids = Object.keys(skilldata).filter(id =>
			isGeneralSkill(id) || isEvolutionSkillForUma(id, outfitId)
		);
	}

	return [...new Set(ids)].filter(id =>
		Object.prototype.hasOwnProperty.call(skilldata, id) &&
		(!hideNotInGame || !notInGameSkillSet.has(id) || isEvolutionSkillForUma(id, outfitId))
	);
}

/**
 * Create empty result row for skills that haven't been tested yet
 */
export function getNullRow(skillId: string): SkillChartResult {
	return {
		id: skillId,
		min: 0,
		max: 0,
		mean: 0,
		median: 0,
		results: [],
		runData: null as any
	};
}

/**
 * Calculate statistics from sorted results array
 */
export function calculateStats(results: number[]): {
	min: number;
	max: number;
	mean: number;
	median: number;
} {
	if (results.length === 0) {
		return { min: 0, max: 0, mean: 0, median: 0 };
	}

	const sorted = [...results].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);

	return {
		min: sorted[0],
		max: sorted[sorted.length - 1],
		mean: sorted.reduce((sum, v) => sum + v, 0) / sorted.length,
		median: sorted.length % 2 === 0
			? (sorted[mid - 1] + sorted[mid]) / 2
			: sorted[mid]
	};
}
