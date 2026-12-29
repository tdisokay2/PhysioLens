"use client";

import {
	useInView,
	useMotionValue,
	useReducedMotion,
	useSpring,
} from "motion/react";
import { useEffect, useRef } from "react";
import { number } from "@/lib/domain";

// Adapted from Magic UI Number Ticker (MIT) for Vietnamese formatting and reduced motion.
export function NumberTicker({ value }: { value: number }) {
	const ref = useRef<HTMLSpanElement>(null);
	const reduced = useReducedMotion();
	const inView = useInView(ref, { once: true });
	const target = useMotionValue(0);
	const spring = useSpring(target, { damping: 34, stiffness: 160 });
	const precision = Number.isInteger(value) ? 1 : 10;
	useEffect(() => {
		if (inView && !reduced) target.set(value);
	}, [inView, reduced, target, value]);
	useEffect(
		() =>
			spring.on("change", (current) => {
				if (ref.current && !reduced)
					ref.current.textContent = number(
						Math.round(current * precision) / precision,
					);
			}),
		[spring, reduced, precision],
	);
	return (
		<span>
			<span className="sr-only">{number(value)}</span>
			<span aria-hidden="true" ref={ref}>
				{number(value)}
			</span>
		</span>
	);
}
