import Link from "next/link";

export default function NotFound() {
	return (
		<div className="page">
			<h1>Không tìm thấy trang</h1>
			<Link className="text-link" href="/">
				Về tổng quan
			</Link>
		</div>
	);
}
