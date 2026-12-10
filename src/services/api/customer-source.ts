import type { Repository } from 'typeorm';
import { CustomerEntity } from '../../database/entities/customer.entity.js';

/**
 * Stores where an account came from (#868) when it has no source yet and was created at or after `createdSince`.
 * One conditional UPDATE, so two concurrent calls cannot both write and a stored source is never replaced.
 * Returns whether this call stored it. Kept apart from CustomerService so it can be tested against a bare repository.
 */
export async function recordCustomerSource(
	repository: Repository<CustomerEntity>,
	customerId: string,
	source: string,
	createdSince: Date
): Promise<boolean> {
	const result = await repository
		.createQueryBuilder()
		.update(CustomerEntity)
		.set({ source })
		.where('"customerId" = :customerId', { customerId })
		.andWhere('"source" IS NULL')
		.andWhere('"createdAt" >= :createdSince', { createdSince })
		.execute();
	return (result.affected ?? 0) > 0;
}
