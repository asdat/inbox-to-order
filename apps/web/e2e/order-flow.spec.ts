import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

async function loginAs(page: Page, label: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: new RegExp(label) }).click();
  await expect(page).toHaveURL(/\/inbox/);
}
let messageUrl = '';

test('the office rep sends a sample and gets a draft ready to approve', async ({ page }) => {
  await loginAs(page, 'Sales rep · office supplies');
  await page.getByRole('button', { name: '+ Send a sample email' }).click();
  await page.getByRole('button', { name: /Lumen Legal: monthly supplies/ }).click();
  await expect(page.getByText('Ready to approve')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-test="sku-0"]')).toHaveText('OF-PAP-A4-80-BOX');
  messageUrl = new URL(page.url()).pathname;
});

test('the viewer sees the same draft but cannot approve', async ({ page }) => {
  await loginAs(page, 'Viewer · read only');
  await page.goto(messageUrl);
  await expect(page.getByText('Ready to approve')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve…' })).toBeDisabled();
  await expect(page.getByText(/Viewers can look, not approve/)).toBeVisible();
});

test('the rep approves and sees order OL-1001 with its reply', async ({ page }) => {
  await loginAs(page, 'Sales rep · office supplies');
  await page.goto(messageUrl);
  await page.getByRole('button', { name: 'Approve…' }).click();
  await page.getByRole('button', { name: 'Approve and create order' }).click();
  await expect(page).toHaveURL(/\/orders\//);
  await expect(page.getByRole('status')).toHaveText('Order OL-1001 created.');
  await expect(page.getByRole('heading', { name: 'Order OL-1001' })).toBeVisible();
  await expect(page.getByLabel('Reply body')).toHaveValue(/OL-1001/);
});

test('the admin switched to build does not see the office message', async ({ page }) => {
  await loginAs(page, 'Admin · both companies');
  await page.getByLabel('Tenant').selectOption('build');
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await expect(page.getByText('office@lumenlegal.example')).toHaveCount(0);
  await page.goto(messageUrl);
  await expect(page).toHaveURL(/\/inbox$/);
});
