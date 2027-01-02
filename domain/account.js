export class account {
  constructor({
    accountId = "",
    username = "",
    keyHash = "",
    isAdmin = false,
    isSystemAdmin = false,
    balance = 0,
    assetBalance = undefined,
    averagePrice = undefined,
    positions = undefined,
    positionsByAsset = undefined,
    history = undefined,
    watchedAssetIds = ["SIM"],
    favoriteAssetIds = ["SIM"],
    createdAt = new Date(),
    updatedAt = new Date(),
    ativo = true,
  } = {}) {
    this.accountId = accountId;
    this.username = username;
    this.keyHash = keyHash;
    this.isAdmin = isAdmin;
    this.isSystemAdmin = isSystemAdmin;
    this.balance = balance;
    this.assetBalance = assetBalance;
    this.averagePrice = averagePrice;
    this.positions = positions;
    this.positionsByAsset = positionsByAsset;
    this.history = history;
    this.watchedAssetIds = watchedAssetIds;
    this.favoriteAssetIds = favoriteAssetIds;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.ativo = ativo;
  }
}

// {
//     "accountId": "id",
//     "username": "",
//     "keyHash": "hash",
//     "isAdmin": true,
//     "isSystemAdmin": false,
//     "balance": 444.3,
//     "watchedAssetIds": [
//       "SIM"
//     ],
//     "favoriteAssetIds": [
//       "SIM"
//     ],
//     "createdAt": "2026-10-08T02:26:18.999Z",
//     "updatedAt": "2026-10-08T12:32:57.987Z"
//   },