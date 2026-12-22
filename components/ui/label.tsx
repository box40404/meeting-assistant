import * as React from "react";
import { cn } from "@/lib/utils";

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("text-[15px] font-semibold leading-6 text-foreground", className)} {...props} />;
}

export { Label };
