// Accept the first click immediately. Ignored clicks don't extend the window.
export function createClickGuard() {
  let nextAllowed = 0;
  return (now: number) => {
    if (now < nextAllowed) return false;
    nextAllowed = now + 250;
    return true;
  };
}
