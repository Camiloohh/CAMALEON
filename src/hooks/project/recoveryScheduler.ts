// Each burst has a trailing save and a fixed deadline. Neither timer repeats.
const QUIET_MS = 4500;
const MAX_WAIT_MS = 15000;

export function createRecoveryScheduler(save: () => void) {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    clearTimeout(quiet);
    clearTimeout(deadline);
    quiet = deadline = undefined;
  }

  function flush() {
    cancel();
    save();
  }

  function schedule() {
    deadline ??= setTimeout(flush, MAX_WAIT_MS);
    clearTimeout(quiet);
    quiet = setTimeout(flush, QUIET_MS);
  }

  return { schedule, cancel };
}
