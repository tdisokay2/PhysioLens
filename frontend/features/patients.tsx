"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, FlaskConical, Plus, Search } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { DataTable } from "@/components/data-table";
import {
	ErrorPanel,
	Filter,
	Heading,
	Loading,
	Page,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import {
	initials,
	nameMatches,
	type Patient,
	type Side,
	sideLabel,
} from "@/lib/domain";
import { patientsQuery } from "@/lib/queries";

const columns: ColumnDef<Patient>[] = [
	{
		accessorKey: "display_name",
		header: "Bệnh nhân",
		cell: ({ row }) => (
			<Link className="person-link" href={`/patients/${row.original.id}`}>
				<span className="avatar" aria-hidden="true">
					{initials(row.original.display_name)}
				</span>
				{row.original.display_name}
			</Link>
		),
	},
	{
		accessorKey: "patient_code",
		header: "Mã hồ sơ",
		cell: ({ row }) => (
			<span className="mono">{row.original.patient_code}</span>
		),
	},
	{
		accessorKey: "age",
		header: "Tuổi",
		cell: ({ row }) => row.original.age ?? "—",
	},
	{
		accessorKey: "affected_side",
		header: "Bên ảnh hưởng",
		cell: ({ row }) => sideLabel[row.original.affected_side],
	},
	{
		id: "source",
		header: "Dữ liệu",
		cell: () => (
			<span className="badge badge-mock">
				<FlaskConical size={13} /> Giả lập
			</span>
		),
	},
	{
		id: "open",
		header: "",
		cell: ({ row }) => (
			<Link
				className="icon-link"
				href={`/patients/${row.original.id}`}
				aria-label={`Xem hồ sơ ${row.original.display_name}`}
			>
				<ArrowUpRight size={16} />
			</Link>
		),
	},
];

function CreatePatient() {
	const [open, setOpen] = useState(false);
	const [notice, setNotice] = useState("");
	const client = useQueryClient();
	const create = useMutation({
		mutationFn: api.createPatient,
		onSuccess: (patient) => {
			client.setQueryData(["patients", patient.id], patient);
			void client.invalidateQueries({ queryKey: ["patients"] });
			void client.invalidateQueries({ queryKey: ["counts"] });
			setNotice(`Đã tạo hồ sơ ${patient.display_name}.`);
			setOpen(false);
		},
	});
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (create.isPending) return;
		const fields = new FormData(event.currentTarget);
		const age = String(fields.get("age") ?? "");
		create.mutate({
			patient_code: String(fields.get("code") ?? "").trim(),
			display_name: String(fields.get("name") ?? "").trim(),
			age: age ? Number(age) : null,
			affected_side: fields.get("side") as Side,
			is_synthetic: true,
		});
	}
	return (
		<>
			<Dialog
				open={open}
				onOpenChange={(next) => {
					if (!create.isPending) {
						create.reset();
						setOpen(next);
					}
				}}
			>
				<DialogTrigger asChild>
					<Button>
						<Plus size={17} /> Tạo hồ sơ
					</Button>
				</DialogTrigger>
				<DialogContent
					title="Tạo hồ sơ giả lập"
					description="Chỉ nhập mã và tên minh họa dành cho buổi trình diễn."
				>
					<form className="form-stack" onSubmit={submit}>
						<label className="field" htmlFor="patient-code">
							<span>Mã hồ sơ</span>
							<Input
								id="patient-code"
								name="code"
								required
								maxLength={64}
								placeholder="DEMO-016"
								pattern=".*\S.*"
							/>
						</label>
						<label className="field" htmlFor="patient-name">
							<span>Tên hiển thị</span>
							<Input
								id="patient-name"
								name="name"
								required
								maxLength={120}
								placeholder="Tên minh họa"
								pattern=".*\S.*"
							/>
						</label>
						<div className="form-pair">
							<label className="field" htmlFor="patient-age">
								<span>Tuổi (tùy chọn)</span>
								<Input
									id="patient-age"
									name="age"
									type="number"
									min={0}
									max={130}
									step={1}
								/>
							</label>
							<Filter
								name="Bên ảnh hưởng"
								inputName="side"
								defaultValue="right"
								required
							>
								<option value="right">Phải</option>
								<option value="left">Trái</option>
							</Filter>
						</div>
						{create.error && (
							<ErrorPanel
								error={
									create.error instanceof ApiError &&
									create.error.status === 409
										? new Error("Mã hồ sơ đã được sử dụng. Hãy chọn mã khác.")
										: create.error
								}
							/>
						)}
						<div className="dialog-actions">
							<DialogClose asChild>
								<Button variant="outline" disabled={create.isPending}>
									Đóng
								</Button>
							</DialogClose>
							<Button type="submit" disabled={create.isPending}>
								{create.isPending ? "Đang lưu…" : "Lưu hồ sơ"}
							</Button>
						</div>
					</form>
				</DialogContent>
			</Dialog>
			<span role="status" className="sr-only">
				{notice}
			</span>
		</>
	);
}

export function Patients() {
	const query = useQuery(patientsQuery());
	const [search, setSearch] = useState("");
	const [side, setSide] = useState("");
	const rows = (query.data ?? []).filter(
		(patient) =>
			nameMatches(patient, search) && (!side || patient.affected_side === side),
	);
	return (
		<Page>
			<Heading
				title="Hồ sơ bệnh nhân"
				description="Tra cứu hồ sơ giả lập và xem lịch sử tập theo từng bệnh nhân."
			>
				<CreatePatient />
			</Heading>
			{query.isPending ? (
				<Loading />
			) : query.isError ? (
				<ErrorPanel error={query.error} retry={() => void query.refetch()} />
			) : (
				<section className="panel">
					<div className="panel-head">
						<div>
							<h2>Danh sách hồ sơ</h2>
							<p>{query.data.length} hồ sơ trong không gian demo</p>
						</div>
					</div>
					<div className="filters">
						<label className="field search-field" htmlFor="patient-search">
							<span>Tìm hồ sơ</span>
							<div>
								<Search size={17} />
								<Input
									id="patient-search"
									value={search}
									onChange={(event) => setSearch(event.target.value)}
									placeholder="Tên hoặc mã hồ sơ"
								/>
							</div>
						</label>
						<Filter
							name="Bên ảnh hưởng"
							value={side}
							onChange={(event) => setSide(event.target.value)}
						>
							<option value="">Tất cả</option>
							<option value="left">Trái</option>
							<option value="right">Phải</option>
						</Filter>
					</div>
					<DataTable
						rows={rows}
						columns={columns}
						label="Danh sách hồ sơ bệnh nhân"
					/>
				</section>
			)}
		</Page>
	);
}
