"use client";

import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ReactNode } from "react";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export function DialogContent({
	title,
	description,
	children,
}: {
	title: string;
	description: string;
	children: ReactNode;
}) {
	return (
		<Primitive.Portal>
			<Primitive.Overlay className="dialog-overlay" />
			<Primitive.Content className="dialog-content">
				<Primitive.Title>{title}</Primitive.Title>
				<Primitive.Description className="muted">
					{description}
				</Primitive.Description>
				<Primitive.Close className="dialog-close" aria-label="Đóng">
					<X size={19} />
				</Primitive.Close>
				{children}
			</Primitive.Content>
		</Primitive.Portal>
	);
}
