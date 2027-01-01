import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva("button", {
	variants: {
		variant: {
			default: "button-primary",
			outline: "button-outline",
			ghost: "button-ghost",
			lime: "button-lime",
			danger: "button-danger",
		},
	},
	defaultVariants: { variant: "default" },
});

export function Button({
	className,
	variant,
	asChild,
	type,
	...props
}: ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
	const Component = asChild ? Slot.Root : "button";
	return (
		<Component
			data-slot="button"
			type={asChild ? undefined : (type ?? "button")}
			className={cn(buttonVariants({ variant }), className)}
			{...props}
		/>
	);
}
