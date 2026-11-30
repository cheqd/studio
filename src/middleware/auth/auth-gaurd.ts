import { StatusCodes } from 'http-status-codes';
import { currentRequestContext, type AuthMethod } from '../../services/request-context.js';
import type { AuthRuleRepository } from './routes/auth-rule-repository.js';
import type { NextFunction, Request, Response } from 'express';
import type { ValidationErrorResponseBody } from '../../types/shared.js';
import type { IUserInfoFetcher } from './user-info-fetcher/base.js';
import { SwaggerUserInfoFetcher } from './user-info-fetcher/swagger-ui.js';
import type { IOAuthProvider } from './oauth/abstract.js';
import type { IncomingHttpHeaders } from 'http';
import { PortalUserInfoFetcher } from './user-info-fetcher/portal-token.js';
import { IdTokenUserInfoFetcher } from './user-info-fetcher/idtoken.js';
import { M2MCredsTokenUserInfoFetcher } from './user-info-fetcher/m2m-creds-token.js';
import { APITokenUserInfoFetcher } from './user-info-fetcher/api-token.js';
import { m2mCustomerPathEnabled } from './m2m-customer-path.js';
import { scopeRefusal } from './scope-refusal.js';
import { recordStaffDenial } from '../../controllers/admin/staff-guard.js';

export class APIGuard {
	private authRuleRepository: AuthRuleRepository;
	private userInfoFetcher: IUserInfoFetcher;
	private oauthProvider: IOAuthProvider;
	private static bearerTokenIdentifier = 'Bearer';
	private pathSkip = ['/swagger', '/admin/swagger', '/static', '/logto', '/account/bootstrap', '/admin/webhook'];

	constructor(authRuleRepository: AuthRuleRepository, oauthProvider: IOAuthProvider) {
		this.authRuleRepository = authRuleRepository;
		this.oauthProvider = oauthProvider;
		this.userInfoFetcher = new SwaggerUserInfoFetcher(this.oauthProvider);
	}

	/**
	 * Executes the authentication guard for incoming requests.
	 *
	 * @param {Request} request - The incoming request object.
	 * @param {Response} response - The outgoing response object.
	 * @param {NextFunction} next - The next middleware function in the chain.
	 * @return {void}
	 */
	public async guard(request: Request, response: Response, next: NextFunction) {
		const authRule = this.authRuleRepository.match(request);
		if (!authRule) {
			return response.status(StatusCodes.BAD_REQUEST).send({
				error: `Bad Request. No auth rules for handling such request: ${request.method} ${request.path} or please check that namespace specified correctly.`,
			} satisfies ValidationErrorResponseBody);
		}

		// The direct customer-id path is disabled unless explicitly enabled. Refuse before any token work.
		if (!m2mCustomerPathEnabled() && APIGuard.isCustomerPathAttempt(request)) {
			console.warn('Authentication refused: m2m-customer-path-disabled');
			return response.status(StatusCodes.UNAUTHORIZED).json({
				error: 'Unauthorized error: Authentication failed.',
			} satisfies ValidationErrorResponseBody);
		}

		// Set user info fetcher
		const authMethod = this.chooseUserFetcherStrategy(request);

		// There some requests where API guarding is not needed
		if (!request.user.isAuthenticated && authRule.isAllowedUnauthorized()) {
			return next();
		}

		// Get User info. scopes and user id maybe placed in M2M, API token or using Swagger UI
		const resp = await this.userInfoFetcher.fetch(request, response, this.oauthProvider);
		if (resp) {
			return resp;
		}
		// Authentication succeeded: record how, so operations written for this request say which channel made them
		const context = currentRequestContext();
		if (context) context.authMethod = authMethod;

		// Checks if the list of scopes from user enough to make an action
		if (!authRule.isAllowedUnauthorized() && !authRule.areValidScopes(response.locals.scopes)) {
			// An authenticated caller without the admin scopes on a staff route: audit it (portal users cannot write
			// audit entries, so this is how a non-staff hit on /admin is recorded)
			if (request.path.startsWith('/admin/')) void recordStaffDenial(request, response, 'missing-scope');
			// Say what would give the scope: for a customer, usually a plan (U-79)
			const refusal = scopeRefusal(authRule.getScope(), response.locals.scopes ?? [], request.path);
			return response
				.status(StatusCodes.FORBIDDEN)
				.send({ error: refusal.error, code: refusal.code } satisfies ValidationErrorResponseBody);
		}

		return next();
	}

	/**
	 * True when the request carries a `customer-id` header with a Bearer token and no API key, which is what selects
	 * the direct machine-to-machine customer path.
	 */
	private static isCustomerPathAttempt(request: Request): boolean {
		return Boolean(
			request.headers['customer-id'] &&
			!request.headers['x-api-key'] &&
			APIGuard.extractBearerTokenFromHeaders(request.headers)
		);
	}

	/**
	 * Chooses the appropriate user fetcher strategy based on the request headers.
	 *
	 * @param {Request} request - The request object containing the headers.
	 * @return {void} This function does not return a value.
	 */
	private chooseUserFetcherStrategy(request: Request): AuthMethod {
		const bearerToken = APIGuard.extractBearerTokenFromHeaders(request.headers) as string;
		const portalToken = request.headers['id-token'] as string;
		const m2mCreds = request.headers['customer-id'] as string;
		const apiToken = request.headers['x-api-key'] as string;

		if (apiToken) {
			this.setUserInfoStrategy(new APITokenUserInfoFetcher(apiToken, this.oauthProvider));
			return 'api-key';
		}

		// Defence in depth: while the path is disabled this strategy is never chosen, whatever the caller above did
		if (m2mCreds && m2mCustomerPathEnabled()) {
			// bearerToken, not m2mCreds: the fetcher verifies this as a JWT, and reads the customer-id header
			// separately itself. Passing the customer-id string here made every M2M request fail (see #874).
			this.setUserInfoStrategy(new M2MCredsTokenUserInfoFetcher(bearerToken, this.oauthProvider));
			return 'm2m';
		}

		if (portalToken && bearerToken) {
			this.setUserInfoStrategy(new PortalUserInfoFetcher(bearerToken, portalToken, this.oauthProvider));
			return 'portal';
		}

		if (bearerToken) {
			this.setUserInfoStrategy(new IdTokenUserInfoFetcher(bearerToken, this.oauthProvider));
			return 'id-token';
		}

		this.setUserInfoStrategy(new SwaggerUserInfoFetcher(this.oauthProvider));
		return 'swagger-ui';
	}

	/**
	 * Sets the user info strategy for the API guard.
	 *
	 * @param {IUserInfoFetcher} strategy - The strategy to set as the user info fetcher.
	 * @return {void} This function does not return anything.
	 */
	public setUserInfoStrategy(strategy: IUserInfoFetcher): void {
		this.userInfoFetcher = strategy;
	}

	/**
	 * Extracts the bearer token from the incoming HTTP headers.
	 *
	 * @param {IncomingHttpHeaders} headers - The incoming HTTP headers
	 * @return {string | unknown} The extracted bearer token
	 */
	public static extractBearerTokenFromHeaders({ authorization }: IncomingHttpHeaders): string | unknown {
		if (authorization && authorization.startsWith(this.bearerTokenIdentifier)) {
			return authorization.slice(this.bearerTokenIdentifier.length + 1);
		}
		return undefined;
	}

	/**
	 * Checks if the given path should be skipped based on the list of paths to skip.
	 *
	 * @param {string} path - The path to check.
	 * @return {boolean} True if the path should be skipped, false otherwise.
	 */
	public skipPath(path: string): boolean {
		for (const ps of this.pathSkip) {
			if (path === '/' || path.startsWith(ps)) {
				return true;
			}
		}
		return false;
	}
}
