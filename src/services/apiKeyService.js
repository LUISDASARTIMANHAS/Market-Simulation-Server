import { randomBytes } from "node:crypto";
import {
	deleteApiKey,
	findApiKey,
	getUserApiKeys,
	registerApiKey,
	setUserApiKeysActive,
	updateApiKey,
} from "npm-package-nodejs-utils-lda";
import { hashApiKey } from "./authenticationService.js";

/**
 * Gera uma nova chave de API criptograficamente segura.
 */
export const generateApiKey = () => randomBytes(32).toString("base64url");

/**
 * Formata a chave de API no template padrão `Bearer <key>`.
 */
export const formatBearerApiKey = (apiKey) =>
	typeof apiKey === "string" && /^Bearer\s+/i.test(apiKey)
		? apiKey.replace(/^Bearer\s+/i, "Bearer ")
		: `Bearer ${apiKey}`;

/**
 * Registra a chave de API de uma conta no armazenamento criptografado da biblioteca.
 */
export const registerAccountApiKey = (account, apiKey) => {
	const isAdmin = account.isAdmin === true;

	return registerApiKey({
		key: formatBearerApiKey(apiKey),
		userId: account.accountId,
		label: `account:${account.username}`,
		allowedRoutes: isAdmin ? null : ["/api/account/*", "/api/orders/*"],
		metadata: {
			username: account.username,
			isAdmin,
		},
	});
};

/**
 * Remove uma chave de API registrada no armazenamento criptografado da biblioteca.
 */
export const unregisterAccountApiKey = (apiKey) =>
	deleteApiKey(formatBearerApiKey(apiKey)) || deleteApiKey(apiKey);

/**
 * Garante que uma chave de API específica esteja registrada no armazenamento
 * criptografado da biblioteca sem duplicar registros existentes.
 */
export const ensureAccountApiKeyRegistered = (account, apiKey) => {
	const existing = findApiKey(formatBearerApiKey(apiKey));
	if (existing) {
		return existing;
	}

	return registerAccountApiKey(account, apiKey);
};

/**
 * Atualiza a chave de API de uma conta e retorna os dados
 * necessários para permitir a reversão em caso de falha.
 */
export const rotateAccountApiKey = (account, providedApiKey = null) => {
	const previousHash = account.keyHash;
	const previousActiveKeyIds = getUserApiKeys(account.accountId)
		.filter((entry) => entry.active !== false)
		.map((entry) => entry.id);
	const apiKey =
		typeof providedApiKey === "string" && providedApiKey.length > 0
			? providedApiKey
			: generateApiKey();

	setUserApiKeysActive(account.accountId, false);
	try {
		registerAccountApiKey(account, apiKey);
	} catch (error) {
		for (const keyId of previousActiveKeyIds) {
			updateApiKey(keyId, { active: true });
		}
		throw error;
	}

	account.keyHash = hashApiKey(apiKey);

	return {
		apiKey,
		previousHash,
		previousActiveKeyIds,
	};
};

/**
 * Restaura o hash anterior da chave de API e reverte alterações no key store.
 */
export const restoreAccountApiKey = (account, previousHash, rollback = {}) => {
	account.keyHash = previousHash;

	if (rollback.newApiKey) {
		unregisterAccountApiKey(rollback.newApiKey);
	}
	if (Array.isArray(rollback.previousActiveKeyIds)) {
		for (const keyId of rollback.previousActiveKeyIds) {
			updateApiKey(keyId, { active: true });
		}
	}
};
