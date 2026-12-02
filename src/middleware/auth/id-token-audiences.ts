/**
 * Applications whose ID tokens Studio accepts as a bearer token: cheqd Studio's own LogTo application, plus any
 * public (native) LogTo applications listed in LOGTO_CLI_APP_IDS, such as the cheqd SDK quickstart's `00:login`.
 * The user's scopes still come from their roles, so a token from a listed application grants nothing extra.
 */
export function idTokenAudiences(env: { LOGTO_APP_ID?: string; LOGTO_CLI_APP_IDS?: string } = process.env): string[] {
	const ids = [env.LOGTO_APP_ID, ...(env.LOGTO_CLI_APP_IDS ?? '').split(',')];
	return [...new Set(ids.map((id) => id?.trim()).filter((id): id is string => !!id))];
}

/**
 * The Logto application ids of the portal, from PORTAL_APP_IDS (comma list; the value the portal calls
 * LOGTO_APP_ID). The portal path accepts an ID token only when its `aud` includes one of them. An empty list means
 * the check is not configured.
 */
export function portalAppIds(env: { PORTAL_APP_IDS?: string } = process.env): string[] {
	const ids = (env.PORTAL_APP_IDS ?? '').split(',').map((id) => id.trim());
	return [...new Set(ids.filter((id) => id !== ''))];
}

/** True when the token's `aud` claim (a string or an array) includes at least one of the allowed ids. */
export function audienceMatches(aud: unknown, allowed: string[]): boolean {
	const claimed = Array.isArray(aud) ? aud : typeof aud === 'string' ? [aud] : [];
	return claimed.some((value) => typeof value === 'string' && allowed.includes(value));
}

/**
 * The Logto M2M client ids allowed to call Studio for the portal (the bearer on the portal path), from
 * PORTAL_M2M_APP_IDS (comma list). When unset, Studio's own LOGTO_M2M_APP_ID, which the portal shares in every
 * environment we run. An empty list refuses every portal request.
 */
export function portalM2MClientIds(
	env: { PORTAL_M2M_APP_IDS?: string; LOGTO_M2M_APP_ID?: string } = process.env
): string[] {
	const listed = (env.PORTAL_M2M_APP_IDS ?? '')
		.split(',')
		.map((id) => id.trim())
		.filter((id) => id !== '');
	const ids = listed.length > 0 ? listed : [env.LOGTO_M2M_APP_ID?.trim() ?? ''].filter((id) => id !== '');
	return [...new Set(ids)];
}

/**
 * The resources a portal M2M token may be issued for: Studio's API resource and its `/admin` resource, the two the
 * portal asks Logto for. Empty when LOGTO_DEFAULT_RESOURCE_URL is unset, which refuses every portal request.
 */
export function portalM2MAudiences(env: { LOGTO_DEFAULT_RESOURCE_URL?: string } = process.env): string[] {
	const resource = env.LOGTO_DEFAULT_RESOURCE_URL?.trim();
	return resource ? [resource, `${resource}/admin`] : [];
}

/**
 * Checks the portal path's bearer token: issued for Studio (audience) to a known portal client. Returns the reason
 * for refusing it, or undefined when it may be used. Fails closed when either list is empty.
 */
export function portalM2MTokenRefusal(
	payload: { aud?: unknown; azp?: unknown; client_id?: unknown; sub?: unknown },
	env: { PORTAL_M2M_APP_IDS?: string; LOGTO_M2M_APP_ID?: string; LOGTO_DEFAULT_RESOURCE_URL?: string } = process.env
): string | undefined {
	const audiences = portalM2MAudiences(env);
	if (audiences.length === 0 || !audienceMatches(payload.aud, audiences)) {
		return 'The portal token was not issued for this API.';
	}
	const clientId = [payload.client_id, payload.azp, payload.sub].find(
		(value): value is string => typeof value === 'string' && value !== ''
	);
	const clients = portalM2MClientIds(env);
	if (!clientId || !clients.includes(clientId)) {
		return 'The portal token was not issued to the portal application.';
	}
	return undefined;
}
