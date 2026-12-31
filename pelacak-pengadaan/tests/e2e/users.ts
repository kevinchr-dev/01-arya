import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

interface Account {
  username: string;
  password: string;
  name?: string;
}
export const users = (): { fresh: Account; reader: Account; admin: Account } =>
  JSON.parse(readFileSync(process.env.E2E_USERS_FILE ?? 'test-results/e2e-users.json', 'utf8'));

export async function loginAs(page: Page, a: Account) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(a.username);
  await page.getByLabel('Password', { exact: true }).fill(a.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
}

export const shot = (name: string) => `test-results/screens/${name}.png`;
