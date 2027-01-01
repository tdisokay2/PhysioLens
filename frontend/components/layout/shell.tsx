"use client";

import {
	Activity,
	ChevronRight,
	CircleHelp,
	ClipboardCheck,
	FlaskConical,
	History,
	LayoutGrid,
	Plus,
	UsersRound,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { motion, MotionConfig } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { sessionsQuery } from "@/lib/queries";

const navigation = [
	{ href: "/", label: "Tổng quan", icon: LayoutGrid },
	{ href: "/patients", label: "Hồ sơ bệnh nhân", icon: UsersRound },
	{ href: "/sessions/new", label: "Phiên đo mới", icon: Activity },
	{ href: "/sessions", label: "Lịch sử phiên đo", icon: History },
	{ href: "/reviews", label: "Chờ bác sĩ", icon: ClipboardCheck },
];

export function BrandMark() {
	return (
		<span className="brand-mark" aria-hidden="true">
			<Activity size={21} strokeWidth={2.55} />
		</span>
	);
}

export function Shell({ children }: { children: ReactNode }) {
	const path = usePathname();
	// A patient opens this page from a link that gives no access to the workspace.
	const home = path.startsWith("/home/");
	const sessions = useQuery({ ...sessionsQuery(), enabled: !home });
	const waiting =
		sessions.data?.filter((item) => item.needs_review).length ?? 0;
	const active =
		navigation.find(({ href }) => path === href) ??
		(path.startsWith("/patients/") ? navigation[1] : navigation[3]);
	function confirmNavigation(event: { preventDefault(): void }) {
		if (
			window.sessionStorage.getItem("physiolens:writing") &&
			!window.confirm(
				"Rời màn hình đo? Các mẫu đã lưu vẫn có trong lịch sử và bạn có thể mở lại phiên.",
			)
		)
			event.preventDefault();
	}
	if (home)
		return (
			<MotionConfig reducedMotion="user" transition={{ duration: 0.21 }}>
				<div className="home-shell">
					<header className="home-brand">
						<BrandMark /> PhysioLens
					</header>
					<main id="main" className="main">
						{children}
					</main>
				</div>
			</MotionConfig>
		);
	return (
		<MotionConfig reducedMotion="user" transition={{ duration: 0.21 }}>
			<a className="skip-link" href="#main">
				Đến nội dung chính
			</a>
			<div className="shell">
				<aside className="rail">
					<Link
						href="/"
						className="brand"
						aria-label="PhysioLens · Tổng quan"
						onNavigate={confirmNavigation}
					>
						<BrandMark />
						<span>
							PhysioLens<small>MOTION INTELLIGENCE</small>
						</span>
					</Link>
					<nav aria-label="Điều hướng chính">
						<p className="rail-label">KHÔNG GIAN LÀM VIỆC</p>
						{navigation.map(({ href, label, icon: Icon }) => (
							<Link
								key={href}
								href={href}
								aria-current={active.href === href ? "page" : undefined}
								className="nav-link"
								onNavigate={href === path ? undefined : confirmNavigation}
							>
								{active.href === href && (
									<motion.span
										className="nav-active"
										layoutId="nav-active"
										aria-hidden="true"
									/>
								)}
								<Icon size={18} />
								<span>
									{label}
									{href === "/reviews" && waiting > 0 && ` (${waiting})`}
								</span>
							</Link>
						))}
					</nav>
					<div className="rail-footer">
						<div className="rail-note">
							<CircleHelp size={17} />
							<div>
								<strong>Không gian demo</strong>
								<small>Hồ sơ và số liệu mô phỏng</small>
							</div>
						</div>
						<div className="rail-event">
							VINMEC HACKATHON K5 <span>E08</span>
						</div>
					</div>
				</aside>
				<div className="workspace">
					<header className="topbar">
						<span className="breadcrumb">
							PhysioLens <ChevronRight size={14} />{" "}
							<strong>{active.label}</strong>
						</span>
						<div className="top-actions">
							<span className="environment">
								<FlaskConical size={14} /> Môi trường giả lập
							</span>
							{path !== "/sessions/new" && (
								<Link className="quick-start" href="/sessions/new">
									<Plus size={16} /> <span>Phiên mới</span>
								</Link>
							)}
						</div>
					</header>
					<main id="main" className="main">
						{children}
					</main>
				</div>
			</div>
		</MotionConfig>
	);
}
