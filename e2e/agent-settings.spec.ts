import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('grant scoped MCP access, reopen the configuration, cancel and confirm revocation', async ({
  page,
}) => {
  const name = 'Dot ' + randomUUID().slice(0, 8);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/#/settings');
  const section = page.getByRole('region', {
    name: 'External access',
    exact: true,
  });
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await section.getByRole('button', { name: 'Connect' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Agent name').fill(name);
  await modal.getByLabel('Run limit').fill('0');
  await expect(button('Grant access')).toBeDisabled();
  await modal.getByRole('checkbox').first().check();
  await expect(modal).toContainText('탐색');
  await button('Grant access').click();
  const config = modal.getByLabel('MCP configuration');
  await expect(config).toBeVisible();
  const value = await config.inputValue();
  expect(value).not.toMatch(/[a-f0-9]{64}/);
  const { args } = JSON.parse(value);
  expect(args[0]).toContain('agent-mcp.js');
  expect(args[1]).toMatch(/\.token$/);
  expect(args[2]).toBe(new URL(page.url()).port);
  await page.keyboard.press('Escape');
  await expect(section.getByText(name, { exact: true })).toBeVisible();
  const activity = page.getByRole('button', { name: /^Agent activity/ });
  await activity.click();
  await expect(modal).toContainText(name);
  await page.keyboard.press('Escape');
  await page.reload();
  await button('MCP config · ' + name).click();
  await expect(config).toHaveValue(value);
  await button('Close').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Revoke · ' + name).click();
  await expect(modal).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(modal).toBeHidden();
  await button('Revoke · ' + name).click();
  await button('Revoke').click();
  await expect(modal).toBeHidden();
  await expect(section.getByText(name, { exact: true })).toHaveCount(0);
});
