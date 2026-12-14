import { expect, test, type Page } from '@playwright/test';
import { openPicker } from './support';

async function openDraft(page: Page) {
  await openPicker(page);
  const picker = page.locator('cedar-embeddable-term-picker');
  await picker.evaluate((node) => {
    const host = node as HTMLElement & { selectionMode: string; constraintSet: object };
    host.selectionMode = 'constraints';
    host.constraintSet = { constraints: [], actions: [] };
    for (const event of ['constraintsSelected', 'constraintsChanged', 'cancelled']) {
      node.addEventListener(event, () => node.setAttribute('data-' + event.toLowerCase(), 'yes'));
    }
  });
  return picker;
}

test('the picker owns the draft from empty selection to preview, undo and Done', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('bioportal/')) requests.push(r.url());
  });
  const picker = await openDraft(page);
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  await button('Preview choices').click();
  await expect(picker.getByRole('status')).toContainText('Add a term');
  await button('Value Set Workbench').click();
  await expect(button('Import JSON')).toHaveCount(0);
  await expect(button('Done')).toHaveCount(0);
  await button('Paste list').click();
  await picker
    .getByRole('textbox', { name: 'Coded terms' })
    .fill('Melanoma\thttp://purl.obolibrary.org/obo/DOID_1909\tDOID');
  await button('Review').click();
  await picker.getByRole('button', { name: /Add valid/ }).click();
  await button('Apply selected').click();
  await expect(picker).toHaveAttribute('data-constraintschanged', 'yes');
  await expect(picker).not.toHaveAttribute('data-constraintsselected', 'yes');
  await button('Preview choices').click();
  await expect(picker.locator('.preview-item-label')).toHaveText('Melanoma');
  expect(requests).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(picker).not.toHaveAttribute('data-cancelled', 'yes');
  await button('Undo workbench changes').click();
  await expect(picker.locator('.constraint-table')).toContainText('No terms selected');
  await expect(picker).not.toHaveAttribute('data-constraintsselected', 'yes');
  await button('Done').click();
  await expect(picker).toHaveAttribute('data-constraintsselected', 'yes');
});

test('workbench cancellation is local and replacement by the host drops the previous draft', async ({ page }) => {
  const picker = await openDraft(page);
  const open = picker.getByRole('button', { name: 'Value Set Workbench' });
  await open.click();
  await page.keyboard.press('Escape');
  await expect(picker).not.toHaveAttribute('data-cancelled', 'yes');
  await open.click();
  await picker.evaluate((el) => {
    (el as HTMLElement & { constraintSet: object }).constraintSet = {
      constraints: [{ sourceType: 'ontology-term', sourceId: 'urn:term', ontologyId: 'X', label: 'Replacement' }],
      actions: [],
    };
  });
  await expect(picker.locator('cetp-value-set-workbench')).toHaveCount(0);
  await expect(picker.locator('.constraint-table')).toContainText('Replacement');
  await expect(picker).not.toHaveAttribute('data-constraintschanged', 'yes');
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(picker).toHaveAttribute('data-cancelled', 'yes');
  await expect(picker).not.toHaveAttribute('data-constraintsselected', 'yes');
});

test('single-term and property-only pickers keep the existing controls', async ({ page }) => {
  await openPicker(page);
  const picker = page.locator('cedar-embeddable-term-picker');
  await picker.evaluate((node) => Object.assign(node, { selectionMode: 'term', termTypes: ['class'] }));
  await expect(picker.locator('.authoring-tools')).toHaveCount(0);
  await picker.evaluate((node) => Object.assign(node, { selectionMode: 'constraints', termTypes: ['property'] }));
  await expect(picker.locator('cetp-constraint-table')).toBeVisible();
  await expect(picker.locator('.authoring-tools')).toHaveCount(0);
});
