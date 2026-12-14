import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[10px] text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:ring-[2px] focus-visible:ring-white/25 disabled:pointer-events-none disabled:opacity-35 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-white text-[#09090b] shadow-[0_1px_2px_rgba(0,0,0,0.25)] hover:bg-[#e4e4e7] active:bg-[#d4d4d8]",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90",
        outline:
          "border border-white/[0.09] bg-white/[0.03] text-[#e4e4e7] hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white",
        secondary:
          "bg-[#1e1e24] text-[#f4f4f5] hover:bg-[#27272f]",
        ghost:
          "text-[#a1a1aa] hover:bg-white/[0.06] hover:text-white",
        link: "text-[#e4e4e7] underline-offset-4 hover:text-white hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        xs: "h-7 gap-1 rounded-[8px] px-2.5 text-xs has-[>svg]:px-2 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[9px] px-3 text-xs has-[>svg]:px-2.5",
        lg: "h-10 rounded-[11px] px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-xs": "size-7 rounded-[8px] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8 rounded-[9px]",
        "icon-lg": "size-10 rounded-[11px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
