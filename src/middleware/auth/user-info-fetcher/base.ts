import type { Request, Response } from 'express';
import type { IOAuthProvider } from '../oauth/abstract.js';
import { CustomerService } from '../../../services/api/customer.js';
import { StatusCodes } from 'http-status-codes';
import { UserService } from '../../../services/api/user.js';

export interface IUserInfoOptions {
	[key: string]: any;
}

export interface IUserInfoFetcher {
	fetch(
		request: Request,
		response: Response,
		oauthProvider: IOAuthProvider,
		options?: IUserInfoOptions
	): Promise<Response | undefined>;
}

/**
 * The code of the answer to a signed-in person who has no Studio account: sign-up has not finished, or was refused.
 * Answered with 503 and `Retry-After`, because in the usual case the account appears within seconds. Portal 1.20.1 and
 * later read the code with either 500 or 503; earlier portals look for 500.
 */
export const ACCOUNT_NOT_READY = 'account_not_ready';

/** Seconds a client should wait before asking again while a new account is being set up. */
export const ACCOUNT_NOT_READY_RETRY_SECONDS = 2;

export class UserInfoHelper {
	setScopes(scopes: string[], response: Response) {
		response.locals.scopes = scopes;
		return;
	}

	// Logto `auth_time` claim (seconds since epoch): when the user last actively signed in. Used by requireFreshSignIn.
	setAuthTime(authTime: unknown, response: Response) {
		response.locals.authTime = typeof authTime === 'number' ? authTime : undefined;
		return;
	}

	async setCustomerEntity(customerId: string, response: Response): Promise<Response | undefined> {
		const customerEntity = await CustomerService.instance.get(customerId);
		if (!customerEntity) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Unexpected error: Customer entity for handling such request is not found in internal storage. CustomerId: ${customerId}`,
			});
		}
		const userEntity = await UserService.instance.findOne({ customer: customerEntity });
		if (!userEntity) {
			return response.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
				error: `Unexpected error: User entity for handling such request is not found in internal storage. CustomerId: ${customerId}`,
			});
		}
		response.locals.customer = customerEntity;
		response.locals.user = userEntity;
		return;
	}

	async setUserEntity(logToId: string, response: Response): Promise<Response | undefined> {
		const entity = await UserService.instance.get(logToId, { customer: true });
		if (!entity || !entity.customer) {
			response.setHeader?.('Retry-After', String(ACCOUNT_NOT_READY_RETRY_SECONDS));
			return response.status(StatusCodes.SERVICE_UNAVAILABLE).json({
				error: 'Your Studio account is not ready yet. If you have just signed up, try again in a few seconds; if this lasts, contact support.',
				code: ACCOUNT_NOT_READY,
			});
		}
		response.locals.user = entity;
		response.locals.customer = entity.customer;
		return;
	}
}
