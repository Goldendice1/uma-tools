import test from 'tape';
import { addImplicitZeroHintSkills, calculateOwnedSkillCost, calculateRemainingSP, calculateSkillCost, calculateSkillRefund, filterChartSkillsByVisibility, getActivateableSkills, getBaseSkillsToTest, getRefundableSkills, getSkillsForChartList, isSkillHiddenByOwned, skillGroups } from './skill-chart-utils';
import skillmeta from '../../skill_meta.json';
import courseData from '../course_data.json';
import type { CourseData } from '../../uma-skill-tools/CourseData';
import { buildRaceParameters } from './simulation-utils';
import { defaultUmaState } from './uma-panel';

function findPositiveCostSkillChain() {
	return [...skillGroups.entries()].find(([, ids]) =>
		ids.length > 1 && ids.slice(0, 2).every(id => skillmeta[id]?.baseCost > 0)
	);
}

test('chart visibility filters exclude hidden skills before simulation', t => {
	const ids = ['200011', '200142', '200013', '202731'];
	const ownedGroup = skillmeta['200142']?.groupId;
	t.ok(ownedGroup, 'owned skill has a group');
	const hidden = filterChartSkillsByVisibility(ids, {
		hideOwned: true,
		hidePurple: true,
		hideNotInGame: true,
		ownedSkills: new Map(ownedGroup ? [[ownedGroup, '200142']] : []),
		hiddenSkills: new Set(['200011']),
	});

	t.deepEqual(hidden, [], 'manual, owned, purple, and unreleased hidden skills are all excluded');
	t.deepEqual(filterChartSkillsByVisibility(ids, {
		hideOwned: false,
		hidePurple: false,
		hideNotInGame: false,
		ownedSkills: new Map(),
		hiddenSkills: new Set(),
	}), ids, 'disabling filters preserves the selected skill list');
	t.end();
});

test('course activation filtering excludes running-style and distance-incompatible skills', t => {
	const course = courseData['10102'] as unknown as CourseData;
	const nigeOnlySkill = getActivateableSkills(
		['200531'],
		{ ...defaultUmaState, strategy: 'Senkou' },
		course,
		buildRaceParameters(1, 1, 1, 1, 'Senkou'),
	);
	const sprintOnlySkill = getActivateableSkills(
		['200651'],
		defaultUmaState,
		course,
		buildRaceParameters(1, 1, 1, 1, defaultUmaState.strategy),
	);

	t.deepEqual(nigeOnlySkill, [], 'skills requiring a different running style are excluded');
	t.deepEqual(sprintOnlySkill, [], 'skills requiring a different distance category are excluded');
	t.end();
});

test('skill list modes select imported hints, inherited skills, and saved custom skills', t => {
	const hintSkills = getSkillsForChartList('hints', new Map([['200011', 2], ['200142', 0]]), [], false);
	t.deepEqual(hintSkills, ['200011', '200142']);

	const inheritedSkills = getSkillsForChartList('inherited', new Map(), [], false);
	t.ok(inheritedSkills.length > 0);
	t.ok(inheritedSkills.every(id => id[0] === '9'));

	const customSkills = getSkillsForChartList('custom:my-list', new Map(), [
		{ id: 'my-list', name: 'My list', skillIds: ['200011', 'unknown'] },
	], false);
	t.deepEqual(customSkills, ['200011']);

	const evolutionSkills = getSkillsForChartList('all', new Map(), [], false, '100101');
	t.ok(evolutionSkills.includes('100101111'), 'the selected Uma evolution is available');
	t.notOk(evolutionSkills.includes('100102111'), 'another outfit evolution is excluded');
	const baseSkills = getBaseSkillsToTest({ ...defaultUmaState, outfitId: '100101' });
	t.ok(baseSkills.includes('100101111'), 'the base simulation list includes the selected Uma evolution');
	t.notOk(baseSkills.includes('100102111'), 'the base simulation list excludes another outfit evolution');
	const staleDataBaseSkills = getBaseSkillsToTest({ ...defaultUmaState, outfitId: '100202' }, true);
	t.ok(staleDataBaseSkills.includes('100202111'), 'the selected Uma evolution bypasses stale not-in-game metadata');
	t.end();
});

test('selected Uma evolutions bypass the not-in-game filter without replacing gold skills', t => {
	const outfitId = '100202';
	const evolutionId = '100202111';
	const goldSkillId = '200541';
	const listedSkills = getSkillsForChartList('all', new Map(), [], true, outfitId);
	const filteredSkills = filterChartSkillsByVisibility(listedSkills, {
		hideOwned: false,
		hidePurple: false,
		hideNotInGame: true,
		ownedSkills: new Map(),
		hiddenSkills: new Set(),
		outfitId,
	});

	t.ok(listedSkills.includes(evolutionId), 'the selected Uma evolution is included even if not-in-game metadata is stale');
	t.ok(filteredSkills.includes(evolutionId), 'visibility filtering keeps the selected Uma evolution');
	t.ok(filteredSkills.includes(goldSkillId), 'the related gold skill remains available as a fallback');
	t.end();
});

test('implicit zero-level hints include prerequisites and awakenings but not the innate unique skill', t => {
	const hints = addImplicitZeroHintSkills({
		'200531': 1,
		'201662': 1,
		'202371': 3,
		'200202': 4,
	}, '103401');

	for (const skillId of ['200532', '201661', '202372', '201452', '201611', '201612']) {
		t.equal(hints[skillId], 0, `${skillId} is included at hint level 0`);
	}
	t.notOk(Object.prototype.hasOwnProperty.call(hints, '100341'), 'the selected Uma unique skill is not added as a hint');
	t.equal(hints['200202'], 4, 'an existing hint level is preserved');

	const hintSkills = getSkillsForChartList('hints', new Map(Object.entries(hints)), [], false);
	t.ok(hintSkills.includes('200532'));
	t.ok(hintSkills.includes('201661'));
	t.ok(hintSkills.includes('200202'));
	t.notOk(hintSkills.includes('100341'));

	const otherUmaHints = addImplicitZeroHintSkills({}, '100101');
	t.equal(otherUmaHints['200512'], 0, 'awakening skills are read from the selected outfit');
	t.notOk(Object.prototype.hasOwnProperty.call(otherUmaHints, '100011'), 'a selected Uma unique skill is not added as a hint');
	t.end();
});

test('imported skill hints include matching outfit evolutions', t => {
	const hints = addImplicitZeroHintSkills({
		'200612': 1,
		'200154': 1,
		'200331': 3,
		'200352': 3,
		'200462': 1,
		'201592': 1,
		'200972': 1,
		'200362': 1,
		'201662': 1,
	}, '105301');
	const hintSkills = getSkillsForChartList('hints', new Map(Object.entries(hints)), [], true, '105301');

	for (const id of [
		'200151', '200152', '200154', '200332', '200331', '200352',
		'105301111', '105301121', '105301211',
	]) {
		t.ok(hintSkills.includes(id), `${id} is available from the imported hints`);
	}
	for (const id of ['407021', '407051', '408011', '408041', '409061', '410021', '412011']) {
		t.notOk(hintSkills.includes(id), `${id} is an evolution for a different Uma and is excluded`);
	}
	t.notOk(hintSkills.includes('100101111'), 'evolutions for other outfits are not added');
	const allSkills = getSkillsForChartList('all', new Map(), [], false, '105301');
	t.ok(allSkills.includes('105301111'), 'the selected outfit evolution remains in the full skill list');
	for (const id of ['407021', '407051', '408011', '408041', '409061', '410021', '412011']) {
		t.notOk(allSkills.includes(id), `${id} is not in the full skill list for this outfit`);
	}
	const chartSkills = getBaseSkillsToTest({ ...defaultUmaState, outfitId: '105301' });
	t.ok(chartSkills.includes('105301111'), 'the selected outfit evolution is simulated');
	for (const id of ['407021', '407051', '408011', '408041', '409061', '410021', '412011']) {
		t.notOk(chartSkills.includes(id), `${id} is not simulated for this outfit`);
	}
	t.end();
});

test('imported hints discard unreleased skills before inferring prerequisites', t => {
	const hints = addImplicitZeroHintSkills({
		'106701211': 1,
		'111901111': 1,
	}, '103401');

	for (const skillId of ['106701211', '111901111', '200014']) {
		t.notOk(Object.prototype.hasOwnProperty.call(hints, skillId), `${skillId} is not added to the available hint list`);
	}
	t.end();
});

test('same-rarity skill continuations inherit the shared hint level', t => {
	const zeroLevelHints = addImplicitZeroHintSkills({ '201452': 0 }, '');
	t.equal(zeroLevelHints['201451'], 0, 'End Closer Straightaways ◎ is included at level 0');

	const leveledHints = addImplicitZeroHintSkills({ '201452': 3 }, '');
	t.equal(leveledHints['201451'], 3, 'End Closer Straightaways ◎ shares the hint level');
	t.end();
});

test('imported evolutionary hints are limited to the selected outfit', t => {
	const hints = addImplicitZeroHintSkills({
		'100101111': 2,
		'100102111': 3,
	}, '100101');

	t.equal(hints['100101111'], 2, 'the selected outfit evolution hint is kept');
	t.notOk(Object.prototype.hasOwnProperty.call(hints, '100102111'), 'another outfit evolution hint is discarded');
	const staleDataHint = addImplicitZeroHintSkills({ '100202111': 2 }, '100202');
	t.equal(staleDataHint['100202111'], 2, 'a selected outfit evolution hint bypasses stale not-in-game metadata');
	t.end();
});

test('purchased skills seed level-zero prerequisite hints without becoming hints themselves', t => {
	const hints = addImplicitZeroHintSkills({}, '', ['200531']);

	t.equal(hints['200532'], 0, 'the purchased gold skill exposes its prerequisite');
	t.notOk(Object.prototype.hasOwnProperty.call(hints, '200531'), 'the purchased skill is not added as a hint');
	t.end();
});

test('grade-down hints do not infer unavailable upgrade skills', t => {
	const hints = addImplicitZeroHintSkills({
		'202302': 2,
		'200151': 2,
		'200432': 2,
		'200191': 2,
		'202343': 2,
	}, '');

	for (const skillId of ['202302', '200151', '200152', '200432', '200191', '200192', '202342', '202343']) {
		t.equal(hints[skillId], 2, `${skillId} retains the available level-2 hint`);
	}
	for (const skillId of ['202301', '200154', '200431', '200194', '202341']) {
		t.notOk(Object.prototype.hasOwnProperty.call(hints, skillId), `${skillId} is not inferred from a grade-down variant`);
	}
	for (const skillId of ['202303', '200153', '200433', '200193', '202344']) {
		t.notOk(Object.prototype.hasOwnProperty.call(hints, skillId), `${skillId} grade-down variant is not treated as an available hint`);
	}
	t.end();
});

test('skill SP cost deducts owned prerequisites and Fast Learner discount', t => {
	const chain = findPositiveCostSkillChain();
	t.ok(chain, 'skill data includes an upgrade chain');
	if (!chain) {
		t.end();
		return;
	}

	const [groupId, ids] = chain;
	const baseSkill = ids[0];
	const upgrade = ids[1];
	const regularCost = calculateSkillCost(upgrade, new Map(), new Map());
	const prerequisiteOwnedCost = calculateSkillCost(upgrade, new Map(), new Map([[groupId, baseSkill]]));
	const alreadyOwnedCost = calculateSkillCost(upgrade, new Map(), new Map([[groupId, upgrade]]));
	const fastLearnerCost = calculateSkillCost(upgrade, new Map(), new Map(), true);

	t.ok(regularCost > 0);
	t.ok(prerequisiteOwnedCost < regularCost);
	t.equal(alreadyOwnedCost, regularCost, 'owned skill retains its acquisition cost in the chart');
	t.ok(fastLearnerCost < regularCost);
	t.ok(calculateSkillCost(baseSkill, new Map(), new Map([[groupId, upgrade]])) > 0, 'downgrade candidates retain their regular acquisition cost');
	t.ok(calculateSkillRefund(baseSkill, new Map([[groupId, upgrade]])) > 0, 'downgrading is shown as a separate refund');
	t.equal(calculateSkillRefund(upgrade, new Map([[groupId, upgrade]])), calculateOwnedSkillCost([upgrade]), 'removing an owned skill refunds its full cost');
	const ownedSkills = new Map([[groupId, upgrade]]);
	t.deepEqual(
		getRefundableSkills(ownedSkills).sort(),
		[baseSkill, upgrade].sort(),
		'refund list contains the downgrade and removal choices',
	);
	t.deepEqual(
		getSkillsForChartList('refunds', new Map(), [], false, '', ownedSkills),
		getRefundableSkills(ownedSkills),
		'refund candidates are available as a separate chart list',
	);
	t.end();
});

test('owned skill SP total counts prerequisite tiers once', t => {
	const chain = findPositiveCostSkillChain();
	t.ok(chain, 'skill data includes an upgrade chain');
	if (!chain) {
		t.end();
		return;
	}

	const [, ids] = chain;
	const meta = skillmeta as Record<string, { baseCost?: number }>;
	const expected = (meta[ids[0]]?.baseCost ?? 0) + (meta[ids[1]]?.baseCost ?? 0);
	t.equal(calculateOwnedSkillCost([ids[0]]), meta[ids[0]]?.baseCost ?? 0);
	t.equal(calculateOwnedSkillCost([ids[1]]), expected);
	t.equal(calculateOwnedSkillCost([ids[0], ids[1]]), expected);
	t.end();
});

test('owned skill SP total applies hint and Fast Learner discounts', t => {
	const skillId = '200142';
	const baseCost = (skillmeta as Record<string, { baseCost?: number }>)[skillId]?.baseCost ?? 0;
	const hints = new Map([[skillId, 3]]);

	t.equal(calculateOwnedSkillCost([skillId], hints), 63, 'hint discounts preserve exact integer prices');
	t.equal(calculateOwnedSkillCost([skillId], hints, true), 56);
	t.equal(calculateSkillCost(skillId, hints, new Map()), 63);
	t.end();
});

test('remaining SP counts only skill costs added after import', t => {
	const chain = findPositiveCostSkillChain();
	t.ok(chain, 'skill data includes an upgrade chain');
	if (!chain) {
		t.end();
		return;
	}

	const [groupId, ids] = chain;
	const baseSkill = ids[0];
	const upgrade = ids[1];
	const importedSP = 250;
	const importedSkills = [baseSkill];

	t.equal(
		calculateRemainingSP(importedSP, importedSkills, importedSkills),
		importedSP,
		'imported skills are already accounted for in the imported SP balance',
	);
	t.equal(
		calculateRemainingSP(importedSP, [upgrade], importedSkills),
		importedSP - calculateSkillCost(upgrade, new Map(), new Map([[groupId, baseSkill]])),
		'adding an upgrade deducts only its incremental SP cost',
	);
	t.ok(
		calculateRemainingSP(importedSP, [baseSkill], [upgrade]) > importedSP,
		'downgrading an imported upgrade refunds its SP difference',
	);
	t.ok(calculateSkillCost(baseSkill, new Map(), new Map([[groupId, upgrade]])) > 0, 'refund suggestions do not turn acquisition cost negative');
	t.end();
});

test('Hide Owned keeps takable skill upgrades visible', t => {
	const groupId = skillmeta['200142']?.groupId;
	if (!groupId) {
		t.fail('Non-Standard Distance ○ has a skill group');
		t.end();
		return;
	}
	const owned = new Map<string, string>([[groupId, '200142']]);

	t.ok(isSkillHiddenByOwned('200142', owned), 'hides the owned skill');
	t.notOk(isSkillHiddenByOwned('200141', owned), 'keeps the upgrade available');
	t.end();
});
