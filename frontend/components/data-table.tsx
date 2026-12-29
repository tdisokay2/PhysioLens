"use client";

import {
	type ColumnDef,
	flexRender,
	getCoreRowModel,
	getPaginationRowModel,
	getSortedRowModel,
	type SortingState,
	useReactTable,
} from "@tanstack/react-table";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	ChevronLeft,
	ChevronRight,
} from "lucide-react";
import { useState } from "react";
import { Empty } from "./shared";
import { Button } from "./ui/button";

export function DataTable<Row>({
	rows,
	columns,
	label,
	initialSort = [],
}: {
	rows: Row[];
	columns: ColumnDef<Row>[];
	label: string;
	initialSort?: SortingState;
}) {
	const [sorting, setSorting] = useState<SortingState>(initialSort);
	const table = useReactTable({
		data: rows,
		columns,
		state: { sorting },
		onSortingChange: setSorting,
		initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
		getCoreRowModel: getCoreRowModel(),
		getSortedRowModel: getSortedRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
	});
	const page = table.getState().pagination.pageIndex;
	if (!rows.length) return <Empty>Không có bản ghi phù hợp.</Empty>;
	return (
		<>
			<section className="table-scroll" aria-label={label}>
				<table>
					<caption className="sr-only">{label}</caption>
					<thead>
						{table.getHeaderGroups().map((group) => (
							<tr key={group.id}>
								{group.headers.map((header) => {
									const sorted = header.column.getIsSorted();
									const title = flexRender(
										header.column.columnDef.header,
										header.getContext(),
									);
									const Icon =
										sorted === "asc"
											? ArrowUp
											: sorted === "desc"
												? ArrowDown
												: ArrowUpDown;
									return (
										<th
											key={header.id}
											scope="col"
											aria-sort={
												sorted === "asc"
													? "ascending"
													: sorted === "desc"
														? "descending"
														: undefined
											}
										>
											{header.column.getCanSort() ? (
												<button
													type="button"
													className="sort-button"
													onClick={header.column.getToggleSortingHandler()}
												>
													{title}
													<Icon size={13} />
												</button>
											) : (
												title
											)}
										</th>
									);
								})}
							</tr>
						))}
					</thead>
					<tbody>
						{table.getRowModel().rows.map((row) => (
							<tr key={row.id}>
								{row.getVisibleCells().map((cell) => (
									<td key={cell.id}>
										{flexRender(cell.column.columnDef.cell, cell.getContext())}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</section>
			<div className="pagination">
				<span>
					{rows.length} bản ghi · Trang {page + 1}/{table.getPageCount()}
				</span>
				<div>
					<Button
						variant="outline"
						aria-label="Trang trước"
						disabled={!table.getCanPreviousPage()}
						onClick={() => table.previousPage()}
					>
						<ChevronLeft size={16} />
					</Button>
					<Button
						variant="outline"
						aria-label="Trang sau"
						disabled={!table.getCanNextPage()}
						onClick={() => table.nextPage()}
					>
						<ChevronRight size={16} />
					</Button>
				</div>
			</div>
		</>
	);
}
