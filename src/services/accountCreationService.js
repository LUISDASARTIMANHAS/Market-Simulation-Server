import { randomUUID } from "node:crypto";
import { INITIAL_VIRTUAL_BALANCE } from "../config/constants.js";
import { hashApiKey } from "./authenticationService.js";
import { account as DomainAccount } from "../../domain/account.js";
import {
	normalizeUsername,
	assertUsernameAvailable,
} from "./accountService.js";
import { generateApiKey, registerAccountApiKey } from "./apiKeyService.js";

export const createAccountRecord = (accounts, input = {}, isAdmin = false) => {
	const apiKey = generateApiKey();
	const accountId = randomUUID();

	const providedUsername =
		typeof input?.username === "string"
			? input.username
			: typeof input?.accountName === "string"
				? input.accountName
				: null;

	const username = normalizeUsername(providedUsername);

	assertUsernameAvailable(accounts, username);

	const createdAt = new Date().toISOString();
	const account = new DomainAccount({
		accountId,
		username,
		keyHash: hashApiKey(apiKey),
		isAdmin: isAdmin === true,
		balance: INITIAL_VIRTUAL_BALANCE,
		assetBalance: 0,
		averagePrice: 0,
		positions: [],
		positionsByAsset: {},
		watchedAssetIds: ["SIM"],
		favoriteAssetIds: ["SIM"],
		history: [],
		createdAt,
		updatedAt: createdAt,
	});

	registerAccountApiKey(account, apiKey);

	return { account, apiKey };
};
