import { ChevronDown, type LucideIcon } from "lucide-react";
import { type ComponentPropsWithoutRef } from "react";

type SelectFieldProps = ComponentPropsWithoutRef<"select"> & { icon?: LucideIcon };

export function SelectField({ icon: Icon, children, className, ...props }: SelectFieldProps) {
  return (
    <span className={"select-field" + (Icon ? " with-icon" : "")}>
      {Icon && <Icon className="select-icon" aria-hidden="true" />}
      <select {...props} className={className}>{children}</select>
      <ChevronDown className="select-chevron" aria-hidden="true" />
    </span>
  );
}
