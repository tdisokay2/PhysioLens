export type Point = { x: number; y: number };

export function direction(origin: Point, point: Point) {
	return Math.atan2(point.y - origin.y, point.x - origin.x);
}

export function radialPoint(
	origin: Point,
	radius: number,
	radians: number,
): Point {
	return {
		x: origin.x + radius * Math.cos(radians),
		y: origin.y + radius * Math.sin(radians),
	};
}

export function jointArc(
	elbow: Point,
	shoulderDirection: number,
	sweep: number,
	radius = 45,
) {
	const start = radialPoint(elbow, radius, shoulderDirection);
	const end = radialPoint(elbow, radius, shoulderDirection + sweep);
	return `M ${start.x} ${start.y} A ${radius} ${radius} 0 0 ${sweep >= 0 ? 1 : 0} ${end.x} ${end.y}`;
}

export function jointSweep(shoulder: Point, elbow: Point, wrist: Point) {
	const delta = direction(elbow, wrist) - direction(elbow, shoulder);
	return Math.atan2(Math.sin(delta), Math.cos(delta));
}
