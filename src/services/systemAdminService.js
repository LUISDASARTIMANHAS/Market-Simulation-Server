import { randomUUID } from "node:crypto";
import { INITIAL_VIRTUAL_BALANCE } from "../config/constants.js";
import { logger } from "../utils/logger.js";
import { account as DomainAccount } from "../../domain/account.js";
import { hashApiKey } from "./authenticationService.js";
import {
	generateApiKey,
	registerAccountApiKey,
	ensureAccountApiKeyRegistered,
	rotateAccountApiKey,
	restoreAccountApiKey,
	unregisterAccountApiKey,
} from "./apiKeyService.js";

/**
 * Cria ou recupera a conta administrativa do sistema.
 *
 * A conta administrativa é criada apenas uma vez e preservada entre
 * reinicializações. A chave de API é registrada no armazenamento
 * criptografado (`apiKeyStore`) apenas quando a conta é criada ou
 * quando um novo token válido é fornecido explicitamente.
 *
 * @param {Map<string, object>} accounts - Contas em memória.
 * @param {() => Promise<unknown>} persist - Função de persistência do simulador.
 * @param {string | undefined} apiKey - Credencial opcional de implantação.
 * @returns {Promise<{ accountId: string, created: boolean, apiKey: string | null, recoveryAdministrator: object }>}
 */
export const ensureSystemAdministrator = async (
	accounts,
	persist,
	apiKey,
) => {
	const suppliedToken =
		typeof apiKey === "string" && apiKey.length >= 40 ? apiKey : null;

	const keyHash = suppliedToken ? hashApiKey(suppliedToken) : null;

	let account =
		(keyHash
			? [...accounts.values()].find(
					(candidate) => candidate.keyHash === keyHash,
				)
			: null) ||
		[...accounts.values()].find(
			(candidate) => candidate.isSystemAdmin === true,
		);

	let created = false;
	let changed = false;
	let resolvedApiKey = null;
	let rotationRollback = null;

	if (!account) {
		const generatedToken = suppliedToken || generateApiKey();

		let username = "system_admin";
		let suffix = 1;

		while (
			[...accounts.values()].some(
				(candidate) => candidate.username?.toLowerCase() === username,
			)
		) {
			suffix += 1;
			username = `system_admin_${suffix}`;
		}

		account = new DomainAccount({
			accountId: randomUUID(),
			username,
			keyHash: hashApiKey(generatedToken),
			isAdmin: true,
			isSystemAdmin: true,
			balance: INITIAL_VIRTUAL_BALANCE,
			assetBalance: 0,
			averagePrice: 0,
			positions: [],
			positionsByAsset: {},
			watchedAssetIds: ["SIM"],
			favoriteAssetIds: ["SIM"],
			history: [],
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
		});

		registerAccountApiKey(account, generatedToken);
		accounts.set(account.accountId, account);
		created = true;
		resolvedApiKey = generatedToken;
	} else {
		if (!account.isAdmin) {
			account.isAdmin = true;
			changed = true;
		}

		if (!account.isSystemAdmin) {
			account.isSystemAdmin = true;
			changed = true;
		}

		if (suppliedToken) {
			if (account.keyHash !== keyHash) {
				const rotated = rotateAccountApiKey(account, suppliedToken);
				rotationRollback = {
					previousHash: rotated.previousHash,
					newApiKey: rotated.apiKey,
					previousActiveKeyIds: rotated.previousActiveKeyIds,
				};
				resolvedApiKey = rotated.apiKey;
				changed = true;
			} else {
				ensureAccountApiKeyRegistered(account, suppliedToken);
			}
		}
	}

	if (created || changed) {
		try {
			await persist();
		} catch (error) {
			if (created) {
				accounts.delete(account.accountId);
				unregisterAccountApiKey(resolvedApiKey);
			} else if (rotationRollback) {
				restoreAccountApiKey(account, rotationRollback.previousHash, {
					newApiKey: rotationRollback.newApiKey,
					previousActiveKeyIds: rotationRollback.previousActiveKeyIds,
				});
			}
			throw error;
		}
	}

	const recoveryAdministrator = {
		...account,
		history: account.history.map((trade) => ({ ...trade })),
	};

	logger.info("admin.ready", { accountId: account.accountId, created });

	return {
		accountId: account.accountId,
		created,
		apiKey: resolvedApiKey,
		recoveryAdministrator,
	};
};
