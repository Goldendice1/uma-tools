/**
 * Skill Chart Pane Component
 *
 * Copyright (c) 2026 TheCing (https://github.com/TheCing/uma-tools)
 * Licensed under GPL-3.0-or-later
 *
 * Main table for skill chart mode with TanStack table
 */

import { h, Fragment } from 'preact';
import { useState, useMemo, useEffect, useId, useRef } from 'preact/hooks';
import { EyeOff } from 'lucide-react';
import {
	type ColumnDef, type SortingState,
	useReactTable, flexRender, getSortedRowModel, getCoreRowModel
} from '@tanstack/react-table';

import type { SkillChartResult } from './skill-chart-types';
import { calculateSkillCost, calculateSkillRefund, isSkillHiddenByChartFilters, umaForUniqueSkill } from './skill-chart-utils';
import skillnames from '../skillnames.json';
import skillmeta from '../../skill_meta.json';
import umas from '../../umas.json';
import icons from '../../icons.json';

interface SkillChartPaneProps {
	data: SkillChartResult[];
	courseDistance: number;
	hints: Map<string, number>;
	fastLearner: boolean;
	hasSkills: Map<string, string>;
	isRefundList: boolean;
	outfitId: string;
	updateHint: (id: string, hint: number) => void;
	onRunTypeChange: (type: string) => void;
	onSelectionChange: (skillId: string) => void;
	onInfoClick: (skillId: string) => void;
	onDblClickRow: (skillId: string) => void;
	expandedContent?: (skillId: string, runData: any, courseDistance: number, sampleCount?: number) => any;
	showUmaIcons: boolean;
	hideOwned: boolean;
	hidePurple: boolean;
	hideNotInGame: boolean;
	dirty?: boolean;
	selectedSkillId?: string;
	hiddenSkills: Set<string>;
	onHideSkill: (skillId: string) => void;
}

/**
 * Format bashin value for display
 */
function formatBasinn(info: any) {
	return info.getValue().toFixed(2).replace('-0.00', '0.00') + ' L';
}

/**
 * Skill name cell with icon
 */
function SkillNameCell(props: { id: string; showUmaIcons: boolean }) {
	const { id, showUmaIcons } = props;

	// Debug: log if id is missing
	if (!id) {
		console.warn('[SkillNameCell] Missing skill id');
		return <div class="v2-skill-chart-skill-name"><span>???</span></div>;
	}

	// skillnames values are arrays like ["Name"] or ["JP", "EN"] — prefer last (EN)
	const names = skillnames[id];
	const name = names?.[names.length - 1] || names?.[0] || id;

	if (showUmaIcons) {
		const umaId = umaForUniqueSkill(id);
		if (umaId && icons[umaId]) {
			return (
				<div class="v2-skill-chart-skill-name">
					<img src={icons[umaId]} alt="" />
					<span>{name}</span>
				</div>
			);
		}
	}

	return (
		<div class="v2-skill-chart-skill-name">
			<img src={`/uma-tools/icons/${skillmeta[id]?.iconId || 'skill_empty'}.png`} alt="" />
			<span>{name}</span>
		</div>
	);
}

/**
 * SP Cost cell with hint adjustment buttons
 */
function SkillCostCell(props: {
	id: string;
	hint: number;
	hints: Map<string, number>;
	ownedSkills: Map<string, string>;
	fastLearner: boolean;
	updateHint: (id: string, hint: number) => void;
}) {
	const { id, hint, hints, ownedSkills, fastLearner, updateHint } = props;
	const cost = calculateSkillCost(id, hints, ownedSkills, fastLearner);

	return (
		<Fragment>
			<button
				class={`v2-hint-btn v2-hint-down${hint === 0 ? ' disabled' : ''}`}
				disabled={hint === 0}
				onClick={() => updateHint(id, hint - 1)}
				type="button"
			>
				<div class="v2-hint-btn-bg"></div>
				<span class="v2-hint-btn-text">−</span>
			</button>
			<span class="v2-hinted-cost">{cost}</span>
			<button
				class={`v2-hint-btn v2-hint-up${hint === 5 ? ' disabled' : ''}`}
				disabled={hint === 5}
				onClick={() => updateHint(id, hint + 1)}
				type="button"
			>
				<div class="v2-hint-btn-bg"></div>
				<span class="v2-hint-btn-text">+</span>
			</button>
			{hint > 0 && <span class="v2-hint-level">{hint}</span>}
		</Fragment>
	);
}

/**
 * Render sortable header with radio button for run type selection
 */
function headerRenderer(
	radioGroup: string,
	selectedType: string,
	type: string,
	text: string,
	onClick: (type: string) => void
) {
	function click(e: Event) {
		e.stopPropagation();
		onClick(type);
	}
	return (c: any) => (
		<div class="v2-skill-chart-header">
			<input
				type="radio"
				name={radioGroup}
				checked={selectedType === type}
				title={`Show ${text.toLowerCase()} on chart`}
				onClick={click}
			/>
			<span onClick={c.header.column.getToggleSortingHandler()}>{text}</span>
		</div>
	);
}

/**
 * Main Skill Chart Table Component
 */
export function SkillChartPane(props: SkillChartPaneProps) {
	const radioGroup = useId();
	const [selectedType, setSelectedType] = useState('median');

	function headerClick(type: string) {
		setSelectedType(type);
		props.onRunTypeChange(type + 'run');
	}

	const filteredData = useMemo(() => {
		const filters = {
			hideOwned: props.hideOwned,
			hidePurple: props.hidePurple,
			hideNotInGame: props.hideNotInGame,
			ownedSkills: props.hasSkills,
			hiddenSkills: props.hiddenSkills,
			outfitId: props.outfitId,
		};
		return props.data.filter(row => !isSkillHiddenByChartFilters(row.id, filters));
	}, [props.data, props.hideOwned, props.hidePurple, props.hideNotInGame, props.hasSkills, props.hiddenSkills, props.outfitId]);

	const columns: ColumnDef<SkillChartResult, any>[] = useMemo(() => [{
		id: 'hide',
		header: () => null,
		accessorKey: 'id',
		cell: (info) => (
			<button
				class="v2-skill-hide-btn"
				title="Hide skill"
				type="button"
				onClick={(e) => { e.stopPropagation(); props.onHideSkill(info.getValue()); }}
			>
				<EyeOff size={12} />
			</button>
		),
		enableSorting: false,
		size: 28,
	}, {
		header: () => <span>Skill name</span>,
		accessorKey: 'id',
		cell: (info) => <SkillNameCell id={info.getValue<string>()} showUmaIcons={props.showUmaIcons} />,
		sortingFn: (a, b, _) => {
			const nameA = skillnames[a.getValue<string>('id')] || '';
			const nameB = skillnames[b.getValue<string>('id')] || '';
			return nameA < nameB ? -1 : 1;
		}
	}, {
		header: headerRenderer(radioGroup, selectedType, 'min', 'Minimum', headerClick),
		accessorKey: 'min',
		cell: formatBasinn
	}, {
		header: headerRenderer(radioGroup, selectedType, 'max', 'Maximum', headerClick),
		accessorKey: 'max',
		cell: formatBasinn,
		sortDescFirst: true
	}, {
		header: headerRenderer(radioGroup, selectedType, 'mean', 'Mean', headerClick),
		accessorKey: 'mean',
		cell: formatBasinn,
		sortDescFirst: true
	}, {
		header: headerRenderer(radioGroup, selectedType, 'median', 'Median', headerClick),
		accessorKey: 'median',
		cell: formatBasinn,
		sortDescFirst: true
	}, {
		header: (c) => <span onClick={c.header.column.getToggleSortingHandler()}>SP Cost</span>,
		id: 'spcost',
		accessorFn: (row) => ({ id: row.id, hint: props.hints.get(row.id) || 0 }),
		cell: (info) => (
			<SkillCostCell
				{...info.getValue()}
				hints={props.hints}
				ownedSkills={props.hasSkills}
				fastLearner={props.fastLearner}
				updateHint={props.updateHint}
			/>
		),
		sortingFn: (a, b) => {
			const ac = calculateSkillCost(a.getValue('id'), props.hints, props.hasSkills, props.fastLearner);
			const bc = calculateSkillCost(b.getValue('id'), props.hints, props.hasSkills, props.fastLearner);
			return +(bc < ac) - +(ac < bc);
		},
		sortDescFirst: false
	}, ...(props.isRefundList ? [{
		header: (c: any) => <span
			title="SP recovered by downgrading or removing this skill"
			onClick={c.header.column.getToggleSortingHandler()}
		>SP Refund</span>,
		id: 'sprefund',
		accessorFn: (row: SkillChartResult) =>
			calculateSkillRefund(row.id, props.hasSkills, props.hints, props.fastLearner),
		cell: (info: any) => info.getValue() > 0
			? <span>{info.getValue().toLocaleString()} SP</span>
			: <span>—</span>,
		sortDescFirst: true,
	} as ColumnDef<SkillChartResult, any>] : []), {
		header: (c) => <span onClick={c.header.column.getToggleSortingHandler()}>L / SP</span>,
		id: 'bsp',
		accessorFn: (row) => row.mean / calculateSkillCost(row.id, props.hints, props.hasSkills, props.fastLearner),
		cell: (info) => {
			const x = info.getValue();
			return <span>{Number.isFinite(x) ? x.toFixed(6) : '--'}</span>;
		},
		sortingFn: (a, b) => {
			const x = a.getValue('bsp');
			const y = b.getValue('bsp');
			const xf = Number.isFinite(x);
			const yf = Number.isFinite(y);
			return xf && yf ? +(y < x) - +(x < y) : +xf - +yf;
		},
		sortDescFirst: true
	}], [selectedType, props.showUmaIcons, props.hints, props.fastLearner, props.hasSkills, props.isRefundList, radioGroup, props.onHideSkill]);

	const [sorting, setSorting] = useState<SortingState>([{
		id: props.isRefundList ? 'sprefund' : 'bsp',
		desc: true,
	}]);
	useEffect(() => {
		setSorting([{ id: props.isRefundList ? 'sprefund' : 'bsp', desc: true }]);
	}, [props.isRefundList]);

	const table = useReactTable({
		columns,
		data: filteredData,
		getCoreRowModel: getCoreRowModel(),
		getSortedRowModel: getSortedRowModel(),
		onSortingChange: setSorting,
		enableSortingRemoval: false,
		state: { sorting }
	});

	function handleClick(e: MouseEvent) {
		const tr = (e.target as HTMLElement).closest('tr');
		if (tr == null) return;
		e.stopPropagation();

		const id = tr.dataset.skillid;
		if (!id) return;

		if ((e.target as HTMLElement).tagName === 'IMG') {
			props.onInfoClick(id);
			return;
		}

		// Single click: update track visualization
		props.onSelectionChange(id);
	}

	function handleDblClick(e: MouseEvent) {
		const tr = (e.target as HTMLElement).closest('tr');
		if (tr == null) return;
		e.stopPropagation();
		e.preventDefault();

		const id = tr.dataset.skillid;
		if (!id) return;

		if ((e.target as HTMLElement).tagName === 'IMG') {
			return;
		}

		// Double click: add skill to uma
		props.onDblClickRow(id);
	}

	// IntersectionObserver virtualization — only render cells for visible rows
	const root = useRef<HTMLDivElement>(null);
	const inView = useRef(new Map<string, boolean>());
	const [, forceRerender] = useState(false);
	useEffect(() => {
		const rootElement = root.current;
		if (!rootElement) return;

		const observer = new IntersectionObserver((entries) => {
			let changed = false;
			entries.forEach(entry => {
				const id = (entry.target as HTMLElement).dataset.skillid;
				if (!id) return;
				const isIntersecting = entry.isIntersecting;
				if ((inView.current.get(id) ?? false) !== isIntersecting) {
					inView.current.set(id, isIntersecting);
					changed = true;
				}
			});
			if (changed) forceRerender(value => !value);
		}, {
			root: rootElement,
			rootMargin: "68px 0px 68px 0px"
		});
		rootElement.querySelectorAll<HTMLTableRowElement>('tbody tr[data-skillid]')
			.forEach(row => observer.observe(row));
		return () => observer.disconnect();
	}, [filteredData]);

	return (
		<div class={`v2-skill-chart-wrapper${props.dirty ? ' dirty' : ''}`} ref={root}>
			<table class="v2-skill-chart-table">
				<thead>
					{table.getHeaderGroups().map(headerGroup => (
						<tr key={headerGroup.id}>
							{headerGroup.headers.map(header => (
								<th key={header.id} colSpan={header.colSpan}>
									{!header.isPlaceholder && (
										<div
											class={`v2-column-header ${({
												'asc': 'sorted-asc',
												'desc': 'sorted-desc',
												'false': ''
											})[header.column.getIsSorted() as string]}`}
											title={header.column.getCanSort() ? ({
												'asc': 'Sort ascending',
												'desc': 'Sort descending',
												'false': 'Clear sort'
											})[header.column.getNextSortingOrder() as string] : ''}
										>
											{flexRender(header.column.columnDef.header, header.getContext())}
										</div>
									)}
								</th>
							))}
						</tr>
					))}
				</thead>
				<tbody onClick={handleClick} onDblClick={handleDblClick}>
					{table.getRowModel().rows.map(row => {
						const id = row.getValue('id') as string;

						if (inView.current.get(id)) {
							return (
								<tr key={row.id} data-skillid={id} class={props.selectedSkillId === id ? 'selected' : ''}>
									{row.getAllCells().map(cell => (
										<td key={cell.id}>
											{flexRender(cell.column.columnDef.cell, cell.getContext())}
										</td>
									))}
								</tr>
							);
						} else {
							return <tr key={row.id} data-skillid={id}>{((skillnames as any)[id]?.slice(-1)[0]) ?? id}</tr>;
						}
					})}
				</tbody>
			</table>
		</div>
	);
}
