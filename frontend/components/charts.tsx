"use client";

import { useReducedMotion } from "motion/react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Line,
	LineChart,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import {
	angle,
	calendarDateLabel,
	dateLabel,
	type MeasurementInput,
	number,
	type Session,
	timelinePoints,
} from "@/lib/domain";
import { Empty } from "./shared";

const grid = "var(--chart-grid)";
const axis = { fontSize: 11, fill: "var(--chart-axis)" };
const tooltip = {
	color: "#123933",
	backgroundColor: "#fff",
	borderColor: "#dfe8e2",
	borderRadius: 8,
};

export function ActivityChart({
	days,
}: {
	days: { day: string; count: number }[];
}) {
	const reduced = useReducedMotion();
	if (!days.length) return <Empty>Chưa có phiên hoàn tất để hiển thị.</Empty>;
	return (
		<section
			className="chart activity-chart"
			aria-label="Biểu đồ số phiên hoàn tất theo ngày ở Việt Nam"
		>
			<ResponsiveContainer minWidth={0} minHeight={1}>
				<BarChart
					data={days}
					accessibilityLayer
					margin={{ left: 0, right: 8, top: 10, bottom: 0 }}
				>
					<CartesianGrid vertical={false} stroke={grid} strokeDasharray="4 4" />
					<XAxis
						dataKey="day"
						tickFormatter={calendarDateLabel}
						tick={axis}
						tickLine={false}
						axisLine={false}
						minTickGap={18}
					/>
					<YAxis
						width={34}
						allowDecimals={false}
						tick={axis}
						tickLine={false}
						axisLine={false}
					/>
					<Tooltip
						contentStyle={tooltip}
						labelFormatter={(label) => calendarDateLabel(String(label))}
						cursor={{ fill: "#edf4e9" }}
						formatter={(value) => [number(Number(value)), "Phiên hoàn tất"]}
					/>
					<Bar
						dataKey="count"
						fill="var(--chart-primary)"
						radius={[4, 4, 0, 0]}
						maxBarSize={30}
						isAnimationActive={!reduced}
						animationDuration={550}
					/>
				</BarChart>
			</ResponsiveContainer>
		</section>
	);
}

export function ProgressChart({
	sessions,
	metric,
}: {
	sessions: Session[];
	metric: "rom_deg" | "repetitions";
}) {
	const reduced = useReducedMotion();
	const isRom = metric === "rom_deg";
	const label = isRom ? "Tầm vận động (°)" : "Số lần lặp";
	if (!sessions.some((session) => session[metric] !== null))
		return <Empty>Chưa có dữ liệu cho chỉ số trong bộ lọc này.</Empty>;
	const rows = sessions.map((session) => ({
		...session,
		time: Date.parse(session.started_at),
	}));
	return (
		<section className="chart progress-chart" aria-label={label}>
			<ResponsiveContainer minWidth={0} minHeight={1}>
				<LineChart
					data={rows}
					accessibilityLayer
					margin={{ left: 0, right: 18, top: 10 }}
				>
					<CartesianGrid vertical={false} stroke={grid} strokeDasharray="4 4" />
					<XAxis
						dataKey="time"
						type="number"
						domain={["dataMin", "dataMax"]}
						tickFormatter={(value) => dateLabel(new Date(value).toISOString())}
						tick={axis}
						tickLine={false}
						axisLine={false}
					/>
					<YAxis
						width={44}
						domain={isRom ? [0, 180] : [0, "auto"]}
						allowDecimals={isRom}
						unit={isRom ? "°" : ""}
						tick={axis}
						axisLine={false}
						tickLine={false}
					/>
					<Tooltip
						contentStyle={tooltip}
						labelFormatter={(value) =>
							dateLabel(new Date(Number(value)).toISOString())
						}
						formatter={(value) => [
							isRom ? angle(Number(value)) : number(Number(value)),
							label,
						]}
					/>
					<Line
						dataKey={metric}
						type="linear"
						stroke="var(--chart-primary)"
						strokeWidth={2.5}
						dot={{ r: 3 }}
						connectNulls={false}
						isAnimationActive={!reduced}
						animationDuration={500}
					/>
				</LineChart>
			</ResponsiveContainer>
		</section>
	);
}

export function AngleChart({
	samples,
	live = false,
}: {
	samples: MeasurementInput[];
	live?: boolean;
}) {
	const reduced = useReducedMotion();
	if (!samples.length) return <Empty>Chưa có mẫu đo đã lưu.</Empty>;
	const data = timelinePoints(samples);
	const invalidTimes = [
		...new Set(
			data.filter((sample) => sample.invalid).map((sample) => sample.ms),
		),
	];
	return (
		<section
			className="chart angle-chart"
			aria-label="Dòng thời gian góc khớp, các mẫu mất theo dõi tạo khoảng trống"
		>
			<ResponsiveContainer minWidth={0} minHeight={1}>
				<LineChart
					data={data}
					accessibilityLayer
					margin={{ left: 0, right: 16, top: 8, bottom: 0 }}
				>
					<CartesianGrid vertical={false} stroke={grid} strokeDasharray="4 4" />
					<XAxis
						dataKey="ms"
						type="number"
						domain={[0, Math.max(1000, data.at(-1)?.ms ?? 0)]}
						tickFormatter={(v: number) => `${number(v / 1000)}s`}
						tick={axis}
						axisLine={false}
						tickLine={false}
					/>
					<YAxis
						width={46}
						domain={[0, 180]}
						ticks={[0, 45, 90, 135, 180]}
						unit="°"
						tick={axis}
						axisLine={false}
						tickLine={false}
					/>
					<Tooltip
						contentStyle={tooltip}
						labelFormatter={(v) => `${number(Number(v) / 1000)} giây`}
						formatter={(value) => [angle(Number(value)), "Góc khớp"]}
					/>
					{invalidTimes.map((ms) => (
						<ReferenceLine
							key={ms}
							x={ms}
							stroke="var(--chart-warning)"
							strokeDasharray="3 5"
							strokeOpacity={0.55}
						/>
					))}
					<Line
						type="linear"
						dataKey="angle"
						stroke="var(--chart-primary)"
						strokeWidth={2}
						connectNulls={false}
						dot={
							data.length <= 150
								? { r: 1.6, strokeWidth: 0, fill: "var(--chart-primary)" }
								: false
						}
						isAnimationActive={!live && !reduced}
						animationDuration={450}
					/>
				</LineChart>
			</ResponsiveContainer>
		</section>
	);
}
