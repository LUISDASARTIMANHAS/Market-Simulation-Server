export class category {
  constructor({
    categoryId = "",
    name = "",
    description = "",
    slug = "",
    active = true,
    createdAt = new Date(),
    updatedAt = new Date(),
  } = {}) {
    this.categoryId = categoryId;
    this.name = name;
    this.description = description;
    this.slug = slug;
    this.active = active;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }
}

// {
//     "categoryId": "cat-petroleo",
//     "name": "Petróleo",
//     "description": "Petróleo cru, óleo e derivados",
//     "slug": "petroleo",
//     "active": true,
//     "createdAt": "2026-12-05T13:27:27.719Z",
//     "updatedAt": "2026-12-05T13:27:27.719Z"
//   }
