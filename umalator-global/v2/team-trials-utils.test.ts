import test from 'tape';
import {
	applyConditionProbability,
	getViableSkillConditionMatches,
	getSkillConditionMatches,
	getTeamTrialCourseIds,
	getTeamTrialSampleCount,
	areSkillConditionsMatched,
	TEAM_TRIAL_CATEGORIES,
} from './team-trials-utils';

test('condition matching is automatic for Team Trials and optional for single tracks', t => {
	t.notOk(areSkillConditionsMatched(false, 'single'));
	t.ok(areSkillConditionsMatched(true, 'single'));
	t.ok(areSkillConditionsMatched(false, 'single', true), 'the available-hints list always evaluates required race conditions');
	for (const category of TEAM_TRIAL_CATEGORIES) {
		t.ok(areSkillConditionsMatched(false, category.value), `${category.label} matches skill conditions by default`);
	}
	t.end();
});

test('Team Trials uses Global Sprint terminology for short-distance courses', t => {
	t.equal(TEAM_TRIAL_CATEGORIES.find(category => category.value === 'short')?.label, 'Sprint');
	t.end();
});

test('Team Trials selects the matching surface and distance category', t => {
	const courses = {
		'10101': { raceTrackId: 10001, surface: 1 as const, distanceType: 1 as const },
		'10201': { raceTrackId: 10002, surface: 1 as const, distanceType: 2 as const },
		'10301': { raceTrackId: 10003, surface: 1 as const, distanceType: 3 as const },
		'10401': { raceTrackId: 10004, surface: 1 as const, distanceType: 4 as const },
		'11203': { raceTrackId: 10201, surface: 1 as const, distanceType: 3 as const },
		'20101': { raceTrackId: 10001, surface: 2 as const, distanceType: 1 as const },
		'20201': { raceTrackId: 10002, surface: 2 as const, distanceType: 2 as const },
		'20301': { raceTrackId: 10003, surface: 2 as const, distanceType: 3 as const },
		'20401': { raceTrackId: 10004, surface: 2 as const, distanceType: 4 as const },
		'11102': { raceTrackId: 10101, surface: 2 as const, distanceType: 2 as const },
		'11302': { raceTrackId: 10103, surface: 2 as const, distanceType: 2 as const },
		'11402': { raceTrackId: 10104, surface: 2 as const, distanceType: 2 as const },
		'11502': { raceTrackId: 10105, surface: 2 as const, distanceType: 2 as const },
	};

	t.deepEqual(getTeamTrialCourseIds(courses, 'short'), ['10101']);
	t.deepEqual(getTeamTrialCourseIds(courses, 'mile'), ['10201']);
	t.deepEqual(getTeamTrialCourseIds(courses, 'medium'), ['10301']);
	t.deepEqual(getTeamTrialCourseIds(courses, 'long'), ['10401']);
	t.deepEqual(getTeamTrialCourseIds(courses, 'dirt'), ['20201']);
	t.end();
});

test('Team Trials rounds the chosen sample total up to a complete track cycle', t => {
	t.equal(getTeamTrialSampleCount(500, 17), 510);
	t.equal(getTeamTrialSampleCount(500, 50), 500);
	t.throws(() => getTeamTrialSampleCount(0, 17), /positive integer/);
	t.end();
});

test('condition-matched skill data records overrides and occurrence probability', t => {
	const matches = getSkillConditionMatches({
		seasonal: { alternatives: [{ condition: 'season==2&weather==3&ground_condition==1&ground_type==1' }] },
		multipleQualities: { alternatives: [{ condition: 'ground_condition==2@ground_condition==3@ground_condition==4' }] },
		surfaceOnly: { alternatives: [{ condition: 'ground_type==2' }] },
		unconditional: { alternatives: [{ condition: 'phase==2' }] },
	});

	t.deepEqual(matches.seasonal.variants[0].overrides, {
		season: 2,
		weather: 3,
		groundCondition: 1,
	});
	t.ok(Math.abs(matches.seasonal.variants[0].probability - 0.22 * 0.11 * 0.77) < 1e-12);
	t.deepEqual(matches.multipleQualities.variants.map(item => item.overrides), [
		{ groundCondition: 2 },
		{ groundCondition: 3 },
		{ groundCondition: 4 },
	]);
	const combined = getViableSkillConditionMatches(
		['multipleQualities'],
		matches,
		() => true,
	);
	t.deepEqual(combined.conditions.multipleQualities.variants.map(item => item.overrides), [
		{ groundCondition: 2 },
	]);
	t.ok(Math.abs(combined.conditions.multipleQualities.variants[0].probability - 0.23) < 1e-12);
	t.notOk(matches.surfaceOnly, 'surface conditions are not treated as random variants');
	t.notOk(matches.unconditional);
	t.end();
});

test('precondition branches are tested independently and equivalent branches combine', t => {
	const matches = getSkillConditionMatches({
		wet: {
			alternatives: [{
				condition: 'weather==3',
				precondition: 'ground_condition==3@ground_condition==4',
			}],
		},
		firmOrWetEffects: {
			alternatives: [
				{ condition: 'phase==2', precondition: 'ground_condition==2@ground_condition==3@ground_condition==4' },
				{ condition: 'phase==2', precondition: 'ground_condition==1' },
			],
		},
		partial: {
			alternatives: [{ condition: 'phase==2', precondition: 'ground_condition==2@ground_condition==3' }],
		},
	});

	t.deepEqual(matches.wet.variants.map(item => item.overrides), [
		{ weather: 3, groundCondition: 3 },
		{ weather: 3, groundCondition: 4 },
	]);
	const viable = getViableSkillConditionMatches(
		['wet', 'firmOrWetEffects', 'partial'],
		matches,
		(id, overrides) => id !== 'partial' || overrides.groundCondition === 3,
	);
	t.deepEqual(viable.conditions.wet.variants.map(item => item.overrides), [
		{ weather: 3, groundCondition: 3 },
	]);
	t.ok(Math.abs(viable.conditions.wet.variants[0].probability - 0.0132) < 1e-12);
	t.deepEqual(viable.conditions.firmOrWetEffects.variants.map(item => item.overrides), [
		{ groundCondition: 2 },
		{ groundCondition: 1 },
	]);
	t.ok(Math.abs(viable.conditions.firmOrWetEffects.variants[0].probability - 0.23) < 1e-12);
	t.ok(Math.abs(viable.conditions.firmOrWetEffects.variants[1].probability - 0.77) < 1e-12);
	t.deepEqual(viable.conditions.partial.variants.map(item => item.overrides), [
		{ groundCondition: 3 },
	]);
	t.ok(Math.abs(viable.conditions.partial.variants[0].probability - 0.07) < 1e-12);
	t.end();
});

test('equivalent OR requirements combine across condition types', t => {
	const matches = getSkillConditionMatches({
		seasonAndWeather: {
			alternatives: [{
				condition: 'weather==2@weather==3',
				precondition: 'season==1@season==4',
			}],
		},
	});
	const viable = getViableSkillConditionMatches(
		['seasonAndWeather'],
		matches,
		() => true,
	);

	t.equal(viable.conditions.seasonAndWeather.variants.length, 1);
	t.deepEqual(viable.conditions.seasonAndWeather.variants[0].overrides, {
		season: 1,
		weather: 2,
	});
	t.ok(Math.abs(viable.conditions.seasonAndWeather.variants[0].probability - 0.2706) < 1e-12);
	t.end();
});

test('skills without a viable condition test are omitted; unconditioned skills test defaults', t => {
	const result = getViableSkillConditionMatches(
		['available', 'unavailable', 'unconditioned'],
		{
			available: { variants: [{ overrides: { season: 2 }, probability: 0.22, alternativeIndex: 0 }] },
			unavailable: { variants: [] },
		},
		(id, overrides) => id !== 'unavailable' && (id !== 'available' || overrides.season === 2),
	);

	t.deepEqual(result.skills, ['available', 'unconditioned']);
	t.deepEqual(result.conditions.available.variants.map(item => item.overrides), [{ season: 2 }]);
	t.notOk(result.conditions.unconditioned);
	t.end();
});

test('Team Trials retains a skill viable on only some tracks in the collection', t => {
	const sprintTrackSupportsCornerSkill = [false, true, false];
	const result = getViableSkillConditionMatches(
		['corner-skill'],
		undefined,
		() => sprintTrackSupportsCornerSkill.some(supportsSkill => supportsSkill),
	);

	t.deepEqual(result.skills, ['corner-skill'], 'the skill remains listed when one Sprint track supports it');
	t.end();
});

test('condition weights use the supplied season and weather distributions', t => {
	const matches = getSkillConditionMatches({
		spring: { alternatives: [{ condition: 'season==1' }] },
		summer: { alternatives: [{ condition: 'season==2' }] },
		fall: { alternatives: [{ condition: 'season==3' }] },
		winter: { alternatives: [{ condition: 'season==4' }] },
		sunny: { alternatives: [{ condition: 'weather==1' }] },
		cloudy: { alternatives: [{ condition: 'weather==2' }] },
		rain: { alternatives: [{ condition: 'weather==3' }] },
		snow: { alternatives: [{ condition: 'weather==4' }] },
	});

	t.deepEqual(
		['spring', 'summer', 'fall', 'winter', 'sunny', 'cloudy', 'rain', 'snow']
			.map(id => matches[id].variants[0].probability),
		[0.4, 0.22, 0.12, 0.26, 0.58, 0.3, 0.11, 0.01]
	);
	t.end();
});

test('Team Trials condition variants override the single-track settings for skill availability', t => {
	const matches = getSkillConditionMatches({
		firmConditions: { alternatives: [{ condition: 'ground_condition==1' }] },
		springRunner: { alternatives: [{ condition: 'season==1' }] },
		cloudyDays: { alternatives: [{ condition: 'weather==2' }] },
	});
	const matchConditions = areSkillConditionsMatched(false, 'short');
	const result = getViableSkillConditionMatches(
		['firmConditions', 'springRunner', 'cloudyDays'],
		matchConditions ? matches : undefined,
		(id, overrides) => {
			const race = { groundCondition: 4, season: 4, weather: 4, ...overrides };
			return id === 'firmConditions' ? race.groundCondition === 1
				: id === 'springRunner' ? race.season === 1
					: race.weather === 2;
		},
	);

	t.deepEqual(result.skills, ['firmConditions', 'springRunner', 'cloudyDays']);
	t.deepEqual(
		result.skills.map(id => result.conditions[id].variants[0].probability),
		[0.77, 0.4, 0.3],
	);
	t.end();
});

test('condition probability scales mean and only retains a likely median', t => {
	t.deepEqual(applyConditionProbability(4, 3, 0.25), { mean: 1, median: 0 });
	t.deepEqual(applyConditionProbability(4, 3, 0.6), { mean: 2.4, median: 3 });
	t.throws(() => applyConditionProbability(4, 3, 1.1), /between 0 and 1/);
	t.end();
});
