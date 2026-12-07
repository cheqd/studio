import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import type { UnsuccessfulResponseBody } from '../types/shared.js';

export const REPEATED_QUERY_PARAMETER_CODE = 'repeated_query_parameter';

/**
 * The lists a route does take in the query string. A Bitstring status list is created for several purposes at once
 * (`statusPurpose=message&statusPurpose=revocation`), and its validator checks every value.
 */
const LISTS: { path: RegExp; parameter: string }[] = [
	{ path: /^\/credential-status\/create\/(un)?encrypted\/?$/i, parameter: 'statusPurpose' },
];

const takesList = (path: string, parameter: string) =>
	LISTS.some((list) => list.parameter === parameter && list.path.test(path));

/**
 * Refuses a query parameter that is given more than once, except where the route takes a list. Express turns one into an
 * array, and most validators check each element, so the array would pass them and reach the database as it is.
 */
export function refuseRepeatedQueryParameters(request: Request, response: Response, next: NextFunction) {
	const repeated = Object.entries(request.query).filter(([, value]) => typeof value !== 'string');
	if (repeated.every(([name]) => takesList(request.path, name))) return next();
	return response.status(StatusCodes.BAD_REQUEST).json({
		error: 'Each query parameter can be given only once.',
		code: REPEATED_QUERY_PARAMETER_CODE,
	} satisfies UnsuccessfulResponseBody);
}
