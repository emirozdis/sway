import { useState, type ComponentProps } from "react";
import { createClickGuard } from "./clickGuard";

// Use native buttons for performance controls that rely on rapid taps.
export function Button({ onClick, ...props }: ComponentProps<"button">) {
  const [acceptClick] = useState(createClickGuard);
  return (
    <button
      {...props}
      onClick={(event) => {
        if (!acceptClick(performance.now())) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onClick?.(event);
      }}
    />
  );
}
