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
import { createOrder, sendReply } from './write';

/**
 * The application's tool registry. The model only ever receives read and propose tools;
 * createOrder and sendReply are registered so the gate can run them by name.
 */
export const registry = createRegistry([
  findCustomer,
  searchCatalog,
  getProduct,
  checkStock,
  getPrice,
  checkCredit,
  convertUnits,
  proposeDraftOrder,
  createOrder,
  sendReply,
]);
