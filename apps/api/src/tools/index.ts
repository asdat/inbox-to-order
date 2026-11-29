import { proposeDraftOrder } from './propose';
import {
  checkCredit,
  checkStock,
  convertUnits,
  findCustomer,
  getPrice,
  getProduct,
  searchCatalog,
} from './read';
import { createRegistry } from './registry';

/** The application's tool registry. Write tools are added in tools/write.ts and never reach the model. */
export const registry = createRegistry([
  findCustomer,
  searchCatalog,
  getProduct,
  checkStock,
  getPrice,
  checkCredit,
  convertUnits,
  proposeDraftOrder,
]);
