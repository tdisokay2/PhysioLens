"use client";

import {
	AlertCircle,
	ArrowLeft,
	CheckCircle2,
	Clock3,
	FlaskConical,
	Inbox,
	Video,
	XCircle,
} from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import {
	angle,
	elapsed,
	number,
	type Session,
	sessionDuration,
	type Source,
	sourceLabel,
	type Status,
	statusLabel,
} from "@/lib/domain";
import { Button } from "./ui/button";

export function Page({ children }: { children: ReactNode }) {
	return <div className="page">{children}</div>;
}

export function Heading({
	title,
	description,
	children,
}: {
	title: string;
	description?: string;
	children?: ReactNode;
}) {
	return (
		<div className="page-heading">
			<div>
				<h1>{title}</h1>
				{description && <p>{description}</p>}
			</div>
			{children}
		</div>
	);
}

export function BackLink({
	href,
	children,
}: {
	href: string;
	children: ReactNode;
}) {
	return (
		<Link href={href} className="back-link">
			<ArrowLeft size={15} />
			{children}
		</Link>
	);
}

export function Filter({
	name,
	inputName,
	children,
	...props
}: ComponentProps<"select"> & { name: string; inputName?: string }) {
	return (
		<label className="field">
			<span>{name}</span>
			<select className="control" name={inputName} {...props}>
				{children}
			</select>
		</label>
	);
}

export function Loading() {
	return (
		<div className="loading-layout" role="status" aria-label="Đang tải dữ liệu">
			<div />
			<div />
			<div />
		</div>
	);
}

export function ErrorPanel({
	error,
	retry,
}: {
	error: unknown;
	retry?: () => void;
}) {
	return (
		<div className="error-panel" role="alert">
			<AlertCircle size={19} />
			<div>
				<strong>Không thể xử lý yêu cầu</strong>
				<p>
					{error instanceof Error
						? error.message
						: "Vui lòng kiểm tra kết nối."}
				</p>
				{retry && (
					<Button variant="outline" onClick={retry}>
						Thử lại
					</Button>
				)}
			</div>
		</div>
	);
}

export function Empty({ children }: { children: ReactNode }) {
	return (
		<div className="empty">
			<Inbox size={23} aria-hidden="true" />
			{children}
		</div>
	);
}

export function StatusBadge({ status }: { status: Status }) {
	const Icon =
		status === "completed"
			? CheckCircle2
			: status === "cancelled"
				? XCircle
				: Clock3;
	return (
		<span className={`badge badge-${status}`}>
			<Icon size={13} />
			{statusLabel[status]}
		</span>
	);
}

export function SourceBadge({ source }: { source: Source }) {
	const Icon = source === "mock" ? FlaskConical : Video;
	return (
		<span className={`badge badge-${source}`}>
			<Icon size={13} />
			{sourceLabel[source]}
		</span>
	);
}

export function SummaryMetrics({
	session,
	measurementMs,
}: {
	session: Session;
	measurementMs?: number | null;
}) {
	const measured = session.status === "completed";
	return (
		<dl
			className="summary-metrics"
			data-measurement-duration={measurementMs !== undefined}
		>
			<div>
				<dt>ROM đã lưu</dt>
				<dd>{angle(session.rom_deg)}</dd>
			</div>
			<div>
				<dt>Số lần lặp</dt>
				<dd>{number(measured ? session.repetitions : null)}</dd>
			</div>
			<div>
				<dt>Góc nhỏ nhất</dt>
				<dd>{angle(session.min_angle_deg)}</dd>
			</div>
			<div>
				<dt>Góc lớn nhất</dt>
				<dd>{angle(session.max_angle_deg)}</dd>
			</div>
			<div>
				<dt>Thời lượng phiên</dt>
				<dd>{elapsed(sessionDuration(session), true)}</dd>
			</div>
			{measurementMs !== undefined && (
				<div>
					<dt>Thời lượng đo</dt>
					<dd>{elapsed(measurementMs, true)}</dd>
				</div>
			)}
		</dl>
	);
}
