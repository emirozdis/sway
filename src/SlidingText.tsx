import { memo, useLayoutEffect, useRef, type ReactElement } from "react";
import "./sliding.css";

// Share one observer across the library and batch layout reads before writes.
let observer: ResizeObserver | undefined;
function measure(entries: ResizeObserverEntry[]) {
  const sizes = entries.map(({ target }) => {
    const line = target.firstElementChild as HTMLElement;
    return {
      box: target as HTMLElement,
      distance: line.scrollWidth - line.clientWidth,
    };
  });
  for (const { box, distance } of sizes) {
    box.toggleAttribute("data-overflow", distance > 0);
    if (distance > 0) {
      box.style.setProperty("--travel", -distance + "px");
      box.style.setProperty("--cycle", Math.max(4, distance / 32 + 2.6) + "s");
    }
  }
}

export const SlidingText = memo(function SlidingText({
  children,
  auto = false,
}: {
  children: string;
  auto?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    observer ??= new ResizeObserver(measure);
    observer.observe(box);
    return () => observer?.unobserve(box);
  }, [children]);
  return (
    <span
      key={children}
      ref={ref}
      className="slide-box"
      data-auto={auto || undefined}
      title={children}
    >
      <span className="slide-line">{children}</span>
    </span>
  );
});

// Keep the native picker and keyboard behavior. Only its closed caption moves.
export function SlidingSelect({
  caption,
  auto,
  children,
}: {
  caption: string;
  auto?: boolean;
  children: ReactElement;
}) {
  return (
    <span className="slide-select">
      {children}
      <span aria-hidden="true">
        <SlidingText auto={auto}>{caption}</SlidingText>
      </span>
    </span>
  );
}
