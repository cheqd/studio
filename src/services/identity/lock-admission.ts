/**
 * Shares the lock connections out between customers, in memory, before one is taken from the pool.
 *
 * Every ledger write pins one lock connection until the transaction is final. A customer has one payer per network, so
 * without limits a handful of accounts, or one slow network, can hold the whole pool. These limits apply together:
 *
 *   - per customer: `maxPerCustomer` connections at once;
 *   - testnet writes, which any free account can make, leave `2 x reserved` connections for everything else;
 *   - ledger writes of any kind leave `reserved` connections for other holders of a lock (billing events, changes of an
 *     agent's status, creating a customer's store);
 *   - those other holders use at most half the pool, because they can wait on services such as Logto and
 *     Stripe, or on a ledger write that needs a connection of its own.
 *
 * A write over a limit waits its turn in arrival order. A payer has at most one write here at a time (the rest wait in
 * the payer's own queue), so a long backlog on one account never puts more than one write per payer ahead of others.
 */

/** Whose ledger write it is. A lock taken without one is not a ledger write, and counts towards the other holders. */
export interface LockHolder {
	customerId: string;
	network: string;
}

export interface LockShareSettings {
	/** Size of the lock pool. */
	max: number;
	maxPerCustomer: number;
	reserved: number;
}

export interface LockAdmission {
	/** Resolves with the function that gives the place back, or with null when `waitMs` passes first. */
	acquire(holder: LockHolder | undefined, waitMs: number): Promise<(() => void) | null>;
}

interface Waiter {
	holder: LockHolder | undefined;
	grant: () => void;
}

export function createLockAdmission({ max, maxPerCustomer, reserved }: LockShareSettings): LockAdmission {
	// At least one each, so a very small pool still serves every kind of write
	const ledgerLimit = Math.max(1, max - reserved);
	const testnetLimit = Math.max(1, max - 2 * reserved);
	const otherLimit = Math.max(1, Math.floor(max / 2));
	const perCustomer = new Map<string, number>();
	const waiters: Waiter[] = [];
	let ledger = 0;
	let testnet = 0;
	let other = 0;

	const fits = (holder: LockHolder | undefined) =>
		holder
			? ledger < ledgerLimit &&
				(holder.network !== 'testnet' || testnet < testnetLimit) &&
				(perCustomer.get(holder.customerId) ?? 0) < maxPerCustomer
			: other < otherLimit;

	const count = (holder: LockHolder | undefined, change: 1 | -1) => {
		if (!holder) {
			other += change;
			return;
		}
		const { customerId, network } = holder;
		ledger += change;
		if (network === 'testnet') testnet += change;
		const held = (perCustomer.get(customerId) ?? 0) + change;
		if (held > 0) perCustomer.set(customerId, held);
		else perCustomer.delete(customerId);
	};

	const take = (holder: LockHolder | undefined): (() => void) => {
		count(holder, 1);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			count(holder, -1);
			// Oldest first, passing over the ones whose own limit is still reached
			for (let i = 0; i < waiters.length; ) {
				if (fits(waiters[i].holder)) waiters.splice(i, 1)[0].grant();
				else i++;
			}
		};
	};

	return {
		acquire(holder, waitMs) {
			// Whoever is waiting does not fit, so a newcomer that fits takes nobody's turn
			if (fits(holder)) return Promise.resolve(take(holder));
			return new Promise((resolve) => {
				const waiter: Waiter = {
					holder,
					grant: () => {
						clearTimeout(timer);
						resolve(take(holder));
					},
				};
				const timer = setTimeout(
					() => {
						const index = waiters.indexOf(waiter);
						if (index >= 0) waiters.splice(index, 1);
						resolve(null);
					},
					Math.max(0, waitMs)
				);
				waiters.push(waiter);
			});
		},
	};
}
