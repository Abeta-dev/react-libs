"use client";

import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker, useDayPicker } from "react-day-picker";

import { cn } from "../lib/utils";

import { buttonVariants } from "../forms/button-variants";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

import "./calendar.css";

export type CalendarProps = React.ComponentProps<typeof DayPicker> & {
  showTodayDot?: boolean;
};

type DayPickerComponents = NonNullable<React.ComponentProps<typeof DayPicker>["components"]>;

type NavigationDirection = "next" | "prev" | null;

interface CalendarContextValue {
  direction: NavigationDirection;
  setDirection: React.Dispatch<React.SetStateAction<NavigationDirection>>;
  baseYear: number;
  startMonth?: Date | undefined;
  endMonth?: Date | undefined;
  weeksRef: React.RefObject<HTMLTableSectionElement | null>;
  height?: number | undefined;
}

const CalendarContext = React.createContext<CalendarContextValue | null>(null);

function useCalendarContext() {
  const context = React.useContext(CalendarContext);
  if (!context) {
    throw new Error("Calendar subcomponents must be used within a Calendar");
  }
  return context;
}

interface CalendarMonthOption {
  label: string;
  value: number;
}

function CalendarMonthPickerPopover({
  open,
  onOpenChange,
  months,
  currentMonth,
  currentMonthLabel,
  onSelectMonth,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  months: readonly CalendarMonthOption[];
  currentMonth: number;
  currentMonthLabel: string;
  onSelectMonth: (monthValue: number) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Select month, currently ${currentMonthLabel}`}
          className="h-8 px-2 text-sm font-semibold hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground rounded-md flex items-center gap-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {currentMonthLabel}
          <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent forceMount className="w-48 p-2 z-50">
        <div className="grid grid-cols-3 gap-2">
          {months.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => onSelectMonth(m.value)}
              className={cn(
                "text-sm p-2 rounded-md transition-colors",
                currentMonth === m.value
                  ? "bg-primary text-primary-foreground hover:bg-primary"
                  : "hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
              )}
            >
              {m.label.slice(0, 3)}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CalendarYearPickerPopover({
  open,
  onOpenChange,
  years,
  currentYear,
  selectedYearRef,
  onSelectYear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  years: readonly number[];
  currentYear: number;
  selectedYearRef: React.RefObject<HTMLButtonElement | null>;
  onSelectYear: (year: number) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Select year, currently ${currentYear}`}
          className="h-8 px-2 text-sm font-semibold hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground rounded-md flex items-center gap-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {currentYear}
          <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent forceMount className="w-56 h-60 overflow-y-auto p-2 z-50">
        <div className="grid grid-cols-3 gap-2">
          {years.map((year) => (
            <button
              key={year}
              type="button"
              ref={year === currentYear ? selectedYearRef : null}
              onClick={() => onSelectYear(year)}
              className={cn(
                "text-sm p-2 rounded-md transition-colors",
                year === currentYear
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
              )}
            >
              {year}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CalendarMonthCaption({
  calendarMonth,
  displayIndex: _displayIndex,
  className,
  ...captionProps
}: React.ComponentProps<NonNullable<DayPickerComponents["MonthCaption"]>>) {
  const [openMonth, setOpenMonth] = React.useState(false);
  const [openYear, setOpenYear] = React.useState(false);
  const selectedYearRef = React.useRef<HTMLButtonElement | null>(null);
  const { goToMonth } = useDayPicker();
  const {
    baseYear,
    startMonth: propStartMonth,
    endMonth: propEndMonth,
    setDirection,
  } = useCalendarContext();

  const displayMonth = calendarMonth.date;
  const currentYear = displayMonth.getFullYear();
  const currentMonth = displayMonth.getMonth();

  const startYear = Math.max(baseYear - 100, propStartMonth ? propStartMonth.getFullYear() : baseYear - 100);
  const endYear = Math.min(baseYear + 100, propEndMonth ? propEndMonth.getFullYear() : baseYear + 100);

  const years = React.useMemo(
    () => Array.from({ length: endYear - startYear + 1 }, (_, i) => startYear + i),
    [startYear, endYear],
  );
  const months = React.useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        label: new Date(0, i).toLocaleString("en-US", { month: "long" }),
        value: i,
      })),
    [],
  );

  React.useEffect(() => {
    if (!openYear) return;
    const timer = setTimeout(() => {
      selectedYearRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 50);
    return () => clearTimeout(timer);
  }, [openYear]);

  const currentMonthLabel = months.at(currentMonth)?.label ?? "";

  return (
    <div className={cn("flex items-center gap-2 pl-1", className)} {...captionProps}>
      <CalendarMonthPickerPopover
        open={openMonth}
        onOpenChange={(val) => {
          setOpenMonth(val);
          if (val) setOpenYear(false);
        }}
        months={months}
        currentMonth={currentMonth}
        currentMonthLabel={currentMonthLabel}
        onSelectMonth={(monthValue) => {
          if (monthValue !== currentMonth) {
            setDirection(monthValue > currentMonth ? "next" : "prev");
            goToMonth(new Date(currentYear, monthValue, 1));
          }
          setOpenMonth(false);
        }}
      />
      <CalendarYearPickerPopover
        open={openYear}
        onOpenChange={(val) => {
          setOpenYear(val);
          if (val) setOpenMonth(false);
        }}
        years={years}
        currentYear={currentYear}
        selectedYearRef={selectedYearRef}
        onSelectYear={(year) => {
          if (year !== currentYear) {
            setDirection(year > currentYear ? "next" : "prev");
          }
          goToMonth(new Date(year, currentMonth, 1));
          setOpenYear(false);
        }}
      />
    </div>
  );
}

function CalendarWeeks({
  className,
  style,
  children,
  ...weekProps
}: React.ComponentProps<NonNullable<DayPickerComponents["Weeks"]>>) {
  const { weeksRef, height } = useCalendarContext();
  return (
    <tbody
      ref={weeksRef}
      className={className}
      {...weekProps}
      style={{
        ...style,
        height,
        overflow: "hidden",
        transition: "height 220ms cubic-bezier(0.4, 0, 0.2, 1)",
      }}
    >
      {children}
    </tbody>
  );
}

function CalendarMonthComponent({
  children,
  calendarMonth: _calendarMonth,
  displayIndex: _displayIndex,
  className,
  ...monthProps
}: React.ComponentProps<NonNullable<DayPickerComponents["Month"]>>) {
  const { direction } = useCalendarContext();
  return (
    <div
      {...monthProps}
      className={cn(
        "flex flex-col gap-2 calendar-month-wrapper",
        direction && `rdp-month direction-${direction}`,
        className,
      )}
    >
      {children}
    </div>
  );
}

function CalendarChevron({
  orientation,
  className,
  ...chevronProps
}: React.ComponentProps<NonNullable<DayPickerComponents["Chevron"]>>) {
  const { setDirection } = useCalendarContext();
  const Icon = orientation === "left" ? ChevronLeft : ChevronRight;

  return (
    <Icon
      {...chevronProps}
      className={cn("h-4 w-4 cursor-pointer", className)}
      onClick={() =>
        setDirection(orientation === "left" ? "prev" : "next")
      }
    />
  );
}

const defaultComponents: DayPickerComponents = {
  MonthCaption: CalendarMonthCaption,
  Weeks: CalendarWeeks,
  Month: CalendarMonthComponent,
  Chevron: CalendarChevron,
};

function Calendar({
  className,
  classNames,
  showOutsideDays = false,
  showTodayDot = true,
  components,
  ...props
}: CalendarProps) {
  const [direction, setDirection] = React.useState<NavigationDirection>(null);
  const [baseYear] = React.useState<number>(() => new Date().getFullYear());
  const weeksRef = React.useRef<HTMLTableSectionElement | null>(null);
  const [height, setHeight] = React.useState<number | undefined>(undefined);

  React.useEffect(() => {
    if (weeksRef.current) {
      const newHeight = weeksRef.current.offsetHeight;
      setHeight(newHeight);
    }
    if (direction) {
      const timer = setTimeout(() => {
        setDirection(null);
      }, 220);

      return () => clearTimeout(timer);
    }
  }, [direction]);

  const contextValue = React.useMemo<CalendarContextValue>(
    () => ({
      direction,
      setDirection,
      baseYear,
      startMonth: props.startMonth,
      endMonth: props.endMonth,
      weeksRef,
      height,
    }),
    [direction, baseYear, height, props.startMonth, props.endMonth]
  );

  const mergedComponents = React.useMemo(
    () => ({
      ...defaultComponents,
      ...components,
    }),
    [components]
  );

  return (
    <CalendarContext.Provider value={contextValue}>
      <DayPicker
        showOutsideDays={showOutsideDays}
        className={cn("p-3 select-none relative", className)}
        classNames={{
          months: "flex flex-col sm:flex-row gap-4",
          month_caption:
            "flex justify-start w-full pt-1 items-center calendar-month-caption mb-2",

          nav: "space-x-1 flex items-center absolute right-3 top-3 z-10",
          button_previous: cn(
            buttonVariants({ variant: "ghost" }),
            "h-8 w-8 rounded-full bg-transparent p-0 text-muted-foreground hover:text-foreground",
          ),
          button_next: cn(
            buttonVariants({ variant: "ghost" }),
            "h-8 w-8 rounded-full bg-transparent p-0 text-muted-foreground hover:text-foreground",
          ),

          month_grid: "w-full border-collapse mt-1",
          weekdays: "grid grid-cols-7",
          weekday:
            "text-muted-foreground text-[0.75rem] font-normal text-center h-10 w-9 flex items-center justify-center",

          week: "grid grid-cols-7",

          day: "relative flex items-center justify-center p-0 h-9 w-9",
          day_button: cn(
            "relative rdp-day_button h-9 w-9 rounded-full p-0 text-sm font-normal transition-colors",
            "hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ),

          selected:
            "rdp-selected [&>button]:!bg-primary [&>button]:!text-primary-foreground [&>button]:rounded-full",

          today: cn("rdp-today font-medium", showTodayDot && "rdp-today-dot"),

          outside: "opacity-30",
          disabled: "text-muted-foreground opacity-30 pointer-events-none",
          hidden: "invisible",

          ...classNames,
        }}
        components={mergedComponents}
        formatters={{
          formatWeekdayName: (date) =>
            date.toLocaleDateString("en-US", { weekday: "narrow" }),
          ...props.formatters,
        }}
        startMonth={
          props.startMonth || new Date(new Date().getFullYear() - 100, 0)
        }
        endMonth={props.endMonth || new Date(new Date().getFullYear() + 100, 11)}
        {...props}
      />
    </CalendarContext.Provider>
  );
}

Calendar.displayName = "Calendar";

export { Calendar };
