import { UserError } from './errors.js';

export const PLANS = ['free', 'pro', 'vip'];

/** Mail addresses do not care about case. Use this (or sameAddress) wherever addresses are compared. */
export const normalizeAddress = (address) => String(address ?? '').trim().toLowerCase();

export const sameAddress = (a, b) => normalizeAddress(a) === normalizeAddress(b);

/**
 * How a customer is shown to people outside the team (reception screen, ...): the name of the customer,
 * without a name the part before the "@". The full address is personal data and never goes there.
 */
export function publicName(desk, address) {
  const key = normalizeAddress(address);
  return findCustomer(desk, key)?.name || key.split('@')[0];
}

function checkAddress(address) {
  const parts = address.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new UserError(`not a valid mail address: "${address}"`);
}

export function addCustomer(desk, { address, name = '', plan = 'pro' }) {
  const key = normalizeAddress(address);
  checkAddress(key);
  if (!PLANS.includes(plan)) throw new UserError(`unknown plan "${plan}", use one of ${PLANS.join(', ')}`);
  if (findCustomer(desk, key)) throw new UserError(`customer exists already: ${key}`);
  const customer = { address: key, name: name.trim(), plan };
  desk.customers.push(customer);
  return customer;
}

export function findCustomer(desk, address) {
  const key = normalizeAddress(address);
  return desk.customers.find((c) => sameAddress(c.address, key)) ?? null;
}
