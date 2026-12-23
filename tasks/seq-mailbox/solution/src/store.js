import fs from 'node:fs';
import { emptyDesk } from './desk.js';
import { UserError } from './errors.js';

export function load(file) {
  if (!fs.existsSync(file)) return emptyDesk();
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new UserError(`${file} is not a ticketbox file`);
  }
  if (data.version !== 1) throw new UserError(`${file} has version ${data.version}, this program reads version 1`);
  data.customers ??= []; // files from before customers existed
  data.outbox ??= []; // files from before the outbox existed
  return data;
}

export function save(file, desk) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(desk, null, 1));
  fs.renameSync(temp, file);
}
