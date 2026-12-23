export const MENU_SUB_TRIGGER_CLASS =
  "flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground data-[highlighted]:bg-abeta-accent-hover data-[highlighted]:text-abeta-accent-hover-foreground data-[state=open]:bg-abeta-accent-hover data-[state=open]:text-abeta-accent-hover-foreground";

export const MENU_SUB_CONTENT_CLASS =
  "z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

export const MENU_ITEM_CLASS =
  "relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground data-[highlighted]:bg-abeta-accent-hover data-[highlighted]:text-abeta-accent-hover-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export const MENU_CHOICE_ITEM_CLASS =
  "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground data-[highlighted]:bg-abeta-accent-hover data-[highlighted]:text-abeta-accent-hover-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export const MENU_INDICATOR_SLOT_CLASS =
  "absolute left-2 flex h-3.5 w-3.5 items-center justify-center";

export const MENU_SHORTCUT_CLASS =
  "ml-auto text-xs tracking-widest text-muted-foreground";
