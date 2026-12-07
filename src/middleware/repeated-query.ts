import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import type { UnsuccessfulResponseBody } from '../types/shared.js';

export const REPEATED_QUERY_PARAMETER_CODE = 'repeated_query_parameter';

/**
 * Refuses a query parameter that is given more than once. Express turns one into an array, and no route takes a list in
 * the query string: validators check each element, so the array would pass them and reach the database as it is.
 */
export function refuseRepeatedQueryParameters(request: Request, response: Response, next: NextFunction) {
	if (Object.values(request.query).every((value) => typeof value === 'string')) return next();
	return response.status(StatusCodes.BAD_REQUEST).json({
		error: 'Each query parameter can be given only once.',
		code: REPEATED_QUERY_PARAMETER_CODE,
	} satisfies UnsuccessfulResponseBody);
}
