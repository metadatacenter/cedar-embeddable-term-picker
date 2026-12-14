import { test, expect } from '@playwright/test';
import { openPicker, stubSearch } from './support';

for (const bad of ['bad iri', '/relative', 'urn:bad%ZZ']) {
  test(`invalid supplied identifier is visible and removable: ${bad}`, async ({ page }) => {
    await stubSearch(page, () => ({ sources: [], results: {} }));
    await openPicker(page);
    await page.locator('cedar-embeddable-term-picker').evaluate((element, value) => {
      Object.assign(element, {
        selectionMode: 'constraints',
        constraintSet: { constraints: [{ sourceType: 'ontology-term', sourceId: value }], actions: [] },
      });
      element.addEventListener('constraintsSelected', () => element.setAttribute('data-applied', 'true'));
    }, bad);
    const picker = page.locator('cedar-embeddable-term-picker');
    await expect(picker.getByRole('alert')).toContainText('Constraint 1');
    await picker.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(picker).not.toHaveAttribute('data-applied');
    await picker.getByRole('button', { name: 'Remove constraint 1', exact: true }).click();
    await expect(picker.getByRole('alert')).toHaveCount(0);
    await picker.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(picker).toHaveAttribute('data-applied', 'true');
  });
}

test('a rejected branch depth remains an error through Done and clears on correction', async ({ page }) => {
  await stubSearch(page, () => ({ sources: [], results: {} }));
  await openPicker(page);
  const picker = page.locator('cedar-embeddable-term-picker');
  await picker.evaluate((element) => {
    Object.assign(element, {
      selectionMode: 'constraints',
      constraintSet: {
        constraints: [
          { sourceType: 'ontology-branch', branchRootId: 'urn:branch', branchRootName: 'Branch', searchDepth: 2 },
        ],
        actions: [],
      },
    });
    element.addEventListener('constraintsSelected', (event) =>
      element.setAttribute('data-applied', JSON.stringify((event as CustomEvent).detail)),
    );
  });
  await picker.locator('.constraint-table summary').click();
  const depth = picker.locator('.constraint-table input');
  await depth.fill('-1');
  await depth.blur();
  await expect(picker.getByRole('alert')).toContainText('Constraint 1');
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(picker).not.toHaveAttribute('data-applied');
  await depth.fill('3');
  await depth.blur();
  await expect(picker.getByRole('alert')).toHaveCount(0);
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(picker).toHaveAttribute('data-applied', /"searchDepth":3/);
});

const branch = {
  sourceType: 'ontology-branch',
  sourceId: 'CL',
  branchRootId: 'urn:cl:66',
  branchRootName: 'epithelial cell',
  searchDepth: 1,
  version: { id: 'v1' },
};
const rootLabel = 'Include branch root in choices';

test('the branch checkbox edits only the corresponding class and reopens checked', async ({ page }) => {
  await openPicker(page);
  const picker = page.locator('cedar-embeddable-term-picker');
  const other = { sourceType: 'ontology-term', sourceId: branch.branchRootId, ontologyId: 'CL', version: { id: 'v2' } };
  const initial = { constraints: [other, branch], actions: [] };
  await picker.evaluate((element, constraintSet) => {
    Object.assign(element, { selectionMode: 'constraints', constraintSet });
    element.addEventListener('constraintsSelected', (e) =>
      element.setAttribute('data-applied', JSON.stringify((e as CustomEvent).detail)),
    );
    element.addEventListener('constraintsChanged', () => element.setAttribute('data-edited', 'true'));
  }, initial);
  const toggle = picker.getByRole('checkbox', { name: rootLabel });
  const done = picker.getByRole('button', { name: 'Done', exact: true });
  await expect(toggle).not.toBeChecked();
  await expect(picker).not.toHaveAttribute('data-edited');
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
  await expect(picker).toHaveAttribute('data-edited', 'true');
  await expect(picker).not.toHaveAttribute('data-applied');
  await expect(picker.getByRole('alert')).toHaveCount(0);
  await done.click();
  const applied = JSON.parse((await picker.getAttribute('data-applied'))!);
  expect(applied.constraints).toEqual([
    other,
    branch,
    expect.objectContaining({
      sourceType: 'ontology-term',
      sourceId: branch.branchRootId,
      ontologyId: 'CL',
      termType: 'OntologyClass',
      version: branch.version,
    }),
  ]);
  await picker.evaluate((el, constraintSet) => Object.assign(el, { constraintSet }), applied);
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await done.click();
  expect(JSON.parse((await picker.getAttribute('data-applied'))!)).toEqual(initial);
  await toggle.check();
  await picker.getByRole('button', { name: 'Remove constraint 3', exact: true }).click();
  await expect(toggle).not.toBeChecked();
});

test('the root shortcut respects the host’s class scope and selection limit', async ({ page }) => {
  await openPicker(page);
  const picker = page.locator('cedar-embeddable-term-picker');
  await picker.evaluate(
    (el, b) =>
      Object.assign(el, {
        selectionMode: 'constraints',
        termTypes: ['branch'],
        constraintSet: { constraints: [b], actions: [] },
      }),
    branch,
  );
  await expect(picker.locator('.constraint-table summary')).toBeVisible();
  const toggle = picker.getByRole('checkbox', { name: rootLabel });
  await expect(toggle).toHaveCount(0);
  await picker.evaluate((el) => Object.assign(el, { termTypes: ['class', 'branch'], maximumTerms: 1 }));
  await expect(toggle).toBeDisabled();
  await picker.evaluate((el) => Object.assign(el, { maximumTerms: 2 }));
  await toggle.check();
  await expect(toggle).toBeEnabled();
  await toggle.uncheck();
  await expect(picker.locator('.constraint-table tbody tr')).toHaveCount(1);
});
