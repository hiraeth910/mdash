// A repeating task that rests while its tab is hidden and catches up as soon as the tab is shown
// again. With many tabs open, only the ones being looked at do any work. Returns the stop function.
export const everyWhileVisible = (task: () => void, ms: number): (() => void) => {
  const run = () => {
    if (!document.hidden) task();
  };
  const timer = window.setInterval(run, ms);
  document.addEventListener("visibilitychange", run);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", run);
  };
};
