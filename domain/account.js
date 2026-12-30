export class account {
  constructor() {
    this.accountId = "";
    this.username = "";
    this.keyHash = "";
    this.isAdmin = false;
    this.isSystemAdmin = false;
    this.balance = 0;
    this.watchedAssetIds = ["SIM"];
    this.favoriteAssetIds = ["SIM"];
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.ativo = true;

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