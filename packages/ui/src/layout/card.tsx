import * as React from "react"

import { cn } from "../lib/utils"

export type CardElement =
  | "div"
  | "section"
  | "article"
  | "aside"
  | "main"
  | "header"
  | "footer"

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  /** Semantic HTML landmark element rendered by the card (default: `"div"`). */
  as?: CardElement | undefined
}

export interface CardComponent {
  (
    props: CardProps & {
      as?: "div" | undefined
      ref?: React.Ref<HTMLDivElement> | undefined
    }
  ): React.ReactElement | null
  (
    props: CardProps & {
      as: Exclude<CardElement, "div">
      ref?: React.Ref<HTMLElement> | undefined
    }
  ): React.ReactElement | null
  (
    props: CardProps & {
      ref?: React.Ref<HTMLElement> | undefined
    }
  ): React.ReactElement | null
  displayName?: string | undefined
}

const CardImpl = React.forwardRef<HTMLElement, CardProps>(
  ({ as = "div", className, ...props }, ref) => {
    const Comp = as
    return (
      <Comp
        ref={ref as React.Ref<HTMLDivElement>}
        className={cn(
          "rounded-xl border bg-card text-card-foreground shadow",
          className
        )}
        {...props}
      />
    )
  }
)
CardImpl.displayName = "Card"

const Card = CardImpl as unknown as CardComponent

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    // Phase 5 fix: line separator between header and body (border-b) instead of dot
    className={cn("flex flex-col space-y-1 p-5 border-b border-border/60", className)}
    {...props}
  />
))
CardHeader.displayName = "CardHeader"

const CardTitle = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("font-semibold leading-none tracking-tight", className)}
    {...props}
  />
))
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-5", className)} {...props} />
))
CardContent.displayName = "CardContent"

// CardSeparator — explicit horizontal divider inside a card body
const CardSeparator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("-mx-0 h-px bg-border/60", className)}
    role="separator"
    {...props}
  />
))
CardSeparator.displayName = "CardSeparator"

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    // Phase 5 fix: line separator above footer via border-t
    className={cn("flex items-center p-5 border-t border-border/60", className)}
    {...props}
  />
))
CardFooter.displayName = "CardFooter"

export interface StandardCardProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  /** Semantic HTML landmark element rendered by the card (default: `"div"`). */
  as?: CardElement | undefined
  title: React.ReactNode
  description?: React.ReactNode | undefined
  badge?: React.ReactNode | undefined
  headerActions?: React.ReactNode | undefined
  children: React.ReactNode
  footer?: React.ReactNode | undefined
  actions?: React.ReactNode | undefined
  contentClassName?: string | undefined
  footerClassName?: string | undefined
}

export interface StandardCardComponent {
  (
    props: StandardCardProps & {
      as?: "div" | undefined
      ref?: React.Ref<HTMLDivElement> | undefined
    }
  ): React.ReactElement | null
  (
    props: StandardCardProps & {
      as: Exclude<CardElement, "div">
      ref?: React.Ref<HTMLElement> | undefined
    }
  ): React.ReactElement | null
  (
    props: StandardCardProps & {
      ref?: React.Ref<HTMLElement> | undefined
    }
  ): React.ReactElement | null
  displayName?: string | undefined
}

const StandardCardImpl = React.forwardRef<HTMLElement, StandardCardProps>(
  (
    {
      as,
      className,
      title,
      description,
      badge,
      headerActions,
      children,
      footer,
      actions,
      contentClassName,
      footerClassName,
      ...props
    },
    ref
  ) => (
    <Card as={as} ref={ref} className={className} {...props}>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">{title}</CardTitle>
            {badge}
          </div>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {headerActions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {headerActions}
          </div>
        )}
      </CardHeader>

      <CardContent className={contentClassName}>{children}</CardContent>

      {(footer || actions) && (
        <CardFooter
          className={cn(
            "justify-between gap-3 flex-col sm:flex-row sm:items-center",
            footerClassName
          )}
        >
          {footer ? (
            <div className="min-w-0 flex-1 text-sm text-muted-foreground">
              {footer}
            </div>
          ) : (
            <div />
          )}
          {actions && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </CardFooter>
      )}
    </Card>
  )
)
StandardCardImpl.displayName = "StandardCard"

const StandardCard = StandardCardImpl as unknown as StandardCardComponent

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardDescription,
  CardContent,
  CardSeparator,
  StandardCard,
}
