/** About three blocks, which is far more than a healthy node lags. */
const STALE_READS = 10;
const PAUSE_MS = 2000;

/**
 * The time a request gives a ledger node that has not caught up with the last write. One of these covers all the reads
 * of one piece of work, so several stale reads share the time instead of each having all of it.
 */
export class LedgerWait {
	private left = STALE_READS - 1;

	constructor(
		private readonly sleep: (ms: number) => Promise<void> = (ms) =>
			new Promise((resolve) => setTimeout(resolve, ms))
	) {}

	/** Pauses before another read. False, without a pause, once the time is used up. */
	async again(): Promise<boolean> {
		if (this.left <= 0) return false;
		this.left--;
		await this.sleep(PAUSE_MS);
		return true;
	}
}
