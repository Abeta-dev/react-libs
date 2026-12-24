import { cva } from "class-variance-authority";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0" +
    " hover-elevate active-elevate-2",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground border border-primary-border disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm border-destructive-border disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none",
        outline:
          "border border-button-outline shadow-xs active:shadow-none disabled:opacity-50",
        secondary:
          "border bg-primary/10 text-primary border-primary/20 hover:bg-primary/15 disabled:bg-muted disabled:text-muted-foreground disabled:border-border",
        ghost: "border border-transparent disabled:opacity-50",
        link: "text-primary underline underline-offset-4 hover:opacity-80 disabled:opacity-50",
      },
      size: {
        default: "min-h-10 sm:min-h-9 px-4 py-2",
        sm: "min-h-10 sm:min-h-8 rounded-md px-3 text-xs",
        lg: "min-h-11 sm:min-h-10 rounded-md px-8",
        icon: "min-h-10 min-w-10 sm:min-h-9 sm:min-w-9 h-10 w-10 sm:h-9 sm:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);
